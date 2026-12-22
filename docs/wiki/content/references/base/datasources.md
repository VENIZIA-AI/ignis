---
title: DataSources
description: Manage the connection to a database or search engine with a DataSource class
difficulty: intermediate
---

# DataSources

A datasource owns the connection to a database or search engine.

## Minimal example

A `pg.Pool` wrapped in a `BasePostgresDataSource` subclass and wired to `NodePostgresDriver` via `@datasource`:

```typescript
import { Pool } from 'pg';
import { datasource } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IDataSourceConfigs> {
  override configure(): void {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): string {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

A `@repository` binds a model to `PostgresDataSource`. Calling `getSchema()` auto-discovers tables and relations from those bindings without manual schema wiring.

## How it works

- **Driver is a class, not a string.** `@datasource({ driver })` names a driver class (`NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`, or `LibSQLDriver`). A class reference keeps optional peer packages (`pg`, `postgres`, `@electric-sql/pglite`, `@libsql/client`) in the bundle only when used.
- **`configure()` builds the raw client.** Assign the client to `this.client` (a `pg.Pool`, postgres-js `Sql`, `PGlite`, or libsql `Client`). Do not assign `this.connector` directly.
- **Lazy driver wiring.** On the first `getConnector()` or `beginTransaction()` call, the base class instantiates the driver class over `this.client` and builds `this.connector`.
- **Deferred open.** Set `@datasource({ open: { on: 'first-use', timeout } })` on a relational datasource to skip opening at boot and open on first use via `ensureOpen()`. The default mode is `'start'` with a 60-second timeout (`IDuration`).
- **`stop()` closes it.** `application.stop()` calls `close()` on every datasource configured at boot, ending the client through its driver (default timeout 10 seconds). Close manually configured datasources yourself.
- **Four layers.** IGNIS splits datasources into four classes (see [Connectors](/references/base/connectors)):
  - `DataSourceRoot`: no DI; owns `getCapabilities()`, the default `beginTransaction()`, deferred open, `name`/`settings`/`schema`, and `close()`.
  - `AbstractDataSource`: reads `@datasource` and `@repository` metadata.
  - The neutral relational tier: `AbstractRelationalDataSource` and `BaseRelationalDataSource`.
  - One branch per engine: `BasePostgresDataSource`, `BaseSqliteDataSource`, or search datasources.
- **Naming.** `BasePostgresDataSource` extends `AbstractPostgresDataSource`, which extends `BaseRelationalDataSource`.
  - `BaseRelationalDataSource` is exported from `@venizia/ignis-connectors/relational`, not `/postgres`.
  - `BaseDataSource` is the same class as `BasePostgresDataSource`.

## Common tasks

### Configure connection settings

Pass settings through the constructor `config` option. Use `AppEnvs.getRequired()` or provide `{ defaultValue }` so every field satisfies strict TypeScript.

```typescript
import { Pool } from 'pg';
import { datasource } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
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
      },
    });
  }

  override configure(): void {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): string {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

### Choose a driver

| Driver | Import subpath | Package | When to use |
| :--- | :--- | :--- | :--- |
| `NodePostgresDriver` | `@venizia/ignis-connectors/postgres/node-postgres` | `pg` | Default PostgreSQL driver |
| `PostgresJsDriver` | `@venizia/ignis-connectors/postgres/postgres-js` | `postgres` | Required for Supabase transaction pooler |
| `PGliteDriver` | `@venizia/ignis-connectors/postgres/pglite` | `@electric-sql/pglite` | In-process WASM Postgres for tests/local |
| `LibSQLDriver` | `@venizia/ignis-connectors/sqlite/libsql` | `@libsql/client` | SQLite: `:memory:`, file, Turso, replica |

`PGliteDriver` and `LibSQLDriver` each hold one session, so `acquire()` uses a one-slot pool. On a one-connection driver (PGlite, libSQL), a write made through `createConnector()` while a transaction is open runs inside that transaction and is lost if it rolls back. Write through `acquire()`, which waits for the transaction to end (up to `acquireTimeout`, 30 s).

`LibSQLDriver.acquire()` throws HTTP 501 (`core.not_supported`) for non-`file:` protocols (such as remote HTTP or `libsql://` URLs) because each statement runs on its own stream and `BEGIN` cannot hold.

Swap drivers by changing the class passed to `@datasource` and the client built in `configure()`:

```typescript
import postgres from 'postgres';
import type { Sql } from 'postgres';
import { datasource } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { PostgresJsDriver } from '@venizia/ignis-connectors/postgres/postgres-js';
import * as schema from '#src/schemas';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: PostgresJsDriver })
export class PostgresDataSource extends BasePostgresDataSource<
  IDataSourceConfigs,
  typeof schema,
  {},
  Sql
> {
  override configure(): void {
    this.client = postgres(this.getConnectionString());
  }

  override getConnectionString(): string {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

See [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers) for the full comparison, client validation rules, and Supabase presets.

### Defer opening until first use

Relational datasources support opening on first use, useful for embedded engines like PGlite or lazy startup. On a datasource that opens on first use, `configure()` must use only its `opening` argument (`opening.getClient()`, `opening.getConnector()`, `opening.beginTransaction()`). The public `getConnector()` and `getClient()` throw; `beginTransaction()` and repository calls wait for the open that is running, which is this one, and fail after `open.timeout` (never, if it is `0`).

```typescript
import { datasource } from '@venizia/ignis';
import { DurationUnits } from '@venizia/ignis-helpers';
import {
  BasePostgresDataSource,
  type TRelationalConnector,
} from '@venizia/ignis-connectors/postgres';
import type { TRelationalDataSourceOpening } from '@venizia/ignis-connectors/relational';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import { PGlite } from '@electric-sql/pglite';

@datasource({
  driver: PGliteDriver,
  open: { on: 'first-use', timeout: { value: 30, unit: DurationUnits.SECOND } },
})
export class LocalPostgresDataSource extends BasePostgresDataSource<
  { dataDir: string },
  {},
  {},
  PGlite
> {
  override async configure(
    _opts?: {},
    opening?: TRelationalDataSourceOpening<TRelationalConnector, PGlite>,
  ): Promise<void> {
    this.client = new PGlite(this.settings.dataDir);
    await opening?.getClient().exec('SELECT 1');
  }

  override getConnectionString(): string {
    return this.settings.dataDir;
  }
}
```

### Run a transaction

`beginTransaction()` acquires a connection, runs `BEGIN`, and returns a handle with a scoped `connector`, `commit()`, and `rollback()`.

```typescript
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import { userTable } from '#src/schemas';
import type { PostgresDataSource } from '#src/datasources';

export async function insertUser(postgresDataSource: PostgresDataSource) {
  const transaction = await postgresDataSource.beginTransaction({
    isolationLevel: IsolationLevels.SERIALIZABLE,
  });

  try {
    await transaction.connector.insert(userTable).values({ name: 'Alice' });
    await transaction.commit();
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error('Rollback failed | %s', rollbackError);
    }
    throw error;
  }
}
```

- Nest `rollback()` in its own `try...catch` because it can throw itself; see [Transactions](/guides/core-concepts/persistent/transactions#manual-transactions).
- Prefer `repository.runInTransaction()` or `repository.beginTransaction()` in application code. See [Transactions](/guides/core-concepts/persistent/transactions).

### Share one datasource across repositories

One `PostgresDataSource` instance is shared by every repository bound to it. `getSchema()` populates `this.schema` lazily on first call by merging the tables and relations of every model bound via `@repository`.

```typescript
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { PostgresDataSource } from '#src/datasources';
import { Configuration, User } from '#src/models';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof User.schema> {}

@repository({ model: Configuration, dataSource: PostgresDataSource })
export class ConfigurationRepository extends DefaultCRUDRepository<typeof Configuration.schema> {}
```

`getSchema()` merges both models and their relations into one schema without opening a connection.

## See also

- [Full reference](/references/base/datasources-reference): `IDataSource`, `DataSourceRoot`, `BaseRelationalDataSource`, drivers, and `open` options
- [Tutorial](/guides/core-concepts/persistent/datasources): creating datasources step by step
- [Connectors](/references/base/connectors): base vs. connector architecture
- [Repositories](/references/base/repositories/): querying through a datasource
- [Models](/references/base/models): schemas discovered from `@repository` bindings
