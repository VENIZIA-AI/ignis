---
title: Authorization Usage
description: Securing REST and gRPC routes, voters, role shortcuts, CRUD integration, include read checks, model subjects, multi-tenant domains, and Redis policy caching.
difficulty: advanced
---

# Authorization Usage

**How do you wire authorization into real controllers, voters, CRUD endpoints, and multi-tenant APIs?** This guide covers each day-to-day pattern once the component is registered.

Think of this page as a set of route recipes after you know the kitchen: jump straight to the pattern you need, and check the [API Reference](./api) whenever you want the full option signatures.

## Securing REST and gRPC routes

Add `authorize` next to `authenticate` in `RouteConfigs`. Any route without `authorize` remains open to every authenticated user.

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  AuthorizationActions,
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  inject,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { ArticleService } from '../services/article.service';

const ArticleSchema = z.object({
  id: z.string(),
  title: z.string(),
});

const RouteConfigs = {
  DELETE_ARTICLE: {
    path: '/{id}',
    method: HTTP.Methods.DELETE,
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: {
      action: AuthorizationActions.DELETE,
      resource: 'Article',
      // Available to voters and custom enforcers; CasbinAuthorizationEnforcer ignores conditions.
      conditions: { ownerOnly: true },
    },
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({ description: 'Deleted article', schema: ArticleSchema }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/articles' })
export class ArticleController extends BaseRESTController {
  constructor(
    @inject({ target: ArticleService })
    private readonly articleService: ArticleService,
  ) {
    super({ scope: ArticleController.name });
  }

  override binding(): void {
    this.bindRoute({ configs: RouteConfigs.DELETE_ARTICLE }).to({
      handler: async (context) => {
        const { id } = context.req.valid('param');
        const deleted = await this.articleService.deleteById({ id });

        return context.json(deleted, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

### Decorator routes

For `@get`, `@post`, `@put`, `@patch`, or `@del`, omit `method` from `RouteConfigs` and type the handler with `TContextOf`:

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  AuthorizationActions,
  AuthorizationRoles,
  type IAuthRouteConfig,
  OpenAPIResponse,
  post,
  type TContextOf,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const CreateArticleSchema = z.object({ title: z.string() });
const ArticleSchema = z.object({ id: z.string(), title: z.string() });

const DecoratorRouteConfigs = {
  CREATE: {
    path: '/',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: {
      action: AuthorizationActions.CREATE,
      resource: 'Article',
      allowedRoles: ['editor', AuthorizationRoles.ADMIN.identifier],
    },
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Article payload',
        schema: CreateArticleSchema,
      }),
    },
    responses: OpenAPIResponse.json({ description: 'Created article', schema: ArticleSchema }),
  },
} satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>;

// Inside a BaseRESTController subclass with this.articleService injected:
@post({ configs: DecoratorRouteConfigs.CREATE })
async create(context: TContextOf<typeof DecoratorRouteConfigs.CREATE>) {
  const body = context.req.valid('json');
  const created = await this.articleService.create({ data: body });

  return context.json(created, HTTP.ResultCodes.RS_2.Created);
}
```

### Multiple specs and gRPC routes

Pass an array to require every check to pass on the same route. Rules build once per enforcer per request and are cached in `Authorization.RULES` (`Map<string, unknown>` keyed by enforcer name):

```typescript
authorize: [
  { action: AuthorizationActions.UPDATE, resource: 'User' },
  { action: AuthorizationActions.UPDATE, resource: 'Admin' },
]
```

gRPC routes accept the same `authorize` field on `@unary` and streaming RPC configs. `AbstractGRPCController.buildRPCMiddlewares()` runs `authenticate` first and `authorize` second (see [gRPC Controllers](/guides/core-concepts/grpc-controllers)):

```typescript
@unary({
  configs: {
    name: 'deleteUser',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: { action: AuthorizationActions.DELETE, resource: 'user' },
  },
})
async deleteUser(opts: { request: DeleteUserRequest; context: TRouteContext }) {
  return this.userService.deleteById({ id: opts.request.id });
}
```

### Standalone `authorize()` middleware

Use `authorize({ spec, enforcerName? })` when wiring a raw Hono router directly. Omit `enforcerName` to use the first registered enforcer:

```typescript
import { authenticate, Authentication, authorize, AuthorizationActions } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

app.delete(
  '/reports/:id',
  authenticate({ strategies: [Authentication.STRATEGY_JWT] }),
  authorize({
    spec: { action: AuthorizationActions.DELETE, resource: 'Report' },
    enforcerName: 'casbin',
  }),
  (context) => {
    return context.json({ deleted: true }, HTTP.ResultCodes.RS_2.Ok);
  },
);
```

## Voters

Voters run sequentially in pipeline step 4, before the enforcer. The first non-`ABSTAIN` decision wins:

- `AuthorizationDecisions.ALLOW`: grants immediately and skips remaining voters and the enforcer.
- `AuthorizationDecisions.DENY`: throws `403` immediately.
- `AuthorizationDecisions.ABSTAIN`: falls through to the next voter, then the enforcer.

> [!WARNING]
> Voters run after role shortcuts. A principal holding a role in `alwaysAllowRoles` or `spec.allowedRoles` is allowed before any voter executes, so a voter cannot deny it. Do not assign bypass roles to principals that voters must restrict.

```typescript
import {
  AuthorizationActions,
  AuthorizationDecisions,
  type TAuthorizationVoter,
} from '@venizia/ignis';
import type { ArticleService } from '../services/article.service';

const createOwnerVoter = (opts: { articleService: ArticleService }): TAuthorizationVoter => {
  return async ({ user, action, context }) => {
    if (action !== AuthorizationActions.UPDATE && action !== AuthorizationActions.DELETE) {
      return AuthorizationDecisions.ABSTAIN;
    }

    const id = context.req.param('id');

    if (!id) {
      return AuthorizationDecisions.ABSTAIN;
    }

    const article = await opts.articleService.findById({ id });

    if (!article) {
      return AuthorizationDecisions.ABSTAIN;
    }

    return article.authorId === user.userId
      ? AuthorizationDecisions.ALLOW
      : AuthorizationDecisions.ABSTAIN;
  };
};
```

Default to `ABSTAIN` when a voter has no opinion. Return `DENY` only when the request must be blocked even if later voters or Casbin would allow it.

## Role shortcuts and `AuthorizationRole`

Two options bypass both voters and the enforcer when `user.roles` matches:

- **Global**: `alwaysAllowRoles` in `IAuthorizeOptions`.
- **Per-route**: `allowedRoles` in `IAuthorizationSpec`.

`extractUserRoles()` normalizes each entry in `user.roles` to a string, reading strings as-is and objects in priority order: `identifier`, then `name`, then `String(id)`.

Use `AuthorizationRole` for priority-based role identifiers (`{paddedPriority}{delimiter}{name}`, default delimiter `'_'`) and comparisons:

```typescript
import { AuthorizationRole, AuthorizationRoles } from '@venizia/ignis';

const moderator = AuthorizationRole.build({ name: 'moderator', priority: 500 });
// moderator.identifier === '500_moderator'

AuthorizationRoles.SUPER_ADMIN.isHigherThan({ target: moderator }); // true (999 > 500)
```

## CRUD Factory Integration

Set controller-level `authorize` in `CRUDControllerFactory.build` and override individual routes as needed. Routes omitted from `routes` are not generated:

```typescript
import {
  Authentication,
  AuthorizationActions,
  AuthorizationRoles,
  CRUDControllerFactory,
  CRUDRoutes,
} from '@venizia/ignis';
import { ArticleRepository } from './repositories/article.repository';

export const ArticleController = CRUDControllerFactory.build({
  repository: ArticleRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  authorize: { action: AuthorizationActions.READ, resource: 'Article' },
  routes: {
    ...CRUDRoutes.READ,
    find: { authenticate: { skip: true } }, // public: skips BOTH authn and authz
    count: { authorize: { skip: true } }, // authenticated, no authz check
    create: { authorize: { action: AuthorizationActions.CREATE, resource: 'Article' } },
    updateById: { authorize: { action: AuthorizationActions.UPDATE, resource: 'Article' } },
    updateBy: { authorize: { action: AuthorizationActions.UPDATE, resource: 'Article' } },
    deleteById: {
      authorize: {
        action: AuthorizationActions.DELETE,
        resource: 'Article',
        allowedRoles: [AuthorizationRoles.ADMIN.identifier],
      },
    },
    deleteBy: { authorize: { action: AuthorizationActions.DELETE, resource: 'Article' } },
  },
});
```

> [!WARNING]
> A listed write route (`create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`) cannot inherit a controller-level `authorize` whose action is `read` (or an array where every spec is `read`). `CRUDControllerFactory.build` throws at boot unless each listed write route declares its own `authorize` (spec, array, or `{ skip: true }`) or sets `authenticate: { skip: true }`.

Resolution priority per route:

1. `authenticate: { skip: true }` - skips both authentication and authorization.
2. `authorize: { skip: true }` - skips authorization only (authentication still runs).
3. Per-route `authorize` - overrides the controller-level spec.
4. Omitted per-route `authorize` - inherits the controller-level spec.

## Reading related models with `include`

When `AuthorizeComponent` is registered, any repository read with `include` on a guarded route checks action `read` on the `authorize.principal` of every related model at every nesting level before any SQL runs. Each distinct model is evaluated once per request, and models without `authorize.principal` are not checked.

| Call site | Include check behavior |
|---|---|
| Guarded route (ran `authorize` middleware) | Checked: `401` with no user; `403` `core.authorization.denied` without a `read` grant on the related principal |
| Public route, `{ skip: true }` on authn/authz, or code running before `authorize` (e.g. auth strategy / app middleware) | Unchecked because `Authorization.GUARDED` is not yet set |
| Read with no HTTP request (jobs, consumers, root frames) | Refused with `403` |
| `Execution.run` with `ExecutionModes.SYSTEM` and a reason | Allowed |

Key differences from a route check:

- **Enforcer and domain**: Always uses the default enforcer and the global `IAuthorizeOptions.domainResolver` (never a route's `spec.domain`). If a route uses only `spec.domain` with no global `domainResolver`, scoped Casbin evaluates the include at `SYSTEM_WIDE`, refusing tenant-only grants rather than leaking data.
- **Shortcuts**: `alwaysAllowRoles` and `Authorization.SKIP_AUTHORIZATION` apply; voters and `spec.allowedRoles` do not.
- **Limit**: A model reached only through a relation path in a `where` filter is not checked yet.

### Disabling the include check

`includeCheck` defaults to `{ use: true }`. Set `includeCheck: { use: false }` in `IAuthorizeOptions` to turn off include read checks globally (both in route handlers and background reads):

```typescript
this.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
  defaultDecision: AuthorizationDecisions.DENY,
  includeCheck: { use: false },
});
```

> [!WARNING]
> With `includeCheck: { use: false }`, a caller with a grant on a route can include any nested relation at any depth, constrained only by row scope (`access`) and hidden columns. Any value other than `{ use: true }` or `{ use: false }` fails boot with `500` before anything is bound.

## Dynamic skip and context variables

Set `Authorization.SKIP_AUTHORIZATION` in an earlier middleware to bypass authorization for one request (step 1). Never hardcode a shared secret in source code; read it from configuration:

```typescript
import { Authorization } from '@venizia/ignis';
import { timingSafeEqual } from 'node:crypto';
import { defineMiddleware } from 'hono/handler';

const createInternalBypassMiddleware = (opts: { expectedToken: string }) => {
  const expected = Buffer.from(opts.expectedToken, 'utf8');

  return defineMiddleware(async (context, next) => {
    const token = context.req.header('X-Internal-Service');

    if (token) {
      const provided = Buffer.from(token, 'utf8');
      if (provided.length === expected.length && timingSafeEqual(provided, expected)) {
        context.set(Authorization.SKIP_AUTHORIZATION, true);
      }
    }

    return next();
  });
};
```

Typed Hono context keys from `ContextVariableMap`:

- `context.get(Authentication.CURRENT_USER)` -> `IAuthUser`
- `context.get(Authorization.RULES)` -> `Map<string, unknown>` (per-request cache keyed by enforcer name)
- `context.get(Authorization.SKIP_AUTHORIZATION)` -> `boolean`
- `context.get(Authorization.GUARDED)` -> `boolean`

To force a mid-request rule rebuild (for example after changing a user's roles inline), clear the map with `context.set(Authorization.RULES, new Map())`. Every new HTTP request starts with an empty cache.

> [!WARNING]
> `Authorization.DOMAIN` is not in `ContextVariableMap`. The pipeline writes it only for observability and evaluates against a local variable so a domain-less spec can never inherit a prior spec's tenant domain. Log it if needed; do not make access decisions from it.

## Model-Based Resource References

Declare `settings.authorize.principal` on `@model` so routes and include checks reference `Model.AUTHORIZATION_SUBJECT` instead of repeating string literals:

```typescript
import { model, ModelFactory, PostgresIdEnricher, type TEntityObject } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const articleTable = pgTable('Article', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: text('title').notNull(),
});

@model({
  settings: { authorize: { principal: 'article' } },
})
export class Article extends ModelFactory.defineEntity({ table: articleTable }) {}

export type TArticle = TEntityObject<typeof Article>;
// Article.AUTHORIZATION_SUBJECT === 'article'
```

Use `Article.AUTHORIZATION_SUBJECT` in route specs:

```typescript
authorize: {
  action: AuthorizationActions.READ,
  resource: Article.AUTHORIZATION_SUBJECT,
}
```

> [!WARNING]
> Without `settings.authorize.principal`, `Model.AUTHORIZATION_SUBJECT` falls back to the class name. Minified production builds rename classes, so always declare `authorize.principal` on any model referenced by authorization rules or `include` checks.

Query every registered principal at runtime (for example during policy seeding):

```typescript
import { AuthorizeModelFormats, MetadataRegistry } from '@venizia/ignis';

const registry = MetadataRegistry.getInstance();
const list = registry.models.authorize.principals({ format: AuthorizeModelFormats.ARRAY });
const byModel = registry.models.authorize.principals({ format: AuthorizeModelFormats.RECORD });
```

## RBAC with Domains (Multi-Tenant)

When a user holds different roles in different tenants, domain-scoped RBAC keeps policy lines linear (`memberships + permissions`) instead of a `permissions x tenants` cross-product.

Use the **scoped model** (`isScoped: true` + `ScopedCasbinAdapter` + `CASBIN_RBAC_DOMAIN_SCOPED_MODEL`) for new apps. Use the manual flat model only if you maintain a custom `.conf`.

### Scoped model and domain resolution

Set `spec.domain` per route (declarative or resolver) or set a global `domainResolver` on `IAuthorizeOptions`:

```typescript
import {
  authorize,
  AuthorizationActions,
  AuthorizationDomainSources,
} from '@venizia/ignis';

// Declarative: reads :merchantId and builds "Merchant_<id>"
const byParam = authorize({
  spec: {
    action: AuthorizationActions.READ,
    resource: 'Order',
    domain: { from: AuthorizationDomainSources.PARAM, key: 'merchantId', type: 'Merchant' },
  },
});

// Resolver: return { type, id }, or null for SYSTEM_WIDE
const byResolver = authorize({
  spec: {
    action: AuthorizationActions.READ,
    resource: 'Order',
    domain: ({ context }) => {
      const merchantId = resolveActiveMerchant({ context });

      return merchantId ? { type: 'Merchant', id: merchantId } : null;
    },
  },
});
```

Resolution precedence: `spec.domain` (resolver, then declarative) -> global `IAuthorizeOptions.domainResolver` -> `AuthorizationDomainScopes.SYSTEM_WIDE`.

In scoped mode, a route with no domain source (or a resolver returning `null`) enforces `SYSTEM_WIDE` - super-admin scope, not tenant scope.

### Domain hierarchies via `resolveDomainEdges`

`ScopedCasbinAdapter` loads `domain_inherits` rows as `g3` edges automatically. If your tenant hierarchy lives as foreign keys on business tables instead, pass `resolveDomainEdges` to `ScopedCasbinAdapter`:

```typescript
import { ScopedCasbinAdapter } from '@venizia/ignis';

const adapter = new ScopedCasbinAdapter({
  dataSource,
  entities,
  resolveDomainEdges: async ({ principal, domains }) => {
    // Return { child, parent } pairs already formatted as "<Type>_<id>"
    return loadMerchantToOrganizerEdges({ principal, domains });
  },
});
```

> [!WARNING]
> Two safety rules for `resolveDomainEdges`:
>
> - **Fail-closed on error**: If `resolveDomainEdges` throws, the entire policy load fails, the request errors, and nothing is cached. It never falls back to empty or unexpanded edges, because a missing `g3` edge can stop a parent-domain `deny` rule from matching and turn a denial into an allow.
> - **Membership closure only**: `domains` contains only the principal's `join_domain` rows plus reachable `domain_inherits` ends - not domains from `assign_role`. Principals that hold `assign_role` without a matching `join_domain` silently receive fewer `g3` edges.

### Policy caching and revocation

`CasbinAuthorizationEnforcer` supports Redis caching for per-user policy lines (`expiresIn` must be at least 10 seconds, and `keyFn` must return a non-empty string):

```typescript
import {
  AuthorizationEnforcerRegistry,
  CasbinEnforcerCachedDrivers,
  type ICasbinEnforcerOptions,
} from '@venizia/ignis';
import { DurationUnits } from '@venizia/ignis-helpers';

const cached: ICasbinEnforcerOptions['cached'] = {
  use: true,
  driver: CasbinEnforcerCachedDrivers.REDIS,
  options: {
    connection: redisHelper,
    expiresIn: { value: 5, unit: DurationUnits.MINUTE },
    keyFn: ({ user }) => {
      return `authz:policies:${user.principalType}:${user.userId}`;
    },
  },
};

// After committing a grant or revocation in the database:
await AuthorizationEnforcerRegistry.getInstance().invalidateUserCache({ user });
// Or drop and immediately warm the cache:
await AuthorizationEnforcerRegistry.getInstance().rebuildUserCache({ user });
```

How revocation stays safe under concurrency:

- **Generation mark**: `invalidateUserCache()` writes a fresh UUID under `<key>:generation` (TTL = `2 * expiresIn`) and deletes `<key>`. Every read fetches `<key>:generation` before querying the database: when no mark exists it stores the bare `lines` array, and once a mark exists it stores `{ generation, lines }`. Lines loaded before an invalidation carry an old generation and are never served after it, even across separate server processes.
- **Slow loads are not cached**: The elapsed timer starts before reading `<key>:generation`. If the read and load together take `expiresIn` or longer, the lines are returned to the caller but skipped from Redis, because a generation mark written during that load could expire before the newly written cache entry.

Cache limits:

- Call `invalidateUserCache()` only after the database revocation commits; a lagging read replica can still feed old rows to a rebuild.
- Never delete the Redis key manually. A raw `DEL` writes no generation mark, so an in-flight read can write stale lines back.
- A Redis instance under memory pressure that evicts `<key>:generation` early can allow a stale entry from an in-flight load to survive until its own TTL expires.
- During a rolling upgrade, every process sharing the Redis key must run `@venizia/ignis` 0.5.2-3 or later; an older process neither writes nor checks `<key>:generation`, so until every process is upgraded a revoked permission can still be served if an older process handled the invalidation.
- An adapter reading from a remote service must throw on failure instead of returning partial lines.

### Flat model (lower-level)

If you use a custom flat `g + p` model (`g = _, _, _`) instead of `isScoped: true`, pass `domainMatching` and a `normalizePayloadFn` that always returns `domain`:

```typescript
import {
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  CasbinAuthorizationEnforcer,
  CasbinDomainMatchingFunctions,
  CasbinEnforcerModelDrivers,
  type ICasbinEnforcerOptions,
} from '@venizia/ignis';

const flatModel = `
[request_definition]
r = sub, dom, obj, act

[policy_definition]
p = sub, dom, obj, act, eft

[role_definition]
g = _, _, _

[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))

[matchers]
m = g(r.sub, p.sub, r.dom) && keyMatch(r.dom, p.dom) && r.obj == p.obj && r.act == p.act
`;

const enforcerOptions = {
  model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: flatModel },
  adapter,
  cached,
  normalizePayloadFn: ({ user, action, resource, context }) => {
    const merchantId = resolveActiveMerchant({ context });
    if (!merchantId) {
      throw new Error('Missing active merchant');
    }

    return {
      subject: `User_${user.userId}`,
      domain: `Merchant_${merchantId}`,
      resource,
      action,
    };
  },
  domainMatching: { roleDefinition: 'g', fn: CasbinDomainMatchingFunctions.KEY_MATCH },
} satisfies ICasbinEnforcerOptions;

// Inside Application.preConfigure():
AuthorizationEnforcerRegistry.getInstance().register({
  container: this,
  enforcers: [
    {
      enforcer: CasbinAuthorizationEnforcer,
      name: 'casbin',
      type: AuthorizationEnforcerTypes.CASBIN,
      options: enforcerOptions,
    },
  ],
});
```

- `CasbinDomainMatchingFunctions.KEY_MATCH` treats only `*` as a wildcard and is the safest choice for opaque IDs like `Merchant_<uuid>` (see [API Reference - Constants](./api#constants) for path and regex matchers).
- Casbin calls `fn(requestDomain, policyDomain)`: keep wildcards on the stored side (`*` or exact domain values, never `Merchant_*`).
- If `domainMatching.roleDefinition` is not declared under `[role_definition]`, `configure()` throws at boot so wildcard domains are never silently ignored.

| Case | Policy lines | Request | Outcome |
|---|---|---|---|
| Scoped role | `g, User_u, Role_owner, Merchant_A` + `p, Role_owner, *, Order.find, read, allow` | `(User_u, Merchant_A, Order.find, read)` | `allow` |
| Tenant isolation | Same as above | `(User_u, Merchant_B, Order.find, read)` | `deny` |
| Global role | `g, User_u, Role_guest, *` + `p, Role_guest, *, Onboarding, create, allow` | `(User_u, Merchant_X, Onboarding, create)` | `allow` |
| Explicit deny | `p, Role_x, *, Secret, read, deny` + `p, Role_y, *, Secret, read, allow` | Any domain with both roles | `deny` |

## Custom enforcer and custom adapter

### Custom enforcer

Implement `IAuthorizationEnforcer` to replace or supplement Casbin, then register it with `type: AuthorizationEnforcerTypes.CUSTOM`. Inject per-enforcer options with `@inject({ key: AuthorizeBindingKeys.enforcerOptions('my-custom') })`:

```typescript
import {
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  BaseHelper,
  type IAuthorizationEnforcer,
  type IAuthorizationRequest,
  type IAuthorizationUser,
  type TAuthorizationDecision,
  type TContext,
} from '@venizia/ignis';
import type { Env } from 'hono';

type TMyRules = Map<string, Set<string>>;

export class MyCustomEnforcer
  extends BaseHelper
  implements IAuthorizationEnforcer<Env, string, string, TMyRules>
{
  name = 'my-custom';

  constructor() {
    super({ scope: MyCustomEnforcer.name });
  }

  async configure(): Promise<void> {}

  async buildRules(opts: {
    user: IAuthorizationUser;
    context: TContext;
  }): Promise<TMyRules> {
    return new Map();
  }

  async evaluate(opts: {
    rules: TMyRules;
    request: IAuthorizationRequest;
    context: TContext;
  }): Promise<TAuthorizationDecision> {
    const actions = opts.rules.get(opts.request.resource);

    return actions?.has(opts.request.action)
      ? AuthorizationDecisions.ALLOW
      : AuthorizationDecisions.DENY;
  }
}

// Inside Application.preConfigure():
AuthorizationEnforcerRegistry.getInstance().register({
  container: this,
  enforcers: [
    {
      enforcer: MyCustomEnforcer,
      name: 'my-custom',
      type: AuthorizationEnforcerTypes.CUSTOM,
    },
  ],
});
```

### Custom filtered adapter

Extend `BaseFilteredAdapter` only when your policy schema does not fit `ScopedCasbinAdapter`. Implement `loadFilteredPolicy`, query through `this.query({ statement })` (or `await this.resolveConnector()`), and finish with `this.loadLines({ model, lines })`:

```typescript
import {
  BaseFilteredAdapter,
  type ICasbinPolicyFilter,
  type ICasbinPolicySource,
} from '@venizia/ignis';
import type { Model } from 'casbin';
import { sql } from 'drizzle-orm';

export class MyCustomAdapter extends BaseFilteredAdapter<ICasbinPolicyFilter> {
  constructor(opts: { dataSource: ICasbinPolicySource }) {
    super({ scope: MyCustomAdapter.name, dataSource: opts.dataSource });
  }

  async loadFilteredPolicy(model: Model, filter: ICasbinPolicyFilter): Promise<void> {
    const subject = `${filter.principal.type}_${filter.principal.id}`;
    const rows = await this.query<{ line: string }>({
      statement: sql`SELECT line FROM custom_policies WHERE subject = ${subject}`,
    });

    await this.loadLines({
      model,
      lines: rows.map((row) => {
        return row.line;
      }),
    });
  }
}
```

## See also

- [Overview](./) - component registration and the seven-step pipeline
- [API Reference](./api) - full option tables, constants, adapters, and builders
- [Error Reference](./errors) - every error message and troubleshooting guide
