---
type: Architecture
title: Casbin authorization
description: How scoped RBAC is stored as graph edges, translated into Casbin lines by ScopedCasbinAdapter, and evaluated per request on a pooled enforcer.
resource: packages/kernel/src/auth/authorize
tags: [architecture, authorization, casbin, rbac, scoped]
---

<!-- okf:generated:contents start -->
**Contents**

- [Where the code lives](#where-the-code-lives)
- [Edges, not closures](#edges-not-closures)
- [Policy effect: deny overrides allow](#policy-effect-deny-overrides-allow)
- [The two special domain scopes](#the-two-special-domain-scopes)
- [The `domain` column is a typed pair (both releases shipped)](#the-domain-column-is-a-typed-pair-both-releases-shipped)
- [The adapter situation](#the-adapter-situation)
- [Evaluation is per-request on a pooled enforcer](#evaluation-is-per-request-on-a-pooled-enforcer)
- [Domain hierarchy edges reach all three axes through one overlay](#domain-hierarchy-edges-reach-all-three-axes-through-one-overlay)
- [The request path](#the-request-path)
- [Reads with include](#reads-with-include)
- [Related](#related)
<!-- okf:generated:contents end -->

Authorization is Casbin-based and **scoped** - the model is domain-aware (`sub, dom, obj, act`), so a grant can be narrowed to a tenant. Casbin is an optional peer dependency, imported dynamically and reported as a clear error when absent.

## Where the code lives

The tree is split across two packages. The engine-free seam lives in `@venizia/ignis-kernel` at `packages/kernel/src/auth/authorize`: all of `common` (`AuthorizationPolicyVariants`, `CasbinRuleVariants`, `AuthorizationDomainScopes`, `AuthorizeBindingKeys`), the `authorize()` middleware, `AuthorizationProvider` and `RequestDomainResolver`, `AuthorizationEnforcerRegistry`, the `AuthorizationRole` model, and the builders (`GrantBuilder`, `AuthorizationPermissionBuilder`, `AuthorizationPolicyBuilder`). `casbin` is an optional peer of kernel and only ever type-imported there - `common/types/enforcer.ts` imports `type Adapter` and nothing else.

The Drizzle- and Casbin-bound half stays in core at `packages/core-server/src/components/auth/authorize`: `BaseFilteredAdapter`, `ScopedCasbinAdapter`, `AuthorizeComponent`, `CasbinAuthorizationEnforcer`, `ResourceRoleManager`, and `CASBIN_RBAC_DOMAIN_SCOPED_MODEL`. Core's barrel re-exports the kernel barrel, so a `@venizia/ignis-core` import still resolves every symbol on either side of the split. Unqualified paths below are core-relative.

## Edges, not closures

The whole RBAC state is a graph. Nodes are User / Role / Permission / Domain; every row of the single `PolicyDefinition` table is **one edge** linking a `subject` (type + id) to a `target` (type + id), with a `variant` column saying what kind of edge it is. Nothing stores a precomputed transitive closure - closures are expanded at load time.

`AuthorizationPolicyVariants` maps each app-level edge type onto a Casbin rule prefix. `CasbinRuleVariants` numbers the grouping relations in **request-tuple order** (`sub -> dom -> obj -> act`) so the matcher reads left to right:

| Variant | DB `variant` | Casbin rule | Meaning |
| --- | --- | --- | --- |
| `GRANT` | `grant` | `p` | Permission to a User or Role, carrying action / effect / domain |
| `ASSIGN_ROLE` | `assign_role` | `g` | User holds a Role (domain-scoped, or `*` for every domain) |
| `ROLE_INHERITS` | `role_inherits` | `g` | Role inherits Role (DAG). Shares `g` with `ASSIGN_ROLE` so user -> role -> parent resolves in one lookup |
| `JOIN_DOMAIN` | `join_domain` | `g2` | User is a member of a Domain - the `dom` membership axis |
| `DOMAIN_INHERITS` | `domain_inherits` | `g3` | Domain nesting - the `dom` hierarchy axis |
| `RESOURCE_INHERITS` | `resource_inherits` | `g4` | Resource nesting - the `obj` axis |
| `ACTION_INHERITS` | `action_inherits` | `g5` | Action nesting - the `act` axis |

`GRANT`, `ASSIGN_ROLE`, and `JOIN_DOMAIN` are per-**user** edges. `ROLE_INHERITS`, `RESOURCE_INHERITS`, `ACTION_INHERITS`, and `DOMAIN_INHERITS` are shared **structural** edges - they describe the org, not a user, so they load identically for everyone.

The `variant` column's TypeScript type is closed to these seven values by default. An app can store
its own edge kind in the same table - `ScopedCasbinAdapter` never selects an undeclared variant, so
it is purely the app's data - by declaring it via `AuthModelColumn.buildPolicyDefinition({ extraVariants: [...] })`
in `packages/core-server/src/components/auth/models/entities/policy-definition.model.ts`. `effect`
does not get the same treatment: its value is read by Casbin's own effect evaluator, not merely
filtered on, so an undeclared value there is a correctness risk, not a harmless unselected row.

`g4` + `g5` combine multiplicatively: a `manage Order` grant covers a `read OrderItem` request. Dotted resource nesting (`Order.findById` inside `Order`) needs **no edge at all** - it is handled by the registered `objectMatch` function, so `g4` is only for non-standard nesting.

`g4` is served by a dedicated `ResourceRoleManager` (`role-managers/resource.ts`), not `addNamedMatchingFunc`: `addMatchingFunc` sets Casbin's `hasPattern`, which disables `DefaultRoleManager`'s O(1) fast path on *every* link check, not just `g4` lookups. `ResourceRoleManager` seeds its walk from **every stored prefix ancestor** of a dotted code (`a.b.c` -> `a.b` -> `a`, not only the deepest). Its contract differs from the replaced `objectMatch` matching function in three ways:

- The dot rule (a dotted code belongs to its prefix) applies only to the **request object**, never to a stored node name. The replaced function also auto-linked a stored dotted node to its prefix, but only when that prefix already existed in its temporary map at check time - a result that depended on database row order, not a stable contract. The new behavior is deterministic and narrower in exactly that case.
- A stored `'*'` node is reachable from any request object, mirroring `objectMatch(anything, '*')`.
- The old `maxHierarchyLevel = 10` depth ceiling no longer applies - the walk is unbounded and cycle-safe.

## Policy effect: deny overrides allow

The model's `[policy_effect]` is `some(where (p.eft == allow)) && !some(where (p.eft == deny))`: at least one matching `allow` row is required, and **any** matching `deny` row overrides it, regardless of how many `allow` rows also match. This is undocumented elsewhere and consumers depend on it for carve-outs (grant broadly, then deny a narrower case).

## The two special domain scopes

`AuthorizationDomainScopes`:

- **`ANY_MEMBER`** - the grant applies in every domain the subject has joined, checked through the `join_domain` / `g2` relation.
- **`SYSTEM_WIDE`** - the grant applies everywhere, bypassing membership. Super-admin only.

> **This vocabulary belongs to the ENFORCEMENT axis only.** An application storing its own
> `variant` in this table (via `extraVariants`) is on a different axis the adapter never reads, and
> the scope literals mean nothing there - a consumer reached for `ANY_MEMBER` to widen an app-only
> catalog row and it could not have worked. The scopes answer "where does this GRANT apply", never
> "where is this row visible".

**`null` means two different things depending on the row kind**, and both are `null` in the same
column, so nothing flags the difference:

| row | `domain_type` null becomes | effect |
|---|---|---|
| `grant` (`p`) | `ANY_MEMBER` | requires `g2(r.sub, r.dom)` - the subject must have joined |
| `assign_role` (`g`) | `*` | matches EVERY request domain, no membership check |

The `assign_role` form is the wider of the two. Reading it as `ANY_MEMBER` describes the system as
stricter than it is, at the axis where that matters most.

**The two matcher gates are ANDed, so neither "wins".** `g(r.sub, p.sub, r.dom)` asks whether the
subject holds the policy's role IN THE REQUEST DOMAIN; the domain clause asks whether the grant
applies there. A grant marked `ANY_MEMBER` on a role assigned only at `Merchant_A` is denied at
`Merchant_B` even for a member of B - the narrower gate governs. What DOES reach a sibling domain is
the hierarchy: `registerMatchers` calls `gRoleManager.addDomainHierarchy(..., { reversed: true })`,
so an assignment carrying a parent domain reaches every domain under it - **but only once that
hierarchy is loaded, and loading it depends on MEMBERSHIP, not on the assignment.**

`domainClosure` (the `domains` argument of `resolveDomainEdges`) is built from `join_domain` targets
and both ends of `domain_inherits` rows - **never from `assign_role` domains**. So a principal
assigned a role at `Organizer_X` who joined only `Merchant_B` hands the hook `["Merchant_B"]`; a hook
that filters for an organizer domain returns no edges, `g3` stays empty, and the parent assignment
reaches nothing. Joining at the parent level is what seeds it. Measured in
`__tests__/authorize/scoped-adapter-domain-sql-e2e.test.ts`.
`SYSTEM_WIDE` is also the fallback in `evaluate()`: in scoped mode a request with no resolvable domain still enforces **with** a domain, because falling through to the 3-argument path would shift arguments against the 4-token model and silently misjudge.

## The `domain` column is a typed pair (both releases shipped)

`PolicyDefinition` stores the domain as `domain_type` + `domain_id`; the concatenated `<Type>_<id>`
token survives only as the casbin WIRE format, built in SQL by `ScopedCasbinAdapter.domainTokenSelection`
(one expression for every SELECT). Shipped as two releases - A added and backfilled the pair while
`domain` stayed the read source, B switched the reads and dropped the column - because a consumer
that has not deployed yet still selects the old one.

The alias inside `domainTokenSelection` is emitted RAW, not via `sql.identifier`: a quoted alias keeps
its case while the unquoted `FROM` alias folds to lower case, so the reference does not resolve. The
first draft got this wrong and EVERY adapter test still passed - they stub `execute` and return row
literals, so none of them run the SQL. Caught by `scoped-adapter-domain-sql-e2e.test.ts`, which drives
the adapter's own statements against a real Postgres.

The reason is not the missing index (real, but smaller): the table stored ONE concept TWO ways.
`join_domain` and `domain_inherits` rows keep the domain as a typed pair - it is what the
`domain_closure` CTE joins on (`subject_type = dom_type AND subject_id = dom_id`) - while `grant`
and `assign_role` rows kept a concatenated `<Type>_<id>` token. The two had to agree character for
character, guaranteed by nothing but a string convention in two separate files. The concatenated
form is also ambiguous for any type whose own name contains `_`.

Three states, and NULL is one of them:

| State | `domain_type` | `domain_id` |
|---|---|---|
| `ANY_MEMBER` | `NULL` | `NULL` |
| `SYSTEM_WIDE` | `'SYSTEM_WIDE'` | `NULL` |
| a typed domain | `'Merchant'` | `'<id>'` |

- **NULL IS `ANY_MEMBER`, not "unknown"** - the adapter always defaulted a null domain to it.
  Writing the literal `'ANY_MEMBER'` into `domain_type` is refused: one state reachable two ways is
  the ambiguity the split removes. `AuthorizationPolicyBuilder` normalises it to null, so a caller
  passing the literal produces `domain: 'ANY_MEMBER'` with `domainType: null` - the ONE intended
  divergence, and a backfill diff must not read it as drift.
- **`AuthModelColumn.buildPolicyDefinitionDomainShapeCheck()` returns CHECK predicate TEXT, not a Drizzle `SQL`**: a
  column reference in a `sql` template renders schema-qualified, which is invalid in a table-level
  CHECK. It is two-way on purpose - half a constraint admits half the broken rows.
- **The `IS NOT NULL` guard in its last branch is load-bearing, not redundant.** A NULL `domain_type`
  makes `NOT IN` evaluate to NULL, and a CHECK rejects only on FALSE - without it, a row with an id
  and no type PASSES. Found by running the predicate against a real Postgres, not by reading it.
- `domainId` is `IdType` on the builder and narrowed by the column, so consumers narrow it at the
  insert site exactly as they already do for `subjectId`/`targetId`.
## The adapter situation

`ScopedCasbinAdapter` is the canonical adapter. It is read-only and filtered. `loadFilteredPolicy(model, { principal })` issues **two** statements concurrently, neither waiting on the other (an opt-in third source, `resolveDomainEdges`, joins in after the first resolves - see "Per-principal domain edges" below):

- `queryPrincipalPolicies` - one statement covering everything scoped to the principal: its own `assign_role` / `join_domain` / `grant` rows (`edge: 'direct'`), the `role_inherits` edges reachable from its roles (`edge: 'roleEdge'`), the grants of that role closure (`edge: 'roleGrant'`), and the `domain_inherits` edges reachable from its domains (`edge: 'domainEdge'`). Two `WITH RECURSIVE` CTEs share one clause: `role_closure` (unchanged) and `domain_closure`, which seeds from the principal's `join_domain` rows and walks **up** the parent chain over `domain_inherits`. Both recursive terms use `UNION`, not `UNION ALL` - the de-duplication is what terminates a cyclic graph. Only `role_inherits` edges reachable from the principal's roles, and only `domain_inherits` edges whose **child** is inside `domain_closure`, are emitted - narrower than emitting the whole tree to every user, and behavior-preserving, since an edge outside the closure could never be traversed by the matcher.
- `queryEdgePolicies` - the two code-fixed structural trees, `resource_inherits` (`g4`) and `action_inherits` (`g5`). Both stay load-all: a few hundred rows, constant regardless of tenant count. `domain_inherits` (`g3`) used to be a third branch here, loaded whole for every user; it moved into `queryPrincipalPolicies` because, unlike resource/action, the domain tree grows with the number of domains (many merchants under few organizers), and loading it whole through this per-principal path stopped scaling. See "Domain hierarchy edges" below for how those `g3` lines then reach `g` and `g2` as well.

The permission join in `queryPrincipalPolicies` is a `LEFT JOIN`: a grant whose target does not resolve (missing or soft-deleted `Permission` row) reaches the shared `buildGrantLines`, rather than vanishing from the result set silently. A broken `allow` is logged and skipped there; a broken `deny` throws `GrantEffect.refusal` with the grant id, so the load fails (`refuseOrSkip`). The permission join keeps a soft-deleted permission for a `deny` (`grantPermissionClause`), and a custom `deny` also resolves soft-deleted operations. `buildGrantLines` also still drops a grant row with a null `action` (it cannot emit a valid `p` line without one), logging an error naming the subject and object rather than dropping it silently - a dropped row is a permission hole a caller cannot otherwise see.

### No cache

**There is no cache in the adapter.** Extraction re-reads both statements on every `loadFilteredPolicy()` call. A short-lived structural cache existed briefly earlier on this branch and was never released - see the [2026-07-20 changelog](https://ignis.venizia.ai/changelogs/2026-07-20-casbin-single-wave-extraction.html) for the removed API surface. Adding a cache back is the wrong answer to extraction cost - the framework authors these queries, so it owns saying what they need, and what they need is indexes on `PolicyDefinition` the framework does not create (the consumer owns its schema):

- `(variant, subject_type, subject_id)` - the anchor term of both CTEs (`role_closure`'s seed, `domain_closure`'s seed) and the `direct` branch.
- `(variant, subject_id)` - the `role_closure` recursive term's join and the role-grant branch.
- `(variant, subject_type, subject_id)` again - `domain_closure`'s recursive term and the `domainEdge` branch both join on the `(subject_type, subject_id)` pair, not `subject_id` alone, because a domain node's identity is `(type, id)`.
- `(variant)`, or per-variant partial indexes - `queryEdgePolicies`' two branches, which filter on `variant` alone.

Measured with `EXPLAIN (ANALYZE, BUFFERS)` against a real Postgres database: the grant branch's `(subject_type, subject_id)` scan and the permission join's primary-key lookup are already efficient; without the anchor/recursive index above, the CTE's recursive term falls back to a sequential scan, because nothing indexes `variant`. A query the framework writes and an index it never mentions is the seam that produced the production incident this adapter's read path descends from.

`BaseFilteredAdapter` is deliberately thin - it owns only the connector plumbing, a `query()` helper, `loadLines()`, and no-op write methods. Its `query()` exists because Drizzle's `execute()` result shape differs per driver (`node-postgres` yields `{ rows }`, `postgres-js` yields the row list itself), so adapters must never read `.rows` directly; `DrizzleResult.rows()` normalizes it. There is no `DrizzleCasbinAdapter` in source.

The `connector` getter resolves `dataSource.getConnector?.() ?? dataSource.connector`, throwing a named `[BaseFilteredAdapter]` framework error when a datasource exposes neither - a cold (not-yet-wired) datasource used to fail with a bare `TypeError` instead. `ICasbinPolicySource` declares both `getConnector?()` (preferred - lazily wires the driver, survives pool rotation) and `connector?` (back-compat, a pre-wired connector) as optional.

### Subset grants (custom rows)

A grant row can express an arbitrary subset of a subject's operations instead of a full tier:
`action = 'custom'`, target = a **subject-level resource node** (a `Permission` row whose `method`
is the `*` sentinel), `metadata: { ops: [...] }`. `ops` holds **method names**, not full permission
codes - the subject comes from the target node, so `ops: ['find']` against node `Order` resolves to
`Order.find`. `AuthorizationActions.CUSTOM` is a grant-mode marker, deliberately absent from
`LATTICE`.

`ScopedCasbinAdapter` expands each custom row into one `p` line per operation, each carrying that
operation's **catalogued** action, never the `custom` sentinel, so the emitted lines are
byte-identical to what equivalent per-operation grant rows produce - nothing downstream can
distinguish the two encodings. Expansion costs one batched catalog query (`queryOperationCatalog`)
per extraction, and none when no custom rows are present. Reading is **opt-in**: without
`entities.policyDefinition.metadata.columnName`, the adapter never selects `metadata`, and a custom
row is logged and skipped. `rejectCustomRow` names every rejection reason (unmapped
`metadata.columnName`, unusable `ops`, ambiguous `action`/`metadata` pairing, a target that is not a
resource node); an individual unresolvable operation name is logged and skipped separately by
`expandCustomGrants`, without dropping the row's other valid operations.

`GrantBuilder.planGrant` (`packages/kernel/src/auth/authorize/builders/grant.builder.ts`) is the write side and mirrors the expansion. A custom row is
a last resort: an `ops` selection collapses into tier grants wherever a tier is fully covered -
`manage` only when the subject has at least one operation in each of `read`, `write`, and `execute`,
since otherwise `manage` would cover a future operation in the empty tier and silently pre-authorize
it. Partial coverage never collapses, and a single leftover operation becomes a per-operation row
rather than a one-operation custom row. `exact: true` opts out of collapsing entirely. `planGrant`
throws on an unknown operation while the reader logs and skips - a write is one deliberate act by a
caller who can be corrected, a read is a bulk operation over data that may already be inconsistent,
where one bad `allow` row must not deny a user their remaining permissions. A bad `deny` row does refuse the load: skipping it would widen access. `GrantEffect.isDeny` reads any set effect that is not an `allow` as a deny.

The per-request cost budget: `evaluate()` on a ~1000-line payload must stay under 50ms (measured ~2ms; the guard is loose on purpose to avoid CI flakes), guarded by `scoped-enforce-parity.test.ts`.

## Evaluation is per-request on a pooled enforcer

This is the part most likely to be remembered wrong. **There is no shared serving model.** `CasbinAuthorizationEnforcer` holds a `BasePoolHelper<Enforcer>` (default size 16, 5s acquire timeout). Pooled enforcers are created **without an adapter** - no DB load at warmup. Inside a single `pool.use()` callback the borrowed enforcer is `clearPolicy`'d, loaded with *this* user's lines, `buildRoleLinks`'d, and `enforceExSync`'d atomically; the pool destroys the enforcer on any error (fail-closed). The historical time-of-check/time-of-use race on a shared model is **gone** - do not report it against current source.

Line extraction also never touches a serving enforcer: `PolicyLineCodec.extractUserLines()` (`enforcers/policy-line-codec.ts`) builds an **isolated throwaway** enforcer with the adapter, so a concurrent request cannot contaminate what gets cached. `PolicyLineCodec.extractLinesFrom()` serializes every p-type and g-type (not just `p`/`g`), which is what makes a cached payload complete for the scoped model. `CasbinAuthorizationEnforcer` only resolves the model and forwards to the codec.

Optional Redis caching keys lines per user via `keyFn`, delegated to a `UserPolicyLineCache` (`enforcers/user-policy-line-cache.ts`) that `CasbinAuthorizationEnforcer` holds one of, lazily, per enforcer instance. Concurrent misses for the same key collapse onto one extraction through its `pendingLineFetches` map (best-effort - two misses can both extract, which is benign since per-user lines are identical). A corrupted cache entry is discarded and refetched, never a 500. `invalidateUserCache()` and `rebuildUserCache()` on `CasbinAuthorizationEnforcer` are the on-demand hooks; they delegate to the cache's `invalidate()`/`rebuild()`. Invalidation is by generation, not by `DEL` alone: `invalidate()` writes a random mark to `<key>:generation` (TTL twice `expiresIn`) and then deletes the key; `fetch()` reads mark and entry together, before the database, and serves an entry only when its generation is the current one. That is what stops a load already running, in any process, from writing a revoked grant back. An entry is a bare line array until the first invalidate, then `{ generation, lines }`.

`configure()` runs a matcher smoke test (`assertMatcherCompilesSync`), because Casbin compiles the matcher lazily on first enforce - without it, a syntax error or an unregistered function would only surface on the first real request.

## Domain hierarchy edges reach all three axes through one overlay

A role held, or a grant declared, at a parent domain reaching every domain beneath it is expressed **once**: as `g3` policy lines in a principal's own line set. There is no separate shared tree, TTL, or per-process cache for this - it rides the same per-user policy-line path (and cache invalidation) as every other edge in this system. **The matcher does not change** - `CASBIN_RBAC_DOMAIN_SCOPED_MODEL` stays byte-identical; this is handled entirely at the role-manager layer beneath it.

Two sources feed `g3` lines into a principal's line set, and an application can use either or both:

- **The `DOMAIN_EDGE` branch of `queryPrincipalPolicies`** (see "The adapter situation" above) - `domain_inherits` rows reachable from the principal's own domain closure, walked in the same recursive CTE that seeds `domain_closure`. This suits a hierarchy that IS authorization data, stored in `PolicyDefinition` alongside every other edge.
- **`ScopedCasbinAdapter`'s `resolveDomainEdges` hook**, configured on the adapter's constructor (not the enforcer - the enforcer never constructs the adapter):

  ```ts
  new ScopedCasbinAdapter({
    dataSource,
    entities,
    resolveDomainEdges: async ({ principal, domains }) => [{ child, parent }, ...],
  });
  ```

  `domains` is the principal's own domain closure, reconstructed from rows `queryPrincipalPolicies` already fetched (the `join_domain` seed plus both ends of every `domainEdge` row) rather than a third query. This suits a hierarchy the app already owns as a plain foreign key on a business table (a tenant tree) - it is read live on every cache miss, never duplicated into `domain_inherits`. A throwing hook fails the load, so nothing is cached: without an edge a `deny` at a parent domain does not match, and a partial line set can grant what the full one refuses. A hook edge duplicating a real `domain_inherits` row is harmless - both become `g3` lines, and `DomainHierarchyRoleManager.addLink` stores parents in a `Set`, so the duplicate `addLink` call is a no-op. The hook cannot join `queryPrincipalPolicies`'s wave (it needs that query's rows to compute `domains`) but does not wait on the independent `queryEdgePolicies` either. Both chains sit in one `Promise.all`, so the first failure is thrown and a later one still has a handler.

  **`domains` is a membership closure, not a role-assignment closure.** It is built from `join_domain` rows plus both ends of every `domainEdge` row - it is NOT the set of domains the principal holds a role in via `assign_role`. A principal can carry `assign_role` at a domain it never joined. A hook migrated from a mechanism that derived its domains from `assign_role` will silently lose access for exactly those principals: no error, no log, just fewer `g3` edges - and therefore less `g`/`g2` reach - than the old mechanism produced. Measured on one production dataset: 17 principals held `assign_role` with no matching `join_domain`, 3 of them pointing at live records.

  A hierarchy with more than one axis (an organizer tree and a separate, unrelated region tree, say) does not get a second hook - `resolveDomainEdges` is deliberately one function. Write one function per axis and concatenate inside it, so the composition stays visible in the application: `resolveDomainEdges: async opts => [...(await organizerEdges(opts)), ...(await regionEdges(opts))]`.

Either way, `loadFilteredPolicy` emits the same `g3, <child>, <parent>` line shape, so nothing downstream can tell which source produced a given edge.

### One overlay `Map`, three role managers

`registerMatchers()` builds one overlay `Map<child, Set<parent>>` per pooled enforcer and hands the **same instance** to all three role managers whenever the model is scoped (`isScoped: true`) - this wiring is unconditional, not a separate opt-in:

| Axis | Role manager | Gains |
|---|---|---|
| `g` (role assignment) | `DomainHierarchyRoleManager`, `reversed: true`, plugged into casbin's own `DefaultRoleManager.addDomainHierarchy()` | A role assigned at a parent domain matches a request at any child domain. |
| `g3` (grant) | `DomainHierarchyRoleManager` | A grant declared at a parent domain applies at its child domains. |
| `g2` (membership) | `MembershipRoleManager` | Joining a parent domain makes you a member of every child - what the `ANY_MEMBER` grant scope tests. |

Casbin's `buildRoleLinks()` feeds every `g3` policy line to the `g3` role manager via `addLink`, which mutates the shared overlay in place. Casbin never puts the `g`-axis manager in its own `rmMap`, so without sharing the same `Map` it would never receive an `addLink` call at all - the reversed instance on `g` and `MembershipRoleManager` on `g2` only ever *read* the overlay the `g3` instance writes. `BaseRoleManager.collectAncestors` is the one ancestor walk both hierarchy-aware managers use, over the overlay alone - there is no backing graph to fall back to. `clear()` empties the overlay every `buildRoleLinks` cycle (once per request, since a pooled enforcer is reused across principals), and it is repopulated from whatever `g3` lines that request's line set carries.

Because these edges are ordinary per-principal, per-request state, freshness is whatever the per-user policy-line cache already guarantees (Redis-backed today, correct across every process) - there is no separate TTL, staleness ceiling, or `invalidateDomainHierarchy()`-style hook to reason about. Write the child domain's `join_domain` (or `domain_inherits`) row inside the same transaction that creates it, invalidate the affected principals' policy caches after that transaction commits, and invalidate every affected principal, not only the actor - the same contract the per-user cache already asks for everywhere else.

### Widening - audit before relying on it

- **`SYSTEM_WIDE` is untouched.** It bypasses the domain clause in the matcher before membership or nesting are consulted, so a role whose grants are all `SYSTEM_WIDE` gains nothing. More generally, a global grant says "not limited by domain" - it says nothing about whether the endpoint lets a caller act on another subject. What bounds that is the endpoint scoping itself to the authenticated caller.
- **A role assignment with no domain is already a wildcard** (`g, <User>, <Role>, *`), which makes the role clause always true and leaves membership as the only remaining gate - unaffected by this change, since a wildcard already matches everywhere. Prefer an explicit domain on new role assignments. Checking exposure before adding `g3` edges to an existing dataset means asking which roles in a wildcard-plus-parent-membership intersection carry an `ANY_MEMBER` grant, not just counting the intersection itself - the intersection alone measures shape and reads far scarier than the real exposure.

## The request path

`authorize({ spec, enforcerName })` wraps `AuthorizationProvider`. On entry, before the skip-flag check, every authorize middleware marks the request as guarded by setting `Authorization.GUARDED = 'authorization.guarded'` on the context, so that `AuthorizeReadChecker` runs the include read check only on routes that actually carry the middleware, whatever the skip flag decides afterwards. Per request: skip flag -> require an authenticated user (401 otherwise) -> `alwaysAllowRoles` / `spec.allowedRoles` bypass -> voters (`ALLOW` short-circuits, `DENY` throws 403, `ABSTAIN` continues) -> **if no enforcers are registered, this fails closed**: `defaultDecision: 'allow'` proceeds (logged as a warning), anything else - including unset, which defaults to `deny` - throws `ENFORCER_NOT_REGISTERED` (403), naming the missing enforcer rather than a generic denial -> resolve the enforcer from `AuthorizationEnforcerRegistry` -> resolve the request domain (only when `spec.domain` or a configured `domainResolver` is in play, to avoid an unnecessary DB hit) -> build rules -> evaluate. A `DENY` logs the deciding policy rule, or `<none - default-deny>` when nothing matched. The role bypass runs BEFORE the voters: a principal holding an `alwaysAllowRoles` or `spec.allowedRoles` role is let through and no voter can deny it, so a service principal (SERVICE strategy, `callerService` on the user) must hold no bypass role - give each caller its own principal and grant its routes with an explicit role and policy or a voter that returns `ALLOW`.

## Reads with include

`IncludeQuery.prepare` collects the subjects to check, then `ReadableRelationalRepository.prepareInclude` awaits `assertRead` before `findMany` or `findFirst` runs.

### Where the check sits

|Part|Where|
|---|---|
|`ReadPermissionRegistry`|kernel|
|`AuthorizeReadChecker`|core-server, installed by `AuthorizeComponent`|

### How it decides

|Rule|Behavior|
|---|---|
|Action|`read`, asked of the default enforcer for every related model, at every include level, before any SQL runs|
|Subjects|Each model is asked once; `evaluate` runs once per distinct model|
|Principal|The model's `@model({ settings: { authorize: { principal: 'invoice' } } })` value; a model with no principal is not checked|
|Rules|Same as the route middleware: always-allow roles and the skip flag allow; `defaultDecision` applies to an abstain and when no enforcer is registered; route rules are reused only when the route uses the default enforcer, otherwise built once per request (one shared build per enforcer, even for two concurrent reads)|
|Enforcer|Always the default enforcer, even for a route on a non-default `enforcerName`|
|Domain|With a global `domainResolver`, the domain is resolved once per request as the route does and passed to `evaluate`; the resolver runs again for the include, so when a route is authorized too it runs twice per request: it must be cheap and pure. The per-route `spec.domain` does not apply. With a per-route `spec.domain` and no global resolver, the include is judged system-wide, so a tenant-only grant is refused. With no `domainResolver`, no domain is passed.|
|Which requests|Reads that run after the authorize middleware (in practice the route handler) on a route that runs it (CRUD factory, custom REST, gRPC or ConnectRPC methods, static-asset routes, array specs) have their includes checked: a SYSTEM frame, `Authorization.SKIP_AUTHORIZATION`, always-allow roles, a user with a read grant on the related model's principal allow; a read before that middleware (authentication strategy, app-level middleware) is unchecked; otherwise 401 with no user or 403 `core.authorization.denied`. Requests whose route has no authorize spec (public, `authorize { skip: true }`, `authenticate { skip: true }`, custom routes without one) read includes unchecked, with or without a user; a read with no request (jobs, consumers, root frames) is still 403.|
| Turning it off | The new option `includeCheck` in `IAuthorizeOptions` (`@venizia/ignis-kernel`) is bound under `AuthorizeBindingKeys.OPTIONS` and read by `AuthorizeComponent` (`@venizia/ignis`); the default when absent is `{ use: true }`, so nothing changes for existing apps. With `{ use: false }` the include read check is off for every read: a read with `include` no longer asks `read` on the related model's principal, in a route handler and also in a read with no request (jobs, consumers), which is no longer refused for its includes; the component does not install the checker and clears any checker already installed. The route's own authorize still applies (a request without the route grant is still 403), and row scope (`access`) and hidden columns still apply. The caller chooses the include, nested relations at any depth, so with the check off a route grant exposes every related model the include reaches, limited only by row scope and hidden columns. |
|No signed-in user|401 on a guarded route|
|No request (background job)|403 in a scoped frame; allowed in a SYSTEM frame (`Execution.run` with mode `ExecutionModes.SYSTEM` and a reason); a read outside every frame is also 403|
|Ranged read (`shouldQueryRange`)|No statement runs if any included model is refused, count included|
|No user rules on the principal|403, code `core.authorization.denied`, message like `[include] Authorization denied | action: read | resource: invoice`; names the principal only, never data|

### Example

`GET /orders?filter={"include":[{"relation":"invoices"}]}` where `Order` has principal `'order'` and `Invoice` has principal `'invoice'`:

|Rules held|Result|
|---|---|
|Read on `'order'` only|403|
|Read on `'order'` and `'invoice'`|200 with the invoices|

### Differences from the route check

|Difference|Include|Route|
|---|---|---|
|No enforcer, `defaultDecision` not `'allow'`|403 `core.authorization.denied`|`ENFORCER_NOT_REGISTERED`|
|Voters and `spec.allowedRoles`|Do not apply|Apply|
|Read with no request|Message lists every subject, joined with a comma|N/A|

### What the include check does not cover

A request `where` may only name columns of the model being read, or a JSON path into one of its columns. A relation name, or a dotted path into a relation such as `invoices.amount`, in a request `where` is a 400 before any SQL runs, for `find`, `findOne` and `count` and for the `where` inside an include's `scope`. So a `where` cannot reach a related model, which is why the read check covers only `include`; a read of a child model scoped by `access.through` is not a read of the parent, since the parent's `read` permission is not checked and the row scope (the parent's `access`) is the guard.

### Without the component

Without `AuthorizeComponent` nothing changes.

## Related

- [Authentication](/architecture/authentication.md)
- [Component Model](/architecture/component-model.md)
- [DataSource Hierarchy](/architecture/datasource-hierarchy.md)
- [vert Example](/examples/vert.md)
