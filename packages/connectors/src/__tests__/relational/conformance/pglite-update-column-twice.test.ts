import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { ModelFactory } from '#src/relational/postgres/models/index';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { ModelFactory as SqliteModelFactory } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { PGlite } from '@electric-sql/pglite';
import { createClient } from '@libsql/client';
import type { Client } from '@libsql/client';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { integer, jsonb, pgTable } from 'drizzle-orm/pg-core';
import { integer as liteInteger, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository } from './pglite-repositories.ts';

/** An update that writes a JSON column and a path into it is refused before that row's write. */
const TABLE = 'column_twice_item';

const pgItems = pgTable(TABLE, {
  id: integer('id').primaryKey(),
  version: integer('version'),
  meta: jsonb('meta').$type<Record<string, number>>(),
});

const liteItems = sqliteTable(TABLE, {
  id: liteInteger('id').primaryKey(),
  version: liteInteger('version'),
  meta: text('meta', { mode: 'json' }).$type<Record<string, number>>(),
});

@model({ type: 'entity' })
class PgItem extends ModelFactory.defineEntity({ table: pgItems }) {}

@model({ type: 'entity' })
class LiteItem extends SqliteModelFactory.defineEntity({ table: liteItems }) {}

@datasource({ driver: PGliteDriver })
class PgSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({ name: PgSource.name, config: {}, schema: { [TABLE]: pgItems } });
    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

@datasource({ driver: LibSQLDriver })
class LiteSource extends BaseSqliteDataSource<{ url: string }, TAnyDataSourceSchema, {}, Client> {
  constructor(opts: { client: Client }) {
    super({ name: LiteSource.name, config: { url: ':memory:' }, schema: { [TABLE]: liteItems } });
    this.client = opts.client;
  }

  override configure(): void {}
}

const pg = EmptyPGlite.create();

const lite = createClient({ url: ':memory:' });

const rows = `DELETE FROM ${TABLE}; INSERT INTO ${TABLE} VALUES (1, 1, '{"keep":1}'), (2, 1, '{"keep":1}');`;

beforeAll(async () => {
  await pg.waitReady;
  await pg.exec(`CREATE TABLE ${TABLE} (id integer primary key, version integer, meta jsonb)`);
  await lite.execute(`CREATE TABLE ${TABLE} (id integer primary key, version integer, meta text)`);
});

beforeEach(async () => {
  await pg.exec(rows);
  await lite.executeMultiple(rows);
});

afterAll(async () => {
  await pg.close();
  lite.close();
});

const twice = { meta: { a: 1 }, 'meta.b': 2 };

const pathFirst = { 'meta.b': 2, meta: { a: 1 } };

const untouched = { version: 1, meta: { keep: 1 } };

const buildPostgres = () => {
  return new PGliteDefaultRepository<typeof pgItems>(new PgSource({ client: pg }), {
    entityClass: PgItem,
  });
};

const buildSqlite = () => {
  return new DefaultSqliteRepository<typeof liteItems>(new LiteSource({ client: lite }), {
    entityClass: LiteItem,
  });
};

const batch = [
  { id: 1, data: { version: 2 } },
  { id: 2, data: twice },
];

describe('an update that writes a column twice is refused', () => {
  test('postgres: updateById and updateBy, in either order', async () => {
    const repository = buildPostgres();

    for (const data of [twice, pathFirst]) {
      const byId = await captureRejection(() => {
        return repository.updateById({ id: 1, data });
      });
      const byWhere = await captureRejection(() => {
        return repository.updateBy({ where: { id: 1 }, data });
      });

      expect(byId).toMatchObject({ statusCode: 400 });
      expect(byWhere).toMatchObject({ statusCode: 400 });
    }

    const result = await repository.findById({ id: 1 });
    expect<unknown>(result).toMatchObject(untouched);
  });

  test('sqlite: updateById and updateBy, in either order', async () => {
    const repository = buildSqlite();

    for (const data of [twice, pathFirst]) {
      const byId = await captureRejection(() => {
        return repository.updateById({ id: 1, data });
      });
      const byWhere = await captureRejection(() => {
        return repository.updateBy({ where: { id: 1 }, data });
      });

      expect(byId).toMatchObject({ statusCode: 400 });
      expect(byWhere).toMatchObject({ statusCode: 400 });
    }

    const result2 = await repository.findById({ id: 1 });
    expect<unknown>(result2).toMatchObject(untouched);
  });

  test('updateEach in its own transaction rolls the first row back, on both engines', async () => {
    const postgres = await captureRejection(() => {
      return buildPostgres().updateEach({ rows: batch });
    });
    const sqlite = await captureRejection(() => {
      return buildSqlite().updateEach({ rows: batch });
    });

    expect(postgres).toMatchObject({ statusCode: 400 });
    expect(sqlite).toMatchObject({ statusCode: 400 });
    const result3 = await buildPostgres().findById({ id: 1 });
    expect<unknown>(result3).toMatchObject(untouched);
    const result4 = await buildSqlite().findById({ id: 1 });
    expect<unknown>(result4).toMatchObject(untouched);
  });

  test("updateEach in the caller's transaction leaves the rollback to the caller", async () => {
    const repository = buildPostgres();
    const transaction = await repository.beginTransaction();

    try {
      const error = await captureRejection(() => {
        return repository.updateEach({ rows: batch, options: { transaction } });
      });

      expect(error).toMatchObject({ statusCode: 400 });
      expect(transaction.isActive).toBe(true);
      const result5 = await repository.findById({ id: 1, options: { transaction } });
      expect<unknown>(result5).toMatchObject({ version: 2 });
      const result6 = await repository.findById({ id: 2, options: { transaction } });
      expect<unknown>(result6).toMatchObject(untouched);
    } finally {
      await transaction.rollback();
    }

    const result7 = await repository.findById({ id: 1 });
    expect<unknown>(result7).toMatchObject(untouched);
  });
});
