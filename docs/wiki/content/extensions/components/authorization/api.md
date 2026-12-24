---
title: Authorization Reference
description: Exported symbols, binding keys, option tables, constants, enforcers, adapters, builders, and controller integration for Authorization
difficulty: advanced
---

# Authorization Reference

Reference for every exported class, interface, constant, option, and default in the Authorization component. See [Overview](./) for setup and [Usage](./usage) for task examples.

## Imports

Every value and type on this page is exported from `@venizia/ignis`.

## AuthorizeComponent and Binding Keys

`AuthorizeComponent` extends `BaseComponent`. At startup, `binding()` reads `IAuthorizeOptions` (throws `400` if unbound), validates `includeCheck` before binding anything (throws `500` if invalid), binds non-empty `alwaysAllowRoles`, calls `AuthorizationEnforcerRegistry.getInstance().setOptions({ options })`, and installs `AuthorizeReadChecker` (or calls `ReadPermissionRegistry.clear()` when `includeCheck` is `{ use: false }`).

Register enforcers separately via `AuthorizationEnforcerRegistry.getInstance().register()`.

| Constant | Key Value | Type | Description |
|---|---|---|---|
| `AuthorizeBindingKeys.OPTIONS` | `'@app/authorize/options'` | `IAuthorizeOptions` | Global options; bind before `this.component(AuthorizeComponent)` |
| `AuthorizeBindingKeys.ALWAYS_ALLOW_ROLES` | `'@app/authorize/always-allow-roles'` | `string[]` | Auto-bound by `AuthorizeComponent` when non-empty |
| `AuthorizeBindingKeys.enforcerOptions<T>(name)` | `'@app/authorize/enforcers/{name}/options'` | `T` | Auto-bound by `register()` when `options` is provided |

`CasbinAuthorizationEnforcer` injects `AuthorizeBindingKeys.enforcerOptions(AuthorizationEnforcerTypes.CASBIN)`, so registering it directly requires `name: 'casbin'`.

## Option Interfaces

### IAuthorizeOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `defaultDecision` | `TAuthorizationDecision` | required | Decision used on enforcer `ABSTAIN` or when zero enforcers are registered |
| `alwaysAllowRoles` | `string[]` | `[]` | Roles bypassing voters, enforcers, and include read checks globally |
| `domainResolver` | `TAuthorizationDomainResolver` | `undefined` | Fallback domain resolver when a route sets no `spec.domain` and for include checks |
| `includeCheck` | `TToggle` | `{ use: true }` | `{ use: false }` disables only the repository `include` read check; route authz, row scopes, and hidden columns stay active |

### ICasbinEnforcerOptions

Passed per enforcer in `AuthorizationEnforcerRegistry.register()` for `type: AuthorizationEnforcerTypes.CASBIN`.

| Option | Type | Default | Description |
|---|---|---|---|
| `model` | `{ driver: 'file' \| 'text'; definition: string }` | required | Model file path or inline `.conf` text (`CASBIN_RBAC_DOMAIN_SCOPED_MODEL` for scoped RBAC) |
| `cached` | `{ use: false } \| (ICasbinEnforcerCachedRedis & { use: true })` | required | Per-user policy line cache toggle (Redis-only; plain object with boolean `use`) |
| `adapter` | `Adapter` | `undefined` | Filtered adapter (such as `ScopedCasbinAdapter`) |
| `isScoped` | `boolean` | `false` | Enables 4-token `(sub, dom, obj, act)` evaluation and auto-wires scoped matchers and role managers |
| `poolSize` | `number` | `16` | Pooled enforcers warmed in `configure()` |
| `poolAcquireTimeout` | `IDuration` | `{ value: 5, unit: DurationUnits.SECOND }` | Max wait for a free pooled enforcer before failing closed (`poolAcquireTimeoutMs` is rejected at compile time) |
| `normalizePayloadFn` | `(opts) => { subject, resource, action, domain? }` | `undefined` | Custom payload normalizer; overrides default scoped normalizer if set |
| `domainMatching` | `{ roleDefinition: string; fn: TCasbinDomainMatchingFunction }` | `undefined` | Domain matching function on a named role definition (custom flat models; not needed when `isScoped: true`) |

