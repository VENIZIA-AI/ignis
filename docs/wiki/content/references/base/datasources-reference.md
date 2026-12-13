---
title: DataSources - Full Reference
description: Complete reference for the engine-neutral DataSource contract, the relational tier, the PostgreSQL branch, the driver seam, and the transaction API
difficulty: intermediate
---

# DataSources - Full Reference

Exhaustive reference for `IDataSource`, `AbstractDataSource`, the engine-neutral relational tier (`AbstractRelationalDataSource`/`BaseRelationalDataSource`), the PostgreSQL branch (`AbstractPostgresDataSource`/`BasePostgresDataSource`), the driver seam, and transactions. For a readable introduction and the common tasks, start with the [DataSources overview](/references/base/datasources).

**Files:**

- [`packages/kernel/src/base/datasources/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/datasources/abstract.ts) - neutral `AbstractDataSource`
- [`packages/kernel/src/base/datasources/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/datasources/common/types.ts) - `IDataSource`, `DataSourceDrivers`, neutral transaction types
- [`packages/connectors/src/relational/core/datasources/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/datasources/abstract.ts) - neutral `AbstractRelationalDataSource` - the driver seam
- [`packages/connectors/src/relational/core/datasources/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/datasources/base.ts) - neutral `BaseRelationalDataSource` - schema auto-discovery, transactions, `getCapabilities()`
- [`packages/connectors/src/relational/postgres/datasources/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources/abstract.ts) - `AbstractPostgresDataSource`
- [`packages/connectors/src/relational/postgres/datasources/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources/base.ts) - `BasePostgresDataSource`
- [`packages/connectors/src/relational/postgres/datasources/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources/common/types.ts) - PostgreSQL transaction types, `IsolationLevels`
- [`packages/connectors/src/relational/postgres/drivers/driver.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/drivers/driver.ts) - PostgreSQL connector types
- [`packages/connectors/src/relational/core/drivers/driver.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/drivers/driver.ts) - `IRelationalDriver`, `IRelationalConnection`, `IStatementResult`
- [`packages/connectors/src/relational/postgres/drivers/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/drivers) - `NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`

> [!IMPORTANT] Base vs. connectors
> - **Three layers.** Engine-neutral root at `packages/kernel/src/base/datasources/`; an engine-neutral relational tier at `packages/connectors/src/relational/core/datasources/`; one branch per engine below it (`relational/postgres`, `relational/sqlite`, `search/typesense`, `search/meilisearch`).
> - **`AbstractDataSource` has no SQL, no Drizzle, no `pool`.** Those arrive in the relational tier, not in the postgres branch. See [Connectors](/references/base/connectors) for the full architecture, the subpath exports, and how to add a new engine.
> - **Scope of this page.** The neutral contract plus the PostgreSQL branch in depth; see [Search & Typesense](/guides/core-concepts/persistent/search-typesense) for a search engine.

## Quick reference

| Class / interface | Purpose | Key members |
|---|---|---|
| `IDataSource` | Engine-neutral contract for all datasources | `name`, `settings`, `schema`, `getSchema()`, `getSettings()`, `configure()`, optional `close()` |
| `AbstractDataSource` | Engine-neutral base implementation with logging | Extends `BaseHelper`; `getCapabilities()`, `beginTransaction()`, `close()` have neutral defaults |
| `AbstractRelationalDataSource` | Engine-neutral SQL root; a raw-SQL engine extends it | Constructor, `connector`, `client`, `driver`, the whole driver seam |
| `BaseRelationalDataSource` | Engine-neutral SQL base | Abstract `getConnectionString()` and dialect/executor, schema auto-discovery, `beginTransaction()`, `getCapabilities() -> { transactions: true }` |
| `AbstractPostgresDataSource` | Postgres binding of the tier | Supplies `PostgresQueryDialect` and `PostgresQueryExecutor`; narrows `Client` to `Pool` |
| `BasePostgresDataSource` | Concrete class to extend for PostgreSQL | Supplies `BEGIN TRANSACTION ISOLATION LEVEL` and attaches `isolationLevel` |
| `IConnectorDriver` | What every driver supplies | `createConnector()`, `getClient()`, `end()` |
| `IRelationalDriver` | `IConnectorDriver` plus connection acquisition | adds `acquire()` |
| `IRelationalConnection` | One dedicated physical connection, for one transaction | `connector`, `execute()`, `query()`, `release()` |
| `ITransaction` | Engine-neutral transaction contract | `isActive`, `commit()`, `rollback()` (no `connector` field) |
| `IDatabaseTransaction` | PostgreSQL transaction object | Extends `ITransaction`, adds `connector`, `isolationLevel` |
| `IsolationLevels` | Isolation level constants (PostgreSQL) | `READ_COMMITTED`, `REPEATABLE_READ`, `SERIALIZABLE` |

By default `AbstractDataSource.getCapabilities()` returns `{ transactions: false }`, `beginTransaction()` calls `ApplicationError.throwNotSupported(...)`, and `close()` releases nothing. `BaseDataSource` is a compatibility alias re-exporting `BasePostgresDataSource`.

