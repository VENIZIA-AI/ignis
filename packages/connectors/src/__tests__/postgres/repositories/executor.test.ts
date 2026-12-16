import { describe, expect, test } from 'bun:test';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { PostgresQueryExecutor } from '@/relational/postgres/query/executor';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { drizzle } from 'drizzle-orm/pglite';
import type { TRelationalConnector } from '@/relational/postgres/drivers';
import { EmptyPGlite } from '../../relational/fixtures/empty-pglite';

const usersTable = pgTable('users', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 255 }).notNull(),
});

/** Chainable stub recording the builder path the executor walked. */
const createFakeConnector = () => {
  const trail: string[] = [];
  const captured: { countWhere?: unknown } = {};
  const chain: Record<string, unknown> = {};
  const methods = [
    'from',
    '$dynamic',
    'where',
    'orderBy',
    'limit',
    'offset',
    'for',
    'values',
    'set',
    'returning',
  ];

  for (const method of methods) {
    chain[method] = (...args: unknown[]) => {
      trail.push(`${method}(${args.length})`);

      return chain;
    };
  }

  // Read paths (select) expect an array; write paths without `.returning()` expect a driver
  // result shape (`pg.QueryResult`-like). A non-zero `rowCount` makes the `shouldReturn: false`
  // count assertions discriminating - a hardcoded `count: 0` return would fail against this.
  (chain as { then?: unknown }).then = (resolve: (value: unknown) => void) => {
    return resolve({ rows: [], rowCount: 3 });
  };

  return {
    trail,
    captured,
    connector: {
      select: (...args: unknown[]) => {
        trail.push(`select(${args.length})`);

        return chain;
      },
      insert: () => {
        trail.push('insert');

        return chain;
      },
      update: () => {
        trail.push('update');

        return chain;
      },
      delete: () => {
        trail.push('delete');

        return chain;
      },
      $count: async (_table: unknown, where?: unknown) => {
        trail.push('$count');
        captured.countWhere = where;

        return 7;
      },
    },
  };
};

/** Fake connector whose `query` only lists the registered entities: the executors check that list and read nothing else of it. */
const createFakeQueryConnector = (opts: { entries: Record<string, unknown> }) => {
  return {
    connector: { query: { ...opts.entries } },
  };
};

