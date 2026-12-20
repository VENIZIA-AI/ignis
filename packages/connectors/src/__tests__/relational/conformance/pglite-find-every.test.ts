import type { IDatabaseTransaction } from '#src/relational/postgres/datasources/common/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { PGliteCRUDRepository } from '#src/relational/postgres/repositories/index';
import type { PGlite } from '@electric-sql/pglite';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { integer, pgTable, primaryKey, serial, text, timestamp } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import type { IFindEveryHarness } from './find-every-conformance.ts';
import { runFindEveryConformance } from './find-every-conformance.ts';

const ITEMS = 'pglite_find_every_items';

const COMPOSITE = 'pglite_find_every_composite';

const itemsTable = pgTable(ITEMS, {
  id: serial('id').primaryKey(),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
  secret: text('secret'),
  deletedAt: timestamp('deleted_at'),
});

const compositeTable = pgTable(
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
class ScopedItem extends BasePostgresEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${ITEMS}_OpenItem`,
  type: 'entity',
  settings: { query: { limit: { max: 20_000 } } },
})
class OpenItem extends BasePostgresEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({ name: `${ITEMS}_CappedItem`, type: 'entity', settings: { query: { limit: { max: 3 } } } })
class CappedItem extends BasePostgresEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${ITEMS}_HiddenKeyItem`,
  type: 'entity',
  settings: { properties: { hidden: ['id'] } },
})
class HiddenKeyItem extends BasePostgresEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({ name: COMPOSITE, type: 'entity' })
class CompositeItem extends BasePostgresEntity<typeof compositeTable> {
  static override schema = compositeTable;
}

@datasource({ driver: PGliteDriver })
class FindEveryDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: FindEveryDataSource.name,
      config: {},
      schema: { [ITEMS]: itemsTable, [COMPOSITE]: compositeTable },
    });

    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

const client = EmptyPGlite.create();

const dataSource = new FindEveryDataSource({ client });

beforeAll(async () => {
  await client.exec(`
    CREATE TABLE ${ITEMS} (id serial primary key, tenant text not null, name text not null, secret text, deleted_at timestamp);
    CREATE TABLE ${COMPOSITE} (id integer not null, tenant text not null, primary key (id, tenant));
  `);
});

afterAll(async () => {
  await client.close();
});

const harness: IFindEveryHarness<IDatabaseTransaction> = {
  scoped: new PGliteCRUDRepository(dataSource, { entityClass: ScopedItem }),
  open: new PGliteCRUDRepository(dataSource, { entityClass: OpenItem }),
  capped: new PGliteCRUDRepository(dataSource, { entityClass: CappedItem }),
  hiddenKey: new PGliteCRUDRepository(dataSource, { entityClass: HiddenKeyItem }),
  composite: new PGliteCRUDRepository(dataSource, { entityClass: CompositeItem }),
  setTenant: (tenant) => {
    currentTenant = tenant;
  },
  reset: async () => {
    await client.exec(`TRUNCATE TABLE ${ITEMS}, ${COMPOSITE};`);
  },
  beginTransaction: () => {
    return dataSource.beginTransaction();
  },
};

runFindEveryConformance({
  engine: 'postgres (PGlite)',
  build: () => {
    return harness;
  },
});
