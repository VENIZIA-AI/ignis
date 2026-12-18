import type { TScopeResolution } from './scope-resolution.ts';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import {
  defineScopeWriteJSONCases,
  type IJSONRow,
  type IJSONScopeContext,
  type TJSONScopeMode,
} from './scope-write-json-cases.ts';

/** The write side of an access scope on a JSON member, on SQLite (libsql); the cases are shared with PGlite. */
const TABLE_NAME = 'lite_json_scope_items';

const itemsTable = sqliteTable(TABLE_NAME, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  meta: text('meta', { mode: 'json' }),
});

let scope: TScopeResolution = {};

const resolve = () => {
  return scope;
};

@model({ name: TABLE_NAME, type: 'entity', settings: { access: { resolve } } })
class RejectItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_AssignItem`,
  type: 'entity',
  settings: { access: { resolve, write: { mode: 'assign' } } },
})
class AssignItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_SharedItem`,
  type: 'entity',
  settings: { access: { resolve, write: { sharedRows: true } } },
})
class SharedItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@datasource({ driver: LibSQLDriver })
class JSONScopeSqliteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: JSONScopeSqliteDataSource.name,
      config: { url: ':memory:' },
      schema: { [TABLE_NAME]: itemsTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}
}

let client: Client;

let dataSource: JSONScopeSqliteDataSource;

const repositoryOf = (opts: { mode: TJSONScopeMode }) => {
  switch (opts.mode) {
    case 'assign': {
      return new DefaultSqliteRepository<typeof itemsTable>(dataSource, {
        entityClass: AssignItem,
      });
    }
    case 'shared': {
      return new DefaultSqliteRepository<typeof itemsTable>(dataSource, {
        entityClass: SharedItem,
      });
    }
    default: {
      return new DefaultSqliteRepository<typeof itemsTable>(dataSource, {
        entityClass: RejectItem,
      });
    }
  }
};

beforeAll(async () => {
  client = createClient({ url: ':memory:' });
  await client.execute(
    `CREATE TABLE ${TABLE_NAME} (id integer primary key autoincrement, name text not null, meta text)`,
  );
  dataSource = new JSONScopeSqliteDataSource({ client });
});

afterAll(() => {
  client.close();
});

const isMeta = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const parseMeta = (value: unknown): IJSONRow['meta'] => {
  if (typeof value !== 'string') {
    return null;
  }

  const parsed: unknown = JSON.parse(value);

  return isMeta(parsed) ? parsed : null;
};

const context: IJSONScopeContext = {
  setScope: (opts) => {
    scope = opts.scope;
  },
  reset: async () => {
    await client.executeMultiple(`DELETE FROM ${TABLE_NAME}; DELETE FROM sqlite_sequence;`);
  },
  seed: async (opts) => {
    for (const row of opts.rows) {
      await client.execute({
        sql: `INSERT INTO ${TABLE_NAME} (name, meta) VALUES (?, ?)`,
        args: [row.name, row.meta === null ? null : JSON.stringify(row.meta)],
      });
    }
  },
  rows: async () => {
    const { rows } = await client.execute(`SELECT name, meta FROM ${TABLE_NAME} ORDER BY id`);

    return rows.map((row): IJSONRow => {
      return { name: String(row.name), meta: parseMeta(row.meta) };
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
  engine: 'libsql',
  context: () => {
    return context;
  },
});
