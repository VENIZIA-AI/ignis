/** The shared `fields` cases on a real Postgres engine (PGlite). */

import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import { datasource, model, RelationTypes, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, spyOn } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  date,
  doublePrecision,
  integer,
  json,
  jsonb,
  numeric,
  pgTable,
  real,
  text,
  time,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { defineFieldsReadCases } from './fields-read-cases.ts';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories.ts';

const bytes = customType<{ data: Uint8Array }>({
  dataType: () => {
    return 'bytea';
  },
});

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
  return pgTable('fields_read_item', {
    id: integer('id').primaryKey(),
    name: text('name'),
    secret: text('secret'),
    deletedAt: text('deleted_at'),
    bigNumber: bigint('big_number', { mode: 'number' }),
    bigExact: bigint('big_exact', { mode: 'bigint' }),
    amount: numeric('amount', { precision: 30, scale: 10 }),
    ratio: numeric('ratio', { mode: 'number' }),
    single: real('single'),
    wide: doublePrecision('wide'),
    flag: boolean('flag'),
    code: varchar('code', { length: 10 }),
    at: timestamp('at'),
    atText: timestamp('at_text', { mode: 'string' }),
    zoned: timestamp('zoned', { withTimezone: true }),
    day: date('day'),
    dayDate: date('day_date', { mode: 'date' }),
    clock: time('clock'),
    doc: json('doc'),
    docb: jsonb('docb'),
    ref: uuid('ref'),
    blob: bytes('blob'),
    list: integer('list').array(),
    label: tagged('label'),
  });
};

const table = tableOf();

const partTable = pgTable('fields_read_part', {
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
class FieldsPlain extends BasePostgresEntity<typeof table> {
  static override schema = table;
}

@model({ type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class FieldsHidden extends BasePostgresEntity<typeof table> {
  static override schema = tables.FieldsHidden;
}

@model({ type: 'entity', settings: { query: { filter: { fields: ['id', 'name'] } } } })
class FieldsDefaulted extends BasePostgresEntity<typeof table> {
  static override schema = tables.FieldsDefaulted;
}

@model({
  type: 'entity',
  settings: { properties: { hidden: ['secret'] }, query: { filter: { fields: ['id', 'secret'] } } },
})
class FieldsHiddenDefault extends BasePostgresEntity<typeof table> {
  static override schema = tables.FieldsHiddenDefault;
}

@model({ type: 'entity' })
class FieldsExtended extends BasePostgresEntity<typeof table> {
  static override schema = tables.FieldsExtended;
  static override relations = () => {
    return [partsRelation];
  };
}

@model({ type: 'entity', settings: { query: { filter: { where: { deletedAt: null } } } } })
class FieldsSoft extends BasePostgresEntity<typeof table> {
  static override schema = tables.FieldsSoft;
}

@model({ type: 'entity' })
class FieldsUnregistered extends BasePostgresEntity<typeof table> {
  static override schema = table;
}

@model({ type: 'entity' })
class FieldsMoved extends BasePostgresEntity<typeof table> {
  static override schema = table;
}

const otherTable = pgTable('fields_read_other', {
  id: integer('id').primaryKey(),
  name: text('name'),
});

@datasource({ driver: PGliteDriver })
class FieldsReadDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: FieldsReadDataSource.name,
      config: {},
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
  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

const client = EmptyPGlite.create();

const dataSource = new FieldsReadDataSource({ client });

class NarrowedRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    return { ...super.buildQuery(opts), where: eq(table.id, 2) };
  }
}

const plain = new PGliteDefaultRepository<typeof table>(dataSource, { entityClass: FieldsPlain });

const hidden = new PGliteDefaultRepository<typeof table>(dataSource, { entityClass: FieldsHidden });

const defaulted = new PGliteDefaultRepository<typeof table>(dataSource, {
  entityClass: FieldsDefaulted,
});

const hiddenDefault = new PGliteDefaultRepository<typeof table>(dataSource, {
  entityClass: FieldsHiddenDefault,
});

const soft = new PGliteSoftDeletableRepository<typeof table>(dataSource, {
  entityClass: FieldsSoft,
});

const unregistered = new PGliteDefaultRepository<typeof table>(dataSource, {
  entityClass: FieldsUnregistered,
});

const moved = new PGliteDefaultRepository<typeof table>(dataSource, { entityClass: FieldsMoved });

const narrowed = new NarrowedRepository(dataSource, { entityClass: FieldsPlain });

class WithoutColumnsRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    delete built.columns;

    return built;
  }
}

class SelectedRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    return { ...super.buildQuery(opts), columns: { id: true, secret: true } };
  }
}

let overridden: Record<string, unknown> = {};

class ColumnsRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    Object.assign(built, { columns: overridden });

    return built;
  }
}

let shape: Record<string, unknown> = {};

class ShapedRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    const built = super.buildQuery(opts);
    Object.assign(built, shape);

    return built;
  }
}

const shaped = new ShapedRepository(dataSource, { entityClass: FieldsPlain });

const overrideColumns = new ColumnsRepository(dataSource, { entityClass: FieldsHidden });

let extras: unknown;

class ExtendedRepository extends PGliteDefaultRepository<typeof table> {
  override buildQuery(opts: Parameters<PGliteDefaultRepository<typeof table>['buildQuery']>[0]) {
    return Object.assign({}, super.buildQuery(opts), { extras, unread: 1 });
  }
}

const extended = new ExtendedRepository(dataSource, { entityClass: FieldsExtended });

const withoutColumns = new WithoutColumnsRepository(dataSource, { entityClass: FieldsHidden });

const overrideSelected = new SelectedRepository(dataSource, { entityClass: FieldsHidden });

beforeAll(async () => {
  await client.waitReady;
  await client.exec(`create table fields_read_part (id integer primary key, item_id integer); insert into fields_read_part values (5, 1);
    create table fields_read_other (id integer primary key, name text); insert into fields_read_other values (7, 'other');
    create table fields_read_item (id integer primary key, name text, secret text, deleted_at text, big_number bigint, big_exact bigint, amount numeric(30,10), ratio numeric, single real, wide double precision, flag boolean, code varchar(10), at timestamp, at_text timestamp, zoned timestamptz, day date, day_date date, clock time, doc json, docb jsonb, ref uuid, blob bytea, list integer[], label text);
    insert into fields_read_item values (1, 'ann', 'hidden-value', null, 9007199254740993, 9007199254740993, 12345678901234567.0000000001, 1.5, 1.1, 2.5, true, 'y', '2024-01-01 00:00:00.000001', '2024-01-01 00:00:00.000001', '2024-01-01 00:00:00.000001+07', '2024-01-02', '2024-01-02', '01:02:03.000004', '{"a":1}', '[1,"2",null]', '0190f000-0000-7000-8000-000000000001', '\\x00ff', '{1,2}', 'red');
    insert into fields_read_item (id, name, secret, deleted_at) values (2, null, 'other-hidden', 'gone');`);
}, 30_000);

afterAll(async () => {
  await client.close();
});

const row = {
  id: 1,
  name: 'ann',
  secret: 'hidden-value',
  deletedAt: null,
  bigNumber: 9007199254740992,
  bigExact: 9007199254740993n,
  amount: '12345678901234567.0000000001',
  ratio: 1.5,
  single: 1.1,
  wide: 2.5,
  flag: true,
  code: 'y',
  at: new Date('2024-01-01T00:00:00.000Z'),
  atText: '2024-01-01 00:00:00.000001',
  zoned: new Date('2023-12-31T17:00:00.000Z'),
  day: '2024-01-02',
  dayDate: new Date('2024-01-02T00:00:00.000Z'),
  clock: '01:02:03.000004',
  doc: { a: 1 },
  docb: [1, '2', null],
  ref: '0190f000-0000-7000-8000-000000000001',
  blob: new Uint8Array([0, 255]),
  list: [1, 2],
  label: { tag: 'red' },
};

const statementsOf = async (task: () => Promise<unknown>) => {
  const sent = spyOn(client, 'query');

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
