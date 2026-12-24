---
title: Authorization
description: Enforcer-based RBAC/ABAC authorization with Casbin, multi-tenant domain scoping, voters, and role shortcuts.
difficulty: advanced
---

# Authorization

Authentication checks your ID at the door; **who decides which rooms you can enter once inside?** `AuthorizeComponent` enforces that check on every route that declares `authorize`.

Think of a building badge system: authentication proves who holds the badge, while authorization checks whether that badge opens a specific door. Without it, every signed-in user can call any authenticated endpoint.

> [!TIP]
> New to IGNIS authorization? Start with [Getting Started](./getting-started) to learn the permission graph model, seed one grant, and protect one route end to end.

## Setup in one example

Bind `IAuthorizeOptions`, register `AuthorizeComponent`, and register a Casbin enforcer backed by `ScopedCasbinAdapter` inside `preConfigure()`:

```typescript
import {
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizationRoles,
  AuthorizeBindingKeys,
  AuthorizeComponent,
  BaseApplication,
  BindingKey,
  CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
  CasbinAuthorizationEnforcer,
  CasbinEnforcerModelDrivers,
  type IAuthorizeOptions,
  ScopedCasbinAdapter,
} from '@venizia/ignis';
import type { PostgresDataSource } from './datasources/postgres.datasource';

export class Application extends BaseApplication {
  override preConfigure(): void {
    const dataSource = this.get({
      key: BindingKey.build<PostgresDataSource>({ key: 'datasources.PostgresDataSource' }),
    });

    this.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
      defaultDecision: AuthorizationDecisions.DENY,
      alwaysAllowRoles: [AuthorizationRoles.SUPER_ADMIN.identifier],
    });

    this.component(AuthorizeComponent);

    const adapter = new ScopedCasbinAdapter({
      dataSource,
      entities: {
        policyDefinition: { tableName: 'PolicyDefinition', schemaName: 'identity' },
        permission: { tableName: 'Permission', schemaName: 'identity' },
        principals: { user: 'User', role: 'Role' },
        domainTypes: ['Merchant'],
        softDelete: { use: true, columnName: 'deleted_at' },
      },
    });

    AuthorizationEnforcerRegistry.getInstance().register({
      container: this,
      enforcers: [
        {
          enforcer: CasbinAuthorizationEnforcer,
          name: 'casbin',
          type: AuthorizationEnforcerTypes.CASBIN,
          options: {
            model: {
              driver: CasbinEnforcerModelDrivers.TEXT,
              definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
            },
            isScoped: true,
            adapter,
            cached: { use: false },
          },
        },
      ],
    });
  }
}
```

- `defaultDecision` is required. With `DENY`, routes fail closed (`403`) if no enforcer is registered or an enforcer abstains; with `ALLOW`, requests proceed and log a warning when no enforcer is registered.
- `cached` is required on `CasbinAuthorizationEnforcer`. Setting `cached: { use: false }` reads policy rows from PostgreSQL on every request; see [Policy caching and revocation](./usage#policy-caching-and-revocation) for Redis caching.

Then attach `authorize` next to `authenticate` on any route:

```typescript
import {
  Authentication,
  AuthorizationActions,
  CRUDControllerFactory,
  CRUDRoutes,
} from '@venizia/ignis';
import { ArticleRepository } from './repositories/article.repository';

export const ArticleController = CRUDControllerFactory.build({
  repository: ArticleRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: {
    ...CRUDRoutes.READ,
    deleteById: {
      authorize: { action: AuthorizationActions.DELETE, resource: 'Article' },
    },
  },
});
```

Any route without `authorize` runs unchecked once authenticated, including the `CRUDRoutes.READ` routes in the snippet above.

## How it works

`authorize({ spec })` runs after `AuthenticateComponent` and reads `Authentication.CURRENT_USER` from the Hono context. On entry, it marks `Authorization.GUARDED` on the context so related-model `include` checks run for guarded routes, then walks seven steps in order:

| Step | Check | Short-circuits when |
|---|---|---|
| 1 | `Authorization.SKIP_AUTHORIZATION` | Set -> `next()` |
| 2 | `Authentication.CURRENT_USER` | Missing -> `401` |
| 3 | Role shortcuts (`alwaysAllowRoles`, then `allowedRoles`) | Match -> `next()` |
| 4 | Per-route `voters` | `ALLOW` -> `next()`, `DENY` -> `403` |
| 5 | Resolve enforcer | None registered -> `403` (or `next()` with warning if `defaultDecision` is `ALLOW`) |
| 6 | Resolve domain and build/cache rules (`user.principalType` required -> `400` if missing) | - |
| 7 | `enforcer.evaluate()` | `DENY` (or `ABSTAIN` with `defaultDecision: DENY`) -> `403` |

> [!WARNING]
> Role shortcuts run before voters and the enforcer, so a voter cannot deny a principal matching `alwaysAllowRoles` or `allowedRoles`. See [Usage & Examples](./usage).

Each Casbin evaluation borrows an isolated enforcer from an internal pool, loads that user's policy lines, and evaluates without touching the database on a cache hit.

## See also

- [Usage & Examples](./usage) - routes, voters, CRUD integration, include checks, multi-tenant domains, and caching
- [API Reference](./api) - full option tables, binding keys, constants, enforcers, adapters, and builders
- [Error Reference](./errors) - every error code, status, and troubleshooting step
