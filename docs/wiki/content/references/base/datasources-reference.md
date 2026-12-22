---
title: DataSources Full Reference
description: Complete reference for DataSourceRoot, IDataSource, AbstractDataSource, the relational tier, drivers, deferred open, and transactions
difficulty: intermediate
---

# DataSources Full Reference

Complete API reference for `DataSourceRoot`, `IDataSource`, `AbstractDataSource`, the relational tier (`AbstractRelationalDataSource` and `BaseRelationalDataSource`), engine branches, the driver seam, deferred open, and transaction entry points. For an introduction and common tasks, start with the [DataSources overview](/references/base/datasources).

> [!IMPORTANT] Layer separation
> IGNIS uses four datasource layers: `DataSourceRoot` (no DI, no SQL), `AbstractDataSource` (DI metadata lookup), the relational tier (`AbstractRelationalDataSource` and `BaseRelationalDataSource`), and one branch per engine (`relational/postgres`, `relational/sqlite`, `search/typesense`, `search/meilisearch`). See [Connectors](/references/base/connectors) for subpath exports and custom engines.

## Quick reference

| Class / interface | Purpose | Key members |
| :--- | :--- | :--- |
| `IDataSource` | Engine-neutral datasource contract | `name`, `settings`, `schema`, `configure()`, `close?()`, `ensureOpen?()` |
| `DataSourceRoot` | Root class with no DI import | `isDataSourceClass()`, deferred open, `getCapabilities()`, `beginTransaction()` |
| `AbstractDataSource` | DI-aware neutral base | Overrides `getOpenMode()` / `getOpenTimeoutMs()`; adds discovery helpers |
| `AbstractRelationalDataSource` | Neutral SQL root with driver seam | `connector`, `client`, `driver`, `isRelationalTransaction()`, `useDriver()` |
| `BaseRelationalDataSource` | Neutral SQL base with transactions | `getConnectionString()`, discovery, `beginTransaction()`, `supportsDeferredOpen()` |
| `AbstractPostgresDataSource` | Postgres dialect and executor | `PostgresQueryDialect`, `PostgresQueryExecutor`, `isDatabaseTransaction()` |
| `BasePostgresDataSource` | Concrete base for PostgreSQL | Builds `BEGIN TRANSACTION ISOLATION LEVEL`; attaches `isolationLevel` |
| `AbstractSqliteDataSource` | SQLite dialect and executor | `SqliteQueryDialect`, `SqliteQueryExecutor` |
| `BaseSqliteDataSource` | Concrete base for SQLite | Builds `BEGIN <mode>`; attaches `beginMode` (default `IMMEDIATE`) |
| `IConnectorDriver` | Base driver contract | `createConnector()`, `getClient()`, `end()` |
| `IRelationalDriver` | SQL driver contract | Adds `acquire()` and an optional `dialect` |
| `IRelationalConnection` | Dedicated connection for a transaction | `connector`, `execute()`, `query()`, `release()` |
| `ITransaction` | Neutral transaction contract | `isActive`, `commit()`, `rollback()` |
| `IDatabaseTransaction` | PostgreSQL transaction handle | Extends `IRelationalTransaction`; adds `isolationLevel` |
| `ISqliteTransaction` | SQLite transaction handle | Extends `IRelationalTransaction`; adds `beginMode` |

`BaseDataSource` is the same class as `BasePostgresDataSource`.

## `IDataSource` interface

Engine-neutral contract implemented by every datasource, regardless of engine.

```typescript
import type { IConfigurable, TValueOrPromise } from '@venizia/ignis-helpers';
import type { IDataSourceOpening, TAnyDataSourceSchema } from '@venizia/ignis-kernel';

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
  configure(opts?: ConfigurableOptions, opening?: IDataSourceOpening): TValueOrPromise<void>;

  isOpenDeferred?(): boolean;
  deferOpen?(opts: { options?: ConfigurableOptions }): void;
  ensureOpen?(): Promise<void>;
}
```

### Type parameters

