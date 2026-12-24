---
title: Authorization Error Reference
description: Error codes, HTTP status codes, exact error messages, and failure diagnostics for Authorization
difficulty: advanced
---

# Authorization Error Reference

Error codes, HTTP statuses, exact messages, and failure diagnostics for the Authorization component. Most throws call `getError({ message })` without a status code, defaulting `ApplicationError.statusCode` to `400`.

## Error Codes (`AuthorizationErrors`)

Machine-readable codes clients branch on. A throw site may override `message` for detail while keeping `code`, `statusCode`, and `category`.

| Constant | `code` | Status | Category | Default Text |
|---|---|---|---|---|
| `UNAUTHENTICATED` | `'core.authorization.unauthenticated'` | `401` | `auth` | `Authorization requires an authenticated user` |
| `DENIED` | `'core.authorization.denied'` | `403` | `auth` | `Authorization denied` |
| `DENIED_BY_VOTER` | `'core.authorization.denied_by_voter'` | `403` | `auth` | `Authorization denied by voter` |
| `ENFORCER_NOT_REGISTERED` | `'core.authorization.enforcer_not_registered'` | `403` | `auth` | `Authorization requires an enforcer, but none is registered` |
| `PRINCIPAL_TYPE_MISSING` | `'core.authorization.principal_type_missing'` | `400` | `validation` | `user.principalType is required for enforcer-based authorization` |
| `CACHE_KEY_INVALID` | `'core.authorization.cache_key_invalid'` | `400` | `validation` | `Authorization cache key resolver returned an empty key` |

## Pipeline Error Flow

```mermaid
flowchart TD
    Req(["Request arrives"]) --> Skip{"SKIP_AUTHORIZATION?"}
    Skip -->|"Yes"| AllowSkip(["Proceed - skip"])
    Skip -->|"No"| User{"User on context?"}
    User -->|"No"| E401[/"401 UNAUTHENTICATED"/]
    User -->|"Yes"| Roles{"Role shortcuts match?"}
    Roles -->|"Yes"| AllowRole(["Proceed - bypass"])
    Roles -->|"No"| Voters{"Voters"}
    Voters -->|"DENY"| E403Voter[/"403 DENIED_BY_VOTER"/]
    Voters -->|"ALLOW"| AllowVoter(["Proceed - voter"])
    Voters -->|"ABSTAIN / none"| HasEnf{"Enforcers registered?"}
    HasEnf -->|"No, defaultDecision allow"| AllowNoEnf(["Proceed - warn logged"])
    HasEnf -->|"No, defaultDecision deny"| E403NoEnf[/"403 ENFORCER_NOT_REGISTERED"/]
    HasEnf -->|"Yes"| Resolve{"Resolve enforcer"}
    Resolve -->|"Not found / DI error"| E400Resolve[/"400 Registry error"/]
    Resolve -->|"OK"| Rules{"Build rules"}
    Rules -->|"No principalType"| E400PType[/"400 PRINCIPAL_TYPE_MISSING"/]
    Rules -->|"Empty cache key"| E400Key[/"400 CACHE_KEY_INVALID"/]
    Rules -->|"resolveDomainEdges throws"| E500Hook[/"Fail closed - error propagates"/]
    Rules -->|"Adapter / config error"| E400Rules[/"400 Enforcer error"/]
    Rules -->|"OK"| Eval{"Evaluate"}
    Eval -->|"ALLOW"| Authorized(["Authorized"])
    Eval -->|"DENY / ABSTAIN-as-deny"| E403Deny[/"403 DENIED"/]
```

## Complete Error Reference

### Component (`AuthorizeComponent`)

Thrown during startup `binding()`.

| Error Message | Status | Cause and Fix |
|---|---|---|
| `[AuthorizeComponent] No authorize options found. Bind options to AuthorizeBindingKeys.OPTIONS before registering the component.` | `400` | Bind `IAuthorizeOptions` to `AuthorizeBindingKeys.OPTIONS` before `this.component(AuthorizeComponent)`. |
| `[Toggle] A toggle must be { use: true } or { use: false } \| option: [AuthorizeComponent] includeCheck \| toggle: <type> \| use: <type>` | `500` | Pass `{ use: true }`, `{ use: false }`, or omit `includeCheck`. Checked before anything is bound. |

### Enforcer Registry (`AuthorizationEnforcerRegistry` and `AbstractAuthRegistry`)