**`ICasbinEnforcerCachedRedis`** (when `cached.use` is `true`):

| Option | Type | Default | Description |
|---|---|---|---|
| `driver` | `'redis'` (`CasbinEnforcerCachedDrivers.REDIS`) | required | Cache backend (Redis only) |
| `options.connection` | `IRedisHelper` | required | Connected Redis helper |
| `options.expiresIn` | `IDuration` | required | Entry TTL; minimum `10000` ms |
| `options.keyFn` | `(opts: { user: IAuthorizationUser }) => TValueOrPromise<string>` | required | Per-user Redis key builder; must return non-empty string |

### IAuthorizationSpec

| Option | Type | Default | Description |
|---|---|---|---|
| `action` | `TAction` | required | Requested action (for example `AuthorizationActions.READ`) |
| `resource` | `TResource` | required | Target resource (for example `Order.AUTHORIZATION_SUBJECT`) |
| `conditions` | `TAuthorizationConditions` | `undefined` | ABAC key-value conditions passed in `request.conditions`; ignored by `CasbinAuthorizationEnforcer` |
| `allowedRoles` | `string[]` | `undefined` | Roles bypassing voters and the enforcer on this route |
| `voters` | `TAuthorizationVoter[]` | `undefined` | Checks run in order before the enforcer; first non-`ABSTAIN` decision wins |
| `domain` | `IAuthorizationDomainSource \| TAuthorizationDomainResolver` | `undefined` | Per-route domain source or resolver; falls back to `domainResolver`, then `SYSTEM_WIDE` |

> [!WARNING]
> Voters run after `alwaysAllowRoles` and `allowedRoles`. A principal with a bypass role passes before any voter runs, so a voter cannot deny it.

### Domain, Request, and Function Types

| Type | Definition | Default | Notes |
|---|---|---|---|
| `IAuthorizationDomainSource` | `{ from: TAuthorizationDomainSource; key: string; type: string }` | required | `from` is `'param' \| 'header' \| 'query' \| 'context'`; read by `RequestDomainResolver.readDeclarative()` |
| `TAuthorizationDomainResolver` | `(opts: { context }) => TValueOrPromise<TNullable<{ type: string; id: IdType }>>` | `undefined` | `null` resolves to `SYSTEM_WIDE` |
| `IAuthorizationUser` | `IAuthUser & { principalType: string }` | required | Enforcer checks require non-empty `principalType` |
| `IAuthorizationRequest` | `{ action; resource; conditions?; domain? }` | `conditions`, `domain`: `undefined` | Passed to `enforcer.evaluate()` |
| `ICasbinRules` | `{ user: IAuthorizationUser; lines: string[] }` | - | Produced by `CasbinAuthorizationEnforcer.buildRules()` |
| `TAuthorizationConditions` | `Record<string \| symbol, string \| number \| boolean \| null>` | - | Strict-equality ABAC map |
| `TAuthorizationVoter` | `(opts: { user; action; resource; context }) => TValueOrPromise<TAuthorizationDecision>` | - | Per-route custom check |
| `TAuthorizeFn` | `(opts: { spec: IAuthorizationSpec; enforcerName?: string }) => MiddlewareHandler` | `enforcerName`: default enforcer | Middleware factory returned by `AuthorizationProvider.value()` |

`RequestDomainResolver.resolveRequestDomain({ spec, context, options })` resolves `"<type>_<id>"` or `"SYSTEM_WIDE"` in order: `spec.domain` function -> `spec.domain` declarative -> `options.domainResolver` -> `SYSTEM_WIDE`.

## Constants

Classes extending `ConstClass` (`AuthorizationDecisions`, `AuthorizationDomainScopes`, `AuthorizationDomainSources`, `AuthorizationEnforcerTypes`, `CasbinEnforcerModelDrivers`, `CasbinEnforcerCachedDrivers`, `CasbinDomainMatchingFunctions`, `AuthorizeModelFormats`) expose `values()` and `isValid(input)`. `AuthorizationActions`, `AuthorizationRoles`, and `AuthorizationPolicyVariants` provide `SCHEME_SET` and validators.

