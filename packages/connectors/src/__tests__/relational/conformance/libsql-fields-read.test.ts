/** The shared `fields` cases on libsql. */

import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import {
  DefaultSqliteRepository,
  SoftDeletableSqliteRepository,
} from '#src/relational/sqlite/repositories/index';
import { type Client, createClient } from '@libsql/client';
import { datasource, model, RelationTypes, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, spyOn } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  blob,
  customType,
  integer,
  numeric,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { defineFieldsReadCases } from './fields-read-cases.ts';

const tagged = customType<{ data: { tag: string }; driverData: string }>({
  dataType: () => {
    return 'text';
  },
  fromDriver: (value) => {
    return { tag: value };
  },
  toDriver: (value) => {
    return value.tag;
  },
});

const tableOf = () => {
  return sqliteTable('fields_read_item', {
    id: integer('id').primaryKey(),
    name: text('name'),
    secret: text('secret'),
    deletedAt: text('deleted_at'),
    flag: integer('flag', { mode: 'boolean' }),
    at: integer('at', { mode: 'timestamp' }),
    atMs: integer('at_ms', { mode: 'timestamp_ms' }),
    ratio: real('ratio'),
    doc: text('doc', { mode: 'json' }),
    amount: numeric('amount'),
    exactAmount: numeric('exact_amount', { mode: 'bigint' }),
    blob: blob('blob', { mode: 'buffer' }),
    bigExact: blob('big_exact', { mode: 'bigint' }),
    blobDoc: blob('blob_doc', { mode: 'json' }),
    label: tagged('label'),
  });
};

const table = tableOf();

const partTable = sqliteTable('fields_read_part', {
  id: integer('id').primaryKey(),
  itemId: integer('item_id'),
});

const partsRelation = {
  name: 'parts',
  type: RelationTypes.MANY,
  schema: partTable,
  metadata: { relationName: 'item' },
} as const;

const tables = {
  FieldsPlain: table,
  FieldsHidden: tableOf(),
  FieldsDefaulted: tableOf(),
  FieldsHiddenDefault: tableOf(),
  FieldsSoft: tableOf(),
  FieldsExtended: tableOf(),
};

@model({ type: 'entity' })
class FieldsPlain extends BaseSqliteEntity<typeof table> {
  static override schema = table;
}

@model({ type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class FieldsHidden extends BaseSqliteEntity<typeof table> {
  static override schema = tables.FieldsHidden;
}

@model({ type: 'entity', settings: { query: { filter: { fields: ['id', 'name'] } } } })
class FieldsDefaulted extends BaseSqliteEntity<typeof table> {
  static override schema = tables.FieldsDefaulted;
}

@model({
  type: 'entity',
  settings: { properties: { hidden: ['secret'] }, query: { filter: { fields: ['id', 'secret'] } } },
})
class FieldsHiddenDefault extends BaseSqliteEntity<typeof table> {
  static override schema = tables.FieldsHiddenDefault;
}

@model({ type: 'entity' })
class FieldsExtended extends BaseSqliteEntity<typeof table> {
  static override schema = tables.FieldsExtended;
  static override relations = () => {
    return [partsRelation];
  };
}

@model({ type: 'entity', settings: { query: { filter: { where: { deletedAt: null } } } } })
class FieldsSoft extends BaseSqliteEntity<typeof table> {
  static override schema = tables.FieldsSoft;
}

@model({ type: 'entity' })
class FieldsUnregistered extends BaseSqliteEntity<typeof table> {
  static override schema = table;
}

@model({ type: 'entity' })
class FieldsMoved extends BaseSqliteEntity<typeof table> {
  static override schema = table;
}

const otherTable = sqliteTable('fields_read_other', {
  id: integer('id').primaryKey(),
  name: text('name'),
});

@datasource({ driver: LibSQLDriver })
class FieldsReadDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: FieldsReadDataSource.name,
      config: { url: ':memory:' },
      schema: {
        ...tables,
        ['fields_read_part']: partTable,
        extendedRelations: RelationsFactory.create({
          source: tables.FieldsExtended,
          relations: [partsRelation],
        }).relations,
        partRelations: RelationsFactory.create({
          source: partTable,
          relations: [
            {
              name: 'item',
              type: RelationTypes.ONE,
              schema: table,
              metadata: {
                fields: [partTable.itemId],
                references: [tables.FieldsExtended.id],
                relationName: 'item',
              },
            },
          ],
        }).relations,
        FieldsMoved: otherTable,
      },
    });
    this.client = opts.client;
  }

  override configure(): void {}
}

const client = createClient({ url: 'file::memory:?cache=shared' });

const dataSource = new FieldsReadDataSource({ client });

class NarrowedRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    return { ...super.buildQuery(opts), where: eq(table.id, 2) };
  }
}

const plain = new DefaultSqliteRepository<typeof table>(dataSource, { entityClass: FieldsPlain });

const hidden = new DefaultSqliteRepository<typeof table>(dataSource, { entityClass: FieldsHidden });

const defaulted = new DefaultSqliteRepository<typeof table>(dataSource, {
  entityClass: FieldsDefaulted,
});

const hiddenDefault = new DefaultSqliteRepository<typeof table>(dataSource, {
  entityClass: FieldsHiddenDefault,
});

const soft = new SoftDeletableSqliteRepository<typeof table>(dataSource, {
  entityClass: FieldsSoft,
});

const unregistered = new DefaultSqliteRepository<typeof table>(dataSource, {
  entityClass: FieldsUnregistered,
});

const moved = new DefaultSqliteRepository<typeof table>(dataSource, { entityClass: FieldsMoved });

const narrowed = new NarrowedRepository(dataSource, { entityClass: FieldsPlain });

class WithoutColumnsRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    delete built.columns;

    return built;
  }
}

class SelectedRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    return { ...super.buildQuery(opts), columns: { id: true, secret: true } };
  }
}

let overridden: Record<string, unknown> = {};

class ColumnsRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    Object.assign(built, { columns: overridden });

    return built;
  }
}

let shape: Record<string, unknown> = {};

class ShapedRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    Object.assign(built, shape);

    return built;
  }
}

const shaped = new ShapedRepository(dataSource, { entityClass: FieldsPlain });

const overrideColumns = new ColumnsRepository(dataSource, { entityClass: FieldsHidden });

let extras: unknown;

class ExtendedRepository extends DefaultSqliteRepository<typeof table> {
  override buildQuery(opts: Parameters<DefaultSqliteRepository<typeof table>['buildQuery']>[0]) {
    return Object.assign({}, super.buildQuery(opts), { extras, unread: 1 });
  }
}

const extended = new ExtendedRepository(dataSource, { entityClass: FieldsExtended });

const withoutColumns = new WithoutColumnsRepository(dataSource, { entityClass: FieldsHidden });

const overrideSelected = new SelectedRepository(dataSource, { entityClass: FieldsHidden });

beforeAll(async () => {
  await client.executeMultiple(`drop table if exists fields_read_item; drop table if exists fields_read_other; drop table if exists fields_read_part;
    create table fields_read_part (id integer primary key, item_id integer); insert into fields_read_part values (5, 1);
    create table fields_read_other (id integer primary key, name text); insert into fields_read_other values (7, 'other');
    create table fields_read_item (id integer primary key, name text, secret text, deleted_at text, flag integer, at integer, at_ms integer, ratio real, doc text, amount numeric, exact_amount numeric, blob blob, big_exact blob, blob_doc blob, label text);
    insert into fields_read_item (id, name, secret, deleted_at, flag, at, at_ms, ratio, doc, amount, blob, big_exact, blob_doc, label, exact_amount) values (1, 'ann', 'hidden-value', null, 1, 1700000000, 1700000000123, 1.1, '{"a":1}', '1.50', x'00ff', cast('9007199254740993' as blob), cast('{"a":1}' as blob), 'red', 12345);
    insert into fields_read_item (id, name, secret, deleted_at) values (2, null, 'other-hidden', 'gone');`);
});

afterAll(() => {
  client.close();
});

const row = {
  id: 1,
  name: 'ann',
  secret: 'hidden-value',
  deletedAt: null,
  flag: true,
  at: new Date('2023-11-14T22:13:20.000Z'),
  atMs: new Date('2023-11-14T22:13:20.123Z'),
  ratio: 1.1,
  doc: { a: 1 },
  amount: '1.5',
  exactAmount: 12345n,
  blob: Buffer.from([0, 255]),
  bigExact: 9007199254740993n,
  blobDoc: { a: 1 },
  label: { tag: 'red' },
};

const statementsOf = async (task: () => Promise<unknown>) => {
  const sent = spyOn(client, 'execute');

  try {
    await task();

    return sent.mock.calls.length;
  } finally {
    sent.mockRestore();
  }
};

defineFieldsReadCases(() => {
  return {
    row,
    plain,
    hidden,
    defaulted,
    hiddenDefault,
    soft,
    narrowed,
    unregistered,
    moved,
    withoutColumns,
    overrideSelected,
    shaped,
    setShape: (next: Record<string, unknown>) => {
      shape = next;
    },
    overrideColumns,
    setColumns: (columns: Record<string, unknown>) => {
      overridden = columns;
    },
    extended,
    setExtras: (value: unknown) => {
      extras = value;
    },
    statementsOf,
  };
});