| Error Message | Status | Method | Cause and Fix |
|---|---|---|---|
| `[getKey] Invalid name \| name: <name>` | `400` | `getKey` | Empty or falsy enforcer `name`. |
| `[AuthorizationEnforcerRegistry] No items registered` | `400` | `getDefaultName` | Direct `getDefaultEnforcerName()` call with zero enforcers registered. |
| `[AuthorizationEnforcerRegistry] Duplicate enforcer name(s): <names>` | `400` | `register` | Duplicate names in one `register()` call. |
| `[AuthorizationEnforcerRegistry] Enforcer already registered: <name>` | `400` | `register` | Name already registered in this process. Call `reset()` only in tests (`ApplicationBootAssertion.assert` from `@venizia/ignis/testing` resets it automatically). |
| `[AuthorizationEnforcerRegistry] Descriptor not found: <name>` | `400` | `resolveDescriptor` | Unknown `enforcerName`. |
| `[AuthorizationEnforcerRegistry] Failed to resolve: <name>` | `400` | `resolveDescriptor` | DI returned `null`; verify constructor `@inject` dependencies are bound in the same container. |
| `[AuthorizationEnforcerRegistry] Enforcer "<name>" does not support cache invalidation` | `400` | `invalidateUserCache` / `rebuildUserCache` | Enforcer lacks optional cache-management methods. |

### Request Pipeline (`AuthorizationProvider`)

| Error Message | Status | Code | Cause and Fix |
|---|---|---|---|
| `Authorization failed: No authenticated user found` | `401` | `core.authorization.unauthenticated` | `Authentication.CURRENT_USER` missing. Run `authenticate` before `authorize`. |
| `Authorization denied by voter \| action: <action> \| resource: <resource>` | `403` | `core.authorization.denied_by_voter` | A `spec.voters` function returned `DENY`. |
| `Authorization failed: authorize() was declared for this route but no enforcer is registered \| path: <path>` | `403` | `core.authorization.enforcer_not_registered` | Zero enforcers registered and `defaultDecision` is `'deny'` or unset. Register an enforcer, or set `defaultDecision: 'allow'` during rollout. |
| `Authorization failed: user.principalType is required for enforcer-based authorization` | `400` | `core.authorization.principal_type_missing` | Set non-empty string `principalType` on the authenticated user payload. |
| `Authorization denied \| action: <action> \| resource: <resource>` | `403` | `core.authorization.denied` | Enforcer returned `DENY`, or `ABSTAIN` with `defaultDecision` resolving to `DENY`. Verify grants, subject format (`<principalType>_<userId>`), and domain. |

### Include Read Check (`AuthorizeReadChecker`)

Runs on repository reads with `include` when a related model sets `@model({ settings: { authorize: { principal } } })` and `includeCheck` is not `{ use: false }`.

| Error Message | Status | Code | Cause and Fix |
|---|---|---|---|
| `[include] Authorization failed: No authenticated user found` | `401` | `core.authorization.unauthenticated` | Guarded route ran an `include` read without `Authentication.CURRENT_USER`. |
| `[include] Authorization failed: user.principalType is required for enforcer-based authorization` | `400` | `core.authorization.principal_type_missing` | Authenticated user lacks `principalType`. |
| `[include] Authorization denied \| action: read \| resource: <principals>` | `403` | `core.authorization.denied` | Caller lacks `read` on the principal(s), or read ran without an HTTP request outside `ExecutionModes.SYSTEM` (lists all subjects comma-separated), or no enforcer is registered with `defaultDecision !== 'allow'`. |