| Class | Constants and Values |
|---|---|
| `Authorization` | `RULES = 'authorization.rules'`, `SKIP_AUTHORIZATION = 'authorization.skip'`, `GUARDED = 'authorization.guarded'`, `ENFORCER = 'authorization.enforcer'`, `DOMAIN = 'authorization.domain'` |
| `AuthorizationActions` | `CREATE = 'create'`, `UPDATE = 'update'`, `DELETE = 'delete'`, `EXECUTE = 'execute'`, `READ = 'read'`, `WRITE = 'write'`, `MANAGE = 'manage'`, `CUSTOM = 'custom'` (subset-grant marker, excluded from `LATTICE`) |
| `AuthorizationDecisions` | `ALLOW = 'allow'`, `DENY = 'deny'`, `ABSTAIN = 'abstain'`; `isAllow`/`isDeny`/`isAbstain` match case-insensitive strings or numbers (`> 0` allow, `< 0` deny, `=== 0` abstain) |
| `AuthorizationDomainScopes` | `ANY_MEMBER = 'ANY_MEMBER'` (joined domains via `g2`), `SYSTEM_WIDE = 'SYSTEM_WIDE'` (all domains, bypasses membership) |
| `AuthorizationDomainSources` | `PARAM = 'param'`, `HEADER = 'header'`, `QUERY = 'query'`, `CONTEXT = 'context'` |
| `AuthorizationEnforcerTypes` | `CASBIN = 'casbin'`, `CUSTOM = 'custom'` |
| `CasbinEnforcerModelDrivers` | `FILE = 'file'`, `TEXT = 'text'` |
| `CasbinEnforcerCachedDrivers` | `REDIS = 'redis'` |
| `AuthorizeModelFormats` | `ARRAY = 'array'`, `RECORD = 'record'` |
| `CasbinRuleVariants` | `P = 'p'`, `G = 'g'`, `G2 = 'g2'`, `G3 = 'g3'`, `G4 = 'g4'`, `G5 = 'g5'` |

**`AuthorizationActions.LATTICE`:** `READ`, `WRITE`, `EXECUTE` -> `MANAGE`; `CREATE`, `UPDATE`, `DELETE` -> `WRITE`.

**`CasbinDomainMatchingFunctions`** (called as `fn(requestDomain, policyDomain)`, so wildcards belong on the stored policy side):

| Constant | Value | Semantics |
|---|---|---|
| `KEY_MATCH` | `'keyMatch'` | Exact match or `*` wildcard (recommended for `<Type>_<id>` domains) |
| `KEY_MATCH_2` | `'keyMatch2'` | `:param` URL segment matching |
| `KEY_MATCH_3` | `'keyMatch3'` | `{param}` segment matching |
| `KEY_MATCH_4` | `'keyMatch4'` | `{param}` with repeated-name equality |
| `REGEX_MATCH` | `'regexMatch'` | Full regular expression match on stored value |

**`AuthorizationPolicyVariants`** (helpers: `ALL`, `ACTION_SCHEME_SET`, `RULE_SCHEME_SET`, `isValidAction`, `isValidRule`):

| Variant | `action` (DB) | `rule` | Meaning |
|---|---|---|---|
| `GRANT` | `'grant'` | `p` | Permission grant to user or role |
| `ASSIGN_ROLE` | `'assign_role'` | `g` | User-to-role assignment (null domain becomes `*`) |
| `ROLE_INHERITS` | `'role_inherits'` | `g` | Role inheritance (emitted with `*`) |
| `JOIN_DOMAIN` | `'join_domain'` | `g2` | User membership in a domain (backs `ANY_MEMBER`) |
| `DOMAIN_INHERITS` | `'domain_inherits'` | `g3` | Child-to-parent domain nesting |
| `RESOURCE_INHERITS` | `'resource_inherits'` | `g4` | Explicit non-dotted resource nesting |
| `ACTION_INHERITS` | `'action_inherits'` | `g5` | Action hierarchy edge |

