import { IsolationLevels } from '#src/relational/postgres/datasources/index';
import { SqliteBeginModes } from '#src/relational/sqlite/datasources/index';
import type { PGlite } from '@electric-sql/pglite';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import { getError } from '@venizia/ignis-helpers/core';
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import {
  POSTGRES_TABLE_DDL,
  PostgresTransactionEntity,
  PostgresTransactionRepository,
  SQLITE_TABLE_DDL,
  SqliteTransactionEntity,
  SqliteTransactionRepository,
  TransactionPostgresDataSource,
  TransactionSqliteDataSource,
} from './engine-fixtures.ts';
import { captureRejection, TransactionEndStatements } from './parity-suite.ts';

/** `runInTransaction` over a real connection on each in-process engine: rows really land or not. */

let pgliteClient: PGlite;

let libsqlClient: Client;

let postgresDataSource: TransactionPostgresDataSource;

let sqliteDataSource: TransactionSqliteDataSource;

let postgresRepository: PostgresTransactionRepository;

let sqliteRepository: SqliteTransactionRepository;

beforeAll(async () => {
  pgliteClient = EmptyPGlite.create();
  await pgliteClient.waitReady;
  await pgliteClient.exec(POSTGRES_TABLE_DDL);

  postgresDataSource = new TransactionPostgresDataSource({ client: pgliteClient });
  postgresDataSource.configure();
  postgresRepository = new PostgresTransactionRepository(postgresDataSource, {
    entityClass: PostgresTransactionEntity,
  });

  libsqlClient = createClient({ url: ':memory:' });
  await libsqlClient.execute(SQLITE_TABLE_DDL);

  sqliteDataSource = new TransactionSqliteDataSource({ client: libsqlClient });
  sqliteDataSource.configure();
  sqliteRepository = new SqliteTransactionRepository(sqliteDataSource, {
    entityClass: SqliteTransactionEntity,
  });
});

afterAll(async () => {
  await postgresDataSource.endDriver();
  libsqlClient.close();
});