| Type parameter | Default | Description |
| :--- | :--- | :--- |
| `Settings` | `{}` | Connection configuration type (host, port, URL) |
| `Schema` | `TAnyDataSourceSchema` | Combined schema type; shape depends on the connector |
| `ConfigurableOptions` | `{}` | Options passed to `configure()` |

### Members

| Member | Type | Description |
| :--- | :--- | :--- |
| `name` | `string` | Datasource name |
| `settings` | `Settings` | Configuration object |
| `schema` | `Schema` | Combined schema (auto-discovered or manual) |
| `getSchema()` | `Schema` | Returns the combined schema |
| `getSettings()` | `Settings` | Returns connection settings |
| `configure(opts?, opening?)` | `TValueOrPromise<void>` | Initializes the connection; receives `opening` handles |
| `close?()` | `Promise<void>` | Releases resources opened by `configure()` |
| `isOpenDeferred?()` | `boolean` | `true` when `@datasource({ open: { on: 'first-use' } })` is set |
| `deferOpen?(opts)` | `void` | Stores `configure()` options for deferred open without opening |
| `ensureOpen?()` | `Promise<void>` | Resolves once the datasource is open |

`application.stop()` calls `close()` on every datasource configured at boot, using `DataSourceCloseDefaults.TIMEOUT` (10 seconds) unless `dataSourceCloseTimeout` overrides it.

## Deferred open and `IDataSourceOpening`

`DataSourceOpenModes` defines `'start'` (default) and `'first-use'`. Configure it through `@datasource({ open })`.

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `on` | `'start' \| 'first-use'` | `'start'` | Open at boot or on first use |
| `timeout` | `IDuration` | `{ value: 60, unit: 'second' }` | Max wait for first-use open (`0` waits forever) |
| `timeoutMs` | `never` | not read | TypeScript refuses it; plain JavaScript silently ignores it. Use `timeout` |

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `DataSourceOpenModes.START` | `'start'` | Open during application startup |
| `DataSourceOpenModes.FIRST_USE` | `'first-use'` | Open on first call that awaits `ensureOpen()` |
| `DataSourceOpenDefaults.TIMEOUT` | `{ value: 60, unit: 'second' }` | Default first-use open timeout |
| `DataSourceCloseDefaults.TIMEOUT` | `{ value: 10, unit: 'second' }` | Default `close()` timeout during `stop()` |

On a datasource that opens on first use, `configure()` must use only its `opening` argument (`opening.beginTransaction()` included). The public `getConnector()` and `getClient()` throw; `beginTransaction()` and repository calls wait for the open that is running, which is this one, and fail after `open.timeout` (never, if it is `0`):

```typescript
import type { ITransaction, ITransactionOptions } from '@venizia/ignis-kernel';

interface IDataSourceOpening<
  TConnector = unknown,
  Client = unknown,
  TTransaction extends ITransaction = ITransaction,
  TTransactionOptions extends ITransactionOptions = ITransactionOptions,
> {
  getConnector(): TConnector;
  getClient(): Client;
  beginTransaction(opts?: TTransactionOptions): Promise<TTransaction>;
}
```

The relational tier narrows this to `TRelationalDataSourceOpening<TConnector, Client>` (exported from `@venizia/ignis-connectors/relational`), which types `beginTransaction()` to return `Promise<IRelationalTransaction<TConnector>>`.

## `DataSourceRoot` and `AbstractDataSource`

### `DataSourceRoot`

Root abstract class extending `BaseHelper` with no dependency-injection import. It holds `DATA_SOURCE_BRAND` (`Symbol.for('@venizia/ignis-kernel:abstract-data-source')`) so `DataSourceRoot.isDataSourceClass(value)` works across separate package copies.