`AuthModelColumn.buildPolicyDefinition()` restricts the `variant` column type to these seven values by default. Pass `extraVariants` to widen it at a call site while keeping `ScopedCasbinAdapter` inert to app-owned variants:

```typescript
import { AuthModelColumn } from '@venizia/ignis';

const policyColumns = AuthModelColumn.buildPolicyDefinition({
  idType: 'string',
  extraVariants: ['merchant_role'],
});
```

`AuthModelColumn.buildPolicyDefinitionDomainShapeCheck()` returns SQL `CHECK` predicate text enforcing `(NULL, NULL)`, `('SYSTEM_WIDE', NULL)`, or `(non-sentinel domain_type, non-null domain_id)`.

**`AuthorizationRoles`** (`SCHEME_SET` and `isValid` match `identifier`, not bare `name`): `SUPER_ADMIN` (`'999_super-admin'`, 999), `ADMIN` (`'900_admin'`, 900), `USER` (`'010_user'`, 10), `GUEST` (`'001_guest'`, 1), `UNKNOWN_USER` (`'000_unknown-user'`, 0).

## CASBIN_RBAC_DOMAIN_SCOPED_MODEL

Pass with `driver: CasbinEnforcerModelDrivers.TEXT` and `isScoped: true`:

```ini
[request_definition]
r = sub, dom, obj, act

[policy_definition]
p = sub, dom, obj, act, eft

[role_definition]
g = _, _, _
g2 = _, _
g3 = _, _
g4 = _, _
g5 = _, _

[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))

[matchers]
m = g(r.sub, p.sub, r.dom) && (p.dom == "SYSTEM_WIDE" || (p.dom == "ANY_MEMBER" && g2(r.sub, r.dom)) || g3(r.dom, p.dom)) && (objectMatch(r.obj, p.obj) || g4(r.obj, p.obj)) && g5(r.act, p.act)
```

Effect is `allow-and-deny` (default-DENY: requires matching `allow` and no matching `deny`). `g3`, `g4`, and `g5` depend on self-links (`hasLink(x, x) === true`); custom role managers must preserve them.

## Enforcer Registry and Interface

`AuthorizationEnforcerRegistry` is a process-wide singleton (`SingletonRealm` key `'authorization-enforcer-registry'`) extending `AbstractAuthRegistry<IAuthorizationEnforcer>`.

| Method | Returns | Description |
|---|---|---|
| `getInstance()` | `AuthorizationEnforcerRegistry` | Process-wide singleton |
| `register({ container, enforcers })` | `this` | Rejects duplicate/existing names; binds each enforcer `SINGLETON` under `authorization.enforcer.{name}` and binds `options` under `AuthorizeBindingKeys.enforcerOptions(name)` |
| `hasEnforcers()` / `has({ name })` / `getNames()` | `boolean` / `boolean` / `string[]` | Registration inspection (`has` and `getNames` inherited from `AbstractAuthRegistry`) |
| `getKey({ name })` | `TBindingKey` | Builds `authorization.enforcer.{name}` (throws on empty name) |
| `getDefaultEnforcerName()` | `string` | First registered name (throws if empty) |
| `resolveEnforcer({ name })` | `Promise<IAuthorizationEnforcer>` | Resolves and runs `configure()` once; concurrent first calls share one in-flight promise (cleared on rejection so retries succeed) |
| `setOptions({ options })` / `resolveOptions()` | `void` / `IAuthorizeOptions \| undefined` | Stores or resolves global options (falls back to scanning registered containers) |
| `invalidateUserCache({ user, enforcerName? })` | `Promise<{ invalidatedKeys: number }>` | Delegates to enforcer; throws if unsupported |
| `rebuildUserCache({ user, enforcerName? })` | `Promise<{ cacheKey: string; lineCount: number }>` | Delegates to enforcer; throws if unsupported |
| `reset()` | `void` | Clears descriptors, configured flags, pending configurations, and stored options |

