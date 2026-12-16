import { RejectionUtility } from '@venizia/dev-configs/testing';
import { RelationalMigrationRunner } from '@/relational/core/migrations/runner';
import type { IRelationalConnection, IRelationalDriver } from '@/relational/core/drivers';
import { RelationalDialects } from '@/relational/core/drivers';
import { getError } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';

/** Only a connection whose BEGIN or ROLLBACK failed is destroyed. */
describe('RelationalMigrationRunner after a failed rollback', () => {
  test('releases the next healthy connection back to the pool', async () => {
    const destroyed: boolean[] = [];
    let acquired = 0;

    const driver: IRelationalDriver<unknown> = {
      dialect: RelationalDialects.SQLITE,
      createConnector: () => {
        return {};
      },
      getClient: () => {
        return {};
      },
      end: async () => {},
      acquire: async (): Promise<IRelationalConnection<unknown>> => {
        acquired += 1;
        const isFirst = acquired === 1;

        return {
          connector: {},
          query: async () => {
            return [];
          },
          execute: async (opts) => {
            if (isFirst && ['select broken', 'ROLLBACK'].includes(opts.statement)) {
              throw getError({ message: '[test] broken session' });
            }

            return { count: 0, command: opts.statement.split(' ')[0] };
          },
          release: (opts) => {
            destroyed.push(opts?.destroy === true);
          },
        };
      },
    };
    const runner = new RelationalMigrationRunner({ driver });

    await RejectionUtility.expectRejection({
      task: runner.run({ migrations: [{ name: 'one', sql: 'select broken' }] }),
      message: 'broken session',
    });
    await runner.run({ migrations: [] });

    expect(destroyed).toStrictEqual([true, false]);
  });

  test('destroys a connection whose BEGIN failed, and sends it no ROLLBACK', async () => {
    const releases: boolean[] = [];
    const statements: string[][] = [];
    const refusal = getError({ message: '[test] BEGIN refused' });
    let acquired = 0;

    const driver: IRelationalDriver<unknown> = {
      dialect: RelationalDialects.SQLITE,
      createConnector: () => {
        return {};
      },
      getClient: () => {
        return {};
      },
      end: async () => {},
      acquire: async (): Promise<IRelationalConnection<unknown>> => {
        acquired += 1;
        const isSecond = acquired === 2;
        const sent: string[] = [];
        statements.push(sent);

        return {
          connector: {},
          query: async () => {
            return [];
          },
          execute: async (opts) => {
            sent.push(opts.statement);

            if (isSecond && opts.statement === 'BEGIN') {
              throw refusal;
            }

            return { count: 0, command: opts.statement.split(' ')[0] };
          },
          release: (opts) => {
            releases.push(opts?.destroy === true);
          },
        };
      },
    };
    const runner = new RelationalMigrationRunner({ driver });

    await runner.run({ migrations: [] });
    const error = await RejectionUtility.rejectionOf({ task: runner.run({ migrations: [] }) });
    await runner.run({ migrations: [] });

    expect(error).toBe(refusal);
    expect(statements[1]).toStrictEqual(['BEGIN']);
    expect(releases).toStrictEqual([false, true, false]);
  });

  test('destroys the broken connection even when another run starts before it is released', async () => {
    const releases: Array<{ id: number; destroy: boolean }> = [];
    let acquired = 0;
    let second: Promise<void> | undefined;
    const next: { run?: () => Promise<void> } = {};

    const driver: IRelationalDriver<unknown> = {
      dialect: RelationalDialects.SQLITE,
      createConnector: () => {
        return {};
      },
      getClient: () => {
        return {};
      },
      end: async () => {},
      acquire: async (): Promise<IRelationalConnection<unknown>> => {
        acquired += 1;
        const id = acquired;

        return {
          connector: {},
          query: async () => {
            return [];
          },
          execute: async (opts) => {
            if (id === 1 && opts.statement === 'ROLLBACK') {
              // The next run starts while this connection is still held.
              queueMicrotask(() => {
                second = next.run?.();
              });
              throw getError({ message: '[test] broken session' });
            }

            if (id === 1 && opts.statement === 'select broken') {
              throw getError({ message: '[test] broken statement' });
            }

            return { count: 0, command: opts.statement.split(' ')[0] };
          },
          release: (opts) => {
            releases.push({ id, destroy: opts?.destroy === true });
          },
        };
      },
    };
    const runner = new RelationalMigrationRunner({ driver });

    next.run = () => {
      return runner.run({ migrations: [] });
    };

    await RejectionUtility.expectRejection({
      task: runner.run({ migrations: [{ name: 'one', sql: 'select broken' }] }),
      message: 'broken statement',
    });
    expect(second).toBeDefined();
    await second;

    expect(
      releases.sort((left, right) => {
        return left.id - right.id;
      }),
    ).toStrictEqual([
      { id: 1, destroy: true },
      { id: 2, destroy: false },
    ]);
  });
});
