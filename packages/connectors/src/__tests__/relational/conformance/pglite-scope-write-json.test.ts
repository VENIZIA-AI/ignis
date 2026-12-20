import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { ModelFactory } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { jsonb, pgTable, serial, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository } from './pglite-repositories.ts';
import type { TScopeResolution } from './scope-resolution.ts';
import {
  defineScopeWriteJSONCases,
  type IJSONRow,
  type IJSONScopeContext,
  type TJSONScopeMode,
} from './scope-write-json-cases.ts';

/** The write side of an access scope on a JSON member, on PGlite; the cases are shared with libsql. */
const TABLE_NAME = 'json_scope_items';

const itemsTable = pgTable(TABLE_NAME, {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  meta: jsonb('meta'),
});

let scope: TScopeResolution = {};

const resolve = () => {
  return scope;
};

const ItemBase = ModelFactory.defineEntity({ table: itemsTable });

@model({ type: 'entity', settings: { access: { resolve } } })
class RejectItem extends ItemBase {}

@model({ type: 'entity', settings: { access: { resolve, write: { mode: 'assign' } } } })
class AssignItem extends ItemBase {}

@model({ type: 'entity', settings: { access: { resolve, write: { sharedRows: true } } } })
class SharedItem extends ItemBase {}

@datasource({ driver: PGliteDriver })
class JSONScopeDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: JSONScopeDataSource.name,
      config: {},
      schema: { [TABLE_NAME]: itemsTable },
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

let client: PGlite;

let dataSource: JSONScopeDataSource;

const repositoryOf = (opts: { mode: TJSONScopeMode }) => {
  switch (opts.mode) {
    case 'assign': {
      return new PGliteDefaultRepository<typeof itemsTable>(dataSource, {
        entityClass: AssignItem,
      });
    }
    case 'shared': {
      return new PGliteDefaultRepository<typeof itemsTable>(dataSource, {
        entityClass: SharedItem,
      });
    }
    default: {
      return new PGliteDefaultRepository<typeof itemsTable>(dataSource, {
        entityClass: RejectItem,
      });
    }
  }
};

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(
    `CREATE TABLE ${TABLE_NAME} (id serial primary key, name text not null, meta jsonb)`,
  );
  dataSource = new JSONScopeDataSource({ client });
});

afterAll(async () => {
  await dataSource.endDriver();
});

const isMeta = (value: unknown): value is Record<string, unknown> | null => {
  return value === null || (typeof value === 'object' && !Array.isArray(value));
};

const context: IJSONScopeContext = {
  setScope: (opts) => {
    scope = opts.scope;
  },
  reset: async () => {
    await client.exec(`TRUNCATE ${TABLE_NAME} RESTART IDENTITY`);
  },
  seed: async (opts) => {
    for (const row of opts.rows) {
      await client.query(`INSERT INTO ${TABLE_NAME} (name, meta) VALUES ($1, $2::jsonb)`, [
        row.name,
        row.meta === null ? null : JSON.stringify(row.meta),
      ]);
    }
  },
  rows: async () => {
    const { rows } = await client.query<{ name: string; meta: unknown }>(
      `SELECT name, meta FROM ${TABLE_NAME} ORDER BY id`,
    );

    return rows.map((row): IJSONRow => {
      return {
        name: row.name,
        meta: isMeta(row.meta) ? row.meta : null,
      };
    });
  },
  names: async (opts) => {
    const found = await repositoryOf(opts).find({ filter: { order: ['id asc'] } });

    return found.map((row) => {
      return row.name;
    });
  },
  count: async (opts) => {
    const { count } = await repositoryOf(opts).count({ where: {} });

    return count;
  },
  create: (opts) => {
    return repositoryOf(opts).create({ data: opts.data });
  },
  update: (opts) => {
    return repositoryOf(opts).updateBy({
      where: opts.where,
      data: opts.data,
      options: { force: opts.force },
    });
  },
  remove: (opts) => {
    return repositoryOf(opts).deleteBy({ where: opts.where, options: { force: opts.force } });
  },
};

defineScopeWriteJSONCases({
  engine: 'PGlite',
  context: () => {
    return context;
  },
});
