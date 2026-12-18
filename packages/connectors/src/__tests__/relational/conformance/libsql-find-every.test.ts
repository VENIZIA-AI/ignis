import type { ISqliteTransaction } from '#src/relational/sqlite/datasources/common/index';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { IFindEveryHarness } from './find-every-conformance.ts';
import { runFindEveryConformance } from './find-every-conformance.ts';

const ITEMS = 'libsql_find_every_items';

const COMPOSITE = 'libsql_find_every_composite';

const itemsTable = sqliteTable(ITEMS, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
  secret: text('secret'),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
});

const compositeTable = sqliteTable(
  COMPOSITE,
  { id: integer('id').notNull(), tenant: text('tenant').notNull() },
  (table) => {
    return [primaryKey({ columns: [table.id, table.tenant] })];
  },
);

let currentTenant = 'a';

@model({
  name: ITEMS,
  type: 'entity',
  settings: {
    properties: { hidden: ['secret'] },
    access: {
      resolve: () => {
        return { tenant: currentTenant };
      },
    },
    query: { filter: { where: { deletedAt: null } } },
  },
})
class ScopedItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${ITEMS}_OpenItem`,
  type: 'entity',
  settings: { query: { limit: { max: 20_000 } } },
})
class OpenItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({ name: `${ITEMS}_CappedItem`, type: 'entity', settings: { query: { limit: { max: 3 } } } })
class CappedItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${ITEMS}_HiddenKeyItem`,
  type: 'entity',
  settings: { properties: { hidden: ['id'] } },
})
class HiddenKeyItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({ name: COMPOSITE, type: 'entity' })
class CompositeItem extends BaseSqliteEntity<typeof compositeTable> {
  static override schema = compositeTable;
}

@datasource({ driver: LibSQLDriver })
class FindEveryDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: FindEveryDataSource.name,
      config: { url: ':memory:' },
      schema: { [ITEMS]: itemsTable, [COMPOSITE]: compositeTable },
    });

    this.client = opts.client;
  }

  override configure(): void {}
}

const client: Client = createClient({ url: ':memory:' });

const dataSource = new FindEveryDataSource({ client });

beforeAll(async () => {
  await client.batch([
    `CREATE TABLE ${ITEMS} (id integer primary key autoincrement, tenant text not null, name text not null, secret text, deleted_at integer)`,
    `CREATE TABLE ${COMPOSITE} (id integer not null, tenant text not null, primary key (id, tenant))`,
  ]);
});

afterAll(() => {
  client.close();
});

const harness: IFindEveryHarness<ISqliteTransaction> = {
  scoped: new DefaultSqliteRepository(dataSource, { entityClass: ScopedItem }),
  open: new DefaultSqliteRepository(dataSource, { entityClass: OpenItem }),
  capped: new DefaultSqliteRepository(dataSource, { entityClass: CappedItem }),
  hiddenKey: new DefaultSqliteRepository(dataSource, { entityClass: HiddenKeyItem }),
  composite: new DefaultSqliteRepository(dataSource, { entityClass: CompositeItem }),
  setTenant: (tenant) => {
    currentTenant = tenant;
  },
  reset: async () => {
    await client.batch([`DELETE FROM ${ITEMS}`, `DELETE FROM ${COMPOSITE}`]);
  },
  beginTransaction: () => {
    return dataSource.beginTransaction();
  },
};

runFindEveryConformance({
  engine: 'sqlite (libsql :memory:)',
  build: () => {
    return harness;
  },
});
