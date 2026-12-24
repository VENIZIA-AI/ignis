---
title: SQLite
description: Use SQLite with LibSQLDriver, handle behavior differences from PostgreSQL, and configure begin modes and migrations.
difficulty: intermediate
---

# SQLite

**Building a local-file app, in-memory store, or Turso service with IGNIS repositories?** `@venizia/ignis-connectors/sqlite` brings `@model`, `@repository`, `@datasource`, filters, relations, soft delete, and transactions to SQLite via `@libsql/client`.

Think of it like driving a right-hand-drive version of the same car: the controls match PostgreSQL, but several rules differ silently unless you check them first.

## Differences from PostgreSQL

| Capability | PostgreSQL | SQLite | Effect |
| :--- | :--- | :--- | :--- |
| `like` / `nlike` | Case-**sensitive** | ASCII case-**insensitive** | Silent: `{ like: 'wid%' }` matches `Widget`; `{ nlike: 'alpha' }` drops `Alpha` |
| `ilike` / `nilike` | Native `ILIKE` | Maps to `LIKE` | ASCII only (`'ÉCOLE' LIKE 'é%'` is false) |
| `regexp`, `iregexp` | Native | None | Throws `501` (`core.not_supported`) |
| `contains`, `containedBy`, `overlaps` | Array operators | No array type | Throws `501` (`core.not_supported`) |
| `lock` (`SELECT ... FOR UPDATE`) | Row locks | File locks only | Throws `501` (`core.not_supported`) |
| Transaction option | `isolationLevel` | `beginMode` | Passing `isolationLevel` throws `501` (`core.not_supported`) |
| Column types | `jsonb`, `boolean`, `timestamptz` | `text`, `integer`, `text` | Use `text(..., { mode: 'json' })`, `integer(..., { mode: 'boolean' })`, `SqliteTzEnricher` |
| JSON paths | `col #>> '{"a","b"}'` | `json_extract(col, '$."a"."b"')` | Same dot syntax; no numeric cast needed |
| `NULL` sort order | Sorts **high** (last in `ASC`) | Sorts **low** (first in `ASC`) | Silent: `order: ['score ASC']` puts `NULL` first |

Never enable `PRAGMA case_sensitive_like=ON`; it breaks `ilike` as well.

## Setup

Install the optional peer (`bun add @libsql/client`). `@venizia/ignis` does not re-export SQLite; import from `@venizia/ignis-connectors/sqlite` and `@venizia/ignis-connectors/sqlite/libsql`.

### Datasource

Extend `BaseSqliteDataSource` with `@datasource({ driver: LibSQLDriver })`. `ISqliteDataSourceSettings` accepts `{ url, authToken? }` (`:memory:`, `file:./data.db`, `libsql://<host>`, or an embedded-replica URL). `getConnectionString()` is inherited and returns `settings.url`. Create missing parent directories for `file:` URLs before `createClient`, because libsql otherwise fails with `SQLITE_CANTOPEN`:

```ts
// src/datasources/sqlite.datasource.ts
import { type Client, createClient } from '@libsql/client';
import { datasource, type TAnyDataSourceSchema } from '@venizia/ignis';
import {
  BaseSqliteDataSource,
  type ISqliteDataSourceSettings,
} from '@venizia/ignis-connectors/sqlite';
import { LibSQLDriver } from '@venizia/ignis-connectors/sqlite/libsql';
import { AppEnvs } from '@venizia/ignis-helpers';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

@datasource({ driver: LibSQLDriver })
export class SqliteDataSource extends BaseSqliteDataSource<
  ISqliteDataSourceSettings,
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor() {
    super({
      name: SqliteDataSource.name,
      config: {
        url: AppEnvs.get('APP_ENV_SQLITE_URL', { defaultValue: 'file:./data/app.db' }),
      },
    });
  }

  override async configure(): Promise<void> {
    const filePath = this.settings.url.replace(/^file:/, '');

    if (filePath !== this.settings.url) {
      mkdirSync(dirname(filePath), { recursive: true });
    }

    const client = createClient(this.settings);

    try {
      await migrate(drizzle({ client }), { migrationsFolder: './migrations' });
    } catch (error) {
      client.close();
      throw error;
    }

    this.client = client;
  }
}
```

### Models and repositories

Use `sqliteTable`, SQLite enrichers, and `DefaultSqliteRepository` (alongside `ReadableSqliteRepository`, `PersistableSqliteRepository`, and `SoftDeletableSqliteRepository`):

```ts
// src/models/product.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  SqliteIdEnricher,
  SqliteTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/sqlite';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const productTable = sqliteTable('Product', {
  ...SqliteIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...SqliteTzEnricher.generateColumnDefs(),
  name: text('name').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  metadata: text('metadata', { mode: 'json' }).$type<Record<string, unknown>>(),
});

@model()
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}

export type TProduct = TEntityObject<typeof Product>;
```

