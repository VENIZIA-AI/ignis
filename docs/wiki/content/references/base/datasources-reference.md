---
title: DataSources Full Reference
description: Complete reference for DataSourceRoot, IDataSource, AbstractDataSource, the relational tier, drivers, deferred open, and transactions
difficulty: intermediate
---

# DataSources Full Reference

Complete API reference for `DataSourceRoot`, `IDataSource`, `AbstractDataSource`, the relational tier, engine branches, drivers, deferred open, and transactions. For an overview, see [DataSources](./datasources.md).

## Layer Overview

| Class / Interface | Package | Key Members |
| :--- | :--- | :--- |
| `IDataSource` | `@venizia/ignis-kernel` | `name`, `settings`, `schema`, `configure()`, `close?()`, `ensureOpen?()` |
| `DataSourceRoot` | `@venizia/ignis-kernel` | `isDataSourceClass()`, deferred open, `getCapabilities()`, `beginTransaction()` |
| `AbstractDataSource` | `@venizia/ignis-kernel` | Reads `@datasource` / `@repository` metadata; `discoverDefinitions()` |
| `AbstractRelationalDataSource` | `@venizia/ignis-connectors/relational` | `connector`, `client`, `driver`, `isRelationalTransaction()`, `useDriver()` |
| `BaseRelationalDataSource` | `@venizia/ignis-connectors/relational` | `getConnectionString()`, `discoverSchema()`, `beginTransaction()`, `supportsDeferredOpen()` |
| `AbstractPostgresDataSource` | `@venizia/ignis-connectors/postgres` | `PostgresQueryDialect`, `PostgresQueryExecutor`, `isDatabaseTransaction()` |
| `BasePostgresDataSource` | `@venizia/ignis-connectors/postgres` | `BEGIN TRANSACTION ISOLATION LEVEL`; `isolationLevel` (aliased as `BaseDataSource`) |
| `AbstractSqliteDataSource` | `@venizia/ignis-connectors/sqlite` | `SqliteQueryDialect`, `SqliteQueryExecutor` |
| `BaseSqliteDataSource` | `@venizia/ignis-connectors/sqlite` | `BEGIN <mode>`; `beginMode` (default `IMMEDIATE`) |
| `IConnectorDriver` / `IRelationalDriver` | `@venizia/ignis-connectors/relational` | `createConnector()`, `getClient()`, `end()`, `acquire()`, `dialect?` |
| `IRelationalConnection` | `@venizia/ignis-connectors/relational` | `connector`, `execute()`, `query()`, `release()` |
| `ITransaction` / `IDatabaseTransaction` / `ISqliteTransaction` | kernel / postgres / sqlite | `isActive`, `commit()`, `rollback()`, engine field |

## `IDataSource` and Deferred Open

`IDataSource<Settings, Schema, ConfigurableOptions>` exposes `name`, `settings`, `schema`, `getSettings()`, `getSchema()`, `configure(opts?, opening?)`, and optional `close?()`, `isOpenDeferred?()`, `deferOpen?({ options? })`, and `ensureOpen?()`.

`application.stop()` calls `close()` using `DataSourceCloseDefaults.TIMEOUT` (10 seconds) unless `dataSourceCloseTimeout` overrides it.

### `@datasource` Options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `driver` | `TDataSourceDriverClass` | none | Driver class; omit for search datasources. Never pass a string. |
| `autoDiscovery` | `boolean` | `true` | Auto-discover tables/relations from `@repository` bindings. |
| `open` | `IDataSourceOpenOptions` | `{ on: 'start', timeout: 60s }` | Startup vs. first-use open mode and timeout. |

### `open` Options (`IDataSourceOpenOptions`)

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `on` | `'start' \| 'first-use'` | `'start'` | Open at boot or on first call awaiting `ensureOpen()`. |
| `timeout` | `IDuration` | `{ value: 60, unit: 'second' }` | Max wait for first-use open (`0` waits forever). |
| `timeoutMs` | `never` | not read | Refused at compile time; ignored in plain JS. Use `timeout`. |

