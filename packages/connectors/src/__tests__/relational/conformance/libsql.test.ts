import type { ISqliteTransaction } from '#src/relational/sqlite/datasources/common/index';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { IConformanceHarness } from './repository-conformance.ts';
import { runRepositoryConformance } from './repository-conformance.ts';

/**
 * The model registry is a process-wide singleton keyed by table name, so a name shared with the
 * sibling engine suite would silently swap one engine's schema for the other's.
 */
const TABLE_NAME = 'libsql_conformance';

/**
 * `tags` is a JSON-mode `text` where Postgres declares `text[]`: SQLite has no array storage class.
 */
const conformanceTable = sqliteTable(TABLE_NAME, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  tenant: text('tenant').notNull(),
  score: integer('score'),
  secret: text('secret'),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  metadata: text('metadata', { mode: 'json' }),
});

@model({ name: TABLE_NAME, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class ConformanceEntity extends BaseSqliteEntity {
  static override schema = conformanceTable;
}

@model({
  name: `${TABLE_NAME}_ScopedConformanceEntity`,
  type: 'entity',
  settings: {
    properties: { hidden: ['secret'] },
    query: { filter: { where: { tenant: 'acme' } } },
  },
})
class ScopedConformanceEntity extends BaseSqliteEntity {
  static override schema = conformanceTable;
}

@datasource({ driver: LibSQLDriver })
class ConformanceSqliteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: ConformanceSqliteDataSource.name,
      config: { url: ':memory:' },
      schema: { [TABLE_NAME]: conformanceTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}
}

/** ONE `:memory:` libsql database for the whole suite; every test re-seeds the single table. */
let client: Client;

let harness: IConformanceHarness<ISqliteTransaction>;

beforeAll(async () => {
  client = createClient({ url: ':memory:' });

  await client.execute(`
    CREATE TABLE ${TABLE_NAME} (
      id integer primary key autoincrement,
      name text not null,
      tenant text not null,
      score integer,
      secret text,
      tags text,
      metadata text
    )
  `);

  const dataSource = new ConformanceSqliteDataSource({ client });

  harness = {
    repository: new DefaultSqliteRepository(dataSource, {
      entityClass: ConformanceEntity,
    }),
    scopedRepository: new DefaultSqliteRepository(dataSource, {
      entityClass: ScopedConformanceEntity,
    }),
    beginTransaction: () => {
      return dataSource.beginTransaction();
    },
  };
});

afterAll(() => {
  client.close();
});

runRepositoryConformance({
  engine: 'sqlite (libsql :memory:)',
  capabilities: {
    rowLocking: false,
    regexp: false,
    arrayOperators: false,
    caseInsensitiveLike: true,
    nullsSortHigh: false,
    jsonPathAppendsPastArrayEnd: false,
    jsonPathRaisesOnScalarRoot: false,
  },
  build: () => {
    return harness;
  },
});
