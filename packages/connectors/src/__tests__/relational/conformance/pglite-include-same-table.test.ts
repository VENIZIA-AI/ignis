import { datasource, model, RelationTypes } from '@venizia/ignis-kernel';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { DefaultCRUDRepository } from '#src/relational/postgres/repositories/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import type { PGlite } from '@electric-sql/pglite';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { integer, pgTable, serial, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

// A model's settings were looked up by SQL table name, but `@model` registers the class name
// unless TABLE_NAME says otherwise - so a differently named table lost them inside `include`.
const OWNER_TABLE = 'same_table_owner';

const CHILD_TABLE = 'same_table_child';

const NAMED_TABLE = 'same_table_named';

const SOLO_TABLE = 'same_table_solo';

const rowColumns = () => {
  return {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id').notNull(),
    tenant: text('tenant').notNull(),
    secret: text('secret').notNull(),
  };
};

const namedTable = pgTable(NAMED_TABLE, rowColumns());

const soloTable = pgTable(SOLO_TABLE, rowColumns());

const ownerTable = pgTable(OWNER_TABLE, {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
});

const childTable = pgTable(CHILD_TABLE, {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
  tenant: text('tenant').notNull(),
  secret: text('secret').notNull(),
});

const ownerRelationsConfig: TRelationConfig[] = [
  {
    name: 'named',
    type: RelationTypes.MANY,
    schema: namedTable,
    metadata: { relationName: 'owner' },
  },
  {
    name: 'solos',
    type: RelationTypes.MANY,
    schema: soloTable,
    metadata: { relationName: 'owner' },
  },
  {
    name: 'children',
    type: RelationTypes.MANY,
    schema: childTable,
    metadata: { relationName: 'owner' },
  },
];

const childRelationsConfig: TRelationConfig[] = [
  {
    name: 'owner',
    type: RelationTypes.ONE,
    schema: ownerTable,
    metadata: { fields: [childTable.ownerId], references: [ownerTable.id] },
  },
];

@model({ name: OWNER_TABLE, type: 'entity' })
class SameTableOwner extends BasePostgresEntity<typeof ownerTable> {
  static override schema = ownerTable;
  static override relations = (): TRelationConfig[] => {
    return ownerRelationsConfig;
  };
}

@model({
  type: 'entity',
  settings: {
    properties: { hidden: ['secret'] },
    access: {
      resolve: () => {
        return { tenant: 'tenant-a' };
      },
    },
  },
})
class SameTableChildA extends BasePostgresEntity<typeof childTable> {
  static override schema = childTable;
  static override relations = (): TRelationConfig[] => {
    return childRelationsConfig;
  };
}

// A second model on the same table, registered after the first, with its own scope.
@model({
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return { tenant: 'tenant-b' };
      },
    },
  },
})
class SameTableChildB extends BasePostgresEntity<typeof childTable> {
  static override schema = childTable;
  static override relations = (): TRelationConfig[] => {
    return childRelationsConfig;
  };
}

