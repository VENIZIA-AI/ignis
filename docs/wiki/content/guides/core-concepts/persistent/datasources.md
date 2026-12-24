---
title: DataSources
description: Configure database connections, schema auto-discovery, and deferred startup in IGNIS datasources.
difficulty: beginner
---

# DataSources

**How does an app share one connection pool and merged Drizzle schema across every repository?** An IGNIS datasource owns the client, collects schemas from bound repositories, and manages startup and shutdown.

Picture a datasource as a building's water main: you connect it once, and every repository draws from the same pipe instead of opening separate pools or wiring schemas by hand.

## Your first datasource

Extend `BasePostgresDataSource` (aliased as `BaseDataSource`), pass a driver class to `@datasource({ driver })`, assign the raw client to `this.client` in `configure()`, and implement `getConnectionString()`:

```ts
// src/datasources/postgres.datasource.ts
import {
  BasePostgresDataSource,
  datasource,
  type TValueOrPromise,
} from '@venizia/ignis';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { Pool } from 'pg';

interface IPostgresConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IPostgresConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST', { defaultValue: 'localhost' }),
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 5432,
        }),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    // Default Pool leaves TLS (ssl) off and uses driver defaults for pool size and timeouts; configure them for remote Postgres.
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
  }
}
```

`@datasource({ driver })` requires a driver **class**, never a string, so bundlers include only the peer package your app imports. `configure()` builds `this.client` only; `getConnector()` and `beginTransaction()` construct the driver and Drizzle connector lazily on first use. For a custom driver, call `this.useDriver({ driver, schema })` inside `configure()` instead.

With `artifacts: AutoArtifacts`, IGNIS discovers `@datasource()` classes before `preConfigure()` and registers them as **singletons**. `application.stop()` calls `close()` on every configured datasource (default timeout `10 s`, configurable via `dataSourceCloseTimeout` in `IApplicationConfigs`).

## Schema auto-discovery

`getSchema()` lazily collects every table and relation from models bound to this datasource via `@repository({ model, dataSource })`. To pass a manual schema instead, set `@datasource({ driver: NodePostgresDriver, autoDiscovery: false })` and pass `schema` to `super({ name, config, schema })`. See [DataSources Reference](/references/base/datasources-reference) for validation rules.

## Open at start or on first use

By default, `open: { on: 'start' }` runs `configure()` at boot before `listen()`. Relational datasources (`node-postgres`, `postgres-js`, `PGlite`, `libsql`) can defer opening until the first repository call or `beginTransaction()` with `open: { on: DataSourceOpenModes.FIRST_USE }`:

```ts
// src/datasources/local-postgres.datasource.ts
import { PGlite } from '@electric-sql/pglite';
import {
  BasePostgresDataSource,
  DataSourceOpenModes,
  datasource,
  type TAnyDataSourceSchema,
} from '@venizia/ignis';
import type { TRelationalConnector } from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import type { TRelationalDataSourceOpening } from '@venizia/ignis-connectors/relational';
import { AppEnvs, DurationUnits } from '@venizia/ignis-helpers';

@datasource({
  driver: PGliteDriver,
  open: {
    on: DataSourceOpenModes.FIRST_USE,
    timeout: { value: 2, unit: DurationUnits.MINUTE },
  },
})
export class LocalPostgresDataSource extends BasePostgresDataSource<
  { dataDir: string },
  TAnyDataSourceSchema,
  {},
  PGlite
> {
  constructor() {
    super({
      name: LocalPostgresDataSource.name,
      config: {
        dataDir: AppEnvs.get('APP_ENV_PGLITE_DATA_DIR', { defaultValue: './pgdata' }),
      },
    });
  }

  override async configure(
    _opts?: {},
    opening?: TRelationalDataSourceOpening<TRelationalConnector, PGlite>,
  ): Promise<void> {
    const client = new PGlite(this.settings.dataDir);
    await client.waitReady;
    this.client = client;

    if (opening) {
      await opening.getClient().exec('SELECT 1');
    }
  }

  override getConnectionString(): string {
    return this.settings.dataDir;
  }
}
```

### Limits of first-use open

- **Relational only:** `first-use` on a search or raw-SQL datasource throws at boot.
- **Sync getters throw before open:** `getConnector()` and `getClient()` throw until open; await `ensureOpen()` first (repositories and `beginTransaction()` do this automatically).
- **Use `opening` inside `configure()`:** calling `this.getConnector()` inside `configure()` throws "still opening", and awaiting a repository or `ensureOpen()` deadlocks until `open.timeout` rejects. Use the second argument (`opening.getClient()`, `opening.getConnector()`, `opening.beginTransaction()`) or `this.resolveDriver()` for migrations and seeding. Boot passes the same `opening` handles in `start` mode.
- **Timeout and abandonment:** `open.timeout` defaults to `60 s` (`0` waits forever). If `configure()` exceeds it, waiting callers reject and the attempt is abandoned; while that abandoned open is still running, `ensureOpen()` rejects immediately with `The previous open is still running after its timeout`. Any late result is closed and discarded (a late failure is logged at `warn`), and a `configure()` that hangs forever keeps the datasource unusable until restart.
- **Failed open cleanup:** in `first-use` mode, if `configure()` throws, IGNIS ends any `this.client` it created and clears partial state so the next call retries cleanly. (In `start` mode, `configure()` runs directly during boot.)
- **Shutdown and secrets:** `close()` closes only datasources that opened, waits for an in-flight open, and refuses later calls (`The datasource is closed`). `onSecretRotated()` updates `this.settings` without opening an unopened datasource and swaps pools after open. Because `isOpen()` is `false` during an in-flight first open, a rotation firing mid-open only updates `this.settings` while that open may already have read old credentials.

## Engines

| Engine | Base class and driver | Guide |
| :--- | :--- | :--- |
| PostgreSQL | `BasePostgresDataSource` with `NodePostgresDriver` or `PostgresJsDriver` | [Postgres Drivers & Supabase](./postgres-drivers) |
| PGlite | `BasePostgresDataSource` with `PGliteDriver` | [PGlite](./pglite) |
| SQLite | `BaseSqliteDataSource` with `LibSQLDriver` | [SQLite](./sqlite) |
| Search | Typesense and Meilisearch datasources (no `driver`, no transactions) | [Search & Typesense](./search-typesense), [Search & Meilisearch](./search-meilisearch) |

## See also

- [DataSources Reference](/references/base/datasources-reference)
- [Postgres Drivers & Supabase](./postgres-drivers)
- [Transactions](./transactions)