```ts
// src/repositories/product.repository.ts
import { repository } from '@venizia/ignis';
import { DefaultSqliteRepository } from '@venizia/ignis-connectors/sqlite';
import { SqliteDataSource } from '#src/datasources/sqlite.datasource';
import { Product, type productTable } from '#src/models/product.model';

@repository({ model: Product, dataSource: SqliteDataSource })
export class ProductRepository extends DefaultSqliteRepository<typeof productTable> {}
```

Column rules that differ from PostgreSQL:

- **JSON:** declare `text(name, { mode: 'json' })`. Plain `text` and `blob(name, { mode: 'json' })` throw on JSON-path filters. At most 4 all-digit segments are allowed per filter key.
- **IDs:** `SqliteIdEnricher` accepts `'number'` (default, 64-bit rowid) or `'string'`; other types throw `501`.
- **Timestamps:** `SqliteTzEnricher` stores ISO 8601 UTC text defaulting to `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`, preserving chronological string sort.

## Transactions

Every SQLite transaction is serializable, so pass `beginMode` instead of `isolationLevel`: `SqliteBeginModes.IMMEDIATE` (default), `DEFERRED`, or `EXCLUSIVE` (blocks readers too). Unknown or lowercase values throw because `BEGIN <mode>` runs verbatim.

IGNIS defaults to `IMMEDIATE` instead of SQLite's `DEFERRED`: `DEFERRED` takes the write lock on the first write and fails immediately with `SQLITE_BUSY` on contention, whereas `IMMEDIATE` takes the lock at `BEGIN` and waits on the busy timeout.

```ts
// src/services/product.service.ts
import { BaseService, inject, service } from '@venizia/ignis';
import { SqliteBeginModes } from '@venizia/ignis-connectors/sqlite';
import { ProductRepository } from '#src/repositories/product.repository';

@service()
export class ProductService extends BaseService {
  constructor(
    @inject({ target: ProductRepository })
    private readonly productRepository: ProductRepository,
  ) {
    super({ scope: ProductService.name });
  }

  async createProduct(opts: { name: string }) {
    return this.productRepository.runInTransaction({
      transactionOptions: { beginMode: SqliteBeginModes.IMMEDIATE },
      execute: async ({ transaction }) => {
        const { data } = await this.productRepository.create({
          data: { name: opts.name },
          options: { transaction },
        });

        return data;
      },
    });
  }
}
```

> [!WARNING] Explicit transactions require a local database
> `beginTransaction()` and `runInTransaction()` throw `501` (`core.not_supported`) on non-`file:` clients (such as remote `libsql://` or HTTP Turso URLs), because each statement opens its own stream and `BEGIN` cannot hold. Use `file:`, `:memory:`, or an embedded replica.

`LibSQLDriver` shares one connection behind a 1-slot pool (default `acquireTimeout: 30 s`; `maxWaitingClients` defaults to **unlimited**):

- Concurrent transactions serialize; an unreleased transaction fails later callers with `[LibSQLDriver][acquire] Could not borrow the single libsql connection | ...`. Override `acquireTimeout` or `maxWaitingClients` via `this.useDriver({ driver: new LibSQLDriver({ client, acquireTimeout }), schema: this.getSchema() })` in `configure()` (`size` is pinned at `1`; see [DataSources Reference](/references/base/datasources-reference#tpglitedriveroptions-and-tlibsqldriveroptions)).
- A query on the pooled connector while a transaction is open runs **inside** that transaction. Pass `options: { transaction }` when work belongs to it, and use `driver.acquire()` for work that must stay outside it.

## Migrations

Generate SQL with `drizzle-kit` using `dialect: 'sqlite'` (or `dialect: 'turso'` with `authToken` for remote Turso), and apply migrations in `configure()` via `drizzle-orm/libsql/migrator` as shown above:

```ts
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/models/**/*.model.ts',
  out: './migrations',
  dbCredentials: { url: 'file:./data/app.db' },
});
```

## Components that require PostgreSQL

| Component / helper | Reason |
| :--- | :--- |
| `AuthModelColumn` (`buildUser`, `buildRole`, `buildPermission`, `buildPolicyDefinition`) | Builds `drizzle-orm/pg-core` columns (`buildRole` uses `text`/`integer`; the other helpers use `jsonb` and Postgres `isoTimestamp`) |
| `Authorization` (Casbin adapters) | Types the policy connector as Drizzle's `PgDatabase` |
| `StaticAssetComponent` | `BaseMetaLinkModel` uses `pgTable` with `jsonb` and Postgres indexes |

Queries with `include` also require a UTF-8 SQLite database (SQLite's default); a UTF-16 database throws HTTP `500` (`A UTF-16 SQLite database cannot be read with include`).

## Not in a compiled binary

A SQLite app does not run as a `bun build --compile` binary out of the box. `@libsql/client` loads its native addon through a computed `require`, so startup fails with `Cannot find module @libsql/linux-x64-gnu` (or the target platform's package), and a relative `migrationsFolder` is not embedded. Use [Postgres](./datasources) for compiled binaries; run SQLite from source.

## See also

- [PGlite](./pglite)
- [DataSources](./datasources)
- [DataSources Reference](/references/base/datasources-reference)