// Two models on a table, one of them named like the table: a lookup by table name would find it, and must not be used.
@model({ name: NAMED_TABLE, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class SameTableNamed extends BasePostgresEntity<typeof namedTable> {
  static override schema = namedTable;
}

@model({ type: 'entity' })
class SameTableNamedTwin extends BasePostgresEntity<typeof namedTable> {
  static override schema = namedTable;
}

@model({ name: SOLO_TABLE, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
export class SameTableSolo extends BasePostgresEntity<typeof soloTable> {
  static override schema = soloTable;
}

@datasource({ driver: PGliteDriver })
class SameTableDataSource extends BasePostgresDataSource<{}, {}, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: SameTableDataSource.name,
      config: {},
      schema: {
        // Keyed by the registered model name, as auto-discovery keys a real application.
        [OWNER_TABLE]: ownerTable,
        SameTableChildA: childTable,
        [NAMED_TABLE]: namedTable,
        [SOLO_TABLE]: soloTable,
        namedRelations: RelationsFactory.create({
          source: namedTable,
          relations: [
            {
              name: 'owner',
              type: RelationTypes.ONE,
              schema: ownerTable,
              metadata: { fields: [namedTable.ownerId], references: [ownerTable.id] },
            },
          ],
        }).relations,
        soloRelations: RelationsFactory.create({
          source: soloTable,
          relations: [
            {
              name: 'owner',
              type: RelationTypes.ONE,
              schema: ownerTable,
              metadata: { fields: [soloTable.ownerId], references: [ownerTable.id] },
            },
          ],
        }).relations,
        ownerRelations: RelationsFactory.create({
          source: ownerTable,
          relations: ownerRelationsConfig,
        }).relations,
        childRelations: RelationsFactory.create({
          source: childTable,
          relations: childRelationsConfig,
        }).relations,
      },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }

  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

type TRepository<Schema extends TTableSchemaWithId> = DefaultCRUDRepository<
  Schema,
  TTableObject<Schema>,
  TTableInsert<Schema>,
  IDatabaseExtraOptions,
  SameTableDataSource
>;

interface IChildRow {
  id: number;
  ownerId: number;
  tenant: string;
  owner?: { id: number; name: string };
}

interface IOwnerRow {
  id: number;
  name: string;
  children?: IChildRow[];
}

let dataSource: SameTableDataSource;

const childRepository = (entityClass: typeof SameTableChildA | typeof SameTableChildB) => {
  return new DefaultCRUDRepository<
    typeof childTable,
    TTableObject<typeof childTable>,
    TTableInsert<typeof childTable>,
    IDatabaseExtraOptions,
    SameTableDataSource
  >(dataSource, { entityClass });
};

let ownerRepository: TRepository<typeof ownerTable>;

beforeAll(async () => {
  const client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE ${OWNER_TABLE} (id serial primary key, name text not null);
    CREATE TABLE ${CHILD_TABLE} (id serial primary key, owner_id integer not null, tenant text not null, secret text not null);
    CREATE TABLE ${NAMED_TABLE} (id serial primary key, owner_id integer not null, tenant text not null, secret text not null);
    CREATE TABLE ${SOLO_TABLE} (id serial primary key, owner_id integer not null, tenant text not null, secret text not null);
    INSERT INTO ${NAMED_TABLE} (owner_id, tenant, secret) VALUES (1, 'tenant-a', 's-n');
    INSERT INTO ${SOLO_TABLE} (owner_id, tenant, secret) VALUES (1, 'tenant-a', 's-s');
    INSERT INTO ${OWNER_TABLE} (name) VALUES ('owner');
    INSERT INTO ${CHILD_TABLE} (owner_id, tenant, secret) VALUES (1, 'tenant-a', 's-a'), (1, 'tenant-b', 's-b');
  `);

  dataSource = new SameTableDataSource({ client });
  ownerRepository = new DefaultCRUDRepository<
    typeof ownerTable,
    TTableObject<typeof ownerTable>,
    TTableInsert<typeof ownerTable>,
    IDatabaseExtraOptions,
    SameTableDataSource
  >(dataSource, {
    entityClass: SameTableOwner,
  });
});

afterAll(async () => {
  await dataSource.endDriver();
});

const include = (relation: string) => {
  return { filter: { include: [{ relation }] } };
};

const refusalOf = async (relation: string) => {
  try {
    await ownerRepository.find(include(relation));
  } catch (error) {
    return error;
  }

  return undefined;
};

describe('an include through a table that several models share is refused', () => {
  test('two models on a table, none named like it', async () => {
    const error = await refusalOf('children');
    expect(error).toMatchObject({
      statusCode: 500,
      message: expect.stringContaining("An include through table 'same_table_child' is refused"),
    });
    expect(String(Reflect.get(Object(error), 'message'))).not.toMatch(/s-a|s-b|tenant-/);
  });

  test('two models on a table, one named like it: the name lookup is not used', async () => {
    expect(SameTableNamedTwin.schema).toBe(SameTableNamed.schema);
    const error = await refusalOf('named');
    expect(error).toMatchObject({
      statusCode: 500,
      message: expect.stringContaining("table 'same_table_named'"),
    });
  });

  test('a table with one model reads as before, its secret hidden', async () => {
    const owners = await ownerRepository.find<IOwnerRow>(include('solos'));
    expect(Reflect.get(Object(owners[0]), 'solos')).toEqual([
      { id: 1, ownerId: 1, tenant: 'tenant-a' },
    ]);
  });

  test('a direct read of each model is unchanged', async () => {
    const [a, b] = await Promise.all([
      childRepository(SameTableChildA).find({ filter: {} }),
      childRepository(SameTableChildB).find({ filter: {} }),
    ]);
    expect(
      a.map((row) => {
        return Object.keys(row).sort();
      }),
    ).toEqual([['id', 'ownerId', 'tenant']]);
    expect(
      b.map((row) => {
        return Object.keys(row).sort();
      }),
    ).toEqual([['id', 'ownerId', 'secret', 'tenant']]);
  });
});