| Member | Return type | Default behavior |
| :--- | :--- | :--- |
| `configure(opts?, opening?)` | `TValueOrPromise<void>` | Abstract; only abstract member on the root |
| `getSettings()` | `Settings` | Returns `this.settings` |
| `getSchema()` | `Schema` | Returns `this.schema`; throws if unset |
| `getCapabilities()` | `IDataSourceCapabilities` | Returns `{ transactions: false }` |
| `beginTransaction(opts?)` | `Promise<ITransaction>` | Throws HTTP 501 (`core.not_supported`) |
| `close()` | `Promise<void>` | Resolves immediately |
| `getOpenMode()` | `TDataSourceOpenMode` | Returns `'start'` |
| `isOpenDeferred()` | `boolean` | `getOpenMode() === 'first-use'` |
| `getOpenTimeoutMs()` | `number` | Returns `60000` (from `DataSourceOpenDefaults.TIMEOUT`) |
| `isOpen()` | `boolean` | Reflects deferred-open state and `isClosed()` |
| `isOpening()` | `boolean` | `true` while a deferred open is in flight |
| `isClosed()` | `boolean` | `true` once `close()` has begun |
| `deferOpen({ options? })` | `void` | Stores options if `supportsDeferredOpen()`, else throws |
| `ensureOpen()` | `Promise<void>` | Runs `configure()` once with timeout; rejects after `close()` |

Protected hooks on `DataSourceRoot`:

| Method | Default | Purpose |
| :--- | :--- | :--- |
| `supportsDeferredOpen()` | `false` | Override to `true` only when every entry awaits `ensureOpen()` |
| `createOpening()` | Throws 501 for each member | Builds the `opening` argument passed to `configure()` |
| `discardPartialOpen()` | No-op | Cleans up after a failed or timed-out `configure()` |
| `settleOpening()` | Waits for in-flight open | Called by `close()` so shutdown never races an open |

If a deferred open exceeds `timeout`, `ensureOpen()` rejects waiting callers with a timeout error and tracks the in-flight promise. When that abandoned attempt eventually settles, `discardPartialOpen()` cleans up what it built before another retry is allowed.

### `AbstractDataSource`

Extends `DataSourceRoot` and connects to `MetadataRegistry`:

| Member | Behavior |
| :--- | :--- |
| `getOpenMode()` | Reads `open.on` from `@datasource` metadata (default `'start'`) |
| `getOpenTimeoutMs()` | Reads `open.timeout` from `@datasource` metadata (default 60 s) |
| `getBoundModelClasses()` | Protected. Returns model classes bound via `@repository` |
| `discoverDefinitions({ read, label })` | Protected. Builds a name-keyed registry; honors `autoDiscovery: false` |

`discoverDefinitions()` skips undefined reads and throws on duplicate names across different model classes.

> [!NOTE] NotSupported convention
> Unsupported capabilities use `ApplicationError.throwNotSupported({ scope, feature })`, returning HTTP 501 with `normalized.code: 'core.not_supported'`. It writes no log line.

### `IDataSourceCapabilities`

```typescript
interface IDataSourceCapabilities {
  transactions: boolean;
}
```

`BaseRelationalDataSource` overrides `getCapabilities()` to return `{ transactions: true }`, enabling transactions for both PostgreSQL and SQLite. Search datasources report `transactions: false` (plus their own `search` flags) and inherit the 501 `beginTransaction()`.

## The relational hierarchy

```text
DataSourceRoot                      (@venizia/ignis-kernel)
└── AbstractDataSource              (@venizia/ignis-kernel)
    └── AbstractRelationalDataSource (@venizia/ignis-connectors/relational)
        └── BaseRelationalDataSource (@venizia/ignis-connectors/relational)
            ├── AbstractPostgresDataSource (@venizia/ignis-connectors/postgres)
            │   └── BasePostgresDataSource (@venizia/ignis-connectors/postgres)
            └── AbstractSqliteDataSource   (@venizia/ignis-connectors/sqlite)
                └── BaseSqliteDataSource   (@venizia/ignis-connectors/sqlite)
```

`@venizia/ignis-connectors/postgres` does not re-export `AbstractRelationalDataSource` or `BaseRelationalDataSource`; import them from `@venizia/ignis-connectors/relational`.

### `AbstractRelationalDataSource`

Adds the connector, driver seam, secret rotation, and safe shutdown. A raw SQL engine extends it directly.

```typescript
import type { IConnectorDriver } from '@venizia/ignis-connectors/relational';
import { AbstractDataSource, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';

abstract class AbstractRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
  TDriver extends IConnectorDriver<TConnector, unknown> = IConnectorDriver<TConnector, Client>,
> extends AbstractDataSource<Settings, Schema, ConfigurableOptions>
```