## `IDataSource` interface

Engine-neutral contract implemented by every datasource in the framework, regardless of engine.

`Source ->` [`packages/kernel/src/base/datasources/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/datasources/common/types.ts)

```typescript
interface IDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
> extends IConfigurable<ConfigurableOptions> {
  name: string;
  settings: Settings;
  schema: Schema;

  getSettings(): Settings;
  getSchema(): Schema;

  close?(): Promise<void>;
}
```

### Type parameters

| Type parameter | Default | Description |
|---|---|---|
| `Settings` | `{}` | Connection configuration type (host, port, etc.) |
| `Schema` | `TAnyDataSourceSchema` | Combined schema type; the shape depends on the connector |
| `ConfigurableOptions` | `{}` | Options passed to `configure()` |

`Schema` holds Drizzle tables for PostgreSQL and collection definitions for typesense.

### Members

| Member | Type | Description |
|---|---|---|
| `name` | `string` | Datasource name |
| `settings` | `Settings` | Configuration object |
| `schema` | `Schema` | Combined schema - auto-discovered or manual |
| `getSchema()` | `Schema` | Returns the combined schema |
| `getSettings()` | `Settings` | Returns connection settings |
| `configure(opts?)` | `TValueOrPromise<void>` | Initializes the underlying connection - inherited from `IConfigurable` |
| `close()` | `Promise<void>` | Optional. Releases what `configure()` opened |

`stop()` calls `close()` on every datasource the boot configured; a datasource without it is skipped.

> [!NOTE]
> `getCapabilities()` and `beginTransaction()` are not part of `IDataSource` - they are declared on `AbstractDataSource` (below), which every connector extends.

## `AbstractDataSource` (engine-neutral root)

Top-level abstract class extended by every engine. Extends `BaseHelper` for scoped logging. Contains **no SQL, no Drizzle, and no connection-pool members** - those are added by each connector.

`Source ->` [`packages/kernel/src/base/datasources/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/datasources/abstract.ts)

```typescript
abstract class AbstractDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
> extends BaseHelper implements IDataSource<Settings, Schema, ConfigurableOptions>
```

**Properties:**

| Property | Type | Visibility | Description |
|---|---|---|---|
| `name` | `string` | public | Datasource identifier |
| `settings` | `Settings` | public | Connection configuration |
| `schema` | `Schema` | public | Combined schema |

**Abstract methods** (must be implemented by connectors):

| Method | Return type | Description |
|---|---|---|
| `configure(opts?)` | `TValueOrPromise<void>` | Initialize the underlying connection. The **only** abstract member of the neutral root |

`getConnectionString()` is not part of the neutral root. It is declared on `BaseRelationalDataSource` (see below).

**Concrete methods** (defaults, overridable by connectors):

| Method | Return type | Default behavior |
|---|---|---|
| `getSettings()` | `Settings` | Returns `this.settings` |
| `getSchema()` | `Schema` | Returns `this.schema`; throws if not initialized |
| `getCapabilities()` | `IDataSourceCapabilities` | Returns `{ transactions: false }` |
| `beginTransaction(opts?)` | `Promise<ITransaction>` | Throws HTTP 501 through `ApplicationError.throwNotSupported(...)` |
| `close()` | `Promise<void>` | Resolves at once; the root holds no connection |

The `normalized.code` of the 501 resolves to `'core.not_supported'`. The search datasources keep the default `close()`.

**Protected helpers:**

| Method | Description |
|---|---|
| `getBoundModelClasses()` | Returns the model classes bound to this datasource via `@repository` metadata, read from `MetadataRegistry` |
| `discoverDefinitions({ read, label })` | Walks the bound model classes and returns a name-keyed registry of what `read` returns |

`discoverDefinitions` skips undefined reads, throws on duplicate names, and honors `autoDiscovery: false`. It is the shared plumbing every connector's own `discoverSchema()`-equivalent builds on.

