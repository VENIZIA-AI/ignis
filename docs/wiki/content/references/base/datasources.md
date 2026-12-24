---
title: DataSources
description: Manage the connection to a database or search engine with a DataSource class
difficulty: intermediate
---

# DataSources

A datasource owns the connection to a database or search engine. For full contracts and driver options, see [DataSources Full Reference](./datasources-reference.md).

## Minimal Example

```typescript
import { datasource } from '@venizia/ignis';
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
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IDataSourceConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.getRequired('APP_ENV_POSTGRES_HOST'),
        port: AppEnvs.getRequired('APP_ENV_POSTGRES_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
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
    const encodedUser = encodeURIComponent(user);
    const encodedPassword = encodeURIComponent(password);

    return `postgresql://${encodedUser}:${encodedPassword}@${host}:${port}/${database}`;
  }
}
```

A `@repository` binds a model to `PostgresDataSource`. `getSchema()` discovers tables and relations automatically from those bindings.

## How It Works

- **Driver is a class, not a string.** Pass `NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`, or `LibSQLDriver` to `@datasource({ driver })` so optional peer packages are bundled only when used.
- **`configure()` sets `this.client`.** Assign the raw client (`pg.Pool`, postgres-js `Sql`, `PGlite`, or libsql `Client`), not `this.connector`.
- **Lazy driver wiring.** The first `getConnector()` or `beginTransaction()` call instantiates the driver over `this.client` and builds `this.connector`.
- **Deferred open.** `@datasource({ open: { on: 'first-use', timeout } })` skips opening at boot (default is `'start'` with a 60-second timeout).
- **`stop()` closes it.** `application.stop()` calls `close()` on every datasource configured at boot (default timeout 10 seconds). Close manually configured datasources yourself.
- **Four layers.** `DataSourceRoot` (no DI) -> `AbstractDataSource` (DI metadata) -> `AbstractRelationalDataSource` / `BaseRelationalDataSource` (exported from `@venizia/ignis-connectors/relational`) -> engine branches (`BasePostgresDataSource`, `BaseSqliteDataSource`, search). `BaseDataSource` aliases `BasePostgresDataSource`.

## Common Tasks

### Defer Opening Until First Use

Inside `configure()`, use only the `opening` argument (`opening.getClient()`, `opening.getConnector()`, `opening.beginTransaction()`). Public `getConnector()` and `getClient()` wait on the open that `configure()` is performing and fail after `open.timeout` (`0` waits forever).

```typescript
import { PGlite } from '@electric-sql/pglite';
import { datasource } from '@venizia/ignis';
import {
  BasePostgresDataSource,
  type TRelationalConnector,
} from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import type { TRelationalDataSourceOpening } from '@venizia/ignis-connectors/relational';
import { DurationUnits } from '@venizia/ignis-helpers';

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
  constructor() {
    super({
      name: LocalPostgresDataSource.name,
      config: { dataDir: './data/pg' },
    });
  }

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

### Run a Transaction

Prefer `repository.runInTransaction()` in application code. When calling `beginTransaction()` directly, wrap `rollback()` in its own `try...catch` because rollback itself can throw:

```typescript
import type { PostgresDataSource } from '#src/datasources';
import { userTable } from '#src/schemas';
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';

export async function insertUser(opts: { postgresDataSource: PostgresDataSource }) {
  const transaction = await opts.postgresDataSource.beginTransaction({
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

### Swap to `PostgresJsDriver`

Replace `NodePostgresDriver` with `PostgresJsDriver` (`@venizia/ignis-connectors/postgres/postgres-js`), set the fourth generic parameter to `Sql`, and assign `this.client = postgres(this.getConnectionString())` in `configure()`. See [Postgres Drivers & Supabase](/guides/core-concepts/persistent/postgres-drivers).

## See also

- [DataSources Full Reference](./datasources-reference.md)
- [Connectors](/references/base/connectors)
- [Transactions](/guides/core-concepts/persistent/transactions)