describe('PostgresQueryExecutor', () => {
  test('select applies where, orderBy, limit and offset in order', async () => {
    const { connector, trail } = createFakeConnector();
    const executor = new PostgresQueryExecutor();

    await executor.select({
      connector: connector as never,
      table: usersTable,
      where: sql`1 = 1`,
      orderBy: [sql`id desc`],
      limit: 10,
      offset: 20,
    });

    expect(trail).toEqual([
      'select(0)',
      'from(1)',
      '$dynamic(0)',
      'where(1)',
      'orderBy(1)',
      'limit(1)',
      'offset(1)',
    ]);
  });

  test('select with a column projection passes the projection to select()', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    await postgresQueryExecutor.select({
      connector: connector as never,
      table: usersTable,
      columns: { id: usersTable.id },
    });

    expect(trail[0]).toBe('select(1)');
  });

  test('select accepts an SQL expression and an aliased one beside a column', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    await postgresQueryExecutor.select({
      connector: connector as never,
      table: usersTable,
      columns: {
        id: usersTable.id,
        upper: sql`upper(${usersTable.email})`,
        lower: sql`lower(${usersTable.email})`.as('lower'),
      },
    });

    expect(trail[0]).toBe('select(1)');
  });

  test('update refuses a returning entry that is not a column or an SQL expression', async () => {
    const { connector } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();

    await RejectionUtility.expectRejection({
      task: postgresQueryExecutor.update({
        connector: connector as never,
        table: usersTable,
        data: { email: 'new@b.c' },
        where: sql`id = 1`,
        returning: { id: usersTable.id, nested: { id: usersTable.id } },
        shouldReturn: true,
      }),
      message:
        /\[toSelectedFields\] Invalid column selection \| 'nested' must be a Postgres column/,
    });
  });

  test('select refuses a projection entry that is not a column or an SQL expression', async () => {
    const { connector } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();

    await RejectionUtility.expectRejection({
      task: postgresQueryExecutor.select({
        connector: connector as never,
        table: usersTable,
        columns: { id: usersTable.id, bad: 'email' },
      }),
      message: /\[toSelectedFields\] Invalid column selection \| 'bad' must be a Postgres column/,
    });
  });

  // The `where` is what makes this discriminating: without it an executor that dropped the filter
  // and counted the whole table would still satisfy the assertion.
  test('count delegates to $count, passing its where through', async () => {
    const { connector, captured } = createFakeConnector();
    const where = sql`id = 1`;

    const postgresQueryExecutor = new PostgresQueryExecutor();
    const total = await postgresQueryExecutor.count({
      connector: connector as never,
      table: usersTable,
      where,
    });

    expect(total).toBe(7);
    expect(captured.countWhere).toBe(where);
  });

  test('insert with shouldReturn false never calls returning() and reports the driver count', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    const result = await postgresQueryExecutor.insert({
      connector: connector as never,
      table: usersTable,
      values: { email: 'a@b.c' },
      shouldReturn: false,
    });

    expect(trail).toEqual(['insert', 'values(1)']);
    expect(result).toEqual({ count: 3, rows: [] });
  });

  test('update applies set, where and returning in order', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    await postgresQueryExecutor.update({
      connector: connector as never,
      table: usersTable,
      data: { email: 'new@b.c' },
      where: sql`id = 1`,
      shouldReturn: true,
    });

    expect(trail).toEqual(['update', 'set(1)', 'where(1)', 'returning(0)']);
  });

  test('update with shouldReturn false never calls returning() and reports the driver count', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    const result = await postgresQueryExecutor.update({
      connector: connector as never,
      table: usersTable,
      data: { email: 'new@b.c' },
      where: sql`id = 1`,
      shouldReturn: false,
    });

    expect(trail).toEqual(['update', 'set(1)', 'where(1)']);
    expect(result).toEqual({ count: 3, rows: [] });
  });

  test('remove applies where then returning in order', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    await postgresQueryExecutor.remove({
      connector: connector as never,
      table: usersTable,
      where: sql`id = 1`,
      shouldReturn: true,
    });

    expect(trail).toEqual(['delete', 'where(1)', 'returning(0)']);
  });

  test('remove with shouldReturn false never calls returning() and reports the driver count', async () => {
    const { connector, trail } = createFakeConnector();
    const postgresQueryExecutor = new PostgresQueryExecutor();
    const result = await postgresQueryExecutor.remove({
      connector: connector as never,
      table: usersTable,
      where: sql`id = 1`,
      shouldReturn: false,
    });

    expect(trail).toEqual(['delete', 'where(1)']);
    expect(result).toEqual({ count: 3, rows: [] });
  });

  /** A real connector over two users: the read runs the statement the executor builds. */
  const withUsers = async <Result>(
    task: (connector: TRelationalConnector) => Promise<Result>,
  ): Promise<Result> => {
    const client = EmptyPGlite.create();
    await client.exec(
      "create table users (id serial primary key, email varchar(255) not null); insert into users values (1, 'a'), (2, 'b')",
    );

    try {
      const result2 = await task(drizzle({ client, schema: { users: usersTable } }));

      return result2;
    } finally {
      await client.close();
    }
  };

  test('findMany runs the query as one Core select of the registered table', async () => {
    const query = { orderBy: [sql`id desc`], limit: 5 };
    const rows = await withUsers((connector) => {
      return new PostgresQueryExecutor().findMany({ connector, entityName: 'users', query });
    });

    expect(rows).toEqual([
      { id: 2, email: 'b' },
      { id: 1, email: 'a' },
    ]);
  });

  test('findFirst reads one row whatever limit the query holds, or null', async () => {
    const results = await withUsers(async (connector) => {
      const executor = new PostgresQueryExecutor();
      const query = { orderBy: [sql`id asc`], limit: 5 };
      const first = await executor.findFirst({ connector, entityName: 'users', query });
      const none = await executor.findFirst({
        connector,
        entityName: 'users',
        query: { where: sql`false` },
      });

      return [first, none];
    });

    expect(results).toEqual([{ id: 1, email: 'a' }, null]);
  });

  test('findMany throws a schema key mismatch error naming the entity and available keys', async () => {
    const { connector } = createFakeQueryConnector({ entries: { articles: {} } });

    await RejectionUtility.expectRejection({
      task: new PostgresQueryExecutor().findMany({
        connector: connector as never,
        entityName: 'users',
        query: {},
      }),
      message:
        "[PostgresQueryExecutor] Schema key mismatch | Entity name 'users' not found in connector.query | Available keys: [articles] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key",
    });
  });

  test('a caller-supplied scope names the thrown error instead of the executor class', async () => {
    const { connector } = createFakeQueryConnector({ entries: { articles: {} } });

    await RejectionUtility.expectRejection({
      task: new PostgresQueryExecutor().findFirst({
        connector: connector as never,
        entityName: 'users',
        query: {},
        scope: 'ProductRepository',
      }),
      message: /^\[ProductRepository\] Schema key mismatch/,
    });
  });
});
