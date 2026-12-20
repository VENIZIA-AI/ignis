/** The shared where grouping cases on a real Postgres engine (PGlite). */

import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import { datasource, model, RelationTypes, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories.ts';
import { defineWhereGroupingCases, type IWhereGroupingContext } from './where-grouping-cases.ts';

const GROUP_TABLE = 'where_grouping_group';

const ITEM_TABLE = 'where_grouping_item';

const CHILD_TABLE = 'where_grouping_child';

const groupTable = pgTable(GROUP_TABLE, { id: integer('id').primaryKey() });

const itemTable = pgTable(ITEM_TABLE, {
  id: integer('id').primaryKey(),
  groupId: integer('group_id').notNull(),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
  data: jsonb('data'),
  deletedAt: timestamp('deleted_at'),
});

// The related model has a table of its own: a table shared by several models resolves to one of them.
const childTable = pgTable(CHILD_TABLE, {
  id: integer('id').primaryKey(),
  groupId: integer('group_id').notNull(),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
  data: jsonb('data'),
  deletedAt: timestamp('deleted_at'),
});

const groupRelations: TRelationConfig[] = [
  {
    name: 'items',
    type: RelationTypes.MANY,
    schema: childTable,
    metadata: { relationName: 'group' },
  },
];

const childRelations: TRelationConfig[] = [
  {
    name: 'group',
    type: RelationTypes.ONE,
    schema: groupTable,
    metadata: { fields: [childTable.groupId], references: [groupTable.id] },
  },
];

const hidden = { filter: { where: { deletedAt: null } } };

const Base = BasePostgresEntity;

@model({ name: GROUP_TABLE, type: 'entity' })
class Group extends Base<typeof groupTable> {
  static override schema = groupTable;
  static override relations = () => {
    return groupRelations;
  };
}

@model({
  name: ITEM_TABLE,
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return { tenant: 'a' };
      },
    },
    query: hidden,
  },
})
class Item extends Base<typeof itemTable> {
  static override schema = itemTable;
}

@model({
  name: CHILD_TABLE,
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return { tenant: 'a' };
      },
    },
    query: hidden,
  },
})
export class Child extends Base<typeof childTable> {
  static override schema = childTable;
  static override relations = () => {
    return childRelations;
  };
}

@model({
  name: `${ITEM_TABLE}_ScopedItem`,
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return { tenant: 'a' };
      },
    },
  },
})
class ScopedItem extends Base<typeof itemTable> {
  static override schema = itemTable;
}

@model({ name: `${ITEM_TABLE}_DefaultedItem`, type: 'entity', settings: { query: hidden } })
class DefaultedItem extends Base<typeof itemTable> {
  static override schema = itemTable;
}

const schema = {
  [GROUP_TABLE]: groupTable,
  [ITEM_TABLE]: itemTable,
  [CHILD_TABLE]: childTable,
  groupRelations: RelationsFactory.create({ source: groupTable, relations: groupRelations })
    .relations,
  childRelations: RelationsFactory.create({ source: childTable, relations: childRelations })
    .relations,
};

@datasource({ driver: PGliteDriver })
class WhereGroupingDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({ name: WhereGroupingDataSource.name, config: {}, schema });
    this.client = opts.client;
  }

  override configure() {}

  override getConnectionString() {
    return 'pglite://memory';
  }
}

let client: PGlite;

let context: IWhereGroupingContext;

const run = async ({ statement }: { statement: string }) => {
  const result = await client.query<Record<string, unknown>>(statement);

  return result.rows;
};

beforeAll(async () => {
  client = EmptyPGlite.create();
  await run({ statement: `create table ${GROUP_TABLE} (id integer primary key)` });
  await run({
    statement: `create table ${ITEM_TABLE} (id integer primary key, group_id integer not null, tenant text not null, name text not null, data jsonb, deleted_at timestamp)`,
  });
  await run({
    statement: `create table ${CHILD_TABLE} (id integer primary key, group_id integer not null, tenant text not null, name text not null, data jsonb, deleted_at timestamp)`,
  });
  await run({ statement: `insert into ${GROUP_TABLE} values (1), (2)` });
  const dataSource = new WhereGroupingDataSource({ client });
  context = {
    items: new PGliteSoftDeletableRepository<typeof itemTable>(dataSource, { entityClass: Item }),
    defaulted: new PGliteDefaultRepository<typeof itemTable>(dataSource, {
      entityClass: DefaultedItem,
    }),
    groups: new PGliteDefaultRepository<typeof groupTable>(dataSource, { entityClass: Group }),
    scoped: new PGliteDefaultRepository<typeof itemTable>(dataSource, { entityClass: ScopedItem }),
    deletedAt: async ({ id }) => {
      const [row] = await run({
        statement: `select deleted_at from ${ITEM_TABLE} where id = ${id}`,
      });

      return String(row.deleted_at);
    },
    reset: async () => {
      await run({ statement: `delete from ${ITEM_TABLE}` });
      const deleted = "'2020-01-01'";
      await run({
        statement: `insert into ${ITEM_TABLE} values (1, 1, 'a', 'mine', '{"k":"v"}', null), (2, 1, 'b', 'theirs', '{"k":"v"}', null), (3, 1, 'a', 'gone', '{"k":"v"}', ${deleted}), (4, 1, 'a', 'other', '{"k":"v"}', null), (5, 2, 'a', 'mine', '{"k":"v"}', null)`,
      });
      await run({ statement: `delete from ${CHILD_TABLE}` });
      await run({
        statement: `insert into ${CHILD_TABLE} values (1, 1, 'a', 'mine', '{"k":"v"}', null), (2, 1, 'b', 'theirs', '{"k":"v"}', null), (3, 1, 'a', 'gone', '{"k":"v"}', ${deleted}), (4, 1, 'a', 'other', '{"k":"v"}', null), (5, 2, 'a', 'mine', '{"k":"v"}', null)`,
      });
    },
    stored: async () => {
      const rows = await run({
        statement: `select id, name, deleted_at from ${ITEM_TABLE} order by id`,
      });

      return rows.map((row) => {
        return [Number(row.id), String(row.name), row.deleted_at !== null];
      });
    },
  };
});

afterAll(async () => {
  await client.close();
});

defineWhereGroupingCases({
  context: () => {
    return context;
  },
});
