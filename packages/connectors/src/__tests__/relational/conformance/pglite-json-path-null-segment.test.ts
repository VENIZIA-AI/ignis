import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import type { PGlite } from '@electric-sql/pglite';
import type { TWhere } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { jsonb, pgTable, serial } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/**
 * Postgres reads an unquoted `NULL` element of an array literal as SQL NULL, so a JSON path built as
 * `'{NULL}'` never reaches a key named `NULL`. Every element must be quoted (`'{"NULL"}'`) so each
 * segment is read as text - in where, order and update alike.
 */
const TABLE = 'json_path_null_segment';

const table = pgTable(TABLE, {
  id: serial('id').primaryKey(),
  metadata: jsonb('metadata'),
});

const dialect = new PostgresQueryDialect();

let client: PGlite;

const selectIds = async (opts: { where?: TWhere; order?: string[] }): Promise<number[]> => {
  const db = drizzle(client);
  const base = db.select({ id: table.id }).from(table).$dynamic();
  const filtered = opts.where
    ? base.where(dialect.toWhere({ tableName: TABLE, schema: table, where: opts.where }))
    : base;
  const rows = await filtered.orderBy(
    ...dialect.toOrderBy({ tableName: TABLE, schema: table, order: opts.order ?? ['id ASC'] }),
  );

  return rows.map((row) => {
    return row.id;
  });
};

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE ${TABLE} (id serial primary key, metadata jsonb);
    INSERT INTO ${TABLE} (metadata) VALUES
      ('{"NULL": "b", "k": 1}'),
      ('{"NULL": "c", "k": 3}'),
      ('{"k": 2}');
  `);
});

afterAll(async () => {
  await client.close();
});

describe('a JSON-path segment named NULL is read as a key, not as SQL NULL', () => {
  test('where equality finds the row whose NULL key has that value', async () => {
    const result = await selectIds({ where: { 'metadata.NULL': 'b' } });
    expect(result).toEqual([1]);
  });

  test('where null matches only the row that has no NULL key', async () => {
    const result = await selectIds({ where: { 'metadata.NULL': null } });
    expect(result).toEqual([3]);
  });

  test('lower-case null is a key too', async () => {
    await client.exec(`INSERT INTO ${TABLE} (metadata) VALUES ('{"null": "x"}')`);
    const result = await selectIds({ where: { 'metadata.null': 'x' } });
    expect(result).toEqual([4]);
    await client.exec(`DELETE FROM ${TABLE} WHERE id = 4`);
  });

  test('order by the NULL key sorts by its value', async () => {
    const result = await selectIds({ order: ['metadata.NULL DESC', 'id ASC'] });
    expect(result).toEqual([3, 2, 1]);
  });

  test('an array index segment still works when quoted', async () => {
    await client.exec(`INSERT INTO ${TABLE} (metadata) VALUES ('{"items": ["p", "q"]}')`);
    const result = await selectIds({ where: { 'metadata.items[1]': 'q' } });
    expect(result).toEqual([5]);
    await client.exec(`DELETE FROM ${TABLE} WHERE id = 5`);
  });

  test('an update through a NULL segment writes that key', async () => {
    const transformed = dialect.transformUpdate({
      tableName: TABLE,
      schema: table,
      data: { 'metadata.NULL': 'z' },
    });
    const db = drizzle(client);
    await db
      .update(table)
      .set({ metadata: transformed.jsonExpressions.metadata })
      .where(sql`${table.id} = 1`);

    const result = await selectIds({ where: { 'metadata.NULL': 'z' } });
    expect(result).toEqual([1]);
  });
});
