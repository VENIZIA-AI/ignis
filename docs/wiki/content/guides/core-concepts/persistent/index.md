---
title: Persistent Layer
description: Connect databases, declare Drizzle models, and run type-safe repository operations in IGNIS.
difficulty: beginner
---

# Persistent Layer

**How does an IGNIS app turn database tables into type-safe queries without hand-written SQL?** Through three layers that divide the work: models, datasources, and repositories.

Picture a warehouse: models are the box labels describing each item's shape, datasources are the loading docks holding the connection, and repositories are the forklifts moving rows safely. Without that split, connection setup, table schemas, and query rules tangle inside business logic.

This section focuses on PostgreSQL with [Drizzle ORM](https://orm.drizzle.team/). IGNIS also ships SQLite, search (Typesense and Meilisearch), and raw-SQL connectors behind the same engine-neutral contracts; see [Connectors Reference](/references/base/connectors).

## How the layers connect

```mermaid
graph LR
    A["Controller"] --> B["Service"]
    B --> C["Repository"]
    D["Model (Schema)"] --> C
    E["DataSource (Connection)"] --> C
    C --> F[("Database")]
```

## Guides in this section

| Topic | What you learn | Guide |
|---|---|---|
| **Models** | Declare Drizzle tables, relations, enrichers, and unique keys | [Models](./models) |
| **Model settings** | Hide columns, set default filters, row access scopes, and limits | [Model Settings](./model-settings) |
| **DataSources** | Configure database connections and schema auto-discovery | [DataSources](./datasources) |
| **Repositories** | Run CRUD reads, batch writes, upserts, and soft deletes | [Repositories](./repositories) |
| **Transactions** | Coordinate atomic writes and row locks | [Transactions](./transactions) |
| **PGlite** | Run PostgreSQL in-process for tests and embedded apps | [PGlite](./pglite) |
| **SQLite** | Use libSQL and understand SQLite limits | [SQLite](./sqlite) |
| **Raw SQL** | Run queries directly on SQL-only engines | [Raw SQL Engines](./raw-sql) |
| **Search** | Index and query full-text search collections | [Search & Typesense](./search-typesense) |

## End-to-end example

Declare a table and model, configure a datasource, bind them with a repository, and let `AutoArtifacts` register all three at boot:

```ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import {
  datasource,
  DefaultCRUDRepository,
  type IApplicationConfigs,
  model,
  repository,
  type TValueOrPromise,
} from '@venizia/ignis';
import {
  BasePostgresDataSource,
  ModelFactory,
  PostgresIdEnricher,
} from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs } from '@venizia/ignis-helpers';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

// 1. Model
export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  email: text('email').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

// 2. DataSource
interface IPostgresConfig {
  connectionString: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IPostgresConfig> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        connectionString: AppEnvs.getRequired('APP_ENV_POSTGRES_URL'),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    return this.settings.connectionString;
  }
}

// 3. Repository
@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {}

// 4. Auto-registration (src/application.ts)
export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

## See also

- [Connectors Reference](/references/base/connectors)
- [Repositories Reference](/references/base/repositories/)
- [Filter System](/references/base/filter-system/)
