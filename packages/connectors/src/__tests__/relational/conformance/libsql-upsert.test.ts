import { type TTableSchemaWithId, UniqueKey } from '#src/relational/core/models/index';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  datasource,
  model,
  ScopeWriteGuards,
  type TAnyDataSourceSchema,
  type TScopeOperation,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { TScopeResolution } from './scope-resolution.ts';
import type { TSameShape } from './table-shape.ts';
import {
  defineUpsertCases,
  type IUpsertInsert,
  type IUpsertRecord,
  type IUpsertRow,
} from './upsert-cases.ts';

/** `upsert` on SQLite (libsql in memory); the cases are shared with PGlite. */
const TABLE_NAME = 'upsert_lite_item';

let tick = 0;

const columns = () => {
  return {
    id: integer('id').primaryKey({ autoIncrement: true }),
    merchantId: text('merchant_id'),
    code: text('code').notNull(),
    slug: text('slug'),
    name: text('name'),
    value: text('value'),
    secret: text('secret'),
    status: text('status').notNull().default('NEW'),
    createdAt: text('created_at').$defaultFn(() => {
      return 'created';
    }),
    modifiedAt: text('modified_at')
      .$defaultFn(() => {
        return 'created';
      })
      .$onUpdate(() => {
        return `updated-${++tick}`;
      }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  };
};

const itemTable = sqliteTable(TABLE_NAME, columns(), (table) => {
  return [
    uniqueIndex('upsert_lite_item_code').on(table.code),
    uniqueIndex('upsert_lite_item_merchant_slug')
      .on(table.merchantId, table.slug)
      .where(sql`${table.deletedAt} is null`),
    index('upsert_lite_item_value').on(table.value),
  ];
});

/** Same column names as `itemTable`, another table: its key must not be accepted by `itemTable`'s repository. */
const twinTable = sqliteTable('upsert_lite_twin', columns(), (table) => {
  return [uniqueIndex('upsert_lite_twin_code').on(table.code)];
});

/** The cases type rows and data on `IUpsertRecord` and `IUpsertInsert`; this fails to compile if the table drifts from them. */
export const itemShape: [
  TSameShape<typeof itemTable.$inferSelect, IUpsertRecord>,
  TSameShape<typeof itemTable.$inferInsert, IUpsertInsert>,
] = [true, true];

let resolver: (context: { operation: TScopeOperation }) => TScopeResolution = () => {
  return {};
};

const SETTINGS = {
  properties: { hidden: ['secret'] },
  query: { filter: { where: { deletedAt: null } } },
};

@model({
  name: TABLE_NAME,
  type: 'entity',
  settings: {
    ...SETTINGS,
    access: {
      resolve: (context) => {
        return resolver(context);
      },
    },
  },
})
class UpsertLiteItem extends BaseSqliteEntity<typeof itemTable> {
  static override schema = itemTable;
}

@model({
  name: `${TABLE_NAME}_UpsertLiteAssignItem`,
  type: 'entity',
  settings: {
    ...SETTINGS,
    access: {
      resolve: (context) => {
        return resolver(context);
      },
      write: { mode: ScopeWriteGuards.ASSIGN },
    },
  },
})
class UpsertLiteAssignItem extends BaseSqliteEntity<typeof itemTable> {
  static override schema = itemTable;
}

@datasource({ driver: LibSQLDriver })
class UpsertLiteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: UpsertLiteDataSource.name,
      config: { url: ':memory:' },
      schema: { [TABLE_NAME]: itemTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}

  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

let client: Client;

let dataSource: UpsertLiteDataSource;

let items: DefaultSqliteRepository<TTableSchemaWithId>;

let assignItems: DefaultSqliteRepository<TTableSchemaWithId>;

beforeAll(async () => {
  client = createClient({ url: ':memory:' });
  // The database's arbiters come from this DDL, the repository's target from the Drizzle table: both declare the same keys.
  await client.executeMultiple(`
    CREATE TABLE ${TABLE_NAME} (
      id integer primary key autoincrement,
      merchant_id text,
      code text not null,
      slug text,
      name text,
      value text,
      secret text,
      status text not null default 'NEW',
      created_at text,
      modified_at text,
      deleted_at integer
    );
    CREATE UNIQUE INDEX upsert_lite_item_code ON ${TABLE_NAME} (code);
    CREATE UNIQUE INDEX upsert_lite_item_merchant_slug ON ${TABLE_NAME} (merchant_id, slug) WHERE deleted_at IS NULL;
    CREATE INDEX upsert_lite_item_value ON ${TABLE_NAME} (value);
  `);

  dataSource = new UpsertLiteDataSource({ client });
  items = new DefaultSqliteRepository<TTableSchemaWithId>(dataSource, {
    entityClass: UpsertLiteItem,
  });
  assignItems = new DefaultSqliteRepository<TTableSchemaWithId>(dataSource, {
    entityClass: UpsertLiteAssignItem,
  });
}, 30_000);

afterAll(async () => {
  await dataSource.endDriver();
});

defineUpsertCases(() => {
  return {
    items,
    assignItems,
    codeKey: UniqueKey.of<TTableSchemaWithId>({
      table: itemTable,
      index: 'upsert_lite_item_code',
    }),
    slugKey: UniqueKey.of<TTableSchemaWithId>({
      table: itemTable,
      index: 'upsert_lite_item_merchant_slug',
    }),
    foreignKey: UniqueKey.of<TTableSchemaWithId>({
      table: twinTable,
      index: 'upsert_lite_twin_code',
    }),
    executor: dataSource.getQueryExecutor(),
    setResolver: (next) => {
      resolver = next;
    },
    reset: async () => {
      await client.executeMultiple(`
      DELETE FROM ${TABLE_NAME};
      DELETE FROM sqlite_sequence WHERE name = '${TABLE_NAME}';
      INSERT INTO ${TABLE_NAME} (merchant_id, code, slug, name, value, secret, status, created_at, modified_at, deleted_at) VALUES
        ('m1', 'A', 'a', 'a', 'v1', 's1', 'OLD', 'seed', 'seed', NULL),
        ('m2', 'B', 'b', 'b', 'v2', 's2', 'OLD', 'seed', 'seed', NULL),
        ('m1', 'C', 'c', 'c', 'v3', 's3', 'OLD', 'seed', 'seed', 1700000000000),
        (NULL, 'S', 's', 's', 'v4', 's4', 'OLD', 'seed', 'seed', NULL);
    `);
    },
    rawRows: async () => {
      const { rows } = await client.execute(`SELECT * FROM ${TABLE_NAME} ORDER BY id`);

      return rows.map((row): IUpsertRow => {
        return {
          id: Number(row.id),
          merchantId: row.merchant_id as string | null,
          code: String(row.code),
          slug: row.slug as string | null,
          name: row.name as string | null,
          value: row.value as string | null,
          secret: row.secret as string | null,
          status: String(row.status),
          createdAt: row.created_at as string | null,
          modifiedAt: row.modified_at as string | null,
          isDeleted: row.deleted_at !== null,
        };
      });
    },
  };
});