> [!NOTE] NotSupported convention
> Every capability an engine does not implement - transactions, row-level locking, an isolation level SQLite has no concept of - uses the same `ApplicationError.throwNotSupported({ scope, feature })` ([`packages/inversion/src/modules/error/app-error.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/app-error.ts)). It produces a consistent `501 Not Implemented` whose `normalized.code` resolves to `'core.not_supported'`. This is how a connector signals "not applicable to this engine" instead of silently no-op-ing. It writes no log line: code that catches the error logs it if it wants one.

### `IDataSourceCapabilities`

```typescript
interface IDataSourceCapabilities {
  transactions: boolean;
}
```

`BaseRelationalDataSource` overrides `getCapabilities()` to return `{ transactions: true }`. That override sits on the engine-neutral class, not on `BasePostgresDataSource`, which is why SQLite gets transactions from the same line. The search datasources inherit the neutral default (`{ transactions: false }`).

## The relational chain: five classes, not two

`Source ->` [`packages/connectors/src/relational/core/datasources/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/datasources), [`packages/connectors/src/relational/postgres/datasources/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources)

```
AbstractDataSource                 (@venizia/ignis-kernel)
└── AbstractRelationalDataSource   (@venizia/ignis-connectors/relational) - driver seam
    └── BaseRelationalDataSource   (@venizia/ignis-connectors/relational) - discovery, transactions
        ├── AbstractPostgresDataSource (@venizia/ignis-connectors/postgres) - dialect, executor
        │   └── BasePostgresDataSource (@venizia/ignis-connectors/postgres) - BEGIN, isolation levels
        └── AbstractSqliteDataSource   (@venizia/ignis-connectors/sqlite)
            └── BaseSqliteDataSource   (@venizia/ignis-connectors/sqlite)
```

None of these is an alias of another. `@venizia/ignis-connectors/postgres` does not re-export the two neutral names, so `import { BaseRelationalDataSource } from '@venizia/ignis-connectors/postgres'` does not resolve - use `@venizia/ignis-connectors/relational`.

### `AbstractRelationalDataSource`

Extends `AbstractDataSource` with the connector, the driver seam and the constructor. It has no SQL members and no transactions, and it does not implement `IRelationalDataSource`. A [raw SQL engine](/guides/core-concepts/persistent/raw-sql) extends it directly.

```typescript
abstract class AbstractRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
  TDriver extends IConnectorDriver<TConnector, unknown> = IConnectorDriver<TConnector, Client>,
> extends AbstractDataSource<Settings, Schema, ConfigurableOptions>
```

**Additional properties:**

| Property | Type | Visibility | Description |
|---|---|---|---|
| `connector` | `TConnector` | public, optional | What the driver builds: a Drizzle instance on Postgres and SQLite |
| `client` | `Client` | protected, optional | The raw driver client `configure()` builds |
| `driver` | `TDriver` | protected, optional | The connection driver, built lazily or by `useDriver()` |

The postgres branch binds `connector` to `TRelationalConnector<Schema>`, a `PgDatabase`; SQLite binds it to an async `BaseSQLiteDatabase`. `client` is a `pg.Pool`, a postgres-js `Sql`, a `PGlite` or a libsql `Client`. Assigning it is enough: `wireDriverFromMetadata()` instantiates the `@datasource({ driver })` class over it on first use, and `client` is absent once `useDriver()` wired a driver instead.

The fourth generic, `Client`, is what lets a postgres-js datasource declare `Client = Sql` and keep `getClient()` honestly typed. `AbstractPostgresDataSource` defaults it to `Pool`.

**Concrete methods:**

| Method | Return type | Description |
|---|---|---|
| `getConnector()` | `TConnector` | Wires the driver on first use (via `wireDriverFromMetadata()`), then returns `this.connector` |
| `getClient()` | `Client` | Raw driver client escape hatch; throws if neither a driver nor a client is set |
| `onSecretRotated(opts)` | `Promise<void>` | Applies rotated credentials and rebuilds the driver, connector and client on a fresh pool |
| `close()` | `Promise<void>` | Ends the connection through the driver's `end()` |

Concrete method details:

- `getClient()` is `pg.Pool` for node-postgres and `Sql` for postgres-js. It reads `this.driver.getClient()` if a driver is resolved, else `this.client` directly.
- `onSecretRotated()` calls `this.configure()`, constructs a new driver from the class `resolveDriverClass()` returns and a connector from it, then drains the old client once the new ones are in place. On a datasource that opens on first use and is not open yet, it only changes the settings. See [Secrets & Vault](/guides/core-concepts/secrets-vault).
- `close()` wires the driver first when nothing has queried yet. PGlite's `end()` also clears the exit status it plants on the host. A client no driver can wrap is drained with `drainClient()`. It runs once: every later call returns the first call's promise. No client means nothing to close.

**Protected methods:**

| Method | Description |
|---|---|
| `wireDriverFromMetadata()` | Idempotent, lazy: wires the driver and connector on first use |
| `resolveDriver()` | Calls `wireDriverFromMetadata()`, then returns `this.driver`. Throws when there is none, as when `this.connector` was assigned by hand |
| `useDriver({ driver, schema? })` | Assigns `this.driver` **and** builds `this.connector` from it in one step |
| `drainClient({ client })` | Shuts a client down with whichever verb its engine uses |
| `mapSecretToSettings({ secret })` | Maps Vault's `{ username, password }` secret to `pg`'s `{ user, password }` settings |

- `wireDriverFromMetadata()`: if `this.connector` already exists, it does nothing. If `this.driver` exists but `this.connector` does not, it builds the connector from it. Otherwise it reads the class named in `@datasource({ driver })` from `MetadataRegistry`, instantiates it over `this.client`, and calls `useDriver()`. It throws if neither `client` nor `driver` is set, or if the named `driver` metadata is not a class. A string, historically valid for search engines, is rejected with a message pointing at `NodePostgresDriver`.
- `useDriver()`: the two-step form (driver set, connector forgotten) is unrepresentable. `schema` defaults to `getSchema()`. It is the public escape hatch for a custom or third-party driver, bypassing `@datasource({ driver })` entirely.
- `drainClient()`: `end()` on `pg.Pool` and postgres-js, `close()` on PGlite and libsql. It probes for the verb rather than type-testing, so this tier names no engine.

> [!NOTE] Driver seam
> - **Class, not a string.** `@datasource({ driver })` names the driver **class** (`NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`, `LibSqlDriver`). A driver-name string cannot carry the client package into the app's bundle - only a real class reference can.
> - **`configure()` only assigns `this.client`.** The protected `wireDriverFromMetadata()` (called internally by `getConnector()`/`resolveDriver()`) instantiates the named class over it and builds `this.connector`, lazily and idempotently.
> - **Where the drivers live.** Every client package is an optional peer dependency. The concrete drivers live at `@venizia/ignis-connectors/postgres/node-postgres`, `@venizia/ignis-connectors/postgres/postgres-js`, `@venizia/ignis-connectors/postgres/pglite` and `@venizia/ignis-connectors/sqlite/libsql`, with Supabase support at `@venizia/ignis-connectors/postgres/supabase`. See [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers).

### `BaseRelationalDataSource`

Extends `AbstractRelationalDataSource` with **schema auto-discovery**, opening on first use, and a real `beginTransaction()` backed by the driver. Engine-neutral: this is where transactions become available to every SQL engine. Its driver is an `IRelationalDriver`, so `acquire()` is required here.

`Source ->` [`packages/connectors/src/relational/core/datasources/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/datasources/base.ts)

```typescript
abstract class BaseRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
>
  extends AbstractRelationalDataSource<
    Settings,
    Schema,
    ConfigurableOptions,
    Client,
    TConnector,
    IRelationalDriver<TConnector>
  >
  implements IRelationalDataSource<Settings, Schema, ConfigurableOptions, Client, TConnector>
```

**Abstract methods:**

| Method | Return type | Description |
|---|---|---|
| `getConnectionString()` | `TValueOrPromise<string>` | Return the connection URL |
| `getQueryDialect()` | `IRelationalQueryDialect` | Supplied by each engine branch - `PostgresQueryDialect`, `SqliteQueryDialect` |
| `getQueryExecutor()` | `IRelationalQueryExecutor<TConnector>` | Supplied by each engine branch - `PostgresQueryExecutor`, `SqliteQueryExecutor` |
| `buildBeginStatement(opts?)` | `string` | Protected: the one place the BEGIN wording is engine vocabulary |

### `AbstractPostgresDataSource` and `BasePostgresDataSource`

`Source ->` [`packages/connectors/src/relational/postgres/datasources/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources/abstract.ts), [`packages/connectors/src/relational/postgres/datasources/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/datasources/base.ts)

```typescript
abstract class AbstractPostgresDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = Pool,
> extends BaseRelationalDataSource<
  Settings,
  Schema,
  ConfigurableOptions,
  Client,
  TRelationalConnector<Schema>
>

abstract class BasePostgresDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = Pool,
> extends AbstractPostgresDataSource<Settings, Schema, ConfigurableOptions, Client>
```

`AbstractPostgresDataSource` supplies `getQueryDialect()` and `getQueryExecutor()` as process-wide singletons, and pins `TConnector` to a Drizzle `PgDatabase`. `BasePostgresDataSource` supplies `buildBeginStatement()` and attaches `isolationLevel` to the transaction handle, validating the level before it reaches the SQL string.

> [!TIP] Naming
> `BasePostgresDataSource` is the class to extend for Postgres. `import { BaseDataSource } from '@venizia/ignis'` (or `@venizia/ignis-connectors/postgres`) resolves to the exact same class via a re-export in `connectors/postgres/datasources/index.ts`, so existing code is unaffected. `BaseRelationalDataSource` is a **different, wider** class and is not published on the postgres subpath.

#### Key features

| Feature | Description |
|---|---|
| Schema auto-discovery | Schema is automatically built from registered `@repository` decorators |
| Manual override | You can pass `schema` in the constructor for full control |
| Built-in transaction support | `beginTransaction()` acquires its connection from the resolved driver |

`BaseRelationalDataSource` overrides `getCapabilities()` to return `{ transactions: true }`.

> [!TIP]
> Set `autoDiscovery: false` in the `@datasource` decorator to disable automatic schema discovery, when you want to provide the schema manually.

### Constructor options

```typescript
constructor(opts: {
  name: string;      // DataSource name (usually the class name)
  config: Settings;  // Database connection settings
  schema?: Schema;   // Optional - auto-discovered if not provided
})
```

### Schema auto-discovery

When a model is bound via `@repository({ model: YourModel, dataSource: YourDataSource })`, the framework automatically:

1. Registers the model-datasource binding in `MetadataRegistry`
2. When `getSchema()` is called and `this.schema` is not already set, calls `discoverSchema()`
3. `discoverSchema()` queries `MetadataRegistry.getInstance().datasources.schema({ dataSource })` for every model bound to this datasource and merges their tables and relations into a single schema object

This means tables and relations never need to be manually merged in the datasource constructor.

### Configuration flow

1. **Your DataSource's `constructor` runs.** You call `super()` with `name` and `config`. Schema is auto-discovered from `@repository` bindings unless `schema` is provided manually.
2. **`Application.registerDataSources()` runs during startup.** The application fetches your datasource instance from the DI container and calls `configure()` on it.
3. **Your `configure()` method runs.** Its only job is to create the raw client and assign it to `this.client`. `getConnector()`/`beginTransaction()` lazily instantiate the class named in `@datasource({ driver })` over it and build the Drizzle connector. `configure()` never touches `this.connector` directly.

### Example implementations

#### Pattern 1: auto-discovery (recommended)

```typescript
// src/datasources/postgres.datasource.ts
import { datasource, TValueOrPromise } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { Pool } from 'pg';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IDataSourceConfigs> {
  private readonly protocol = 'postgresql';

  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.getRequired('APP_ENV_POSTGRES_HOST'),
        port: AppEnvs.getRequired('APP_ENV_POSTGRES_PORT', {
          transform: raw => Parser.toNumber({ input: raw }),
        }),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
        ssl: false,
      },
      // NO schema property - auto-discovered from @repository bindings.
    });
  }

  override configure(): TValueOrPromise<void> {
    const schema = Object.keys(this.getSchema());
    this.logger.debug(
      '[configure] Auto-discovered schema | Schema + Relations (%s): %o',
      schema.length,
      schema,
    );

    // That is all - the base class wires the driver + connector from @datasource({ driver }).
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `${this.protocol}://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

With this pattern, defining repositories is enough for `PostgresDataSource.schema` to include their tables and relations:

```typescript
@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof User.schema> {}

@repository({ model: Configuration, dataSource: PostgresDataSource })
export class ConfigurationRepository extends DefaultCRUDRepository<typeof Configuration.schema> {}
```

#### Pattern 2: manual schema (full control)

```typescript
import { datasource, TValueOrPromise } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { Pool } from 'pg';
import { User, userTable, userRelations } from '@/models/user.model';
import { Configuration, configurationTable, configurationRelations } from '@/models/configuration.model';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IDataSourceConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST') ?? 'localhost',
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: raw => Parser.toNumber({ input: raw }),
          defaultValue: 5432,
        }),
        database: AppEnvs.get('APP_ENV_POSTGRES_DATABASE') ?? 'mydb',
        user: AppEnvs.get('APP_ENV_POSTGRES_USERNAME') ?? 'postgres',
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
      // Manually provide schema using spread syntax.
      schema: {
        // The key is the model's name: `@model({ name })`, else the class name.
        User: userTable,
        Configuration: configurationTable,
        ...userRelations.relations,
        ...configurationRelations.relations,
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    // Manually-provided schema is used as-is by the connector the base class builds from this.client.
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

> [!IMPORTANT]
> `configure()` must leave the datasource with a way to reach the database. Either assign the raw client to `this.client`, paired with naming the driver class in `@datasource({ driver })`. Or wire a driver directly with `this.useDriver({ driver })` for a custom or third-party driver. `getConnector()`/`beginTransaction()` resolve the driver lazily from whichever you provided. With neither, `wireDriverFromMetadata()` throws `No driver and no client`.

### `@datasource` decorator

`Source ->` [`packages/kernel/src/base/metadata/persistents/datasource.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/metadata/persistents/datasource.ts)