**`IAuthorizationEnforcer` members:** `name: string`, `configure(): TValueOrPromise<void>`, `buildRules(opts: { user: IAuthorizationUser; context })`, `evaluate(opts: { rules; request; context })`, and optional `invalidateUserCache?` / `rebuildUserCache?`.

## CasbinAuthorizationEnforcer

Wraps the optional `casbin` peer dependency (`name = 'CasbinAuthorizationEnforcer'`).

| Method | Behavior |
|---|---|
| `configure()` | Loads `casbin`, validates `model`, `cached`, and `expiresIn >= 10000` ms, warms a `BasePoolHelper<Enforcer>` (`size = poolSize ?? 16`, `acquireTimeout = poolAcquireTimeout ?? 5s`, no adapter on pooled instances), and runs `registerMatchers()` + `assertMatcherCompilesSync()` so matcher errors fail on first resolve (warmup). |
| `destroy()` | Destroys the enforcer pool asynchronously. |
| `buildRules({ user, context })` | Returns `ICasbinRules` (`{ user, lines }`). Reads `UserPolicyLineCache` when `cached.use` is `true`, else extracts lines via `PolicyLineCodec.extractUserLines()` on an isolated throwaway enforcer with `options.adapter`. |
| `evaluate({ rules, request, context })` | Borrows a pooled enforcer, loads `rules.lines`, resolves `domain = normalized.domain ?? request.domain ?? (isScoped ? SYSTEM_WIDE : undefined)`, and runs `enforceExSync` (logs deciding policy on `DENY`). Any error inside `pool.use()` destroys the borrowed enforcer (fail-closed). |
| `invalidateUserCache({ user })` | Redis-only (throws when disabled). Advances `<key>:generation` and deletes `<key>`. |
| `rebuildUserCache({ user })` | Redis-only (throws when disabled). Invalidates, extracts fresh lines on a throwaway enforcer, writes to Redis unless the load took `>= expiresIn` ms, and returns `{ cacheKey, lineCount }`. |

When `isScoped: true`, `registerMatchers()` wires `keyMatch` on `g`, `objectMatch` via `addFunction`, `ResourceRoleManager` on `g4`, and a shared per-request domain-hierarchy overlay across `MembershipRoleManager` (`g2`), `DomainHierarchyRoleManager` (`g3`), and `DomainHierarchyRoleManager({ reversed: true })` via `g`'s `DefaultRoleManager.addDomainHierarchy()`. Every `g3` line cascades roles (`g`), memberships (`g2`), and grants (`g3`) from parent to child domains.

### Redis Policy Cache and Revocation (`UserPolicyLineCache`)

