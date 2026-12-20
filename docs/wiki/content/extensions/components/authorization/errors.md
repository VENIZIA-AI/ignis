# Authorization - Error Reference

> Complete error messages and troubleshooting for the authorization module. See [Setup & Configuration](./) for initial setup.

## Find what you need

| You want to | Go to |
|---|---|
| See every error message, status code, and cause in one table | [Complete Error Reference](#complete-error-reference) |
| See which pipeline step throws which error | [Error Flow Diagram](#error-flow-diagram) |
| Fix a specific error message you're staring at | [Troubleshooting](#troubleshooting) |
| Debug "authorization does nothing" during rollout | [Authorization is not running](#authorization-is-not-running) |
| Debug rules rebuilding when you expected a cache hit | [Rules are rebuilt on every request](#rules-are-rebuilt-on-every-request) |
| Debug policies that don't seem to load | [Casbin policies not loading](#casbin-policies-not-loading) |
| Debug a Redis cache that never hits | [Redis cache not working](#redis-cache-not-working) |

## Error Flow Diagram

```mermaid
flowchart TD
    Req([Request arrives]) --> S1{"Step 1: SKIP?"}
    S1 -->|Yes| OK1([No error - skip])
    S1 -->|No| S2{"Step 2: User?"}
    S2 -->|No| E401[/"401: No authenticated user found"/]
    S2 -->|Yes| S3{"Step 3: Role shortcuts"}
    S3 -->|Match| OK2([No error - bypass])
    S3 -->|No match| S4{"Step 4: Voters"}
    S4 -->|DENY| E403a[/"403: Authorization denied by voter"/]
    S4 -->|ALLOW/ABSTAIN| S5{"Step 5: Enforcers registered?"}

    S5 -->|No enforcers, defaultDecision: allow| OK3([No error - allow, warning logged])
    S5 -->|No enforcers, defaultDecision: deny or unset| E403c[/"403: no enforcer registered"/]
    S5 -->|Yes| S5b{"Resolve enforcer"}
    S5b -->|Name not found| E400b[/"400: Descriptor not found"/]
    S5b -->|DI fails| E400c[/"400: Failed to resolve"/]
    S5b -->|OK| S6{"Step 6: Build rules"}

    S6 -->|Not configured| E400d[/"400: Not configured. Call configure() first."/]
    S6 -->|No FilteredAdapter| E400e[/"400: Adapter does not support loadFilteredPolicy"/]
    S6 -->|Empty Redis key| E400f[/"400: keyFn returned an empty cache key"/]
    S6 -->|No principalType| E400g[/"400: principalType is required"/]
    S6 -->|OK| S7{"Step 7: Evaluate"}

    S7 -->|No action/resource| E400h[/"400: action and resource required"/]
    S7 -->|ALLOW| OK4([Authorized])
    S7 -->|DENY / ABSTAIN-as-deny| E403b[/"403: Authorization denied"/]

    style E401 fill:#f8d7da,stroke:#dc3545,color:#212529
    style E403a fill:#f8d7da,stroke:#dc3545,color:#212529
    style E403b fill:#f8d7da,stroke:#dc3545,color:#212529
    style E403c fill:#f8d7da,stroke:#dc3545,color:#212529
    style E400b fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400c fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400d fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400e fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400f fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400g fill:#fff3cd,stroke:#ffc107,color:#212529
    style E400h fill:#fff3cd,stroke:#ffc107,color:#212529
```

## Complete Error Reference

All error messages from the authorization module, organized by source. **Status** is what `error.statusCode` holds. Most calls use `getError({ message })` with no explicit `statusCode`, so the shared `ApplicationError` defaults it to **400**. Only the request-pipeline errors below (steps 2, 4, 7) set an explicit `401`/`403`.

### Component Errors (`AuthorizeComponent`)

Thrown during `binding()`, at application startup.

| Error Message | Status | Method | Cause |
|---------------|--------|--------|-------|
| `[AuthorizeComponent] No authorize options found.` | 400 | `binding` | `IAuthorizeOptions` was never bound before `this.component(AuthorizeComponent)` |

The message goes on: `Bind options to AuthorizeBindingKeys.OPTIONS before registering the component.`

### Enforcer Registry Errors (`AuthorizationEnforcerRegistry` + inherited `AbstractAuthRegistry`)

| Error Message | Status | Method | Cause |
|---------------|--------|--------|-------|
| <code v-pre>[getKey] Invalid name &#124; name: {{name}}</code> | 400 | `getKey` | Enforcer name is empty or falsy |
| `[AuthorizationEnforcerRegistry] No items registered` | 400 | `getDefaultName` | `getDefaultEnforcerName()` called with zero enforcers registered |
| <code v-pre>[AuthorizationEnforcerRegistry] Duplicate enforcer name(s): {{names}}</code> | 400 | `register` | Two or more enforcers in the same `register()` call share a name |
| <code v-pre>[AuthorizationEnforcerRegistry] Enforcer already registered: {{name}}</code> | 400 | `register` | An enforcer with this name was already registered in a previous call |
| <code v-pre>[AuthorizationEnforcerRegistry] Descriptor not found: {{name}}</code> | 400 | `resolveDescriptor` | `enforcerName` doesn't match any registered enforcer |
| <code v-pre>[AuthorizationEnforcerRegistry] Failed to resolve: {{name}}</code> | 400 | `resolveDescriptor` | The registered class has unsatisfied `@inject` dependencies |
| <code v-pre>[AuthorizationEnforcerRegistry] Enforcer "{{name}}" does not support cache invalidation</code> | 400 | `invalidateUserCache` / `rebuildUserCache` | The resolved enforcer doesn't implement the optional cache-management methods |

> [!NOTE]
> `[AuthorizationEnforcerRegistry] No items registered` can only surface if `getDefaultEnforcerName()` is called directly. During normal middleware execution, the provider checks `registry.hasEnforcers()` first and denies (or, with `defaultDecision: 'allow'`, proceeds) before ever calling `getDefaultEnforcerName()`, so it never reaches this throw.

### Authorization Provider Errors (`AuthorizationProvider` - the request pipeline)

The only errors in the module with an **explicit** `statusCode`.

| Error Message | Status | Pipeline step | Cause |
|---------------|--------|------|-------|
| `Authorization failed: No authenticated user found` | 401 | 2 - User check | `Authentication.CURRENT_USER` is missing from the Hono context |
| <code v-pre>Authorization denied by voter &#124; action: {{action}} &#124; resource: {{resource}}</code> | 403 | 4 - Voters | A voter function returned `AuthorizationDecisions.DENY` |
| `Authorization failed: authorize() was declared for this route but no enforcer is registered` | 403 | 5 - Resolve enforcer | `hasEnforcers()` is `false` and `defaultDecision` is `'deny'` (the default) or unset |
| `Authorization failed: user.principalType is required for enforcer-based authorization` | 400 | 6 - Build rules | The authenticated user object has no `principalType` field |
| <code v-pre>Authorization denied &#124; action: {{action}} &#124; resource: {{resource}}</code> | 403 | 7 - Evaluate | The enforcer returned `DENY`, or `ABSTAIN` and `defaultDecision` resolved to `'deny'` |

The step 5 message ends with <code v-pre>&#124; path: {{path}}</code>.

### Casbin Enforcer Errors - Startup (`CasbinAuthorizationEnforcer.configure()`)

| Error Message | Status | Method | Cause |
|---------------|--------|--------|-------|
| `[CasbinAuthorizationEnforcer] "casbin" is not installed` | 400 | `configure` | The optional `casbin` peer dependency isn't installed |
| `[CasbinAuthorizationEnforcer] options.model is required.` | 400 | `configure` | `model` is missing from the enforcer options |
| `[CasbinAuthorizationEnforcer] options.cached is required.` | 400 | `configure` | `cached` is missing from the enforcer options |
| `[Toggle] A toggle must be { use: true } or { use: false }` | 500 | `configure` | `cached` is not a plain object with a boolean `use`; the message names `options.cached` |
| <code v-pre>[registerMatchers] Role definition "{{name}}" is not declared in the Casbin model.</code> | 400 | `configure` (via `registerMatchers`) | `domainMatching.roleDefinition` isn't declared in `[role_definition]` (only checked when `domainMatching` is set) |
| `[CasbinAuthorizationEnforcer] Matcher smoke test failed at warmup` | 400 | `configure` (via `assertMatcherCompilesSync`) | The matcher expression doesn't compile: syntax error, an unregistered function, or an arity mismatch |
| `[CasbinAuthorizationEnforcer] cached.options.expiresIn must be at least 10000 milliseconds` | 400 | `configure` (via `validateExpiresIn`) | `cached.options.expiresIn` is below `MIN_EXPIRES_IN_MS` (10,000 ms), or is not a valid `{ value, unit }` duration |
| <code v-pre>[resolveDomainMatchingFn] Unsupported func: {{name}} &#124; Valids: [...]</code> | 400 | `configure` (via `registerMatchers`) | `domainMatching.fn` isn't a `CasbinDomainMatchingFunctions` value |
| <code v-pre>[resolveModel] Invalid model.driver &#124; Valids: [file, text]</code> | 400 | `configure` (via `resolveModel`) | `model.driver` isn't `'file'` or `'text'` |

Three messages continue past the cell:

- The `registerMatchers` role message adds: <code v-pre>Declare it under [role_definition] (e.g. `g = _, _, _`) before enabling domainMatching.</code>
- The smoke test message adds: <code v-pre>- the model matcher did not compile ... {{error}}</code>
- The `expiresIn` message ends with <code v-pre>&#124; Received: {{duration as JSON}}</code>.

> [!NOTE]
> `cached` is a typed discriminated union (`{ use: false } | { use: true; driver: 'redis'; ... }`), so an unsupported cache driver fails at compile time - there is no `Invalid cached.driver` runtime error. Caching is **Redis-only**.

### Scoped Casbin Adapter Errors - Construction (`ScopedCasbinAdapter`, `CustomGrantExpander`)

| Error Message | Status | Cause |
|---------------|--------|-------|
| `[Toggle] A toggle must be { use: true } or { use: false }` | 500 | `entities.softDelete` is set and is not a plain object with a boolean `use` |
| <code v-pre>[{{adapter}}] entities.softDelete.columnName must be a non-empty string when use is true</code> | 500 | `softDelete.use` is true and `columnName` is missing, empty or not a string |

### Casbin Enforcer Errors - Runtime (`buildRules` / `evaluate` / cache management)

| Error Message | Status | Method | Cause |
|---------------|--------|--------|-------|
| `[CasbinAuthorizationEnforcer] Not configured. Call configure() first.` | 400 | `evaluate` | `evaluate()` ran before `configure()` built the enforcer pool - should not happen via `resolveEnforcer()` |
| `[CasbinAuthorizationEnforcer] request.action and request.resource are required.` | 400 | `evaluate` | Malformed `IAuthorizationRequest` passed to `evaluate()` |
| `[CasbinAuthorizationEnforcer] keyFn returned an empty cache key.` | 400 | `resolveCacheKey` (via `buildRules`, `invalidateUserCache`, `rebuildUserCache`) | `cached.options.keyFn` returned a falsy value for this user |
| `[CasbinAuthorizationEnforcer] Cache management requires the redis cache driver, but caching is disabled.` | 400 | `invalidateUserCache` / `rebuildUserCache` (via `requireRedisCache`) | Called with `cached: { use: false }` |
| `[extractUserLines] Adapter does not support loadFilteredPolicy.` | 400 | `buildRules` (via `extractUserLines`) | `options.adapter` doesn't implement casbin's `FilteredAdapter.loadFilteredPolicy` |
| `[loadPolicyLinesIntoModel] Not configured. Call configure() first.` | 400 | `evaluate` (via `loadPolicyLinesIntoModel`) | Same root cause as the `evaluate` "Not configured" row, different call site |

**Not an error** - `[CasbinAuthorizationEnforcer] Cached payload is not an array of policy lines.` `parseCachedPolicyLines` logs this at `warn` level; it never throws up to the caller. A corrupted or legacy Redis entry is discarded, and the lines are refetched from the adapter. The request never 500s (or 400s) on cache corruption.

## Troubleshooting

### "[AuthorizeComponent] No authorize options found"

**Cause:** `AuthorizeComponent` was registered but `IAuthorizeOptions` was not bound to the container.

**Fix:** Bind options **before** registering the component.

```typescript
this.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
  defaultDecision: 'deny',
  alwaysAllowRoles: ['999_super-admin'],
});

this.component(AuthorizeComponent);
```

### "Authorization failed: No authenticated user found"

**Cause:** The authorization middleware runs after authentication, but no user was found on the context (`Authentication.CURRENT_USER` is `undefined`). Common triggers:

- The route has `authorize` but no `authenticate`.
- Authentication was skipped, but authorization wasn't.
- The request genuinely has no valid credentials.

**Fix:** Every route with `authorize` needs a matching `authenticate` config.

```typescript
this.defineRoute({
  configs: {
    path: '/',
    method: 'get',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },  // must be present
    authorize: { action: AuthorizationActions.READ, resource: 'Article' },
    // ...
  },
  handler: async context => { /* ... */ },
});
```

### "Authorization failed: user.principalType is required"

**Cause:** The authenticated user object has no `principalType` field. Enforcer-based authorization uses it to build the casbin subject - for example, `User_123`.

**Fix:** Set `principalType` when you build the user in your authentication service or token payload.

```typescript
return {
  userId: '123',
  principalType: 'User', // required for authorization
  roles: [...],
};
```

> [!NOTE]
> `principalType` is read via the `IAuthUser` index signature, not a dedicated field - it must be a real property on the returned user object.

### "Authorization denied by voter | action: ... | resource: ..."

**Cause:** A voter function explicitly returned `AuthorizationDecisions.DENY`.

**Fix:** Inspect the voter named in your logs. Common causes:

- An ownership check failed.
- A time-window check rejected the request.
- A resource-state check (locked/archived) blocked it.

### "Authorization denied | action: ... | resource: ..."

**Cause:** `enforcer.evaluate()` returned `DENY`, or `ABSTAIN` and it fell back to `defaultDecision`. Usually one of:

- No matching policy for the user.
- A matching `deny` policy.
- The model doesn't cover the requested domain/resource/action combination.

**Fix:** Work through this checklist:

1. **Policies are loaded correctly** - verify the adapter returns the right rows for this user (`ScopedCasbinAdapter` reads `PolicyDefinition` filtered by `subject_type`/`subject_id`).
2. **Subject format matches.** `normalizePayloadFn` (or the default scoped payload) must produce a subject that matches what's stored - for example, `User_123`.
3. **The model covers the request.** For a custom (non-scoped) `.conf`, confirm the matcher handles the action/resource/domain shape you're sending.
4. **Set `defaultDecision` explicitly** - don't rely on an implicit fallback:

```typescript
this.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
  defaultDecision: 'deny', // explicit is better than implicit
});
```

### "[include] Authorization denied | action: read | resource: ..."

**What it means**

- A read with `include` was refused by the default enforcer.
- Requests to a route that runs the authorize middleware (no skip) and reads with an include get the error: 401 when no user is signed in, 403 `core.authorization.denied` when the user has no read grant on the related model's principal.
- Requests to a route that runs no authorize middleware (public route, `authorize { skip: true }`, `authenticate { skip: true }`, or a custom route with no authorize spec) read includes unchecked, with or without a user, and never get this error from the include check.
- Every related model in the include is checked for action `read` on its principal before any SQL runs, at every level. Each model is asked once.
- The principal is the model's `@model({ settings: { authorize: { principal: '...' } } })` value. A model with no principal is not checked.
- The resource named in the message is the principal only, never data.
- Includes are always judged by the default enforcer, even on a route using a non-default `enforcerName`.
- With `domainResolver` set, the domain is resolved once per request, as the route middleware does. The per-route `spec.domain` does not apply to includes, because an include has no route spec. With a per-route `spec.domain` and no global resolver, the include is judged system-wide, so a tenant-only grant is refused.

**Why a request that worked before now gives 403**

- Requests that include related models may now return 403: this release checks includes, while before, related models were fetched with no check.
- Example: `GET /orders?filter={"include":[{"relation":"invoices"}]}`, `Order` principal `order`, `Invoice` principal `invoice`. A sales role with a read rule on `order` only gets 403; with a read rule on `invoice` too, 200 with the invoices.
- Not checked yet: a model reached only by a relation path in a where filter.

**How to fix it**

- Grant a read rule on the named principal, in the right domain for a multi-tenant app.
- A background job with no request runs in a SYSTEM frame (`Execution.run` with mode `ExecutionModes.SYSTEM` and a reason) and is allowed. Without a request it is 403 in a scoped frame, and the message lists every subject, joined with a comma.
- On a route that runs the authorize middleware, a request with no signed-in user is 401.
- Never wrap client reads in a SYSTEM frame to get past the check.

**Other refusals on includes**

- No enforcer registered and `defaultDecision` not `allow`: 403 `core.authorization.denied`. The route check would give `ENFORCER_NOT_REGISTERED` instead.
- Voters and `spec.allowedRoles` do not apply to includes; the always-allow roles and the skip flag do.

### "[AuthorizationEnforcerRegistry] Duplicate enforcer name(s): ..."

**Cause:** Two or more enforcers in the same `register()` call have the same name.

**Fix:** Give every enforcer in the call a unique name.

```typescript
AuthorizationEnforcerRegistry.getInstance().register({
  container: this,
  enforcers: [
    { enforcer: CasbinAuthorizationEnforcer, name: 'casbin', type: 'casbin', options: { /* ... */ } },
    { enforcer: MyCustomEnforcer, name: 'custom', type: 'custom' }, // different name
  ],
});
```

### "[AuthorizationEnforcerRegistry] Enforcer already registered: ..."

**Cause:** An enforcer with this name was already registered in a previous `register()` call - the registry doesn't allow overwriting.

**Fix:** Register each name once. Call `AuthorizationEnforcerRegistry.getInstance().reset()` first if you genuinely need to re-register (typically only in tests).

Two applications alive in one process hit this on purpose: the registry is process-wide and the authorization middleware reads it at request time, so a second `casbin` would otherwise answer the first application's requests. `ApplicationBootAssertion.assert` from `@venizia/ignis/testing` resets the registry before it boots, so booting in a test, once or many times, needs no reset of your own. It is meant for a process that is being booted for a check, not one serving an application.

### "[AuthorizationEnforcerRegistry] Descriptor not found: ..."

**Cause:** `enforcerName` in an `authorize()` call doesn't match any registered enforcer name.

**Fix:** Match the name used in `register()`. The default (when `enforcerName` is omitted) is the first one registered.

### "[AuthorizationEnforcerRegistry] Failed to resolve: ..."

**Cause:** The enforcer class is registered, but DI resolution returned `null` - typically an unsatisfied `@inject` dependency in its constructor.

**Fix:** Confirm every `@inject` in the enforcer's constructor is bound in the same container before `resolveEnforcer()` runs.

### "[CasbinAuthorizationEnforcer] "casbin" is not installed"

**Cause:** The Casbin enforcer dynamically imports `casbin` in `configure()`, but the package isn't installed.

**Fix:**

```bash
bun add casbin
```

### "[CasbinAuthorizationEnforcer] options.model is required."

**Cause:** The enforcer options have no `model`.

**Fix:** Provide a model - inline text (recommended: `CASBIN_RBAC_DOMAIN_SCOPED_MODEL`) or a file path.

```typescript
options: {
  model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL },
  isScoped: true,
  adapter,
  cached: { use: false },
}
```

### "[registerMatchers] Role definition "g2" is not declared in the Casbin model..."

**Cause:** `domainMatching.roleDefinition` references a relation the model doesn't declare under `[role_definition]`. Without this check, Casbin would register the function as a silent no-op, leaving wildcard domains permanently unmatched - global roles would be silently denied. The enforcer throws at boot instead.

**Fix:** Point `roleDefinition` at a relation the model actually declares.

```typescript
domainMatching: { roleDefinition: 'g', fn: CasbinDomainMatchingFunctions.KEY_MATCH } // model must declare `g = _, _, _`
```

### "[CasbinAuthorizationEnforcer] Matcher smoke test failed at warmup..."

**Cause:** `assertMatcherCompilesSync()` runs a dummy `enforceSync()` at warmup to force casbin's lazy matcher compile. It failed for one of these reasons:

- A matcher syntax error.
- A function referenced in the matcher that was never registered.
- A request-arity mismatch (3 vs. 4 tokens).

**Fix:** Check the `[matchers]` section of your `.conf`.

- Scoped model: confirm `isScoped: true` is set. It registers `objectMatch` and `keyMatch` automatically.
- Custom flat model: confirm every function the matcher calls is registered via `domainMatching`.

### "[CasbinAuthorizationEnforcer] cached.options.expiresIn must be at least 10000 milliseconds"

**Cause:** `expiresIn` is below the 10,000 ms minimum (`MIN_EXPIRES_IN_MS`), or is not a valid `{ value, unit }` duration.

**Fix:**

```typescript
cached: {
  use: true,
  driver: 'redis',
  options: {
    connection: redisHelper,
    expiresIn: { value: 5, unit: DurationUnits.MINUTE }, // minimum: 10 seconds
    keyFn: ({ user }) => `authz:policies:${user.principalType}:${user.userId}`,
  },
},
```

### "[CasbinAuthorizationEnforcer] Not configured. Call configure() first."

**Cause:** `evaluate()` (or its internal `loadPolicyLinesIntoModel()`) ran before `configure()` built the enforcer pool. This shouldn't happen through `resolveEnforcer()`, which auto-configures. It can occur if the enforcer is resolved manually from the DI container.

**Fix:** Always go through the registry, which handles configure-once automatically.

```typescript
const enforcer = await AuthorizationEnforcerRegistry.getInstance().resolveEnforcer({ name: 'casbin' });
```

### "[CasbinAuthorizationEnforcer] keyFn returned an empty cache key."

**Cause:** `cached.options.keyFn` returned a falsy value for a user.

**Fix:** Always return a stable, non-empty key.

```typescript
keyFn: ({ user }) => `authz:policies:${user.principalType}:${user.userId}`,
```

### "[extractUserLines] Adapter does not support loadFilteredPolicy"

**Cause:** `options.adapter` doesn't implement casbin's `FilteredAdapter.loadFilteredPolicy`. Authorization always loads policies filtered by principal.

**Fix:** Use `ScopedCasbinAdapter`, or extend `BaseFilteredAdapter` and implement `loadFilteredPolicy`.

```typescript
import { ScopedCasbinAdapter } from '@venizia/ignis';

const adapter = new ScopedCasbinAdapter({ dataSource, entities: { /* IScopedCasbinEntities */ } });
```

### "[resolveModel] Invalid model.driver | Valids: [file, text]"

**Cause:** An unsupported `model.driver` string was passed.

**Fix:** Use `CasbinEnforcerModelDrivers.FILE` (`'file'`) or `CasbinEnforcerModelDrivers.TEXT` (`'text'`).

### "[CasbinAuthorizationEnforcer] Cache management requires the redis cache driver, but caching is disabled."

**Cause:** `invalidateUserCache()` or `rebuildUserCache()` was called on an enforcer configured with `cached: { use: false }`.

**Fix:** Either configure Redis caching, or don't call the cache-management methods for a non-cached enforcer.

## Common Patterns

### Authorization is not running

Check, in order:

1. `authorize` is actually set on the route config (not just `authenticate`).
2. `authenticate` isn't `{ skip: true }` - that skips authorization too, in the CRUD factory.
3. The component is registered AND at least one enforcer is registered via `AuthorizationEnforcerRegistry`.
4. If no enforcers are registered, the middleware denies with a 403 naming the missing enforcer - unless `defaultDecision: 'allow'` is set, in which case it proceeds and logs a warning. A warning in your logs on every request is often the real sign of "no enforcer registered" during rollout.

### Rules are rebuilt on every request

Rules cache on `Authorization.RULES`, but only **within one request**:

- A new HTTP request always starts with an empty cache.
- Multiple `authorize` specs on the same route share the cache - only the first builds.
- `undefined`/`null` on `Authorization.RULES` triggers a rebuild - `c.set(Authorization.RULES, null)` forces one mid-request.

### Casbin policies not loading

1. **Adapter entities** - `IScopedCasbinEntities` (`policyDefinition`/`permission` table + schema names, `principals`, `domainTypes`) must match your actual database schema.
2. **Variant column** - `PolicyDefinition.variant` must use `AuthorizationPolicyVariants.*.action` values: `grant`, `assign_role`, `join_domain`, `role_inherits`, `resource_inherits`, `action_inherits`, `domain_inherits`.
3. **Subject/target types** - the adapter's SQL filters by `subject_type`/`target_type` against `principals` and `domainTypes`; a mismatch silently returns zero rows.
4. **Model** - scoped RBAC needs `CASBIN_RBAC_DOMAIN_SCOPED_MODEL` with `isScoped: true` together; one without the other misfires.

### Redis cache not working

1. **Connection** - verify the `IRedisHelper` (`RedisSingleHelper`/`RedisClusterHelper`/`RedisSentinelHelper`) is actually connected.
2. **`keyFn`** - must return a unique, non-empty key per user.
3. **`expiresIn`** - must be at least 10 seconds (`MIN_EXPIRES_IN_MS`).
4. **Corruption is silent.** A malformed cached payload is discarded and refetched (see the Casbin runtime error table above). If caching never seems to hit, suspect a `keyFn` mismatch before corruption.

## See Also

- [Setup & Configuration](./) -- Binding keys, options interfaces, and initial setup
- [Usage & Examples](./usage) -- Securing routes, voters, patterns, and CRUD integration
- [API Reference](./api) -- Architecture, enforcer internals, provider, registry, and adapters
