import type { TSqliteConnector } from '@/relational/sqlite/drivers';
import { SqliteQueryExecutor } from '@/relational/sqlite/query/executor';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { RejectionUtility } from '@venizia/dev-configs/testing';

const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull(),
  age: integer('age'),
});

type TUser = typeof users.$inferSelect;

describe('SqliteQueryExecutor - against a real in-memory libsql database', () => {
  let client: Client;
  let connector: TSqliteConnector<{ users: typeof users }>;
  const executor = new SqliteQueryExecutor();

  beforeAll(async () => {
    client = createClient({ url: ':memory:' });
    connector = drizzle({ client, schema: { users } });

    await client.execute(`
      CREATE TABLE users (
        id integer primary key autoincrement,
        email text not null,
        age integer
      )
    `);
  });

  afterAll(() => {
    client.close();
  });

  beforeEach(async () => {
    await client.executeMultiple(`
      DELETE FROM users;
      INSERT INTO users (id, email, age) VALUES (1, 'a@b.c', 30), (2, 'd@e.f', 40), (3, 'g@h.i', 50);
    `);
  });

  test('select applies where, orderBy, limit and offset', async () => {
    const rows = await executor.select<TUser>({
      connector,
      table: users,
      where: sql`${users.age} >= 30`,
      orderBy: [asc(users.id)],
      limit: 2,
      offset: 1,
    });

    expect(
      rows.map((row) => {
        return row.id;
      }),
    ).toEqual([2, 3]);
  });

  test('select with a column projection returns only those columns', async () => {
    const rows = await executor.select<{ id: number }>({
      connector,
      table: users,
      columns: { id: users.id },
      orderBy: [asc(users.id)],
    });

    expect(rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  test('select accepts an SQL expression and an aliased one beside a column', async () => {
    const rows = await executor.select<{ id: number; doubled: number; tripled: number }>({
      connector,
      table: users,
      columns: {
        id: users.id,
        doubled: sql<number>`${users.age} * 2`,
        tripled: sql<number>`${users.age} * 3`.as('tripled'),
      },
      orderBy: [asc(users.id)],
    });

    expect(rows[0]).toEqual({ id: 1, doubled: 60, tripled: 90 });
  });

  test('select refuses a projection entry that is not a column or an SQL expression', async () => {
    await RejectionUtility.expectRejection({
      task: executor.select({ connector, table: users, columns: { id: users.id, bad: 'email' } }),
      message: /\[toSelectedFields\] Invalid column selection \| 'bad' must be a SQLite column/,
    });
  });

  // The `where` is what makes this discriminating: without it an executor that dropped the filter
  // and counted the whole table would still satisfy the assertion.
  test('count honours its where', async () => {
    const total = await executor.count({ connector, table: users, where: eq(users.id, 2) });

    expect(total).toBe(1);
  });

  test('insert returns the created row', async () => {
    const result = await executor.insert<TUser>({
      connector,
      table: users,
      values: { email: 'new@b.c', age: 21 },
      shouldReturn: true,
    });

    expect(result.count).toBe(1);
    expect(result.rows[0]).toMatchObject({ email: 'new@b.c', age: 21 });
  });

  test('insert with shouldReturn false reports the libsql affected-row count', async () => {
    const result = await executor.insert<TUser>({
      connector,
      table: users,
      values: [
        { email: 'x@b.c', age: 1 },
        { email: 'y@b.c', age: 2 },
      ],
      shouldReturn: false,
    });

    expect(result).toEqual({ count: 2, rows: [] });
  });

  test('update returns the changed rows', async () => {
    const result = await executor.update<{ id: number; age: number }>({
      connector,
      table: users,
      data: { age: 99 },
      where: eq(users.id, 1),
      returning: { id: users.id, age: users.age },
      shouldReturn: true,
    });

    expect(result).toEqual({ count: 1, rows: [{ id: 1, age: 99 }] });
  });

  test('update refuses a returning entry that is not a column or an SQL expression', async () => {
    await RejectionUtility.expectRejection({
      task: executor.update({
        connector,
        table: users,
        data: { age: 99 },
        where: eq(users.id, 1),
        returning: { id: users.id, nested: { id: users.id } },
        shouldReturn: true,
      }),
      message: /\[toSelectedFields\] Invalid column selection \| 'nested' must be a SQLite column/,
    });
  });

  test('update with shouldReturn false reports a truthful count for a multi-row match', async () => {
    const result = await executor.update<TUser>({
      connector,
      table: users,
      data: { age: 1 },
      where: sql`${users.age} >= 40`,
      shouldReturn: false,
    });

    expect(result).toEqual({ count: 2, rows: [] });
  });

  test('remove returns the deleted rows', async () => {
    const result = await executor.remove<TUser>({
      connector,
      table: users,
      where: eq(users.id, 3),
      shouldReturn: true,
    });

    const remaining = await executor.count({ connector, table: users });

    expect(result.count).toBe(1);
    expect(result.rows[0]).toMatchObject({ id: 3 });
    expect(remaining).toBe(2);
  });

  test('remove with shouldReturn false reports the libsql affected-row count', async () => {
    const result = await executor.remove<TUser>({
      connector,
      table: users,
      where: sql`${users.age} >= 40`,
      shouldReturn: false,
    });

    expect(result).toEqual({ count: 2, rows: [] });
  });

  test('findMany reaches the relational query interface', async () => {
    const rows = await executor.findMany<TUser>({
      connector,
      entityName: 'users',
      query: { where: eq(users.id, 2) },
    });

    expect(rows).toEqual([{ id: 2, email: 'd@e.f', age: 40 }]);
  });

  test('findFirst strips limit, which Drizzle structurally forbids', async () => {
    const result = await executor.findFirst<TUser>({
      connector,
      entityName: 'users',
      query: { where: eq(users.id, 2), limit: 5 },
    });

    expect(result).toEqual({ id: 2, email: 'd@e.f', age: 40 });
  });

  test('findFirst returns null when nothing matches', async () => {
    const result = await executor.findFirst<TUser>({
      connector,
      entityName: 'users',
      query: { where: eq(users.id, 404) },
    });

    expect(result).toBeNull();
  });

  test('findMany throws a schema key mismatch error naming the entity and available keys', async () => {
    await RejectionUtility.expectRejection({
      task: executor.findMany({ connector, entityName: 'articles', query: {} }),
      message:
        "[SqliteQueryExecutor] Schema key mismatch | Entity name 'articles' not found in connector.query | Available keys: [users] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key",
    });
  });

  test('a caller-supplied scope names the thrown error instead of the executor class', async () => {
    await RejectionUtility.expectRejection({
      task: executor.findFirst({
        connector,
        entityName: 'articles',
        query: {},
        scope: 'ProductRepository',
      }),
      message: /^\[ProductRepository\] Schema key mismatch/,
    });
  });

  test('select with a lock throws NotSupported - SQLite has no row locking', async () => {
    await RejectionUtility.expectRejection({
      task: executor.select({
        connector,
        table: users,
        lock: { strength: 'update' },
      }),
      message: /Row-level locking \(SELECT \.\.\. FOR UPDATE\) is not supported/,
    });
  });
});

describe('SqliteQueryExecutor - missing query interface', () => {
  test('findMany names the missing schema registration', async () => {
    const connectorWithoutQuery = drizzle({
      client: createClient({ url: ':memory:' }),
      schema: { users },
    });
    // Stripped of the `query` interface a schema registration gives it.
    Object.defineProperty(connectorWithoutQuery, 'query', { value: undefined });

    await RejectionUtility.expectRejection({
      task: new SqliteQueryExecutor().findMany({
        connector: connectorWithoutQuery,
        entityName: 'users',
        query: {},
      }),
      message: /Connector query interface not available/,
    });
  });
});
