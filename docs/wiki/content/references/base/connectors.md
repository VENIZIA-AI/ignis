---
title: Connectors
description: How IGNIS supports PostgreSQL, SQLite, Typesense, Meilisearch, and HTTP backends behind one engine-neutral contract.
difficulty: intermediate
---

# Connectors

A connector integrates a storage or transport engine - PostgreSQL, SQLite, Typesense, Meilisearch, or an upstream IGNIS HTTP server - behind one engine-neutral contract so `DataSource`, `Entity`, and `Repository` follow the same shape across backends.

Do not confuse "a connector" (an engine module under `@venizia/ignis-connectors`) with `this.connector` (the underlying Drizzle or search client instance held by a datasource or repository).

## Example: PostgreSQL datasource

`@datasource({ driver })` selects the concrete driver class (never a string, so bundlers resolve only the peer dependency you import):

```typescript
import { datasource } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs } from '@venizia/ignis-helpers';
import { Pool } from 'pg';

interface IPostgresConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IPostgresConfig> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.getRequired('APP_ENV_POSTGRES_HOST'),
        port: Number(AppEnvs.getRequired('APP_ENV_POSTGRES_PORT')),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
        password: AppEnvs.getRequired('APP_ENV_POSTGRES_PASSWORD'),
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

## Three-layer architecture

### 1. Engine-neutral roots (`@venizia/ignis-kernel/repository`)

| Root | Role | Neutral default |
|---|---|---|
| `AbstractDataSource` | Connection lifecycle | No pool, no Drizzle client; `beginTransaction()` throws not supported |
| `AbstractEntity` | Schema contract | `name`, `getSchema()`, `getIdType()` |
| `AbstractRepository` | Data access contract | Engine-neutral generics for data, persist, and extra options |

### 2. Paradigm tiers (`@venizia/ignis-connectors`)

| Tier | Subpath | Adds | `getCapabilities()` |
|---|---|---|---|
| Relational | `@venizia/ignis-connectors/relational` | Drizzle `connector`, driver seam, SQL `FilterBuilder`, transactions, secret-rotation soft-evict | `{ transactions: true }` on `BaseRelationalDataSource` |
| Search | `@venizia/ignis-connectors/search` | Collection discovery/provisioning, shared search query dialect, no SQL or transactions | Inherited neutral default |

### 3. Engine and transport subpaths

All engine client libraries are optional peer dependencies; importing a subpath loads zero unrelated peers.

| Engine / Transport | Subpath(s) | Tier / Root | Notes |
|---|---|---|---|
| PostgreSQL | `@venizia/ignis-connectors/postgres`, `/postgres/node-postgres`, `/postgres/postgres-js`, `/postgres/pglite`, `/postgres/supabase` | Relational | Re-exported from `@venizia/ignis` root; supplies `NodePostgresDriver`, `PostgresJsDriver`, `PGliteDriver`, isolation levels |
| SQLite / libSQL | `@venizia/ignis-connectors/sqlite`, `/sqlite/libsql` | Relational | Subpath-only; supplies `LibSQLDriver` and `SqliteBeginModes` |
| Typesense | `@venizia/ignis-connectors/typesense`, `/typesense/controllers` | Search | Subpath-only; client + collection schema; controllers isolated on `/controllers` |
| Meilisearch | `@venizia/ignis-connectors/meilisearch` | Search | Subpath-only; client + index schema |
| Search controllers | `@venizia/ignis-connectors/search/controllers` | Search | `AbstractSearchController`, `SearchControllerFactory` (kept off `/search` so `/search` needs no `hono`) |
| HTTP (IGNIS-to-IGNIS) | `@venizia/ignis-connectors/http` | `DataSourceRoot` | `HTTPDataSource` and `HTTPRepository`; reads an IGNIS REST server over `fetch`, browser-pure, `{ transactions: false }` |

## Neutral vs PostgreSQL names

| Layer | Neutral (`/relational`) | PostgreSQL (`/postgres` and `@venizia/ignis`) | Relationship |
|---|---|---|---|
| DataSource | `BaseRelationalDataSource` | `BasePostgresDataSource`, `BaseDataSource` | Subclass (`BaseDataSource` aliases `BasePostgresDataSource`) |
| Entity | `BaseRelationalEntity` | `BaseRelationalEntity`, `BasePostgresEntity`, `BaseEntity` | Same class re-exported under compatibility aliases |
| Repository | `RelationalBaseRepository` | `PostgresBaseRepository` | Subclass rebinding Postgres options and datasource types |

`BaseRelationalDataSource` and `RelationalBaseRepository` are intentionally omitted from `@venizia/ignis` and `/postgres` so one symbol name never maps to two classes.

## Search controller security defaults

`SearchControllerFactory.build` is **closed by default**:

- **`authenticate` is required.** Pass `{ strategies: [Authentication.STRATEGY_JWT] }` or explicitly opt into public access with `{ skip: true }`. Omitting both throws at controller build time.
- **`routes` and `modes.raw` are opt-in toggles.** Only routes marked `{ use: true }` are mounted. `modes.raw: { use: true }` is off by default because raw wire params bypass default filters and hidden fields, and cannot be combined with a `scope` resolver.

## Adding a new engine connector

1. **Place code at the right tier:** universal contracts in kernel, SQL-wide or search-wide logic in its paradigm tier, engine dialects and drivers in the engine branch.
2. **SQL-only engines** with no custom dialect can extend `AbstractRelationalDataSource` directly (see [Raw SQL Engines](/guides/core-concepts/persistent/raw-sql)).
3. **Transactions:** override `getCapabilities()` and `beginTransaction()` only if the engine truly supports transactions.
4. **Export as a subpath** in `@venizia/ignis-connectors`, keep optional peers out of the root barrel, and do not re-export `BaseRelationalDataSource` or `RelationalBaseRepository` from the engine subpath.

## See also

- [DataSources](./datasources) - Connection lifecycle and PostgreSQL options
- [Repositories](./repositories/) - CRUD repository ladder and queries
- [Search & Typesense](/guides/core-concepts/persistent/search-typesense) - Search datasources and `SearchControllerFactory`