On `open: { on: 'first-use' }`, `configure()` must use only its `opening` argument (`IDataSourceOpening`: `getConnector()`, `getClient()`, `beginTransaction()`). If a deferred open times out, `ensureOpen()` rejects callers and `discardPartialOpen()` cleans up the abandoned attempt once it settles.

## `DataSourceRoot` and `AbstractDataSource`

`DataSourceRoot` carries `DATA_SOURCE_BRAND` (`Symbol.for('@venizia/ignis-kernel:abstract-data-source')`) so `DataSourceRoot.isDataSourceClass(value)` works across package copies.

- **Defaults:** `getCapabilities()` returns `{ transactions: false }`; `beginTransaction()` throws HTTP `501` (`core.not_supported`); `close()` resolves immediately; `getOpenMode()` returns `'start'`; `getOpenTimeoutMs()` returns `60000`.
- **State helpers:** `isOpen()`, `isOpening()`, `isClosed()`, `deferOpen({ options? })`, `ensureOpen()`.
- **Protected hooks:** `supportsDeferredOpen()` (`false`), `createOpening()`, `discardPartialOpen()`, `settleOpening()`.
- **`AbstractDataSource`:** reads `@datasource` metadata and adds `getBoundModelClasses()` and `discoverDefinitions({ read, label })` (throws on duplicate names across different models; honors `autoDiscovery: false`).

Unsupported capabilities use `ApplicationError.throwNotSupported({ scope, feature })` (HTTP `501`, `core.not_supported`, no log line).

## Relational Tier

`BaseRelationalDataSource` is exported from `@venizia/ignis-connectors/relational` (not `/postgres`).

### `AbstractRelationalDataSource`

Properties: `connector` (public, optional), `client` (protected, optional), `driver` (protected, optional).

- **Public/static:** `isRelationalTransaction(tx)`, `getConnector()`, `getClient()`, `onSecretRotated(opts)`, `close()` (cached single-run promise).
- **Protected:** `wireDriverFromMetadata()`, `resolveDriverClass()`, `resolveDriver()`, `useDriver({ driver, schema? })`, `drainClient({ client })`, `mapSecretToSettings({ secret })`.

> [!WARNING] Missing driver or client
> If `configure()` neither assigns `this.client` (with `@datasource({ driver })`) nor calls `this.useDriver({ driver })`, `wireDriverFromMetadata()` throws `No driver and no client`.

`onSecretRotated()` only updates `this.settings` if a deferred datasource has not opened yet. When open, it builds and wires the new pool before swapping references and draining the old pool.

### `BaseRelationalDataSource` and Schema Discovery

Abstract members: `getConnectionString()`, `getQueryDialect()`, `getQueryExecutor()`, `buildBeginStatement(opts?)`. Enables `supportsDeferredOpen() === true` and `getCapabilities() === { transactions: true }`.

`getSchema()` runs `discoverSchema()` once if `this.schema` is unset:
1. Returns `{}` if `@datasource({ autoDiscovery: false })`.
2. Merges each model and `${model.name}Relations` (throws `500` on duplicate model names).
3. Runs `VirtualColumns.assertEntry()` on every bound table model.
4. Runs `RelationPairing.inspect()` (throws on fatal unpaired inverse `one()`, warns on others).

To supply a manual schema, set `autoDiscovery: false` in `@datasource` and pass `schema` to `super({ name, config, schema })`. Always percent-encode credentials when building connection URLs: `encodeURIComponent(user)` and `encodeURIComponent(password)`.

### Engine Branches