How invalidation works and its limits: [Policy caching and revocation](./usage#policy-caching-and-revocation). Concurrent misses share one load per key and generation. A malformed Redis entry logs a warning and is loaded again instead of throwing.

## ScopedCasbinAdapter

Read-only `FilteredAdapter` extending `BaseFilteredAdapter<ICasbinPolicyFilter>`. Constructor accepts `{ dataSource: ICasbinPolicySource; entities: IScopedCasbinEntities; resolveDomainEdges?: TResolveDomainEdgesFn }`.

### IScopedCasbinEntities

| Property | Type | Default | Description |
|---|---|---|---|
| `policyDefinition` | `{ tableName: string; schemaName?: string; metadata?: { columnName: string } }` | required (`schemaName`: `'public'`) | Physical `PolicyDefinition` table; set `metadata.columnName` to opt into subset grants |
| `permission` | `{ tableName: string; schemaName?: string }` | required (`schemaName`: `'public'`) | Physical `Permission` catalog table |
| `principals` | `{ user: string; role: string }` | required | Subject type prefixes for Casbin tokens (`<type>_<id>`) |
| `domainTypes` | `string[]` | required | Allowed `target_type` values for `join_domain` rows (an empty array produces invalid SQL `IN ()`) |
| `softDelete` | `{ use: false } \| { use: true; columnName: string }` | `undefined` (off) | Appends `AND <alias>.<columnName> IS NULL` to both tables; validated in constructor (`500` if invalid) |

### Queries and Indexes

`loadFilteredPolicy()` runs two parallel SQL queries:

1. `queryPrincipalPolicies()` runs two `WITH RECURSIVE` CTEs (`role_closure`, `domain_closure` using `UNION` to terminate cycles) and tags rows with `PrincipalPolicyEdges` (`DIRECT`, `ROLE_EDGE`, `ROLE_GRANT`, `DOMAIN_EDGE`), emitting only reachable `role_inherits` and `domain_inherits` edges.
2. `queryEdgePolicies()` loads global `resource_inherits` (`g4`) and `action_inherits` (`g5`) trees.

Grants use `LEFT JOIN` to `Permission`. An `allow` whose target is missing or soft-deleted logs an `error` and is skipped; a `deny` on a soft-deleted permission still applies, and a `deny` that cannot be applied in full [fails the load](./errors). Every branch filters explicit `variant` values, leaving app-owned `extraVariants` inert.

> [!NOTE]
> `ScopedCasbinAdapter` has no internal cache. Create these indexes on `PolicyDefinition` to avoid sequential scans:
>
> | Index | Serves |
> |---|---|
> | `(variant, subject_type, subject_id)` | CTE anchors, `DIRECT`, `domain_closure` recursion, `DOMAIN_EDGE` |
> | `(variant, subject_id)` | `role_closure` recursion and `ROLE_GRANT` |
> | `(variant)` (or per-variant partial indexes) | `queryEdgePolicies` (`resource_inherits`, `action_inherits`) |

### resolveDomainEdges Hook

Opt-in constructor hook returning business-table `g3` edges (`Promise<Array<{ child: string; parent: string }>>`) given `{ principal, domains }`:

- `domains` holds `<Type>_<id>` tokens from the principal's membership closure (`join_domain` + both ends of every `DOMAIN_EDGE`). Return already-formatted `<Type>_<id>` pairs; each emits `g3, <child>, <parent>`.
- **Fail-closed:** A throwing `resolveDomainEdges` fails `loadFilteredPolicy()`, caches nothing, and fails the request with the thrown error. Missing a `g3` edge would skip a parent-domain `deny` rule.
- Compose multiple domain hierarchies inside one `resolveDomainEdges` function.

> [!WARNING]
> `domains` is a **membership closure** (`join_domain` + `domain_inherits`), not domains from `assign_role`. Principals holding `assign_role` on a domain they never joined will not have that domain in `domains`, silently producing fewer `g3` edges.

### Subset Grants (`CustomGrantExpander`)

Custom grant rows target a coarse resource node (`Permission.method === '*'`) with `action = 'custom'` and `metadata = { ops: string[] }` (bare method names). Reading requires `entities.policyDefinition.metadata.columnName`. `CustomGrantExpander` runs one batched catalog query per extraction and emits one `p` line per valid operation using its catalogued action.

`rejectCustomRow()` logs an `error` and skips rows when: `metadata.columnName` is unmapped, `metadata.ops` is invalid/empty, `metadata.ops` is present with `action !== 'custom'`, or `Permission.method !== '*'`. Unknown operation names are logged and skipped individually while valid operations in the same row still expand. That is for `allow` rows: any of these on a `deny` row [fails the load](./errors), and a `deny` still resolves a soft-deleted operation. Any effect that is set and is not an `allow` counts as a `deny`.

### BaseFilteredAdapter

Abstract read-only base (`isFiltered()` returns `true`; write methods are no-ops). Accepts `{ scope: string; dataSource: ICasbinPolicySource }` where `ICasbinPolicySource` provides `ensureOpen?()`, `getConnector?()`, or `connector?`. Subclasses implement `loadFilteredPolicy(model, filter)` using protected helpers `resolveConnector()`, `query<TRow>({ statement })` (normalizes node-postgres and postgres-js via `DrizzleResult.rows()`), and `loadLines({ model, lines })`.

## Provider, Middleware, Include Checker, and Role Model

### AuthorizationProvider and authorize()

`AuthorizationProvider` implements `IProvider<TAuthorizeFn>`. `authorize` is `new AuthorizationProvider().value()`. Middleware stamps `Authorization.GUARDED = true` on entry, then runs the [seven-step pipeline](./#how-it-works).

`Authorization.RULES` is keyed by enforcer name so multi-spec routes targeting different enforcers never share rules. `domainScope` stays local and is never read back from `Authorization.DOMAIN` so a domain-less spec never inherits another spec's domain.

### AuthorizeReadChecker

Installed by `AuthorizeComponent` unless `includeCheck: { use: false }`. Checks `read` on every included model with `@model({ settings: { authorize: { principal } } })` before SQL executes:

- Bypasses in `ExecutionModes.SYSTEM`, on unguarded routes (no `Authorization.GUARDED`), when `Authorization.SKIP_AUTHORIZATION` is `true`, or for `alwaysAllowRoles`.
- Denies with `403` (`core.authorization.denied`) outside an HTTP request unless inside `ExecutionModes.SYSTEM`.
- Evaluates each unique principal once per request using the **default enforcer** and global `domainResolver` (ignores per-route `enforcerName`, `spec.domain`, `spec.allowedRoles`, and `spec.voters`). If a route uses only `spec.domain` with no global `domainResolver`, scoped Casbin evaluates the include at `SYSTEM_WIDE`, so tenant-only grants fail with `403`. Shares `Authorization.RULES`.

### AuthorizationRole

Value object (`constructor` / `AuthorizationRole.build({ name, priority, delimiter = '_' })`) with getter `identifier` (zero-padded 3-digit priority + delimiter + name, such as `'010_user'`) and comparison methods `compare({ target })`, `isHigherThan({ target })`, `isLowerThan({ target })`, and `isEqualTo({ target })`.

## Builders

All builders are pure and return plain row objects without touching the database.

### AuthorizationPolicyBuilder

Static factory per `PolicyDefinition` edge (`ACTION_PRINCIPAL = 'Action'`). `domain` (`TPolicyDomainInput`) splits into `(domainType, domainId)`: omitted/`null`/`ANY_MEMBER` -> `(null, null)` (read back as `ANY_MEMBER` on `grant` or `*` on `assignRole`); scope string -> `(scope, null)`; `{ type, id }` -> `(type, id)`.

Methods: `grant({ subject, permission, action, domain?, effect })`, `customGrant({ subject, permission, ops, domain?, effect })`, `assignRole({ user, role, domain? })`, `joinDomain({ user, domain })`, `roleInherits({ child, parent })`, `resourceInherits({ child, parent })`, `actionInherits({ child, parent })`, `domainInherits({ child, parent })`, `actionLattice()`, and `roleGrants({ role, permission: { type, idByCode }, grants })` (skips unresolved codes).

### AuthorizationPermissionBuilder

Builds `Permission` rows (`RESOURCE_NODE_METHOD = '*'`). `METHOD_ACTIONS` maps `find`/`findById`/`findOne`/`count` -> `read`, `create` -> `create`, `updateById`/`updateBy` -> `update`, `deleteById`/`deleteBy` -> `delete` (`DEFAULT_CRUD_METHODS` lists these 9 keys; `actionForMethod(method)` defaults unknown methods to `execute`).

Static methods: `operation<TName>({ subject, method, scope, name, description?, action?, parentId? })` (`code = "<subject>.<method>"`), `resourceNode<TName>({ code, subject?, scope, name, description?, action?, parentId? })` (`method = '*'`, `action` defaults to `manage`), `crud<TName>({ subject, scope, name, description?, methods? })` (`name`/`description` are `(ctx) => TName` formatters), and `objectMatch(requested, granted)` (`true` if `granted === '*'`, exact match, or `requested.startsWith(granted + '.')`).

### GrantBuilder

Singleton (`GrantBuilder.getInstance()`) providing `planGrant(opts)`, `parseCustomGrantMetadata({ metadata })`, `validateCustomGrantOps({ ops, subject, catalog })`, and `actionsCoveredBy({ tier })`.

| `planGrant` Option | Type | Default | Description |
|---|---|---|---|
| `subject` | `{ type: string; id: IdType }` | required | Grant subject |
| `resource` | `{ type: string; id: IdType; subject: string }` | required | Target resource node |
| `intent` | `{ tier: TAuthorizationAction } \| { ops: string[] }` | required | Tier (`read`/`write`/`execute`/`manage`) or method names |
| `catalog` | `Array<{ subject; method; code; action }>` | required | Caller-supplied operation catalog |
| `domain` | `TNullable<TPolicyDomainInput>` | `null` | Grant domain |
| `effect` | `TAuthorizationDecision` | `AuthorizationDecisions.ALLOW` | Grant effect |
| `supportsCustomMetadata` | `boolean` | `true` | `false` forces per-operation rows instead of `custom` |
| `exact` | `boolean` | `false` | `true` disables collapsing `ops` into tier grants |

Collapses `{ ops }` into `manage` only when the subject catalog has operations in all three narrow tiers (`read`, `write`, `execute`); collapses into any narrow tier completely covered; emits `customGrant` for multiple leftovers or per-operation rows for 1 leftover / `supportsCustomMetadata: false`. Per-operation rows set `targetId` to the operation's `code` for caller resolution before persisting.

## Model Metadata

`@model({ settings: { authorize: { principal } } })` registers `IModelAuthorizeSettings` (`{ principal: string; [extra: string | symbol]: unknown }`) and defines `AUTHORIZATION_SUBJECT = principal` on the class unless already owned. Base entity classes fall back to the class name; set `authorize.principal` explicitly on any model named in rules so minification cannot rename it.

Query via `MetadataRegistry.getInstance().models.authorize`: `principals({ format })` returns `string[]` (`AuthorizeModelFormats.ARRAY`) or `Record<string, string>` (`AuthorizeModelFormats.RECORD`); `settings({ format })` returns the corresponding array or record of `{ authorize, entry }`.

## Controller Integration

REST (`AbstractRESTController.buildRouteMiddlewares()`) and gRPC (`AbstractGRPCController.buildRPCMiddlewares()`) inject `authorize` middleware after `authenticate` and before custom middleware. Both accept `authorize?: IAuthorizationSpec | IAuthorizationSpec[]` (`IAuthRouteConfig` for REST, `IRPCMetadata` for gRPC); arrays create one middleware per spec and all must pass. An empty list, or an entry without `action` and `resource`, fails the boot.

## CRUD Factory Authorization

`RouteConfigResolver.resolveAuthorize()` resolves authorization for all 11 generated CRUD routes (`count`, `find`, `findById`, `findOne`, `create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`) in priority order:

1. Endpoint `authenticate: { skip: true }` -> `undefined` (skips auth and authorization).
2. Endpoint `authorize: { skip: true }` -> `undefined` (skips authorization only).
3. Endpoint `authorize` (single spec or array) -> used as given.
4. No endpoint override -> inherits controller-level `authorize`.

`TRouteAuthorizeConfig = { skip: true } | IAuthorizationSpec | IAuthorizationSpec[]`; `TRouteAuthConfig = { authenticate?: TRouteAuthenticateConfig; authorize?: TRouteAuthorizeConfig }`.

## Context Variables

Hono's `ContextVariableMap` augments these keys:

| Key | Constant | Augmented Type | Usage |
|---|---|---|---|
| `'authorization.rules'` | `Authorization.RULES` | `Map<string, unknown>` | Per-request rule cache keyed by enforcer name |
| `'authorization.skip'` | `Authorization.SKIP_AUTHORIZATION` | `boolean` | Set `true` to bypass authorization for the current request |
| `'authorization.guarded'` | `Authorization.GUARDED` | `boolean` | Set `true` on middleware entry; gates `AuthorizeReadChecker` |
| `'authorization.domain'` | `Authorization.DOMAIN` | not augmented (untyped) | Observability only; never read back by the pipeline |

## See also

- [Overview](./) - setup and mental model
- [Usage](./usage) - route protection, voters, CRUD integration, and multi-tenant recipes
- [Error Reference](./errors) - error codes, exact messages, and failure diagnostics