| Property | Type | Visibility | Description |
| :--- | :--- | :--- | :--- |
| `connector` | `TConnector` | public, optional | Built by the driver (Drizzle instance on PG/SQLite) |
| `client` | `Client` | protected, optional | Raw client assigned by `configure()` |
| `driver` | `TDriver` | protected, optional | Connection driver wired lazily or via `useDriver()` |

| Static / public method | Return type | Description |
| :--- | :--- | :--- |
| `isRelationalTransaction(tx)` | `tx is IRelationalTransaction<unknown>` | Type guard checking `'connector' in tx` |
| `getConnector()` | `TConnector` | Asserts open, wires driver lazily, returns `this.connector` |
| `getClient()` | `Client` | Asserts open, returns raw driver client or `this.client` |
| `onSecretRotated(opts)` | `Promise<void>` | Rebuilds client/driver/connector with rotated secret |
| `close()` | `Promise<void>` | Waits for open, ends driver once (cached promise) |

| Protected method | Description |
| :--- | :--- |
| `wireDriverFromMetadata()` | Lazy, idempotent: constructs driver class over `this.client` and calls `useDriver()` |
| `resolveDriverClass()` | Reads `@datasource({ driver })` class; throws if not a function |
| `resolveDriver()` | Calls `wireDriverFromMetadata()` and returns `this.driver`; throws if unset |
| `useDriver({ driver, schema? })` | Sets `this.driver` and builds `this.connector` in one step |
| `drainClient({ client })` | Calls `end()` (`pg`, `postgres-js`) or `close()` (`PGlite`, `libsql`) |
| `mapSecretToSettings({ secret })` | Maps `{ username, password }` to `{ user, password }` |

Key details:

- `wireDriverFromMetadata()` throws `No driver and no client | Assign this.client in configure(), or wire a custom driver with useDriver()` if neither `this.driver` nor `this.client` is set.
- `useDriver()` is a **protected** method for custom or third-party drivers bypassing `@datasource({ driver })`. `schema` defaults to `getSchema()`.
- `onSecretRotated()` only updates `this.settings` if a deferred-open datasource has not opened yet. When open, it builds and wires the new pool before swapping references and draining the old pool.
- `close()` runs once and returns the same promise on subsequent calls. For `PGlite`, `end()` also clears the WASM host exit status.

### `BaseRelationalDataSource`

Adds schema auto-discovery, `supportsDeferredOpen() === true`, query dialect/executor ports, and `beginTransaction()` backed by `IRelationalDriver.acquire()`.

```typescript
import type { TValueOrPromise } from '@venizia/ignis-helpers';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '@venizia/ignis-connectors/relational';

abstract class BaseRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
>
```

| Abstract method | Visibility | Return type | Description |
| :--- | :--- | :--- | :--- |
| `getConnectionString()` | public | `TValueOrPromise<string>` | Returns the database connection URL or path |
| `getQueryDialect()` | public | `IRelationalQueryDialect` | Engine dialect (`PostgresQueryDialect`, `SqliteQueryDialect`) |
| `getQueryExecutor()` | public | `IRelationalQueryExecutor<TConnector>` | Engine executor (`PostgresQueryExecutor`, `SqliteQueryExecutor`) |
| `buildBeginStatement(opts?)` | protected | `string` | Engine-specific `BEGIN` SQL string |

### Engine branches

- **`AbstractPostgresDataSource`:** supplies singleton `PostgresQueryDialect` and `PostgresQueryExecutor`, defaults `Client` to `pg.Pool`, pins `TConnector` to `TRelationalConnector<Schema>`, and adds `static isDatabaseTransaction(tx)`.
- **`BasePostgresDataSource`:** validates `isolationLevel` against `IsolationLevels`, emits `BEGIN TRANSACTION ISOLATION LEVEL <level>`, and attaches `isolationLevel` to produce `IDatabaseTransaction<Schema>`.
- **`AbstractSqliteDataSource` / `BaseSqliteDataSource`:** supplies SQLite dialect/executor, reads `settings.url` in `getConnectionString()`, validates `beginMode` against `SqliteBeginModes` (default `IMMEDIATE`), emits `BEGIN <mode>`, throws HTTP 501 if `isolationLevel` is passed, and attaches `beginMode` to produce `ISqliteTransaction<Schema>`.