```typescript
@datasource({
  driver: NodePostgresDriver,   // Driver CLASS (relational), or a driver-name string (search)
  autoDiscovery?: true,         // Optional - defaults to true
})
```

| Option | Type | Default | Description |
|---|---|---|---|
| `driver` | `TDataSourceDriverClass` | - | The driver **class**, imported from its own subpath. Omit it for a search datasource |
| `autoDiscovery` | `boolean` | `true` | Enable/disable schema auto-discovery |

The driver class is `NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver` or `LibSqlDriver`. A relational datasource never takes a driver-name string: a class reference is the only thing that carries the client package into the app's bundle. A search datasource omits it, because `extends TypesenseDataSource` already names the engine and carries `typesense` into the bundle.

`autoDiscovery: false` makes `discoverSchema()`/`discoverDefinitions()` return an empty object instead of querying `MetadataRegistry`.

### Abstract methods (extending `BasePostgresDataSource`)

| Method | Return type | Description |
|---|---|---|
| `configure(opts?)` | `TValueOrPromise<void>` | Initialize the client: set `this.client`, or call `this.useDriver()` |
| `getConnectionString()` | `TValueOrPromise<string>` | Return the database connection string |

The base class wires the driver and Drizzle connector from `@datasource({ driver })` once `this.client` is set. Call `this.useDriver()` directly for a custom driver.