describe('runInTransaction runtime - postgres (PGlite)', () => {
  const countNamed = async (opts: { name: string }) => {
    const counted = await postgresRepository.count({ where: { name: opts.name } });

    return counted.count;
  };

  test('owned: a resolved execute really commits - the row is visible afterwards', async () => {
    postgresDataSource.recorder.reset();

    const created = await postgresRepository.runInTransaction({
      execute: ({ transaction }) => {
        return postgresRepository.create({
          data: { name: 'owned-commit' },
          options: { transaction },
        });
      },
    });

    expect(created.count).toBe(1);
    const result = await countNamed({ name: 'owned-commit' });
    expect(result).toBe(1);
    expect(postgresDataSource.recorder.statements).toContain(TransactionEndStatements.COMMIT);
    expect(postgresDataSource.recorder.statements).not.toContain(TransactionEndStatements.ROLLBACK);
  });

  test('owned: a throwing execute really rolls back - the row is not visible, the error is the original', async () => {
    postgresDataSource.recorder.reset();
    const original = getError({ message: '[RunInTransactionRuntime] execute failed' });

    const caught = await captureRejection({
      task: postgresRepository.runInTransaction({
        execute: async ({ transaction }) => {
          await postgresRepository.create({
            data: { name: 'owned-rollback' },
            options: { transaction },
          });
          throw original;
        },
      }),
    });

    expect(caught).toBe(original);
    const result = await countNamed({ name: 'owned-rollback' });
    expect(result).toBe(0);
    expect(postgresDataSource.recorder.statements).toContain(TransactionEndStatements.ROLLBACK);
    expect(postgresDataSource.recorder.statements).not.toContain(TransactionEndStatements.COMMIT);
  });

  test('owned: transactionOptions reach the real BEGIN', async () => {
    postgresDataSource.recorder.reset();

    await postgresRepository.runInTransaction({
      transactionOptions: { isolationLevel: IsolationLevels.SERIALIZABLE },
      execute: async () => {
        return undefined;
      },
    });

    expect(postgresDataSource.recorder.statements[0]).toBe(
      'BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE',
    );
  });

  test('owned: execute that commits the handle itself gets its result back, with one COMMIT', async () => {
    postgresDataSource.recorder.reset();

    const result = await postgresRepository.runInTransaction({
      execute: async ({ transaction }) => {
        await postgresRepository.create({
          data: { name: 'execute-committed' },
          options: { transaction },
        });
        await transaction.commit();

        return 'execute-result';
      },
    });

    expect(result).toBe('execute-result');
    const result2 = await countNamed({ name: 'execute-committed' });
    expect(result2).toBe(1);
    expect(
      postgresDataSource.recorder.statements.filter((statement) => {
        return TransactionEndStatements.isValid(statement);
      }),
    ).toEqual([TransactionEndStatements.COMMIT]);
  });

  test('owned: execute that rolls the handle back itself gets a clear error, with one ROLLBACK', async () => {
    postgresDataSource.recorder.reset();

    const caught = await captureRejection({
      task: postgresRepository.runInTransaction({
        execute: async ({ transaction }) => {
          await postgresRepository.create({
            data: { name: 'execute-rolled-back' },
            options: { transaction },
          });
          await transaction.rollback();

          return 'execute-result';
        },
      }),
    });

    expect(caught).toMatchObject({
      message: expect.stringMatching(
        /^\[PostgresTransactionRepository\]\[runInTransaction\] .*execute/,
      ),
    });
    const result2 = await countNamed({ name: 'execute-rolled-back' });
    expect(result2).toBe(0);
    expect(
      postgresDataSource.recorder.statements.filter((statement) => {
        return TransactionEndStatements.isValid(statement);
      }),
    ).toEqual([TransactionEndStatements.ROLLBACK]);
  });

  test('joined: the caller keeps ownership - nothing commits until the caller does', async () => {
    const transaction = await postgresDataSource.beginTransaction();
    postgresDataSource.recorder.reset();

    // The single engine session stays borrowed until this transaction ends, so it always ends here.
    try {
      await postgresRepository.runInTransaction({
        transaction,
        execute: ({ transaction: joined }) => {
          return postgresRepository.create({
            data: { name: 'joined-rollback' },
            options: { transaction: joined },
          });
        },
      });

      expect(transaction.isActive).toBe(true);
      expect(postgresDataSource.recorder.statements).toEqual([]);
    } finally {
      if (transaction.isActive) {
        await transaction.rollback();
      }
    }

    const result = await countNamed({ name: 'joined-rollback' });
    expect(result).toBe(0);
  });

  test('joined: an ended handle throws before execute runs', async () => {
    const transaction = await postgresDataSource.beginTransaction();
    await transaction.commit();
    const execute = mock(async () => {
      return 'never-called';
    });

    const caught = await captureRejection({
      task: postgresRepository.runInTransaction({ transaction, execute }),
    });

    expect(caught).toMatchObject({
      message: '[PostgresTransactionRepository][runInTransaction] Transaction is no longer active',
    });
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('runInTransaction runtime - sqlite (libsql :memory:)', () => {
  const countNamed = async (opts: { name: string }) => {
    const counted = await sqliteRepository.count({ where: { name: opts.name } });

    return counted.count;
  };

  test('owned: a resolved execute really commits - the row is visible afterwards', async () => {
    sqliteDataSource.recorder.reset();

    const created = await sqliteRepository.runInTransaction({
      execute: ({ transaction }) => {
        return sqliteRepository.create({
          data: { name: 'owned-commit' },
          options: { transaction },
        });
      },
    });

    expect(created.count).toBe(1);
    const result = await countNamed({ name: 'owned-commit' });
    expect(result).toBe(1);
    expect(sqliteDataSource.recorder.statements).toContain(TransactionEndStatements.COMMIT);
    expect(sqliteDataSource.recorder.statements).not.toContain(TransactionEndStatements.ROLLBACK);
  });

  test('owned: a throwing execute really rolls back - the row is not visible, the error is the original', async () => {
    sqliteDataSource.recorder.reset();
    const original = getError({ message: '[RunInTransactionRuntime] execute failed' });

    const caught = await captureRejection({
      task: sqliteRepository.runInTransaction({
        execute: async ({ transaction }) => {
          await sqliteRepository.create({
            data: { name: 'owned-rollback' },
            options: { transaction },
          });
          throw original;
        },
      }),
    });

    expect(caught).toBe(original);
    const result = await countNamed({ name: 'owned-rollback' });
    expect(result).toBe(0);
    expect(sqliteDataSource.recorder.statements).toContain(TransactionEndStatements.ROLLBACK);
    expect(sqliteDataSource.recorder.statements).not.toContain(TransactionEndStatements.COMMIT);
  });

  test('owned: transactionOptions reach the real BEGIN', async () => {
    sqliteDataSource.recorder.reset();

    await sqliteRepository.runInTransaction({
      transactionOptions: { beginMode: SqliteBeginModes.DEFERRED },
      execute: async () => {
        return undefined;
      },
    });

    expect(sqliteDataSource.recorder.statements[0]).toBe('BEGIN DEFERRED');
  });

  test('owned: execute that commits the handle itself gets its result back, with one COMMIT', async () => {
    sqliteDataSource.recorder.reset();

    const result = await sqliteRepository.runInTransaction({
      execute: async ({ transaction }) => {
        await sqliteRepository.create({
          data: { name: 'execute-committed' },
          options: { transaction },
        });
        await transaction.commit();

        return 'execute-result';
      },
    });

    expect(result).toBe('execute-result');
    const result2 = await countNamed({ name: 'execute-committed' });
    expect(result2).toBe(1);
    expect(
      sqliteDataSource.recorder.statements.filter((statement) => {
        return TransactionEndStatements.isValid(statement);
      }),
    ).toEqual([TransactionEndStatements.COMMIT]);
  });

  test('owned: execute that rolls the handle back itself gets a clear error, with one ROLLBACK', async () => {
    sqliteDataSource.recorder.reset();

    const caught = await captureRejection({
      task: sqliteRepository.runInTransaction({
        execute: async ({ transaction }) => {
          await sqliteRepository.create({
            data: { name: 'execute-rolled-back' },
            options: { transaction },
          });
          await transaction.rollback();

          return 'execute-result';
        },
      }),
    });

    expect(caught).toMatchObject({
      message: expect.stringMatching(
        /^\[SqliteTransactionRepository\]\[runInTransaction\] .*execute/,
      ),
    });
    const result2 = await countNamed({ name: 'execute-rolled-back' });
    expect(result2).toBe(0);
    expect(
      sqliteDataSource.recorder.statements.filter((statement) => {
        return TransactionEndStatements.isValid(statement);
      }),
    ).toEqual([TransactionEndStatements.ROLLBACK]);
  });

  test('joined: the caller keeps ownership - nothing commits until the caller does', async () => {
    const transaction = await sqliteDataSource.beginTransaction();
    sqliteDataSource.recorder.reset();

    // The single engine session stays borrowed until this transaction ends, so it always ends here.
    try {
      await sqliteRepository.runInTransaction({
        transaction,
        execute: ({ transaction: joined }) => {
          return sqliteRepository.create({
            data: { name: 'joined-rollback' },
            options: { transaction: joined },
          });
        },
      });

      expect(transaction.isActive).toBe(true);
      expect(sqliteDataSource.recorder.statements).toEqual([]);
    } finally {
      if (transaction.isActive) {
        await transaction.rollback();
      }
    }

    const result = await countNamed({ name: 'joined-rollback' });
    expect(result).toBe(0);
  });

  test('joined: an ended handle throws before execute runs', async () => {
    const transaction = await sqliteDataSource.beginTransaction();
    await transaction.commit();
    const execute = mock(async () => {
      return 'never-called';
    });

    const caught = await captureRejection({
      task: sqliteRepository.runInTransaction({ transaction, execute }),
    });

    expect(caught).toMatchObject({
      message: '[SqliteTransactionRepository][runInTransaction] Transaction is no longer active',
    });
    expect(execute).not.toHaveBeenCalled();
  });
});