- **`BasePostgresDataSource`:** validates `isolationLevel` against `IsolationLevels` (default `'READ COMMITTED'`), emits `BEGIN TRANSACTION ISOLATION LEVEL <level>`, and returns `IDatabaseTransaction<Schema>`.
- **`BaseSqliteDataSource`:** reads `settings.url` in `getConnectionString()`, validates `beginMode` against `SqliteBeginModes` (default `'IMMEDIATE'`), emits `BEGIN <mode>`, throws HTTP `501` if `isolationLevel` is passed, and returns `ISqliteTransaction<Schema>`.

## Driver interface

`IRelationalDriver` owns connection acquisition, raw control statements, and the optional SQL dialect flag.

```typescript
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers';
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

Use engine aliases in application code: `TRelationalDriver<Schema, Client>` / `TRelationalConnection<Schema>` for Postgres, and `TSqliteDriver<Schema, Client>` / `TSqliteConnection<Schema>` for SQLite.

| Driver Class | Subpath Export (`@venizia/ignis-connectors/...`) | Peer Package | Notes |
| :--- | :--- | :--- | :--- |
| `NodePostgresDriver` | `./postgres/node-postgres` | `pg` | Requires `pg.Pool` (`connect`, `totalCount`). |
| `PostgresJsDriver` | `./postgres/postgres-js` | `postgres` | Requires `reserve()` and `unsafe()`; cannot destroy on failed end. |
| `PGliteDriver` | `./postgres/pglite` | `@electric-sql/pglite` | Single-session WASM Postgres; 1-slot pool; clears exit code `99` on `end()`. |
| `LibSQLDriver` | `./sqlite/libsql` | `@libsql/client` | Single-session SQLite; 1-slot pool; HTTP `501` on non-`file:` `acquire()`. |

#### `TPGliteDriverOptions` and `TLibSQLDriverOptions`

Both accept `Omit<IPoolControlOptions, 'size'> & { client }`:

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `client` | `PGlite` or `Client` | required | Pre-constructed client instance. |
| `acquireTimeout` | `IDuration` | `{ value: 30, unit: 'second' }` | Max wait for the single pool slot. |
| `acquireTimeoutMs` | `never` | not read | Refused at compile time; ignored in plain JS. Use `acquireTimeout`. |
| `maxWaitingClients` | `number` | unlimited | Max queued callers before rejecting. |
| `scope` | `string` | driver name | Logger scope. |

`LibSQLDriver.acquire()` throws HTTP `501` (`core.not_supported`) for non-`file:` protocols because remote HTTP or `libsql://` streams cannot hold `BEGIN` across statements. Use `file:`, `:memory:`, or an embedded replica for explicit transactions.

## Connector Types and `DataSourceDrivers`

- **Connector types:** `TRelationalConnector<Schema>` (aliased as `TAnyConnector<Schema>`), `TSqliteConnector<Schema>`, `TAnyDataSourceSchema`.
- **`DataSourceDrivers`:** string identity constants (`NODE_POSTGRES`, `POSTGRES_JS`, `PGLITE`, `LIBSQL`, `TYPESENSE`, `MEILISEARCH`), sets (`RELATIONAL_SCHEME_SET`, `SEARCH_SCHEME_SET`, `SCHEME_SET`), and `isValid(value)`. Never pass these strings to `@datasource({ driver })`.

## Transaction Support

Search datasources report `transactions: false` and inherit `beginTransaction()` from `DataSourceRoot`, which throws HTTP `501` (`core.not_supported`).

| Engine | Options Type | Handle Type | Default Engine Field |
| :--- | :--- | :--- | :--- |
| Neutral SQL | `TRelationalTransactionOptions` | `IRelationalTransaction<TConnector>` | `connector` |
| PostgreSQL | `IDatabaseTransactionOptions` | `IDatabaseTransaction<Schema>` | `isolationLevel: 'READ COMMITTED'` |
| SQLite | `ISqliteTransactionOptions` | `ISqliteTransaction<Schema>` | `beginMode: 'IMMEDIATE'` |

## See also

- [DataSources Overview](./datasources.md)
- [Connectors](/references/base/connectors)
- [Transactions](/guides/core-concepts/persistent/transactions)