### Helper methods

| Method | Description |
|---|---|
| `getSchema()` | Returns the schema, auto-discovering via `discoverSchema()` if not manually provided |
| `getSettings()` | Returns connection settings |
| `getConnector()` | Returns the Drizzle connector, wiring the driver first if needed |
| `hasDiscoverableModels()` | Returns `true` if there are models registered for this datasource via `@repository` |

### Protected methods

| Method | Description |
|---|---|
| `discoverSchema()` | Builds one schema from every `@repository` binding that targets this datasource |

`discoverSchema()` queries `MetadataRegistry`, then calls `datasources.schema()` to merge tables and relations. It returns `{}` when `autoDiscovery: false`.

## Driver interface

`Source ->` [`packages/connectors/src/relational/core/drivers/driver.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/drivers/driver.ts)

`IRelationalDriver` owns connection acquisition and the raw control statements (`BEGIN`/`COMMIT`/`ROLLBACK`) - the only two places the connector is hard-wired to a specific client library.

```typescript
interface IRelationalDriver<TConnector, Client = unknown> {
  createConnector(opts: { schema: TAnyDataSourceSchema }): TConnector;
  acquire(opts: { schema: TAnyDataSourceSchema }): Promise<IRelationalConnection<TConnector>>;
  getClient(): Client;
  end(): Promise<void>;
}

interface IRelationalConnection<TConnector> {
  connector: TConnector;
  execute(opts: { statement: string }): Promise<IStatementResult>;
  query<R>(opts: { statement: string }): Promise<Array<R>>;
  release(opts?: { destroy?: boolean }): void;
}

interface IStatementResult {
  count: number;
}
```

> [!IMPORTANT] The first generic is the connector, not the schema
> `IRelationalDriver` and `IRelationalConnection` are parameterized by the **connector** type. The schema parameter on `createConnector()`/`acquire()` is always the base `TAnyDataSourceSchema`. Each engine narrows the pair into its own aliases, and those are the ones carrying `Schema`: `TRelationalDriver<Schema, Client>` / `TRelationalConnection<Schema>` for Postgres, `TSqliteDriver<Schema, Client>` / `TSqliteConnection<Schema>` for SQLite. Write a custom driver against the neutral interface, and declare it with the engine alias.

| Member | Description |
|---|---|
| `createConnector({ schema })` | Builds the pooled Drizzle connector - what `wireDriverFromMetadata()` assigns to `this.connector` |
| `acquire({ schema })` | Checks out one dedicated connection for an explicit transaction |
| `getClient()` | Raw client escape - `pg.Pool` for node-postgres, `Sql` for postgres-js |
| `end()` | Closes the underlying client/pool |
| `IRelationalConnection.execute({ statement })` | Runs a control statement verbatim; returns the affected-row `count` |
| `IRelationalConnection.query({ statement })` | Rows from a verbatim statement, with no Drizzle schema |
| `IRelationalConnection.release({ destroy? })` | Returns the connection to the pool, or discards it when `destroy: true` |

`acquire()` returns a connector bound to that connection plus `execute()`, `query()` and `release()`.

- `execute()` is never parameterized: `BEGIN TRANSACTION ISOLATION LEVEL $1` is not valid SQL.
- `query()` serves callers with no Drizzle schema to query through; the migration ledger is the one in-tree case. It is unparameterized too, because placeholder syntax is not portable (`$1` on Postgres, `?` on SQLite), so a caller needing a value must prove it is a literal.
- `release({ destroy: true })` is required after a failed `COMMIT` or `ROLLBACK`, since the session may still hold an open transaction.

Four concrete drivers ship today, all satisfying `IRelationalDriver` and all proven by the same conformance suite:

| Driver | Subpath | Package | Notes |
|---|---|---|---|
| `NodePostgresDriver` | `@venizia/ignis-connectors/postgres/node-postgres` | `pg` | Rejects a client without `connect()` **and** `totalCount` (pool accounting) - catches a bare `pg.Client` |
| `PostgresJsDriver` | `@venizia/ignis-connectors/postgres/postgres-js` | `postgres` | Rejects a client without `reserve()` **and** `unsafe()` - catches a `pg.Pool` passed to the wrong driver |
| `PGliteDriver` | `@venizia/ignis-connectors/postgres/pglite` | `@electric-sql/pglite` | Postgres compiled to WASM, in-process; reports PostgreSQL 18.x |
| `LibSqlDriver` | `@venizia/ignis-connectors/sqlite/libsql` | `@libsql/client` | `:memory:`, a local file, remote Turso and embedded replicas; one-slot pool |

`PGliteDriver` reports PostgreSQL 18.x, so the dialect works unchanged. It has one session, so `acquire()` hands out a one-slot pool. `LibSqlDriver` has an async result kind, so it never blocks the event loop.

- **PGlite and libsql hold one session.** A `createConnector()` write runs **inside** any open transaction and dies with its `ROLLBACK`. Under concurrency, write through `acquire()`. Both drivers time an unreleased slot out after 30 seconds, turning a leaked transaction into a named error instead of a hung process.
- **Driver asymmetry, deliberate.** After a failed `COMMIT`, `pg` can destroy the poisoned connection (`release(err)`). postgres-js has no destroy semantics - `ReservedSql.release()` takes no argument - so it returns the connection to the pool regardless.
- **Every driver accepts the same call.** `IRelationalConnection.release({ destroy: true })` is accepted by all of them and honored by the ones that can. See [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers) for the full driver comparison and Supabase's transaction-pooler requirements.

## Connector types

`Source ->` [`packages/connectors/src/relational/postgres/drivers/driver.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/drivers/driver.ts)