## Schema auto-discovery and constructor

```typescript
constructor(opts: {
  name: string;
  config: Settings;
  schema?: Schema;
})
```

`getSchema()` populates `this.schema` lazily on first call via `discoverSchema()` when `this.schema` is unset. `discoverSchema()` performs four steps:

1. Returns `{}` immediately when `@datasource({ autoDiscovery: false })` is set.
2. Calls `MetadataRegistry.getInstance().datasources.schema({ dataSource })`: maps each model to `schema[model.name]` and relations to `relations[\`${model.name}Relations\`]`. Throws HTTP 500 if two different tables share the same model name.
3. Calls `VirtualColumns.assertEntry()` on every bound table model so models reached only through `include` are validated.
4. Calls `RelationPairing.inspect()` on the merged schema: throws on any fatal unpaired inverse `one()`, warns on other unpaired relations, and logs debug messages for relations pointing outside this datasource.

### Configuration flow

1. Constructor calls `super({ name, config, schema? })`.
2. Application boot calls `configure(opts, opening)` for `open: { on: 'start' }`, or `deferOpen({ options })` for `open: { on: 'first-use' }`.
3. `configure()` assigns `this.client` (or calls `this.useDriver()`).
4. First `getConnector()` or `beginTransaction()` call lazily wires the driver and builds `this.connector`.

### Example: auto-discovery

```typescript
import { datasource } from '@venizia/ignis';
import type { TValueOrPromise } from '@venizia/ignis';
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
    });
  }

  override configure(): TValueOrPromise<void> {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

### Example: manual schema

```typescript
import { datasource } from '@venizia/ignis';
import type { TValueOrPromise } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { Pool } from 'pg';
import { configurationRelations, configurationTable, userRelations, userTable } from '#src/models';

