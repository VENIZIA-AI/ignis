---
title: Postgres Drivers & Supabase
description: Choose between node-postgres, postgres-js, and PGlite, and configure Supabase poolers and Row Level Security.
difficulty: intermediate
---

# Postgres Drivers & Supabase

**Need to switch from `pg` to `postgres-js` or deploy on Supabase without rewriting repositories?** IGNIS isolates PostgreSQL clients behind `IRelationalDriver`, keeping models, repositories, and transactions driver-agnostic.

Think of the driver seam like a travel plug adapter: your application stays identical, and only the driver class in `@datasource({ driver })` changes to match the client library.

## Drivers and optional peers

Install only the peer package your app uses (`pg`, `postgres`, or `@electric-sql/pglite`). Naming a driver **class** (never a string) in `@datasource({ driver })` keeps unused peers out of your bundle.

| Import subpath | Exports | Peer loaded |
| :--- | :--- | :--- |
| `@venizia/ignis-connectors/postgres` | `BasePostgresDataSource`, repositories | none |
| `@venizia/ignis-connectors/postgres/node-postgres` | `NodePostgresDriver` | `pg` |
| `@venizia/ignis-connectors/postgres/postgres-js` | `PostgresJsDriver` | `postgres` |
| `@venizia/ignis-connectors/postgres/pglite` | `PGliteDriver` | `@electric-sql/pglite` |
| `@venizia/ignis-connectors/postgres/supabase` | `PoolerModes`, `SupabasePooler`, `SupabaseRLS`, Supabase roles | `drizzle-orm/supabase` |

## Switching to `postgres-js`

Swap the driver class in `@datasource`, create a `postgres` client in `configure()`, and set the fourth type parameter to `Sql` so `getClient()` returns `Sql` instead of the default `pg.Pool`:

```ts
// src/datasources/postgres.datasource.ts
import {
  BasePostgresDataSource,
  datasource,
  type TAnyDataSourceSchema,
} from '@venizia/ignis';
import { PostgresJsDriver } from '@venizia/ignis-connectors/postgres/postgres-js';
import { AppEnvs } from '@venizia/ignis-helpers';
import postgres, { type Sql } from 'postgres';

@datasource({ driver: PostgresJsDriver })
export class PostgresDataSource extends BasePostgresDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Sql
> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: { url: AppEnvs.getRequired('APP_ENV_POSTGRES_URL') },
    });
  }

  override configure(): void {
    // Default postgres() leaves TLS (ssl) and pool/timeout options at driver defaults; configure them for remote Postgres.
    this.client = postgres(this.getConnectionString());
  }

  override getConnectionString(): string {
    return this.settings.url;
  }
}
```

Drivers validate `this.client` immediately when wired: `NodePostgresDriver` requires a `pg.Pool` (`connect()` and `totalCount`, rejecting a bare `pg.Client`), and `PostgresJsDriver` requires a `postgres` `Sql` (`reserve()` and `unsafe()`, rejecting a `pg.Pool`).