See [`AuthorizeReadChecker`](./api#authorizereadchecker) for bypass rules, default-enforcer behavior (including `SYSTEM_WIDE` `403` when a route sets only `spec.domain`), and the unguarded-path limits. A model reached only through a relation path in a `where` filter is not checked yet.

### Casbin Enforcer and Cache

#### Startup (`configure()`)

| Error Message | Status | Cause and Fix |
|---|---|---|
| `[CasbinModule] "casbin" is not installed \| Install the optional peer casbin to use the casbin enforcer` | `400` | Install optional peer (`bun add casbin`). |
| `[CasbinAuthorizationEnforcer] options.model is required.` | `400` | Supply `model` (`file` or `text`). |
| `[CasbinAuthorizationEnforcer] options.cached is required.` | `400` | Supply `cached: { use: false }` or Redis config. |
| `[Toggle] A toggle must be { use: true } or { use: false } \| option: [CasbinAuthorizationEnforcer] options.cached \| ...` | `500` | `cached` must be a plain object with boolean `use`. |
| `[CasbinAuthorizationEnforcer] cached.options.expiresIn must be at least 10000 milliseconds \| Received: <json>` | `400` | Use a valid `IDuration` of at least 10 seconds. |
| `[resolveModel] Invalid model.driver \| Valids: [file, text]` | `400` | Use `CasbinEnforcerModelDrivers.FILE` or `TEXT`. |
| `[registerMatchers] Role definition "<name>" is not declared in the Casbin model. ...` | `400` | Declare `domainMatching.roleDefinition` under `[role_definition]`. |
| `[resolveDomainMatchingFn] Unsupported func: <name> \| Valids: [...]` | `400` | Use a `CasbinDomainMatchingFunctions` value. |
| `[registerMatchers] The "g" role manager does not expose addDomainHierarchy() ...` | `400` | Scoped models require `casbin`'s `DefaultRoleManager` on `g`. |
| `[CasbinAuthorizationEnforcer] Matcher smoke test failed at warmup - the model matcher did not compile ...` | `400` | Fix matcher syntax, unregistered functions (set `isScoped: true` for scoped model), or request arity (3 vs 4 tokens). |

#### Runtime and Cache

| Error Message | Status | Source | Cause and Fix |
|---|---|---|---|
| `[CasbinAuthorizationEnforcer] Not configured. Call configure() first.` | `400` | `evaluate` | Resolve through `AuthorizationEnforcerRegistry.resolveEnforcer()`. |
| `[loadPolicyLinesIntoModel] Not configured. Call configure() first.` | `400` | `loadPolicyLinesIntoModel` | Called before `configure()`. |
| `[CasbinAuthorizationEnforcer] request.action and request.resource are required.` | `400` | `evaluate` | Supply non-empty `action` and `resource`. |
| `[UserPolicyLineCache] keyFn returned an empty cache key.` | `400` (`core.authorization.cache_key_invalid`) | `resolveCacheKey` | Return a non-empty string per user from `keyFn`. |
| `[CasbinAuthorizationEnforcer] Cache management requires the redis cache driver, but caching is disabled.` | `400` | `invalidateUserCache` / `rebuildUserCache` | Enable Redis caching before calling cache methods. |
| `[PolicyLineCodec] Adapter does not support loadFilteredPolicy.` | `400` | `extractUserLines` | Pass `ScopedCasbinAdapter` or a `BaseFilteredAdapter` subclass. |
| `[acquire] Acquire timed out after <ms>ms.` | `400` | `BasePoolHelper` | Pool exhausted beyond `poolAcquireTimeout` (default `5s`); raise `poolSize` or `poolAcquireTimeout`. (Full queue throws `[acquire] Too many waiting clients (>= ...)`.) |

**Non-throwing recovery:** Malformed Redis entries trigger `[UserPolicyLineCache] Cached payload is not an array of policy lines.` internally, log a `warn` (`Discarding corrupted authz cache entry`), and refetch from the adapter.

### Adapters (`BaseFilteredAdapter`, `ScopedCasbinAdapter`, `CustomGrantExpander`, `DrizzleResult`)

| Error Message | Status | Cause and Fix |
|---|---|---|
| `[<caller>] datasource exposes neither a getConnector() accessor nor a wired connector ...` | `400` | Pass a Drizzle datasource exposing `getConnector()` or `connector` (`<caller>` is `BaseFilteredAdapter` or `CustomGrantExpander`). |
| `[Toggle] A toggle must be { use: true } or { use: false } \| option: [<scope>] entities.softDelete \| ...` | `500` | Pass `{ use: true, columnName }`, `{ use: false }`, or omit `softDelete`. |
| `[<scope>] entities.softDelete.columnName must be a non-empty string when use is true \| columnName: <type>` | `500` | Supply a non-empty string `columnName` when `softDelete.use` is `true`. |
| `[DrizzleResult.rows] Unrecognized driver result \| ...` | `400` | `connector.execute()` returned neither an array nor `{ rows: [...] }`. |
| Error thrown by `resolveDomainEdges` (propagated verbatim) | Thrown `ApplicationError.statusCode`, valid integer `statusCode` (400-599) or `status` (400-499), else `500` | **Fail-closed:** `ScopedCasbinAdapter` does not catch hook errors. Nothing is cached and the request fails so a missing `g3` edge cannot bypass a parent-domain `deny`. |

**Broken `allow` rows are skipped and logged at `error` level (no throw):** missing or soft-deleted `Permission` target; non-custom grant with no `action`; custom grant failing `CustomGrantExpander.rejectCustomRow()` (unmapped `metadata.columnName`, invalid or empty `metadata.ops`, `metadata.ops` present with `action !== 'custom'`, target `Permission.method !== '*'`); unresolvable `metadata.ops` entries (valid entries in the same row still expand).

**A broken `deny` row is never skipped.** A skipped `deny` would let a wider `allow` win, so the policy load fails with status 500 and the error names the grant: `[GrantEffect.refusal] A DENY grant cannot be applied in full, the policies are not loaded | grant id: <id>`. Every request of the principals that hold the row fails until the row is fixed, and nothing is cached. This covers each case above, one unresolvable operation among valid ones, an operation with no code or no action, and any effect that is set and is neither an `allow` nor exactly `deny` (`DENY`, `denied`, an empty string). A `deny` whose permission is soft-deleted still applies.

A broken `deny` on a role refuses every request of everyone who holds the role, in every domain, also when the row names one domain. A `NULL` effect counts as `allow`. A misspelled `allow`, such as `ALLOW`, is logged and gives nothing.

The adapter cannot detect a `deny` with a misspelled action, domain, subject type, or target type: it loads, or stays unattached, and matches nothing.

Soft-deleting a resource node does not take away what a grant on its parent allows: `resource_inherits` still passes it down.

### Find broken deny rows before upgrading

Run this read-only query before you upgrade to 0.5.2. Change the table and column names if your entities differ.

```sql
-- READ-ONLY. PostgreSQL 16+ (IS JSON). Lists every grant that 0.5.2 treats as a deny and that did not fully apply before it:
-- every effect that is set and is not "allow" in any spelling. An "ALLOW" or NULL effect is never listed.
-- From 0.5.2: a row flagged only permission_soft_deleted or operation_soft_deleted starts to apply;
-- a row with any other flag refuses every request of the principals that hold it.
-- Assumes a jsonb metadata column.
-- Default names: "PolicyDefinition", "Permission", soft-delete column deleted_at. Add your schema if needed.
-- No soft delete: remove both deleted_at filters and set permission_soft_deleted and operation_soft_deleted to FALSE.
-- metadata column not mapped on the adapter: EVERY row with action = 'custom' is affected, whatever the columns say.
WITH deny AS (
  SELECT
    d.id, d.subject_type, d.subject_id, d.target_type, d.target_id, d.action, d.effect::text AS effect,
    CASE
      WHEN jsonb_typeof(d.metadata) = 'string' THEN
        CASE WHEN (d.metadata #>> '{}') IS JSON OBJECT THEN (d.metadata #>> '{}')::jsonb END
      ELSE d.metadata
    END AS meta
  FROM "PolicyDefinition" d
  WHERE d.variant = 'grant' AND d.effect IS NOT NULL AND lower(trim(d.effect::text)) <> 'allow' AND d.deleted_at IS NULL
),
read AS (
  SELECT
    deny.*,
    p.id AS permission_id, p.code, p.subject, p.method, p.deleted_at AS permission_deleted_at,
    -- ops is usable only as a non-empty array of non-empty strings
    CASE
      WHEN jsonb_typeof(deny.meta -> 'ops') <> 'array' THEN NULL
      WHEN jsonb_array_length(deny.meta -> 'ops') = 0 THEN NULL
      WHEN EXISTS (
        SELECT 1 FROM jsonb_array_elements(deny.meta -> 'ops') e
        WHERE jsonb_typeof(e) <> 'string' OR e = '""'::jsonb
      ) THEN NULL
      ELSE deny.meta -> 'ops'
    END AS ops
  FROM deny
  LEFT JOIN "Permission" p ON p.id = deny.target_id
),
checked AS (
  SELECT
    read.*,
    effect <> 'deny' AS effect_not_exact,
    permission_id IS NULL AS permission_missing,
    permission_id IS NOT NULL
      AND (coalesce(code, '') = '' OR (action = 'custom' AND (coalesce(subject, '') = '' OR coalesce(method, '') = ''))) AS permission_unreadable,
    permission_deleted_at IS NOT NULL AS permission_soft_deleted,
    ops IS NULL AND coalesce(action, '') = '' AS no_action,
    ops IS NULL AND coalesce(action = 'custom', FALSE) AS custom_without_ops,
    ops IS NOT NULL AND action IS DISTINCT FROM 'custom' AS ops_without_custom_action,
    ops IS NOT NULL AND action = 'custom' AND coalesce(method <> '*', FALSE) AS custom_not_on_resource_node,
    (
      SELECT string_agg(op, ', ') FROM jsonb_array_elements_text(ops) op
      WHERE action = 'custom' AND permission_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "Permission" o
        WHERE o.subject = read.subject AND o.method = op AND o.method <> '*'
      )
    ) AS unknown_operations,
    (
      SELECT string_agg(op, ', ') FROM jsonb_array_elements_text(ops) op
      WHERE action = 'custom' AND permission_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM "Permission" o
          WHERE o.subject = read.subject AND o.method = op AND o.method <> '*'
        )
        AND NOT EXISTS (
          SELECT 1 FROM "Permission" o
          WHERE o.subject = read.subject AND o.method = op AND o.method <> '*' AND o.deleted_at IS NULL
        )
    ) AS operation_soft_deleted,
    (
      SELECT string_agg(op, ', ') FROM jsonb_array_elements_text(ops) op
      WHERE action = 'custom' AND permission_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM "Permission" o
        WHERE o.subject = read.subject AND o.method = op AND o.method <> '*'
          AND (coalesce(o.code, '') = '' OR coalesce(o.action, '') = '')
      )
    ) AS unreadable_operations
  FROM read
)
SELECT
  id, subject_type, subject_id, target_type, target_id, code, action, effect, meta,
  effect_not_exact, permission_missing, permission_unreadable, permission_soft_deleted, no_action, custom_without_ops,
  ops_without_custom_action, custom_not_on_resource_node, unknown_operations, operation_soft_deleted,
  unreadable_operations
FROM checked
WHERE effect_not_exact OR permission_missing OR permission_unreadable OR permission_soft_deleted OR no_action
  OR custom_without_ops OR ops_without_custom_action OR custom_not_on_resource_node
  OR unknown_operations IS NOT NULL OR operation_soft_deleted IS NOT NULL
  OR unreadable_operations IS NOT NULL
ORDER BY subject_type, subject_id, id;
```

### Builders and Model Metadata

| Error Message | Status | Cause and Fix |
|---|---|---|
| `[planGrant] Invalid tier: <tier> \| Valids: [read, write, execute, manage]` | `400` | Pass a plannable tier (`read`, `write`, `execute`, `manage`). |
| `[planGrant] intent.ops must not be empty.` | `400` | Pass at least one method name in `intent.ops`. |
| `[planGrant] Unknown operations for resource "<subject>": <ops>` | `400` | Every operation in `intent.ops` must exist in `catalog` for `resource.subject`. |
| `[ModelAuthorization][<method>] Invalid format \| format: <format> \| valid: array, record` | `400` | Pass `AuthorizeModelFormats.ARRAY` or `RECORD`. |
| `[model][<model>] Cannot set 'AUTHORIZATION_SUBJECT' \| The class is not extensible` | `400` | Do not seal or freeze a model class before `@model` runs. |

## Failure Diagnostics

- **Authorization appears inactive:** Check `authorize` is set on the route, CRUD endpoints do not set `authenticate: { skip: true }` or `authorize: { skip: true }`, `Authorization.SKIP_AUTHORIZATION` is unset, and an enforcer is registered (with zero enforcers and `defaultDecision: 'allow'`, requests pass with a warning log).
- **Rules rebuild every request:** `Authorization.RULES` caches rules per HTTP request only (`Map` keyed by enforcer name). Replacing it with `null` or a non-`Map` value forces a mid-request rebuild.
- **Casbin policies load zero rows:** Check `IScopedCasbinEntities` table/schema/soft-delete names, exact `AuthorizationPolicyVariants.*.action` values in `variant`, exact `principals`/`domainTypes` casing, `isScoped: true` with `CASBIN_RBAC_DOMAIN_SCOPED_MODEL`, and `join_domain` rows for principals relying on `resolveDomainEdges`.
- **Redis cache never hits:** Check Redis connectivity, consistent non-empty `keyFn` output, load time `< expiresIn` (slow loads are not cached), frequent `invalidateUserCache()` generation rotations, Redis memory eviction, and `Discarding corrupted authz cache entry` warning logs.

## See also

- [Overview](./) - setup and mental model
- [Usage](./usage) - securing routes, voters, CRUD integration, and domain scoping
- [API Reference](./api) - exported symbols, options, constants, adapters, and cache revocation limits