| Type | Description |
|---|---|
| `TRelationalConnector<Schema>` | Canonical connector type; use it in new code |
| `TAnyConnector<Schema>` | Alias of `TRelationalConnector<Schema>` |
| `TAnyDataSourceSchema` | Base type for all schema objects, shared across engines |

`TRelationalConnector` is a Drizzle `PgDatabase` that **every** pg driver (`node-postgres`, `postgres-js`) satisfies. `TAnyDataSourceSchema` is `Record<string, any>`, defined in `packages/kernel/src/base/datasources/common/types.ts`.

### `DataSourceDrivers`

`Source ->` [`packages/kernel/src/base/datasources/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/datasources/common/types.ts)

An identity-only const-class - the engine actually used is chosen by which driver **class** `@datasource({ driver })` names, not by this constant. `DataSourceDrivers` is read by nothing else in `src`; it never routes connector configuration.

```typescript
class DataSourceDrivers {
  // Relational - PGlite is a Postgres DRIVER (Postgres compiled to WASM), not a separate engine.
  static readonly NODE_POSTGRES = 'node-postgres';
  static readonly POSTGRES_JS = 'postgres-js';
  static readonly PGLITE = 'pglite';
  static readonly LIBSQL = 'libsql';

  // Search
  static readonly TYPESENSE = 'typesense';
  static readonly MEILISEARCH = 'meilisearch';

  static readonly RELATIONAL_SCHEME_SET: Set<string>;
  static readonly SEARCH_SCHEME_SET: Set<string>;
  static readonly SCHEME_SET: Set<string>;

  static isValid(value: string): boolean;
}
```

| Member | Value | Family |
|---|---|---|
| `NODE_POSTGRES` | `'node-postgres'` | relational |
| `POSTGRES_JS` | `'postgres-js'` | relational |
| `PGLITE` | `'pglite'` | relational |
| `LIBSQL` | `'libsql'` | relational |
| `TYPESENSE` | `'typesense'` | search |
| `MEILISEARCH` | `'meilisearch'` | search |
| `RELATIONAL_SCHEME_SET` | the four relational values | - |
| `SEARCH_SCHEME_SET` | the two search values | - |
| `SCHEME_SET` | all six | - |
| `isValid(value)` | `SCHEME_SET.has(value)` | - |

> [!NOTE]
> These remain valid `TDataSourceDriver` string values. But `@datasource({ driver })` on a **relational** datasource no longer accepts them - it takes the driver class instead (see [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers)). Search connectors (`TYPESENSE`, `MEILISEARCH`) still take the driver-name string form. `extends TypesenseDataSource` already names the engine, and that is what carries the client into the bundle.

## Transaction support

Only engines that declare `getCapabilities().transactions === true` implement real transactions - every relational datasource, Postgres and SQLite alike, because the override sits on the shared `BaseRelationalDataSource`. Calling `beginTransaction()` on a search datasource throws `NotSupported` (HTTP 501).

SQLite has no isolation levels - every SQLite transaction is serializable - so it takes a `beginMode` from `SqliteBeginModes` (`DEFERRED`, `IMMEDIATE`, `EXCLUSIVE`, defaulting to `IMMEDIATE`) where Postgres takes an `isolationLevel`. Passing an `isolationLevel` to a SQLite datasource throws `NotSupported` with a message naming the modes.

### How it works

The loop lives on `BaseRelationalDataSource.beginTransaction()`; only the BEGIN wording comes from the engine:

1. Resolves a driver (via `resolveDriver()`) and calls `driver.acquire({ schema })` to check out a dedicated physical connection
2. Executes whatever `buildBeginStatement()` returns on that connection - `BEGIN TRANSACTION ISOLATION LEVEL <level>` on Postgres, `BEGIN <mode>` on SQLite
3. On a failed `BEGIN`, destroys the connection (`release({ destroy: true })`) and rethrows - it is never leaked back to the pool in an unknown state
4. Returns a transaction object exposing `isActive`, `commit()`, `rollback()`, and the connection-scoped `connector`. `BasePostgresDataSource` then attaches `isolationLevel`, producing an `IDatabaseTransaction`

- **Shared `end()`.** `commit()`/`rollback()` share one end path, `TransactionLifecycle.end()`. It flips `isActive` to `false` **before** issuing the statement, so a commit racing a rollback cannot double-release the same connection, then runs `COMMIT`/`ROLLBACK`.
- **Outcome handling.** On success the connection is released back to the pool; on failure it is destroyed and the error is rethrown.

> [!WARNING] `commit()`/`rollback()` throw on failure
> - **A failed `COMMIT` or `ROLLBACK` throws** - a failed `COMMIT` never resolves as success.
> - **The poisoned connection is destroyed**, not returned to the pool, where the driver supports it. `node-postgres` can discard a connection; `postgres-js` has no destroy semantics and pools it anyway.
> - **Nest `rollback()` in its own `try...catch`.** It can throw and is normally called from a `catch`, so nesting keeps the rollback error from replacing the original cause.
> - **Calling `rollback()` twice is safe.** After a transaction already ended by failure, `rollback()` is a silent no-op, because it's already torn down.
> - **The canonical shape.** `catch { await tx.rollback(); throw error; }` always works. See [Transactions](/guides/core-concepts/persistent/transactions) and [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers).

### Neutral vs. PostgreSQL transaction types

The kernel declares the engine-neutral shape; the PostgreSQL branch narrows it with connection details.

```typescript
// packages/kernel/src/base/datasources/common/types.ts - engine-neutral
interface ITransaction {
  isActive: boolean;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

// packages/connectors/src/relational/postgres/datasources/common/types.ts - PostgreSQL
interface IDatabaseTransaction<Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema>
  extends ITransaction {
  connector: TRelationalConnector<Schema>;
  isolationLevel: TIsolationLevel;
}
```

| Type | Description |
|---|---|
| `ITransactionOptions` | Engine-neutral options, `{ isolationLevel?: string }` |
| `ITransaction` | Engine-neutral contract - `isActive`, `commit()`, `rollback()`. No `connector` field |
| `IDatabaseTransactionOptions` | PostgreSQL options; narrows `isolationLevel` to `TIsolationLevel` |
| `IDatabaseTransaction<Schema>` | PostgreSQL transaction object - extends `ITransaction` with `connector` and `isolationLevel` |
| `TIsolationLevel` | Union type: `'READ COMMITTED'` \| `'REPEATABLE READ'` \| `'SERIALIZABLE'` |
| `IsolationLevels` | Const-class with isolation level constants and validation |

`ITransactionOptions` is loose on purpose: isolation levels are engine vocabulary, not universal. `IDatabaseTransactionOptions` extends it.

> [!NOTE]
> `AbstractRepository` names its options type parameter `TOptions` in the kernel. `PostgresBaseRepository` rebinds it to `IDatabaseExtraOptions` so repository code bound to a PostgreSQL repository sees `IDatabaseTransaction` (with `connector`/`isolationLevel`) rather than the bare neutral `ITransaction`.

### Isolation levels

```typescript
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';

IsolationLevels.READ_COMMITTED   // 'READ COMMITTED' - default, prevents dirty reads
IsolationLevels.REPEATABLE_READ  // 'REPEATABLE READ' - consistent reads within the transaction
IsolationLevels.SERIALIZABLE     // 'SERIALIZABLE' - strictest isolation

IsolationLevels.isValid('READ COMMITTED'); // true
IsolationLevels.isValid('INVALID');        // false
```

> [!NOTE]
> `READ COMMITTED` is used when `beginTransaction()` is called without an `isolationLevel` option.

### Usage example

```typescript
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import { userTable, profileTable } from '@/schemas';

const transaction = await postgresDataSource.beginTransaction({
  isolationLevel: IsolationLevels.SERIALIZABLE,
});

try {
  await transaction.connector.insert(userTable).values({ name: 'Alice' });
  await transaction.connector.insert(profileTable).values({ userId: '...', bio: 'Hello' });

  await transaction.commit();
} catch (error) {
  // rollback() throws if ROLLBACK itself fails - nest it so it never replaces the original cause.
  try {
    await transaction.rollback();
  } catch (rollbackError) {
    console.error('Rollback failed | %s', rollbackError);
  }
  throw error;
}
```

> [!TIP]
> For most use cases, prefer `repository.beginTransaction()`, which provides a higher-level API. See [Repositories](/references/base/repositories/#run-inside-a-transaction).

This architecture keeps datasource configuration consistent. The fully-initialized Drizzle connector, aware of all schemas and relations, is available to repositories for querying.

## See also

- [DataSources overview](/references/base/datasources) - introduction and common tasks
- [Tutorial](/guides/core-concepts/persistent/datasources) - creating datasources step by step
- [Connectors](/references/base/connectors) - the base-vs-connector architecture, dual-door exports
- [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers) - node-postgres vs. postgres-js, Supabase presets
- [Repositories](/references/base/repositories/) - the data access layer that consumes a DataSource
- [Transactions](/guides/core-concepts/persistent/transactions) - multi-operation database transactions
- [SQLite](/guides/core-concepts/persistent/sqlite) - the SQLite branch, the libsql driver, and the begin modes
- [PGlite](/guides/core-concepts/persistent/pglite) - Postgres in WASM, in-process
- [Search & Typesense](/guides/core-concepts/persistent/search-typesense) - the typesense connector
- [Secrets & Vault](/guides/core-concepts/secrets-vault) - `onSecretRotated()` and credential rotation