For a custom driver, call `this.useDriver({ driver, schema: this.getSchema() })` in `configure()` to assign driver and connector in one step and bypass `@datasource({ driver })`. See [DataSources Reference](/references/base/datasources-reference#driver-interface) for `IRelationalDriver` and `IRelationalConnection`.

> [!WARNING] postgres-js cannot destroy a poisoned connection
> After a failed `COMMIT` or `ROLLBACK`, `NodePostgresDriver` destroys the connection so the next borrower never inherits an open transaction. `postgres-js` has no destroy option on `ReservedSql.release()`, so a failed-end connection returns to the pool anyway.

## Supabase

Supabase runs standard PostgreSQL: keep `BasePostgresDataSource`, use `PostgresJsDriver`, and import pooler and Row Level Security (RLS) helpers from `@venizia/ignis-connectors/postgres/supabase`.

### Connection modes

| Mode | Port | Prepared statements | Use case |
| :--- | :--- | :--- | :--- |
| `PoolerModes.DIRECT` | `5432` | Yes | Long-lived servers connecting directly |
| `PoolerModes.SESSION` | `5432` | Yes | Pooled, one backend per session |
| `PoolerModes.TRANSACTION` | `6543` | **No** | Serverless or short-lived connections (Supavisor) |

Supavisor's transaction pooler rebinds backends per transaction, breaking server-side prepared statements. `SupabasePooler.buildPostgresJsOptions({ mode, max? })` returns `{ prepare: false }` for `TRANSACTION` (`prepare: true` for `DIRECT` and `SESSION`) and forwards `max` only when supplied:

```ts
// src/datasources/supabase.datasource.ts
import {
  BasePostgresDataSource,
  datasource,
  type TAnyDataSourceSchema,
} from '@venizia/ignis';
import { PostgresJsDriver } from '@venizia/ignis-connectors/postgres/postgres-js';
import { PoolerModes, SupabasePooler } from '@venizia/ignis-connectors/postgres/supabase';
import { AppEnvs } from '@venizia/ignis-helpers';
import postgres, { type Sql } from 'postgres';

@datasource({ driver: PostgresJsDriver })
export class SupabaseDataSource extends BasePostgresDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Sql
> {
  constructor() {
    super({
      name: SupabaseDataSource.name,
      config: { url: AppEnvs.getRequired('APP_ENV_SUPABASE_DATABASE_URL') },
    });
  }

  override configure(): void {
    this.client = postgres(
      this.getConnectionString(),
      SupabasePooler.buildPostgresJsOptions({ mode: PoolerModes.TRANSACTION, max: 10 }),
    );
  }

  override getConnectionString(): string {
    return this.settings.url;
  }
}
```

### Row Level Security

`SupabaseRLS.withAuthContext` sets JWT claims and the Postgres role for one transaction so `auth.uid()` resolves inside RLS policies:

```ts
// src/services/order.service.ts
import { BaseService, inject, service } from '@venizia/ignis';
import { SupabaseRLS } from '@venizia/ignis-connectors/postgres/supabase';
import { OrderRepository } from '#src/repositories';

@service()
export class OrderService extends BaseService {
  constructor(
    @inject({ target: OrderRepository })
    private readonly orderRepository: OrderRepository,
  ) {
    super({ scope: OrderService.name });
  }

  async createForUser(opts: { claims: Record<string, unknown>; title: string }) {
    return this.orderRepository.runInTransaction({
      execute: async ({ transaction }) => {
        await SupabaseRLS.withAuthContext({ transaction, claims: opts.claims });

        const { data } = await this.orderRepository.create({
          data: { title: opts.title },
          options: { transaction },
        });

        return data;
      },
    });
  }
}
```

Security guarantees for pooled connections:

- **Transaction-scoped only:** runs `set_config('request.jwt.claims', ..., true)` and `SET LOCAL ROLE`, never plain `SET` (which would leak caller identity across pooled connections).
- **Parameterized claims:** `claims` is bound as a query parameter, never interpolated into SQL.
- **Validated role before SQL:** `role` defaults to `claims.role` (pass `role` to override) and must match `/^[a-z_][a-z0-9_]*$/`; validation throws before any statement runs, preventing SQL injection into `SET LOCAL ROLE`. Valid privileged roles (`postgres`, `service_role`) still match that regex, so `claims` must come from a verified JWT (or pass `role` explicitly).

The submodule also re-exports Drizzle's Supabase helpers (`anonRole`, `authenticatedRole`, `serviceRole`, `authUid`, `authUsers`, `postgresRole`, `realtimeMessages`, `realtimeTopic`, `supabaseAuthAdminRole`).

## See also

- [DataSources](./datasources)
- [PGlite](./pglite)
- [DataSources Reference](/references/base/datasources-reference)
