import type { TScopeResolution } from './scope-resolution';
import { BasePostgresDataSource } from '@/relational/postgres/datasources';
import { PGliteDriver } from '@/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '@/relational/postgres/models';
import { UniqueKeys } from '@/relational/core/models';
import {
  SoftDeletableRelationalRepository,
  type TSoftDeletableTableSchema,
} from '@/relational/core/repositories/soft-deletable';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories';
import type { PGlite } from '@electric-sql/pglite';
import {
  datasource,
  model,
  type TScopeOperation,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import {
  defineSoftDeleteDataCases,
  type ISoftDeleteDataInsert,
  type ISoftDeleteDataRecord,
  type ISoftDeleteDataRow,
} from './soft-delete-data-cases';
import type { TSameShape } from './table-shape';
import { EmptyPGlite } from '../fixtures/empty-pglite';

/** `deletedAt` on a real Postgres engine (PGlite); the cases are shared with libsql. */
const TABLE_NAME = 'soft_delete_data_pg';

const itemTable = pgTable(
  TABLE_NAME,
  {
    id: serial('id').primaryKey(),
    merchantId: text('merchant_id').notNull(),
    code: text('code').notNull(),
    status: text('status').notNull().default('open'),
    deletedAt: timestamp('removed_at'),
  },
  (table) => {
    return [uniqueIndex('soft_delete_data_pg_code').on(table.code)];
  },
);

/** The cases type rows and data on `ISoftDeleteDataRecord` and `ISoftDeleteDataInsert`; this fails to compile if the table drifts from them. */
export const itemShape: [
  TSameShape<typeof itemTable.$inferSelect, ISoftDeleteDataRecord>,
  TSameShape<typeof itemTable.$inferInsert, ISoftDeleteDataInsert>,
] = [true, true];

/** A row as the raw PGlite client returns it, the columns aliased to property names. */
interface IRawSoftDeleteRow {
  id: number;
  merchantId: string;
  code: string;
  status: string;
  removedAt: Date | null;
}

let resolver: (context: { operation: TScopeOperation }) => TScopeResolution = () => {
  return {};
};

@model({
  name: TABLE_NAME,
  type: 'entity',
  settings: {
    access: {
      resolve: (context) => {
        return resolver(context);
      },
    },
    query: { filter: { where: { deletedAt: null } } },
  },
})
class ScopedItem extends BasePostgresEntity<typeof itemTable> {
  static override schema = itemTable;
}

@model({ name: `${TABLE_NAME}_OpenItem`, type: 'entity' })
class OpenItem extends BasePostgresEntity<typeof itemTable> {
  static override schema = itemTable;
}

@model({ name: `${TABLE_NAME}_PlainItem`, type: 'entity' })
class PlainItem extends BasePostgresEntity<typeof itemTable> {
  static override schema = itemTable;
}

@datasource({ driver: PGliteDriver })
class SoftDeleteDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({ name: SoftDeleteDataSource.name, config: {}, schema: { [TABLE_NAME]: itemTable } });

    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

const client = EmptyPGlite.create();
const dataSource = new SoftDeleteDataSource({ client });

beforeAll(async () => {
  await client.exec(`
    CREATE TABLE ${TABLE_NAME} (
      id serial primary key,
      merchant_id text not null,
      code text not null,
      status text not null default 'open',
      removed_at timestamp
    );
    CREATE UNIQUE INDEX soft_delete_data_pg_code ON ${TABLE_NAME} (code);
  `);
}, 30_000);

afterAll(async () => {
  await client.close();
});

const items = new SoftDeletableRelationalRepository<TSoftDeletableTableSchema>(dataSource, {
  entityClass: ScopedItem,
});
const open = new PGliteSoftDeletableRepository<typeof itemTable>(dataSource, {
  entityClass: OpenItem,
});
const plain = new PGliteDefaultRepository<typeof itemTable>(dataSource, {
  entityClass: PlainItem,
});

defineSoftDeleteDataCases(() => {
  return {
    items,
    plain,
    open,
    deletedAtColumn: 'removed_at',
    codeKey: UniqueKeys.of<TSoftDeletableTableSchema>({
      table: itemTable,
      index: 'soft_delete_data_pg_code',
    }),
    executor: dataSource.getQueryExecutor(),
    setResolver: (next) => {
      resolver = next;
    },
    reset: async () => {
      await client.exec(`TRUNCATE TABLE ${TABLE_NAME} RESTART IDENTITY;`);
      await client.exec(`
      INSERT INTO ${TABLE_NAME} (merchant_id, code, status, removed_at) VALUES
        ('m1', 'A', 'open', NULL),
        ('m2', 'B', 'open', NULL),
        ('m1', 'C', 'open', NULL);
    `);
    },
    rawRows: async () => {
      const { rows } = await client.query<IRawSoftDeleteRow>(
        `SELECT id, merchant_id AS "merchantId", code, status, removed_at AS "removedAt" FROM ${TABLE_NAME} ORDER BY id`,
      );

      return rows.map((row): ISoftDeleteDataRow => {
        return {
          id: Number(row.id),
          merchantId: row.merchantId,
          code: row.code,
          status: row.status,
          isDeleted: row.removedAt !== null,
        };
      });
    },
  };
});