@datasource({ driver: NodePostgresDriver, autoDiscovery: false })
export class ManualPostgresDataSource extends BasePostgresDataSource<{
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}> {
  constructor() {
    super({
      name: ManualPostgresDataSource.name,
      config: {
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST', { defaultValue: 'localhost' }),
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: raw => Parser.toNumber({ input: raw }),
          defaultValue: 5432,
        }),
        database: AppEnvs.get('APP_ENV_POSTGRES_DATABASE', { defaultValue: 'mydb' }),
        user: AppEnvs.get('APP_ENV_POSTGRES_USERNAME', { defaultValue: 'postgres' }),
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
      schema: {
        User: userTable,
        Configuration: configurationTable,
        UserRelations: userRelations.relations,
        ConfigurationRelations: configurationRelations.relations,
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

> [!IMPORTANT]
> `configure()` must assign `this.client` (paired with `@datasource({ driver })`) or call `this.useDriver({ driver })`. Otherwise `wireDriverFromMetadata()` throws `No driver and no client | Assign this.client in configure(), or wire a custom driver with useDriver()`.

### `@datasource` decorator

```typescript
@datasource({
  driver: NodePostgresDriver,
  autoDiscovery: true,
  open: { on: 'start' },
})
```

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `driver` | `TDataSourceDriverClass` | none | Driver class; omit for search datasources |
| `autoDiscovery` | `boolean` | `true` | Enable or disable schema auto-discovery |
| `open` | `IDataSourceOpenOptions` | `{ on: 'start', timeout: 60s }` | Startup vs. first-use open mode and timeout |

`@datasource({ driver })` accepts only a driver class (`NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`, or `LibSQLDriver`), never a string. Search datasources omit `driver` because their base class already imports the search client.

### Helper methods on `BaseRelationalDataSource`

| Method | Description |
| :--- | :--- |
| `getSchema()` | Lazily runs `discoverSchema()` if `this.schema` is unset |
| `getSettings()` | Returns connection settings |
| `getConnector()` | Throws while a first-use datasource is not open; wires the driver lazily, returns the connector |
| `hasDiscoverableModels()` | `true` if `@repository` binds models to this datasource |
| `discoverSchema()` | Protected. Merges schemas, validates virtual columns and pairings |

## Driver interface

`IRelationalDriver` owns connection acquisition, raw control statements, and the SQL dialect flag.

```typescript
import type { TConstValue } from '@venizia/ignis-helpers';
import { ConstClass } from '@venizia/ignis-helpers';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';

class RelationalDialects extends ConstClass {
  static readonly POSTGRES = 'postgres';
  static readonly SQLITE = 'sqlite';
}

type TRelationalDialect = TConstValue<typeof RelationalDialects>;

interface IStatementResult {
  count: number;
  command?: string;
}

interface IRelationalConnection<TConnector> {
  connector: TConnector;
  execute(opts: { statement: string }): Promise<IStatementResult>;
  query<R>(opts: { statement: string }): Promise<Array<R>>;
  release(opts?: { destroy?: boolean }): void;
}

interface IConnectorDriver<TConnector, Client = unknown> {
  createConnector(opts: { schema: TAnyDataSourceSchema }): TConnector;
  getClient(): Client;
  end(): Promise<void>;
}

interface IRelationalDriver<TConnector, Client = unknown>
  extends IConnectorDriver<TConnector, Client> {
  readonly dialect?: TRelationalDialect;
  acquire(opts: { schema: TAnyDataSourceSchema }): Promise<IRelationalConnection<TConnector>>;
}
```

> [!IMPORTANT] First generic is the connector
> `IRelationalDriver` and `IRelationalConnection` are parameterized by the connector type. Use the engine aliases when typing application code: `TRelationalDriver<Schema, Client>` / `TRelationalConnection<Schema>` for Postgres, and `TSqliteDriver<Schema, Client>` / `TSqliteConnection<Schema>` for SQLite.

| Member | Description |
| :--- | :--- |
| `dialect` | Optional `'postgres'` or `'sqlite'` (`RelationalDialects`) |
| `createConnector({ schema })` | Builds the pooled Drizzle connector |
| `acquire({ schema })` | Checks out a dedicated connection for a transaction |
| `getClient()` | Returns raw client (`pg.Pool`, `Sql`, `PGlite`, libsql `Client`) |
| `end()` | Closes the client or pool |
| `execute({ statement })` | Runs unparameterized SQL control statement; returns `{ count, command? }` |
| `query({ statement })` | Runs unparameterized SQL query returning rows |
| `release({ destroy? })` | Returns connection, or destroys it when `destroy: true` |

When `COMMIT` returns `command: 'ROLLBACK'`, `CommitOutcome.assertCommitted()` throws `TransactionErrors.COMMIT_ROLLED_BACK` (HTTP 500, `core.database.commit_rolled_back`).

### Built-in drivers

| Driver | Subpath | Package | Validation / behavior |
| :--- | :--- | :--- | :--- |
| `NodePostgresDriver` | `@venizia/ignis-connectors/postgres/node-postgres` | `pg` | Requires `connect()` and `totalCount`; destroys on failed end |
| `PostgresJsDriver` | `@venizia/ignis-connectors/postgres/postgres-js` | `postgres` | Requires `reserve()` and `unsafe()`; cannot destroy on failed end |
| `PGliteDriver` | `@venizia/ignis-connectors/postgres/pglite` | `@electric-sql/pglite` | Single-session WASM Postgres; 1-slot pool |
| `LibSQLDriver` | `@venizia/ignis-connectors/sqlite/libsql` | `@libsql/client` | Single-session SQLite; 1-slot pool; 501 on non-`file:` `acquire()` |

#### `TPGliteDriverOptions` and `TLibSQLDriverOptions`

Both single-session drivers accept `Omit<IPoolControlOptions, 'size'> & { client }`:

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `client` | `PGlite` or `Client` | required | Pre-constructed client instance |
| `acquireTimeout` | `IDuration` | `{ value: 30, unit: 'second' }` | Max wait for the single pool slot |
| `acquireTimeoutMs` | `never` | not read | TypeScript refuses it; plain JavaScript silently ignores it. Use `acquireTimeout` |
| `maxWaitingClients` | `number` | unlimited | Max queued callers before rejecting |
| `scope` | `string` | driver name | Logger scope |

`LibSQLDriver.acquire()` throws HTTP 501 (`core.not_supported`) for non-`file:` client protocols because remote HTTP or `libsql://` streams cannot hold `BEGIN` across statements. Use `file:`, `:memory:`, or an embedded replica for explicit transactions.

See [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers) for driver comparison and Supabase pooler rules.

## Connector types and `DataSourceDrivers`

| Type | Description |
| :--- | :--- |
| `TRelationalConnector<Schema>` | Canonical Drizzle `PgDatabase` connector type |
| `TAnyConnector<Schema>` | Alias of `TRelationalConnector<Schema>` |
| `TSqliteConnector<Schema>` | Async Drizzle `BaseSQLiteDatabase` connector type |
| `TAnyDataSourceSchema` | Base schema type (`Record<string, any>`) |

`DataSourceDrivers` provides identity string constants for driver names:

| Constant | Value | Family |
| :--- | :--- | :--- |
| `NODE_POSTGRES` | `'node-postgres'` | relational |
| `POSTGRES_JS` | `'postgres-js'` | relational |
| `PGLITE` | `'pglite'` | relational |
| `LIBSQL` | `'libsql'` | relational |
| `TYPESENSE` | `'typesense'` | search |
| `MEILISEARCH` | `'meilisearch'` | search |
| `RELATIONAL_SCHEME_SET` | Set of 4 relational values | helper |
| `SEARCH_SCHEME_SET` | Set of 2 search values | helper |
| `SCHEME_SET` | Set of all 6 values | helper |
| `isValid(value)` | `boolean` | helper |

Do not pass these strings to `@datasource({ driver })`. Relational datasources require a driver class, and search datasources omit `driver`.

## Transaction support

Every relational datasource implements `beginTransaction()` via `BaseRelationalDataSource` (`getCapabilities().transactions === true`). Search datasources report `transactions: false` (plus their own `search` flags) and inherit `beginTransaction()` from `DataSourceRoot`, which throws HTTP 501 (`core.not_supported`).

| Engine | Options type | Handle type | Engine field |
| :--- | :--- | :--- | :--- |
| Neutral SQL | `TRelationalTransactionOptions` | `IRelationalTransaction<TConnector>` | `connector` |
| PostgreSQL | `IDatabaseTransactionOptions` | `IDatabaseTransaction<Schema>` | `isolationLevel` (default `'READ COMMITTED'`) |
| SQLite | `ISqliteTransactionOptions` | `ISqliteTransaction<Schema>` | `beginMode` (default `'IMMEDIATE'`) |

`BaseSqliteDataSource.beginTransaction()` throws HTTP 501 if `isolationLevel` is passed.

For the `commit()` / `rollback()` end rules, see [Transactions: second-end rules](/guides/core-concepts/persistent/transactions#second-end-rules). `rollback()` can throw itself; see [Transactions](/guides/core-concepts/persistent/transactions#manual-transactions).

See [Transactions](/guides/core-concepts/persistent/transactions) for full usage patterns, `runInTransaction()`, `CommitOutcome.assertCommitted()`, isolation levels, and repository internals.

## See also

- [DataSources overview](/references/base/datasources): introduction and common tasks
- [Tutorial](/guides/core-concepts/persistent/datasources): creating datasources step by step
- [Connectors](/references/base/connectors): base vs. connector architecture
- [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers): driver details and Supabase presets
- [Repositories](/references/base/repositories/): querying through a datasource
- [Transactions](/guides/core-concepts/persistent/transactions): multi-operation transactions and `runInTransaction()`
- [SQLite](/guides/core-concepts/persistent/sqlite): SQLite branch, libsql driver, begin modes
- [PGlite](/guides/core-concepts/persistent/pglite): in-process WASM Postgres
- [Search & Typesense](/guides/core-concepts/persistent/search-typesense): search connector
- [Secrets & Vault](/guides/core-concepts/secrets-vault): `onSecretRotated()` and credential rotation
