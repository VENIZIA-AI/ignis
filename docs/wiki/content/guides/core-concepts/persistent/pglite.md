---
title: PGlite
description: Run PostgreSQL in-process with WebAssembly using PGliteDriver for tests and single-writer embedded apps.
difficulty: intermediate
---

# PGlite

**Want real PostgreSQL semantics in tests or a local CLI without running a database server?** `PGliteDriver` runs PostgreSQL compiled to WebAssembly inside your Bun process using the same Postgres connector, models, and filters.

Think of PGlite as a single-burner camp stove versus a kitchen range: it cooks with the same PostgreSQL flame (JSONB `#>>`, `ILIKE`, regex, arrays, `SELECT ... FOR UPDATE`), but only one session runs at a time. Services with concurrent writers belong on a PostgreSQL server.

## Setup

Install the optional peer (`bun add @electric-sql/pglite`). Pass a folder path to `new PGlite(dataDir)` to persist on disk, or omit it for an in-memory instance. Pin the fourth type parameter of `BasePostgresDataSource` to `PGlite` so `getClient()` returns `PGlite`, and extend `PGliteCRUDRepository` for repositories (a `pg.Pool` datasource is a type error there):

```ts
// src/datasources/pglite.datasource.ts
import { PGlite } from '@electric-sql/pglite';
import {
  BasePostgresDataSource,
  datasource,
  type TAnyDataSourceSchema,
} from '@venizia/ignis';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

@datasource({ driver: PGliteDriver })
export class PGliteDataSource extends BasePostgresDataSource<
  { dataDir?: string },
  TAnyDataSourceSchema,
  {},
  PGlite
> {
  constructor() {
    super({
      name: PGliteDataSource.name,
      config: {
        dataDir: Parser.blankToUndefined({
          input: AppEnvs.get('APP_ENV_PGLITE_DATA_DIR'),
        }),
      },
    });
  }

  override async configure(): Promise<void> {
    const { dataDir } = this.settings;

    if (dataDir) {
      mkdirSync(dirname(dataDir), { recursive: true });
    }

    const client = new PGlite(dataDir);
    await client.waitReady;

    try {
      await migrate(drizzle({ client }), { migrationsFolder: './migrations' });
    } catch (error) {
      await client.close();
      throw error;
    }

    this.client = client;
  }

  override getConnectionString(): string {
    return this.settings.dataDir ?? 'memory://';
  }
}
```

```ts
// src/repositories/note.repository.ts
import { repository } from '@venizia/ignis';
import { PGliteCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { PGliteDataSource } from '#src/datasources/pglite.datasource';
import { Note, type noteTable } from '#src/models/note.model';

@repository({ model: Note, dataSource: PGliteDataSource })
export class NoteRepository extends PGliteCRUDRepository<typeof noteTable> {}
```

IGNIS never calls `getConnectionString()` itself; return the data directory or `'memory://'` for your tooling. PGlite creates its data directory but not missing parent folders.

> [!WARNING] Data directories are not compatible across PGlite 0.5 and 0.6
> PGlite `0.6` cannot open a directory written by `0.5` and fails with `PGlite failed to initialize properly`. To upgrade a persisted database, export its data with `0.5` and load it into a fresh `0.6` directory.

## Single-session limits

PGlite has **one session**:

- **Transactions serialize through a 1-slot pool.** A second `beginTransaction()` or `runInTransaction()` waits until the first ends (default `acquireTimeout` is `30 s`; `maxWaitingClients` defaults to **unlimited**). An unreleased transaction fails later callers with `[PGliteDriver][acquire] Could not borrow the single PGlite session | ... | An unreleased transaction still holds it - commit/rollback it, or raise \`acquireTimeout\``. Override `acquireTimeout` or `maxWaitingClients` by calling `this.useDriver({ driver: new PGliteDriver({ client, acquireTimeout }), schema: this.getSchema() })` in `configure()` (`size` is pinned at `1`; see [DataSources Reference](/references/base/datasources-reference#tpglitedriveroptions-and-tlibsqldriveroptions)).
- **Writes without `options.transaction` are swallowed by an open transaction.** Because every repository shares the single session, a write that omits `options.transaction` while another transaction is active runs **inside** that transaction and disappears if it rolls back:

```ts
// src/services/order.service.ts
import { BaseService, inject, service } from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';
import { OrderRepository, ProductRepository } from '#src/repositories';

@service()
export class OrderService extends BaseService {
  constructor(
    @inject({ target: OrderRepository })
    private readonly orderRepository: OrderRepository,

    @inject({ target: ProductRepository })
    private readonly productRepository: ProductRepository,
  ) {
    super({ scope: OrderService.name });
  }

  async rollbackTrap(): Promise<void> {
    await this.orderRepository.runInTransaction({
      execute: async () => {
        // Omitting options.transaction still executes on the single open session.
        await this.productRepository.create({ data: { name: 'Widget' } });

        throw getError({ message: 'Abort order' });
      },
    });
    // The product row is rolled back too.
  }
}
```

Pass `options: { transaction }` explicitly for writes that belong to a transaction, and route concurrent writes through transactions (or `driver.acquire()`).

## Migrations

PGlite allows one writer on its data directory, so `drizzle-kit migrate` cannot run while your app holds the directory open. Generate SQL offline with `drizzle-kit generate` and apply migrations inside `configure()` (using `drizzle-orm/pglite/migrator` above, or `RelationalMigrationRunner` from `@venizia/ignis-connectors/relational` in runtimes without `node:fs`):

```ts
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  driver: 'pglite',
  schema: './src/models/**/*.model.ts',
  out: './migrations',
  dbCredentials: { url: './pgdata' },
});
```

## Not in a compiled binary

PGlite does not run as a `bun build --compile` binary out of the box: its WebAssembly data files are not embedded, so the first query fails with `ENOENT: no such file or directory, open '/$bunfs/root/pglite.data'`. Use [Postgres](./datasources) for compiled binaries; run PGlite from source and in tests.

## See also

- [DataSources](./datasources)
- [SQLite](./sqlite)
- [DataSources Reference](/references/base/datasources-reference)
