import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteIdEnricher } from '#src/relational/sqlite/models/index';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import { describe, expect, test } from 'bun:test';
import type { SQL } from 'drizzle-orm';
import { jsonb, PgDialect, pgTable, serial } from 'drizzle-orm/pg-core';
import { SQLiteSyncDialect, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** The SQL an order on a JSON path builds, pinned as text and parameters: a plain read must not change. */
const pgTableUnderTest = pgTable('json_order_doc', {
  id: serial('id').primaryKey(),
  meta: jsonb('meta'),
});

const sqliteTableUnderTest = sqliteTable('json_order_doc', {
  ...SqliteIdEnricher.generateColumnDefs(),
  meta: text('meta', { mode: 'json' }),
});

const pg = new PgDialect();

const sqlite = new SQLiteSyncDialect();

const ORDERS = [['meta.score DESC'], ['meta.name'], ['meta.a.b ASC', 'meta.counts.0 DESC']];

// Captured from the code before the order was split into a value and a direction.
const EXPECTED: Record<string, Array<{ sql: string; params: unknown[] }>> = {
  'pg|meta.score DESC': [
    {
      sql: '"json_order_doc"."meta" #> \'{"score"}\' DESC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
  'sqlite|meta.score DESC': [
    {
      sql: 'json_extract("json_order_doc"."meta", \'$."score"\') DESC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
  'pg|meta.name': [
    {
      sql: '"json_order_doc"."meta" #> \'{"name"}\' ASC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
  'sqlite|meta.name': [
    {
      sql: 'json_extract("json_order_doc"."meta", \'$."name"\') ASC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
  'pg|meta.a.b ASC,meta.counts.0 DESC': [
    {
      sql: '"json_order_doc"."meta" #> \'{"a","b"}\' ASC',
      params: [],
    },
    {
      sql: '"json_order_doc"."meta" #> \'{"counts","0"}\' DESC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
  'sqlite|meta.a.b ASC,meta.counts.0 DESC': [
    {
      sql: 'json_extract("json_order_doc"."meta", \'$."a"."b"\') ASC',
      params: [],
    },
    {
      sql: 'coalesce(json_extract("json_order_doc"."meta", \'$."counts"[0]\'), json_extract("json_order_doc"."meta", \'$."counts"."0"\')) DESC',
      params: [],
    },
    {
      sql: '"json_order_doc"."id" asc',
      params: [],
    },
  ],
};

const compiled = ({ engine, order }: { engine: 'pg' | 'sqlite'; order: string[] }) => {
  const nodes: SQL[] =
    engine === 'pg'
      ? new PostgresQueryDialect().toOrderBy({
          tableName: 'json_order_doc',
          schema: pgTableUnderTest,
          order,
        })
      : new SqliteQueryDialect().toOrderBy({
          tableName: 'json_order_doc',
          schema: sqliteTableUnderTest,
          order,
        });

  return nodes.map((node) => {
    const { sql, params } = (engine === 'pg' ? pg : sqlite).sqlToQuery(node);

    return { sql, params };
  });
};

describe('the order a JSON path builds', () => {
  for (const engine of ['pg', 'sqlite'] as const) {
    for (const order of ORDERS) {
      test(`${engine}: ${order.join(', ')}`, () => {
        expect(compiled({ engine, order })).toEqual(EXPECTED[`${engine}|${order.join(',')}`]);
      });
    }
  }
});
