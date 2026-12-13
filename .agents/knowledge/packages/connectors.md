---
type: Package
title: connectors
description: Every datasource, driver and repository chain that talks to a backing engine - the engine-neutral relational and search tiers in the root barrel, with Postgres, SQLite, PGlite, Typesense and Meilisearch behind sub-paths.
resource: packages/connectors
tags: [packages, connectors, drizzle, relational, search, browser]
---

<!-- okf:generated:contents start -->
**Contents**

- [The root barrel is the abstract tiers, and only those](#the-root-barrel-is-the-abstract-tiers-and-only-those)
- [`./http` - a datasource whose transport is not a database](#http---a-datasource-whose-transport-is-not-a-database)
- [`./testing` - test doubles, never a production import](#testing---test-doubles-never-a-production-import)
- [The 15 published sub-paths](#the-15-published-sub-paths)
- [`core` re-exports it, and the two roots carry different symbols](#core-re-exports-it-and-the-two-roots-carry-different-symbols)
- [Two ways to declare a model, both supported](#two-ways-to-declare-a-model-both-supported)
- [What it owns](#what-it-owns)
- [Recursive tree SQL](#recursive-tree-sql)
- [`access` - a row scope, relational only](#access---a-row-scope-relational-only)
- [Every published sub-path is probed, and eight rows are waived](#every-published-sub-path-is-probed-and-eight-rows-are-waived)
- [Why the PGlite row uses `external`](#why-the-pglite-row-uses-external)
- [A connectors-only process logs to the console](#a-connectors-only-process-logs-to-the-console)
- [Gotchas](#gotchas)
- [Related](#related)
- [Include statement and virtual columns](#include-statement-and-virtual-columns)
<!-- okf:generated:contents end -->

`@venizia/ignis-connectors` holds every datasource, driver, entity base and repository chain that
reaches a backing engine. Wave 3 of the kernel refactor carved it out of
`packages/core-server/src/connectors`. Today it is 244 source files outside `__tests__`, around 23,400 lines.

It depends on `kernel`, `filter`, `helpers`, and `inversion`, and sits between `kernel` and `core`:
`dev-configs -> inversion -> {filter, helpers} -> kernel -> connectors -> core` (`boot` is a leaf off
`helpers` that only applications consume). `make connectors` needs `kernel`; `make core` needs
`connectors`. It ships **ES modules only** (`dist/esm`), with every one of its
`exports` entries carrying `types` and `default` - as `kernel`, `inversion`, `filter`,
`helpers`, and `boot` do. The ES module output is what the browser-purity claim below rests on: its
gate refuses any claimed sub-path that publishes no runtime entry in `dist/esm`, so a bundler never
meets a bare `require()`.

`core-worker` does NOT depend on it. A browser application that wants a database installs this
package directly - see [browser-bff](/examples/browser-bff.md).

## The root barrel is the abstract tiers, and only those

`src/index.ts` is two lines:

```typescript
export * from './relational/core';
export * from './search/core';
```

Every engine sits behind a sub-path, so importing the package root pulls in no driver and no engine
client. The bundle tests in `src/__tests__/postgres/bundle/` pin that: `root-only.entry.ts` imports
the root barrel and asserts neither `pg` nor `postgres` reaches the output. A dynamic import would
not have achieved this - `dynamic-import.entry.ts` proves that `await import()` defers execution, not
packaging. A driver reaches a bundle only when the application names its class.

## `./http` - a datasource whose transport is not a database

`HttpDataSource` extends `DataSourceRoot` (`@venizia/ignis-kernel/repository`), the datasource root with no metadata-registry import, so a browser bundle carries no DI mixins (measured 60.4 KB raw to 28.2 KB; `weight.test.ts`); it sends through `settings.fetch` or the platform `fetch`, never the node transport. `AbstractDataSource` extends the same root and adds what reads `@datasource` metadata (`open.on`, `open.timeoutMs`, model discovery); an `HttpDataSource` ignores those. A datasource is engine-neutral (only `configure()` is required), so a request to another
IGNIS server is a datasource in the same sense Drizzle-over-Postgres is one: same role, different
transport, same `@venizia/ignis-filter` vocabulary going in. `HttpRepository` implements the
readable, updatable and deletable contracts rather than extending `AbstractRepository`, and has no
`createAll`: the IGNIS REST contract has no bulk-create route, and a verb that only throws is the
stub the separate contracts exist to avoid.

Writes map onto the generated CRUD routes - `POST /`, `PATCH /:id`, `PATCH /` with `where` in the
body, `DELETE /:id`, `DELETE /` with `where` in the body. The bulk `where` goes in the BODY because a
long `inq` outgrows a URL (the server reads either, refuses both, refuses neither empty). An empty
bulk `where` is refused client-side, and `force` cannot cross HTTP. The second type parameter is the
write shape, `Partial<E>` by default, since the server fills ids and defaults.

`request()` takes a body and per-request headers on any method - the escape hatch for a `PUT` or an
upload. A plain object goes out as JSON; `FormData`, `Blob`, a string or binary goes as is (a typed
array is copied into a `Blob`, since one on a `SharedArrayBuffer` is refused by `fetch`). The body is
serialised once, so the 401 retry resends the same bytes; a stream is not accepted for that reason.
A failed response, read or write, becomes an `ApplicationError` carrying the server's status, its
`message` appended, `normalized.code` as the message code and `normalized.args` (a plain object
only) as its args - a translated message needs them to fill its placeholders.

It targets the IGNIS REST contract and promises nothing about an arbitrary REST API: how a filter
serialises and which header carries the total are one API's CONVENTIONS, and IGNIS-to-IGNIS is both
ends speaking its own.

The load-bearing decision is that a list with no `Content-Range` has NO total, reported as such
rather than folded into the page length - a count of 1 for a table of 7000 reads healthy everywhere
it is consumed. Generated CRUD routes always send the header; a hand-written `respond()` need not,
which is when it fires. `paths.count` is opt-in for an API that publishes a count route, because one
publishes `/count`, another `/search/count`, and another deleted it. `paths.findOne` is opt-in for the same reason: `CrudControllerFactory.build` generates `GET /find-one` when `findOne` is listed, which answers a missing row with HTTP 200 and no row (the connector always sends `x-request-count-data: false`, so the body is the bare row or `null`), and the connector reads it with `shape: 'one'` and returns `rs.data ?? null`; without it `findOne` asks the list route with `limit: 1`.

An empty page is `records */N` - the total present, the range absent - and reads as that total; the
start comes from the filter's `skip`/`offset`, the rule the server used. Missing it made `count()`
throw on every filter that matched nothing.

`x-request-count` decides whether a list answers an array or a count envelope, and its DEFAULT is
on - so both are accepted. Handing an envelope back as one row is fifty records reported as one. The
shape is ASKED FOR, not sniffed: structure cannot tell an envelope from a record carrying a `data`
column and a `count` column. Caller headers are normalised to unique lowercase pairs, last spelling winning: `new Headers(input)`
APPENDS, so `{ 'X-Tenant': 'north', 'x-tenant': 'south' }` - what merging two config objects
produces - used to reach the wire as `"north, south"`. A `Headers` instance joined them before this
package saw it and is passed through as it stands. The connector OWNS `x-request-count`: a `headers` setting carrying it throws at
construction, and it always goes out `false`. Under the envelope a record read answers
`{ count, data }`, which `shape: 'one'` would return as the record (measured on a real server).

`count` with a `paths.count` throws when that route answers no numeric count, and a list body that is
neither an array nor the `{ count, data }` envelope throws rather than counting as one row (which is
how `existsWith` answered true for an empty result). A header with no readable total (`records 0-24/*`) throws a message naming that header - distinct
from the no-header one, because the fix is the server's count, not a missing header. A filter travels
in the GET query string, and a server refuses a URL past ~16 KB with 431 (measured: 350 UUIDs in an
`inq` pass, 400 do not); the error says so and carries the path and the URL's length, never the host or the query.

Headers and the token are decided per send, not per datasource: `resolvers.headers` and
`resolvers.authToken` run inside `send()`, `onUnauthorized` on a 401, all three with an
`IHttpRequestContext` (`paths`, `method`, `url`, `signal`). So the 401 retry sends what the session
holds after the refresh, and a public route can answer no token and no refresh. The `signal` lets a
hook stop waiting; it must not abort a refresh other calls share. Precedence, weakest first: `settings.headers`, `resolvers.headers`, the call's own
headers, the connector's. A resolver throw fails the request; nothing is swallowed. Every verb's
`options` carries `headers` and `signal` for one call. `extra` (`{ name: true | false | keys[] }`) - `options.extra` on `find`, top-level on `read`/`write` - becomes `x-request-extra` through kernel's `HttpExtraRequest.toHeader`; `find`'s result `extra` is typed from it (const generic). `{ data, extra }` is unwrapped ONLY when the response carries `x-response-extra` (kernel's `HttpResponseReader.readExtra`) - a row with `data`/`extra` columns is never misread - and `count` (both paths)/`existsWith`/`findOne` send `-*`, overriding any hand-set header, so defaults are not computed for reads that discard them. `TExtraResult` entries are optional; a ranged find that asked always carries `extra`.

A failure is rebuilt as the error the server threw: status, `normalized`, the server's `extra` plus
`requestId` (a relayed upstream id survives as `upstreamRequestId`), and `details.cause` (a 422's
field issues) as `cause`. `message` names the path only: a BFF that relays the error must not send an
internal host or a filter's values to its clients. `errorRootKey` must match the
server's `error.rootKey` - the connector does not guess, and a wrapped envelope otherwise reads as
`core.system_error`. `HttpResponseReader.readText` is the one Response-to-text reader (204/empty/no body -> '', capped when asked; the fetcher schema path uses it too, and an empty body with a schema stays a `FetchSchemaError`), and `HttpResponseReader.fromFetchError` reads a `UrlFetchError`'s kept body. Both error mappers take an optional `context`: left out, `message` is the server's text alone (`HTTP <status>` when none), not `context | text`. `HttpResponseReader` (`parseContentRange`, `readErrorEnvelope`, `readError`, `toApplicationError`, `readBody`, `readJson`, `readText`)
lives in `@venizia/ignis-helpers/core` (the connector does not re-export it): another client of the same
server shares the parsing without taking connectors. `HttpDataSource.toResponseError` delegates to
`HttpResponseReader.toApplicationError({ response, context, rootKey })`, so a client without the
connector (ARDOR's network service) maps a failed response to the very same `ApplicationError`. A success
body is read the same way, `readBody` (typed `TJsonValue`; by content type: `null` for a 204 or an empty body, JSON parsed when
the type names JSON, else the text), `readJson` (typed `TJsonValue`; always JSON; `HttpDataSource.readJsonBody` calls it) and `readText` (a string); a body that
claims JSON and is not is a 502 with the size and the type, never the content.

Ids `''`, `.` and `..` are refused: WHATWG URL resolves `.`/`%2e` segments, so encoding cannot save
them: `deleteById('.')` asks for `/<resource>/`, which a router or proxy that ignores the trailing
slash serves as the bulk route. A relative `baseUrl` must start with `/` and
resolves against `location.origin`, never `href`, so it does not follow the SPA route.

`HttpDataSource.sendRequest` sends through a per-call `NativeFetcher` (browser-pure, from helpers/core): `hooks.onRequest` runs `buildHeaders` per attempt (resolvers, token, connector-owned headers; `configuredHeaders`, `resolveHeaders()` and `requestHeaders` are `Headers`, merged by helpers' `HttpHeaders.merge`, whose `THttpHeaders` is the one header type), `settings.fetch` is the fetcher's `fetch` sender, `acceptStatus` accepts every status but a 401 when `onUnauthorized` is set (a 401 must throw once so the retry sees it), and the retry is `retry { maxAttempts: 2, shouldRetry }` where `shouldRetry` calls `onUnauthorized(context, { attempt })` with the SAME `context` object the two resolvers got for the call (never a copy: ARDOR keys a WeakMap of sent sessions by it, and a copy loses the 401 and lets a signed-out user's request retry under the next user's token; `IHttpRequestContext` has no `attempt`) and allows only attempt 1: the hook hears of the second 401 (#1256), its answer is ignored, nothing is sent a third time. The 401 that stands comes back as `error.response` (`UrlFetchError` keeps the first 64 KiB of a refused body readable), so the data source reads its envelope like any other error. connectors/http bundles about 63 KB (the weight test's ceiling is 66 KB): the fetcher pipeline ships with it, while the guard's `UrlPolicy` and duration units stay out - the guard engine owns the pinned connection's TLS name (`IFetchGuardHop.tlsServerName`) and the policy timeout (`IFetchGuardRoute.timeoutMs`).

`onUnauthorized` is a hook, not a flag: it answers whether a retry can work, because recovery
(refresh, logout, both) is the host policy, and a boolean could only have meant "ask the resolver
again". `resolvers.authToken` is a seam rather than a guard, and an explicit `authToken` wins over it.
The 401 retry rebuilds headers through the SAME builder: a second header-building path is where
`x-auth-provider` would be set unguarded, and `fetch` turns an `undefined` value into the literal
string "undefined".

Reads take an extra `query` (`THttpExtraQuery`) beside `filter`/`where`, and every read builds its query string in the protected `buildQuery({ method, query, params })` - `params` (`filter`, `where`) win - so a subclass reshapes one verb. `defaultLimit` (constructor, a positive integer or a 500) is added to a `find` filter that names no `limit`; `findOne`/`count`/`existsWith` keep their own limit of 1. `search({ input, query?, options? })` POSTs a `TSearchInput` to `getSearchPaths()` (`[resource, paths.search]`, `'search'` unless the constructor was given one) - the route `SearchControllerFactory` generates - and answers `{ found, isFoundExact, hits }`; anything else throws a 502. IGNIS has `POST /search` and `POST /multi-search` and NO `search/count` route (a search's total is `found`), so the HTTP repository has no `searchCount` (the engine repositories do); `multi-search` is cross-collection and stays a `dataSource.request` call. A server whose search is `GET <resource>/search` with its own params is not this route.

12.8 KB gzipped against the root barrel's 144.2 KB, with no drizzle and no zod - guarded by
`__tests__/http/weight.test.ts`.

## `./testing` - test doubles, never a production import

`@venizia/ignis-connectors/testing` (re-exported by core-server as `@venizia/ignis/testing`) exports
five runtime names: `TransactionStates`, `TransactionDouble`, `PostgresTransactionDouble`,
`SqliteTransactionDouble`, and `RepositoryDouble`. None of the five is exported from the root barrel, `/relational`,
`/postgres`, `/sqlite`, or core-server's root - a test scans every `src/**` file outside `testing/`
and `__tests__/` for an import of `@/testing` or the published specifier and fails the connectors
test suite if one exists.

`TransactionDouble` extends the same `TransactionLifecycle` state machine the real transaction handle
does (see [Relational connector](/architecture/relational-connector.md)), so
`spyOn(repository, 'beginTransaction').mockResolvedValue(new PostgresTransactionDouble())` behaves by
the same already-ended and rollback-after-failure rules a real handle would, with no cast needed at
the call site. It imports no driver: `scripts/checks/purity/manifest.ts` measures the entry like every other
sub-path (`connectors/testing [import] 44.4 KB`), even though nothing ships it to a browser on
purpose - it exists for `bun test`, not for an application bundle.

The three doubles are generic over the connector, `TransactionDouble<TConnector = never>`. The optional
`connector` option makes the `connector` getter return it, typed `TConnector` (inferred from the value, or
named: `new PostgresTransactionDouble<TRelationalConnector>(...)`); without it the getter throws and is
`never`, as before. `onCommit` and `onRollback` run awaited when the end statement is reached: after the
count goes up, before `commitError`/`rollbackError`; a throw from a hook fails the end. PGlite has no double
of its own: its connector is the Postgres `TRelationalConnector`, so `PostgresTransactionDouble` is its double.
`RepositoryDouble.withTransactions({ repository, transaction, source, logger? })` gives a hand-made repository double the real `runInTransaction`, `rollbackOwnedTransaction` and `resolveEndedByExecute` read off `source.prototype`, a repository class the caller passes (never reimplemented, and the testing entry imports no repository code: the clean-install check loads it without `drizzle-orm`), plus a `beginTransaction` that returns `transaction` and a logger.

## The 15 published sub-paths

Every peer is optional in `peerDependenciesMeta`; a sub-path needs what it imports. Measured on
`dist` (static import graph, 2026-09-19): the root barrel imports `drizzle-orm` (with `/pg-core` and
`/sqlite-core`, for `RecursiveTreeSql`), `drizzle-zod`, and the kernel ROOT - which brings `hono` and
`@hono/zod-openapi`; the relational sub-paths `drizzle-orm` (plus `drizzle-zod` at `/relational`,
`/postgres`, `/sqlite`). `./search`, `./typesense` and `./meilisearch` import neither `hono` nor
`drizzle-orm` - they reach only `kernel/metadata` and `kernel/repository` - so the search
controllers (`AbstractSearchController`, `SearchControllerFactory` with `defineRouteConfigs`,
`ISearchControllerOptions`, `ISearchRoutes`) are NOT exported from them any more, nor
from the package root: only `./search/controllers` and `./typesense/controllers` carry them, and only
those two import `@hono/zod-openapi`. `./http` loads with no hono and no `@hono/zod-openapi` either.
What each sub-path may need is pinned per sub-path in `scripts/checks/clean-install/manifest.ts` and proved
by `make clean-install-connectors` - see [release and publish](/process/release-publish.md).

| Sub-path | Source | Engine peer | Bundles for a browser |
|---|---|---|---|
| `.` | `relational/core` + `search/core` | none | yes |
| `/relational` | `relational/core` | none | yes |
| `/postgres` | `relational/postgres` | `drizzle-orm/pg-core` only | yes |
| `/postgres/node-postgres` | `NodePostgresDriver` | `pg` | no - `pg` requires `util/types` |
| `/postgres/postgres-js` | `PostgresJsDriver` | `postgres` | no - `postgres` requires `tls` |
| `/postgres/pglite` | `PGliteDriver` | `@electric-sql/pglite` | yes, with the vendor externalised |
| `/postgres/supabase` | RLS and pooler helpers | none | yes |
| `/sqlite` | `relational/sqlite` | `drizzle-orm/sqlite-core` only | yes |
| `/sqlite/libsql` | `LibSqlDriver` | `@libsql/client` | no |
| `/search` | `search/core` | none | yes |
| `/search/controllers` | `search/core/controllers` | none | yes |
| `/typesense` | `search/typesense` | `typesense` | no - the client needs `http`, `vm`, `crypto` |
| `/typesense/controllers` | `search/core/controllers` | none | yes |
| `/meilisearch` | `search/meilisearch` | `meilisearch` | yes - the client is fetch-based |

Two naming nuances. `./relational` and `./search` resolve to `relational/core` and `search/core` -
the published specifier drops the `core` segment. `./typesense/controllers` and
`./search/controllers` resolve to the SAME file: the search controllers are engine-neutral and
Typesense keeps its historical specifier.

`src/search/typesense/index.ts` re-exports `@/search/core` so the Typesense sub-path still resolves
every symbol it carried before the lift. `src/search/meilisearch/index.ts` does not - reach the
neutral search symbols through `/search` there.

## `core` re-exports it, and the two roots carry different symbols

`packages/core-server/src/connectors/` holds one alias barrel, the root of `@venizia/ignis`. The per-sub-path
barrels (`@venizia/ignis/postgres`, `/sqlite`, `/search`, `/typesense`, ...) are removed: an app imports a
sub-path from `@venizia/ignis-connectors/<sub-path>` and lists `@venizia/ignis-connectors` as a direct
dependency. `devz codemod connector-imports` rewrites the specifiers.

The root alias is the one that is not mechanical. `packages/core-server/src/connectors/index.ts` re-exports
`@venizia/ignis-connectors/postgres`, not the connectors root:

```typescript
export * from '@venizia/ignis-connectors/postgres';
```

The pre-move root barrel of `@venizia/ignis` re-exported `./postgres` alone and never the neutral
cores. Re-exporting the connectors root here would drop every Postgres name. It would also collide
on the shared type names - `TTableObject`, `TRelationConfig` and friends - which the Postgres tier
redeclares rather than re-exports.

So the two package roots deliberately differ. Measured against `dist/`: the connectors root exports
48 runtime symbols, the Postgres sub-path exports 34, and they share 10 -
`BaseRelationalEntity`, `ModelFactory`, `many`, `one`, `RelationDeclarations`, `RecursiveTreeSql`,
`RecursiveTreeDirections`, `RelationalEntityUtility`, `TableColumnCache` and `RelationsFactory`.
`@venizia/ignis` gets the Postgres 34 at its root; `@venizia/ignis-connectors` gets the neutral 48.

## Two ways to declare a model, both supported

`BaseRelationalEntity` with a hand-written table on a static `schema` is the original, and 192 consumer
models use it - it is not going anywhere. `ModelFactory.defineEntity({ table, relations? })`
(`relational/core/models/factory.ts`, exported by `./relational`, `./postgres`, `./sqlite` and
`@venizia/ignis-connectors/postgres`) is the second, TABLE FIRST: the table is a plain drizzle table
(`pgTable`, `pgSchema(...).table`, `sqliteTable`), usually with
`...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } })` for a UUID v7 id, exported so drizzle-kit
sees it (measured: "No schema changes" on `examples/pglite-quickstart`). The SQL name and schema are
read from the table: static `getTableConfig()` is Drizzle's own config (cached per table in `TableConfig`; PostgreSQL has `schema` and `policies`, SQLite has neither), and `static table` is `{ name, schema? }`. The model name is `@model({ name })`, else the class name; `defineEntity` no longer sets it from the table, so a hand-keyed datasource `schema` uses the model name. The returned class type is `TDefinedEntityClass<Schema, Relations>` =
`typeof BaseRelationalEntity<Schema>` plus the precise `schema`, `relationDefinitions` (`undefined`
when none) and `relations` - so the instance is typed and `AUTHORIZATION_SUBJECT` is there.

Relations come keyed by name - `many(table)` / `one(table)` - and `RelationDeclarations.toRelationConfigs` flattens them
into the array the query dialect already reads, taking each name from its key. The thunk runs lazily
on first read, once (a thunk run at definition throws for a table declared later in the file).
`TEntityObject<typeof Entity>` is the row - read off the INSTANCE's `$inferData`, because the static
`schema` is widened to `Table` on the base and a row read through it would take `Table`'s index
signature - plus the relation rows; a model without relations gets a plain row.

`one` resolves its columns in `RelationsFactory.create` (`core/models/`: `one-relation.ts` resolves a `one`, `many-relation.ts` configures a `many`, `relation-factory.ts` builds both), for the keyed form
and hand-written arrays alike:

- Written `fields` + `references` are used as written. Only one of them throws.
- Exactly one foreign key from the source to the target is read off the table. With two or more,
  keys whose columns are exactly the `fields` of a written `one` on the same entity are set aside;
  ONE left is read, none or several throw at relation build, naming the columns left. So a written
  `author` (`author_id`) lets a fieldless `editor` read `editor_id`; a third key refuses it again.
  The self-reference guard below uses the same set-aside.
- No key on this side but ONE on the target's is the INVERSE side of a one-to-one: `one(target)` with
  no config. drizzle pairs it from the target's `one()` back, so the owning entity MUST declare that
  `one()`. A `relationName` there throws (drizzle pairs an inverse by table, never by name). Two
  or more keys back throw. The escape for both is `fields` / `references` written reversed on this
  side: `fields [users.id] references [profiles.user_id]`.
- A fieldless `one` to its own table reads the self key only when it is the entity's ONLY fieldless
  self `one`. Otherwise it throws: `previous` and `next` over one `previous_id` would both read it,
  and `next` would silently return the wrong row.
- No key either way throws.

Each resolution is memoized per `RelationsFactory.create` call: drizzle re-runs the relations callback on
every `drizzle({ schema })`, and the drivers make one per `beginTransaction`.

`BaseRelationalDataSource.discoverSchema()` then asks `RelationPairing` (`core/datasources/relation-pairing.ts`,
internal - not in the barrel; the class file holds no loose functions) to run drizzle's own `extractTablesRelationalConfig` +
`normalizeRelation` over every relation, once. An unpaired INVERSE `one` (a drizzle `One` with no
config - only the new inference path produces one) THROWS through `getError` naming the entity, the
relation and the fix - at boot when `configure()` reads `getSchema()`, else on the first
`getConnector()` / `beginTransaction()`. A relation whose TARGET TABLE has no model on the datasource
is never fatal and never a warning: one `debug` line per datasource lists them ("N relations point to a
table outside this datasource: A.b -> T, ...") - a consumer's 2026-09-23 boot showed narrow datasources on
purpose (commerce direct: 2 models, report) printing 27 warn lines that taught readers to skim past
real ones. Any OTHER relation drizzle cannot pair (a `many` whose `relationName` matches no `one` on a
target that IS here) is WARNED about, one line each (a consumer had 4, e.g. `Category.products`),
deliberately: A consumer's 192 hand-written models boot today, and a latent broken relation must not
become a boot failure in a prerelease - its first query still throws, as before.

A `one` relation's key is its drizzle `relationName` (unless its metadata sets one), so
`many(table, { relationName })` pairs with the `one` whose key is that name. `TRelationConfig`'s ONE
`metadata` is optional and partial; `/postgres` re-exports the core type rather than keeping a copy.

Three constraints, each learned the hard way and each now enforced by the compiler
(`entity-factory-types.test.ts` compiles probe files with declarations emitted):

- **A relation points at a TABLE, never at an entity class.** Two entities importing each other hit
  TS7022 and both row types collapse to `any` while the app keeps running. The builders only accept
  a table, so the mistake does not compile - and two entities that relate both ways, self relations,
  and foreign-key relations across files all keep their row types.
- **Never intersect the table with `TTableSchemaWithId`.** The generic carries a wide `$inferSelect`,
  and the intersection gives the row an index signature - every unknown column then type-checks.
- **The factory's return type is a named type** (`TDefinedEntityClass`), because a consumer's
  declaration output cannot name an inferred anonymous class (TS2883). For the same family of
  reasons the base's static `schema` widened to `Table` and the zod `createSchemaFactory` singleton moved
  to module scope - the protected static `schemaFactory` getter is gone (TS4094: an anonymous class
  inheriting a protected static has no emittable declaration).

The unreleased first shape (`{ name, columns, relations, id, extra }`, commit `28978cb0`) never
shipped, so nothing migrates from it.

## What it owns

| Tier | What lives there |
|---|---|
| `common` | `ScopeFilterUtility`, the scope filter |
| `relational/core` | `AbstractRelationalDataSource`, `BaseRelationalDataSource`, the `IConnectorDriver` and `IRelationalDriver` contracts, `BaseRelationalEntity`, `ModelFactory` with `one`/`many`/`TEntityObject`, `RecursiveTreeSql`, the five-class repository chain, `FilterBuilder`, `RelationalUpdateBuilder`, `RelationalMigrationRunner`, `AuditUserResolver` |
| `relational/postgres` | `BasePostgresDataSource`, three drivers, the column enrichers (`Postgres*Enricher` classes with `generateColumnDefs` and `enrich`; `Sqlite*Enricher` is the SQLite twin), `DefaultCRUDRepository` and its chain, `PostgresQueryDialect`, `IsolationLevels` |
| `relational/postgres/supabase` | `PoolerModes`, `SupabasePooler` and `SupabaseRls` |
| `relational/sqlite` | `BaseSqliteDataSource`, `LibSqlDriver`, `DefaultSqliteRepository` and its chain, `SqliteQueryDialect`, `SqliteBeginModes` |
| `search/core` | `ISearchConnector` and `BaseSearchConnector`, `BaseSearchDataSource`, `SearchCollectionFactory`, the search repository chain |
| `search/core/controllers` | `AbstractSearchController`, `SearchControllerFactory` (with `defineRouteConfigs`) - published only as `./search/controllers` and `./typesense/controllers`; `request.body.extend` (a Zod shape) is added to each of the four `SearchInputSchema` members by `extendSearchBody` (a discriminated union has no `extend`), a key the base has throws at build, and the validated body reaches `scope` as `input` typed `TSearchInput & z.infer<z.ZodObject<Shape>>` (`TSearchScopeResolver`'s second type argument, `AbstractSearchController`'s last); `build` options: `authenticate` REQUIRED (`{ strategies }` or `{ skip: true }`, build throws otherwise), `routes` and `modes.raw` are `TToggle`s (`{ use: true }`), `query: { fixed, default, allow: { tuning } }` (server-chosen `queryBy`, `queryByWeights`, `order`, `tuning`; `allow.tuning` replaces the old `engineParams.allow`; tuning is typed only when the repository names its datasource as the second type argument), `response: { use: true, document, transform }` reshapes the hits of `POST /search`; `query.fixed`/`query.default` and `response` cannot combine with `modes.raw` or `routes.multiSearch` - see [Typesense search](/architecture/search-typesense.md) |
| `search/typesense` | `TypesenseConnector`, `TypesenseDataSource`, `TypesenseQueryDialect`, the collection compiler |
| `search/meilisearch` | `MeilisearchConnector`, `MeilisearchDataSource`, `MeilisearchQueryDialect`, the collection compiler |

The relational tier is genuinely engine-neutral. Its bound is `TTableSchemaWithId`, built on drizzle's
root `Table` rather than `PgTable`, so `pgTable` and `sqliteTable` both satisfy it. The tier imports
`drizzle-orm/pg-core` and `drizzle-orm/sqlite-core` in one place only - `RecursiveTreeSql`, which reads
the dialect off the table it is handed. For the depth, read
[relational connector](/architecture/relational-connector.md),
[SQLite connector](/architecture/sqlite-connector.md), and
[Typesense search connector](/architecture/search-typesense.md).

`PostgresPrincipalEnricher` and `SqlitePrincipalEnricher` (`generateColumnDefs` and `enrich`) add a `{discriminator}Id` and a
`{discriminator}Type` column. `isNullableId` (default `false`) controls the id column only.
`isNullableDiscriminator` (default `true`) leaves the type column nullable with a `''` default; `false`
makes it `NOT NULL` with no default, so an insert without the type is rejected and `$inferInsert`
requires it. An explicit `defaultPolymorphic` keeps its default alongside `NOT NULL` (the insert type
still requires the value). Only `false` makes the column required: `null` or `undefined` from an untyped
caller means nullable. A widened `boolean` flag takes the `NOT NULL` type branch.

## Recursive tree SQL

`relational/core/query/recursive-tree.ts` exports `RecursiveTreeSql.walk(opts)`, which
builds a `WITH RECURSIVE` fragment (a Drizzle `SQL` value) walking an adjacency-list table up
(ancestors) or down (descendants) from `rootId` (one id, a list of ids, or none: a DOWN walk then starts from every row without a parent; an UP walk needs a root, and an empty list is refused; `start: 'all'` instead makes every row a root, it cannot be combined with `rootId`, and a row then shows up once per root that reaches it), for Postgres or SQLite. The CTE named by `name` is the fragment's only output: the caller writes the `SELECT` around it and can join `name` to other tables. `anchorFilter` and `recursiveFilter` add a condition to one term each, and `filter` to both at once (the anchor then names the table by the alias `t`, as the recursive term always does, so `t.deleted_at IS NULL` is valid in both). It value-imports
`drizzle-orm` (`is`, `sql`, `Table`, `PgTable`, `SQLiteTable`), so it lives here - not in `kernel`,
which reaches `drizzle-orm` through `import type` only, and not in `helpers`, which carries no
`drizzle-orm` at all. It is the one place in the relational tier that imports `drizzle-orm/pg-core`
and `drizzle-orm/sqlite-core`. Exported by the root, `./relational`, `./postgres` and `./sqlite`;
`@venizia/ignis` still exports it from its root through the postgres alias.
Ported from 14 hand-written consumer queries that each had to remember their own depth guard; one of
the 14 forgot and hung a production process walking an unbounded parent chain.

- **`maxDepth` is mandatory, no default, and validated at runtime (`<= 0` throws via `getError`).**
  `0` type-checks but produces a recursive term that never runs and a result set that is silently
  empty - the exact "zero looks plausible" failure this parameter exists to prevent. **It counts
  EDGES, not rows**: the root sits at `depth 0`, so `maxDepth: N` returns up to `N+1` rows (measured
  against a real Postgres - `1` gives 2 rows, `4` gives 5). "Depth" and "how many levels I want back"
  are the same word to most callers and differ by one.
- **`table` stays `unknown`**, checked at runtime with `is(table, Table)` from `drizzle-orm` rather
  than tightened to a Drizzle generic - this package cannot see an application's schema, and a type
  that pretends to know is worse than `unknown` because it looks safe. A non-table throws `getError`
  naming what actually arrived.
- **`table` also selects the SQL dialect.** `walk` checks `is(table, PgTable)` (from
  `drizzle-orm/pg-core`) and `is(table, SQLiteTable)` (from `drizzle-orm/sqlite-core`) and compiles
  the matching form internally, tagged with a private `RecursiveTreeEngines` const-class - there is
  no `engine` option in `IRecursiveTreeOptions`, so the public API gained no new parameter and there
  is no seam where an option could disagree with the schema it was called with. A table belonging to
  neither (for example `drizzle-orm/mysql-core`'s `MySqlTable`) throws the same `getError` naming what
  arrived, rather than silently compiling with the wrong dialect's syntax.
- **SQL injection is the primary risk, not the usual value-parameterization one.** `name`,
  `idColumn`, `parentColumn`, and every entry of `columns` become identifiers, and identifiers
  cannot be parameterized the way values can. Each is checked against a strict allowlist
  (`^[A-Za-z_][A-Za-z0-9_]*$`) before it reaches a template, on top of `sql.identifier`'s own
  quoting. `rootId`, `maxDepth`, and `startDepth` are ordinary bound parameters.
- **`trackPath: true`** emits a `path` value and an `is_cycle` flag, and adds `AND NOT r.is_cycle` to
  the recursive term so a row already flagged cyclic is never expanded again. Without `trackPath`,
  `maxDepth` alone still guarantees termination - it is the unconditional bound, `trackPath` only
  adds early detection and a visible flag. **Both emitted columns reach the caller in a different
  shape per engine, and nothing in the signature shows it** - `walk()` returns a `SQL`, so the row
  shape is whatever the driver hands back. Postgres gives `path: string[]` and `is_cycle: boolean`;
  SQLite gives `path: string` (ids wrapped in `char(31)`) and `is_cycle: 1 | 0`, because SQLite has
  no boolean literal. `row.path.length` therefore throws on SQLite, and `row.is_cycle === true` is
  quietly always false there - read it truthily and split `path` on `String.fromCharCode(31)`. The
  cycle guard's shape differs by engine because SQLite has no array type:
  - **Postgres**: `path` is a native array (`ARRAY[...]`), membership is `= ANY(path)` - unchanged
    from the original Postgres-only version, verified byte-identical by a dedicated test.
  - **SQLite**: `path` is text, with every id wrapped on both sides by `char(31)` (the ASCII Unit
    Separator, via a `sql.raw('char(31)')` constant) so a delimiter-bounded `instr(path, char(31) ||
    id || char(31)) > 0` cannot partial-match (an id of `1` inside a path containing `12`). This is
    exact as long as no id value itself contains a `char(31)` byte - a control character that does
    not occur in ordinary UUIDs, serials, slugs, or emails, but `RecursiveTreeSql` does not validate
    or escape id values against it. An id that did contain that byte could produce a false-negative
    cycle match. `depth`'s cast also differs (`::int` for Postgres, `CAST(... AS INTEGER)` for
    SQLite) since SQLite has no `::` cast operator.
- `RecursiveTreeDirections` (`UP`/`DOWN`) follows the repo's const-class + `TConstValue` idiom, not
  a bare `as const` object - see `RepositoryOperationScopes` for the same shape.
- The counterpart in-memory tree utilities (`ITreeNode<T>`, `TreeWalker`, `TreeBuilder`) live in
  `@venizia/ignis-helpers`' `modules/tree` - see [helpers](/packages/helpers.md). They are pure and
  carry no Drizzle dependency, which is why they are not here too.

## `access` - a row scope, relational only

`@model` settings.access (kernel) ANDs a per-call `where` into every relational read, plus
`update` and `delete`, including `restore()` - see `RelationalBaseRepository.applyScopeFilter` in
`relational/core/repositories/base.ts`. It is a second, separate filter from `query.filter`:
`shouldSkipDefaultFilter` never removes it, because that flag is what soft-delete's `restore()` uses
to reach past `deletedAt: null`, and reusing one filter for both would hand `restore()` the same
reach into another caller's row scope. `resolve()` returning null/undefined denies by default
unless the model declares `onMissing: 'allow'`: a read matches zero rows, and `applyScopeFilter` throws the
write guard's 403 when a mutation (update, delete, soft delete, restore) has no scope (a row outside a RESOLVED
scope still counts zero).

The scope is asked in one place, `ScopeResolution.resolve({ settings, operation })`: a system execution frame
answers `UNRESTRICTED` without calling `resolve`; otherwise `resolve({ operation, scope })` gets the frame.

`resolve()` has three states, checked in this order: a `TWhere` ANDs in as always; the exact symbol
`ScopeFilters.UNRESTRICTED` (`base/repositories/common/constants.ts`, kernel) applies no scope for
THIS call; null/undefined falls through to `onMissing` (deny by default). The order is the safety
property - `UNRESTRICTED` is checked by strict identity before the null/undefined branch, so a
resolver that forgets a `return` on some branch produces `undefined`, not the symbol, and still
denies. `onMissing: 'allow'` cannot substitute for `UNRESTRICTED`: `onMissing` is declared once per
MODEL in static `settings`, so using it to bypass scoping for one caller (an internal operator) would
also unscope every ordinary user whose `resolve()` happens to return nothing. `UNRESTRICTED` is a
`Symbol.for('@venizia/ignis-kernel:scope-filter-unrestricted')` rather than a string or sentinel
object, so no request body, query string, or header can ever produce it - the bypass can only come
from code the application wrote and reviewed.

**`resolve({ operation })` receives ONE concrete operation, never a group.** `ScopeOperations`
(`base/repositories/common/constants.ts`, kernel) holds the concrete `READ`/`CREATE`/`UPDATE`/`DELETE`
and the groups `WRITE` (the three writes) and `ALL`; `TScopeOperation` is the four concrete values and
`TScopeOperationGroup` all six. `includes({ group, operation })` is the only membership check (no
`isWrite`). `applyScopeFilter` passes `mutation ?? READ`; `persistable.ts` passes `CREATE`, `UPDATE`
(payload check and row selection; `restore` too) and `DELETE` (a hard delete AND a soft delete: `SoftDeletableRepository`
calls `_update({ operation: DELETE })`, so the stored update is a delete to the resolver); a `findOne` with a row `lock` passes `READ`;
`applyRelationScopeFilter` (`query/filter.ts`) passes `READ`. One resolver can return a wide `or`
for `READ` and a narrow scope for a write; an `or` over two columns on a write is still refused.
`ScopeWriteGuard.apply` and `mutationWhere` throw a plain error when handed a `READ` (caller bug). Any operation but `CREATE` is a partial payload to `apply`. `mutationWhere` refuses a scope shape the guard cannot read even with `write.sharedRows` (which only keeps the null branch).
No string literal of the six values may appear in the row-scope files - `scope-operation-literals.test.ts`
greps for them. `AuthorizationActions` is a different domain and is deliberately not reused.

**`deletedAt` changes only through the delete and restore calls.** `PersistableRelationalRepository.validateUpdateData({ data })` is a no-op hook called at the top of `updateById`, `updateBy` (so `updateBy`), `updateEach` and `upsert`; `SoftDeletableRelationalRepository` overrides it to refuse, with a 400, a `data` that carries `deletedAt`, with any value (a column-name key is not refused by the hook: an update answers 400 from the transform, an upsert ignores it). Soft delete and restore call `_update` directly, so the hook never sees them. `deleteById`, `deleteBy` take an optional `data`, merged with `deletedAt` into the one `_update({ operation: DELETE })`: the row scope checks the extra values as a `DELETE`. `data` that carries `deletedAt` or `id`, or comes with `shouldHardDelete`, is a 400. Restore takes no `data`.

**`access.through`.** `settings.access` is `TModelAccessSettings`: `IModelAccessSettings` (a `resolve`) or `IModelAccessThroughSettings` (`through` is a kernel `ScopeThrough`: a class with a private constructor and a `protected` member no plain object has, so only `ScopeThrough.of` makes one; its name type `TOneRelationNameOf` is derived from the entity's `relationDefinitions`; there is no `onMissing`, because `'allow'` on a through model shows every tenant's rows when the parent resolves null). `FilterBuilder.resolveAccessScope` (`query/filter.ts`) is the one resolver both `applyScopeFilter` and `applyRelationScopeFilter` (includes) call: for a through model it reads the parent's own scope with the SAME operation (recursively, `ScopeThroughLink.MAX_DEPTH` = 5), and returns `{ [fkProperty]: { inSql: <select pk from parent where <scope>> } }`. The subquery is wrapped in an opaque `{ getSQL }` object ON PURPOSE: it stays one SQL node whose columns keep their own table qualification inside the include statement. `ScopeThroughLink.of` finds the FK through `OneRelations.configFor`, so a key written out or read off the table resolves as the relation does, and returns the parent's registry entry from `ScopeThroughLink.entryOf` (by schema, then by table name: the one lookup the dialect and the boot check both use); it also holds `relationsOf` (a type guard over the registry's `unknown[]`, no cast) and `isIndexed`. A null FK is invisible under a restricting scope and visible under `UNRESTRICTED`. Writes: `guardScopedWrite` is async and, for a through model, calls `assertParentsInScope` (`core/repositories/base.ts`): the parent keys the rows name (a create's rows, or an update payload that names the FK) go through ONE `select` on the parent in the write's transaction, `WHERE pk IN (...) AND <parent scope for this operation>`, with `lock: share` when `queryExecutor.supportsRowLock` (Postgres true, SQLite false: its executor throws on a lock, and its transactions begin IMMEDIATE). A null/absent key, a missing parent and an out-of-scope parent are one `ScopeWriteGuard.parentDenied`. `UNRESTRICTED` checks existence only; `null` refuses. `_create` and `_update` re-enter themselves inside `runInTransaction` when the model is a through model and no transaction was passed. Selection for update/delete is the through scope (`FilterBuilder.resolveThrough` is shared by reads and the write check). For a write operation `resolveThrough` narrows the parent's scope with `ScopeWriteGuard.mutationWhere` and the parent's settings, once per hop, so the parent's `write.sharedRows` (and its refusal of a scope shape it cannot verify) holds for the row selection and for `assertParentsInScope`; a parent that is itself `through` is not narrowed again, its own hop did it. `applyScopeFilter` skips `mutationWhere` for a through model because the hop already did it. Reads are not narrowed. `assertParentsInScope` compares DISTINCT keys found with distinct keys named (not row counts): a non-unique parent column returning two rows for one key must not hide a key that matches none; the boot check does not require the parent column to be unique, the guide says it should be. Boot (`ScopeFilterUtility.assertScopeFilterSupported`, with `throughProblem` for the chain): resolve XOR through, no `onMissing`/`columns`/`write`, a `one` relation with one key, a parent with an access, no cycle, at most 5 hops, and an unindexed FK is a warning through the logger `core-server` passes in.

**`upsert` is guarded on both branches.** `_upsert` (`core/repositories/persistable.ts`) checks the key and `update` first (`UpsertPlan`, `core/repositories/upsert-plan.ts`, internal: a handle of another table, a key column, `createdAt`/`createdBy`, a column `data` does not set, nothing to update), runs `guardScopedWrite` as CREATE on the row (so `assign` stamps), refuses a null or absent key column with a 400 unless the key is `nullsNotDistinct` (an explicit null before the guard, an absent one after it), runs `guardScopedWrite` as UPDATE on the SET columns, and sends `applyDefaultFilter({ mutation: UPDATE })` as `setWhere`, never reading `shouldSkipDefaultFilter`. Zero rows back means `setWhere` kept an existing row: `ScopeWriteGuard.conflictDenied` throws the same 403 `scope_write_denied`. A `through` model re-enters inside `runInTransaction` like `_create`. The key handle comes from `UniqueKeys.of` (`core/models/unique-keys.ts`, reading through the internal `core/models/unique-key-reader.ts`); the primary key from `UniqueKeyReader.primaryOf` when `on` is omitted.

**The write guard covers `create` and an update payload that names a scope column.** Scope is a
`where` AND-ed into the query and an `INSERT` has no `where`, so the guard is a separate check
(`relational/core/scope/write-guard.ts`, called from `_create` and `_update`
through `guardScopedWrite`). It reads the columns and allowed values from the resolved `where`
(equality, `eq`, `inq`/`in`, arrays, `and`, and an `or` whose branches all constrain one column - the shared-rows scope - read as the union of its values) and holds every written row to them; a row
that disagrees, or lacks the column on create, throws a 403 `core.repository.scope_write_denied`
naming the entity and the column, never a value, and writes nothing (all of `createAll`). Settings
on `access`: `access.write.mode` `reject` (default) or `assign` (fills an ABSENT column from an
equality scope; a present, disagreeing value is still refused), `access.write.sharedRows` (the only way a restricted caller may write `null`, omit the scope column, or update or delete a shared row; a null branch in an `or` scope grants READING shared rows, never writing them: `ScopeWriteGuard.mutationWhere` removes the null branch from the scope that `_update` and `_delete` merge in, and refuses a scope shape it cannot read),
`access.columns` (validated at boot against the model, and a resolved scope that constrains any other
column is refused). A scope shape it cannot check (an `or` over several columns, ranges, `like`, a path deeper than one member) is refused
with its own "cannot be verified" message, never skipped. One member of a JSON column (`{ 'meta.merchantId': 'm-1' }`, either spelling) is held on the write
path by `ScopeJsonKey` (`core/scope/write-json.ts`): a create reads the column object, an update judges every payload key that
reaches the column (whole column and a path of it in one payload, or a path under the member, is denied), assign stamps a copy.
`ScopeFilters.UNRESTRICTED` bypasses the
guard too - the deliberate hatch for system scope and admin roles; an unresolved scope refuses a
create under `deny` and leaves an update to the scoped `where`. NOT covered: an update that does not
name the scope column (already confined by the scoped `where`), raw drizzle statements, and
per-row or polymorphic ownership below.

**The mirror trap, on the side that IS scoped:** an administrative method that legitimately targets
another principal's rows (`deleteAllForUser({ userId })`) silently narrows to the CALLER's rows,
deletes nothing, and reports success. When adding `access` to a model, audit every
`updateById`/`updateBy`/`deleteBy` taking another principal's id as an argument; the fix is a
method on the repository passing `dangerouslySkipScopeFilter`, never a flag in the request context.

**Declaring `access` where it cannot take effect now REFUSES TO BOOT** -
`ScopeFilterUtility.assertScopeFilterSupported({ logger })` in `src/common/scope-filter.ts`, called from
core-server's `BaseApplication` as its last boot step (`validateScopeFilterSupport`, after `verifyBindings`) so component-contributed models are covered, and by `ApplicationBootAssertion.assert`. It
refuses four groups of configuration: a search-backed model, a host with no execution runner (`Execution.isInstalled()`), an invalid `through` (neither or both of `resolve` and `through`, `onMissing`/`columns`/`write` beside `through`, a bad relation, a cycle, more than 5 hops, a parent without `access`) and an invalid write guard (`write.mode`, `columns`). The first two are silent at run time and fail in OPPOSITE directions: a search-backed model
(`BaseSearchEntity` in the prototype chain) never reads the setting and returns MORE rows, while
without a runner `resolve()` has no request to read so `onMissing` denies EVERY
query - and nothing would name the cause. Search is reported first: it needs a code change,
the other may be one line. Lives in connectors because this package both applies the setting
(relational) and ignores it (search).
**Adopting it next to an existing ownership guard: REPLACE, never run both.** AND-ing the same
predicate twice is idempotent, so results stay correct and nothing looks wrong - which is exactly
why it is a trap. The redundancy adds no safety and HIDES divergence; a subclass overriding one hook
but not the other drifts with no compile error. There is no honest "migrate one family while the
guards stay" path.

**`access` narrows, a guard throws, and the profiles are OPPOSITE.** Injecting a `where` means a
handler that forgets is still scoped (the win) but a legitimate cross-principal write silently does
nothing (the cost), and `create` is out of reach. A guard that loads the row and throws is the mirror:
it covers `create` and cannot silently succeed, but it is a hole wherever somebody forgot to call it,
and it costs a read per write. Neither dominates - pick per model, and keep guards on `create` either way.
**Beyond that, `access` covers an update or delete whose scope is expressible as a filter
clause - not per-row or polymorphic ownership.** A `where` comparing a column against values the resolver already knows
(`merchantId`, `tenantId`) is exactly that shape. A row identified only by a `principalType` +
`principalId` pair, where the owner lives in a different table chosen by `principalType` at runtime,
is not: that check is per-row, asynchronous, and reads the payload, none of which `resolve(): TWhere`
can express. An application with that shape still must run its own ownership check before the write -
`access` neither performs it nor detects that it is missing. This is a deliberate gap, tracked
the same way the search-repository gap below is: no hook exists for the per-row case yet, because its
shape varies enough between applications that building one before seeing more of them would guess
wrong.

**Search repositories (`search/core`, `typesense`, `meilisearch`) do not read this setting at all.**
They compile filters through a different pipeline - `SearchBaseRepository.buildQuery` and
`compileEffectiveWhere`, string `filterBy` expressions - and `access` was deliberately left
uncovered there rather than half-implemented. A model mirrored from a scoped relational entity into
a search index carries no row scope in its search queries; the application must add its own.

**`include` reaches `access` too, at every relation and every nesting depth.**
`FilterBuilder.toInclude` in `relational/core/query/filter.ts` resolves each relation's
`access` from that relation's OWN `@model` settings - not the parent's - the same
`resolveModelEntry` lookup `resolveDefaultFilter`/`resolveHiddenProperties` already use, keyed by the
relation's schema object first and its SQL table name second. A parent's scope never cascades to a child, and a child with no
`access` compiles to exactly the same query it always did. The same three-state order applies
per relation: an `UNRESTRICTED` parent never widens a still-scoped child, and a scoped parent never
narrows an `UNRESTRICTED` child, because each relation's `applyRelationScopeFilter` reads only that
relation's own `resolve()`. `toInclude` calls itself through
`build()` for a relation's own `include`, so a relation of a relation is scoped by the same code path,
not a special case. The relation-level `shouldSkipDefaultFilter` (on an `include` entry) still gates
only that relation's `query.filter`; it is deliberately excluded from the wire filter schema (see
`packages/filter/src/schemas/builder.ts`) precisely so it cannot double as a scope bypass. The deny
predicate (`{ id: { inq: [] } }`) is a static method on `ScopeFilterDenial` in
`relational/core/scope/resolution.ts`, shared by `applyScopeFilter` and `toInclude` so
the two tiers can never drift onto two different definitions of "deny".

**`toOrderBy` appends `id ASC` unless the order names `id`.** The cost is an index one: `ORDER BY
created_at DESC, id ASC` is no longer satisfied by a single-column `created_at` index alone -
Postgres 13+ finishes it with an incremental sort, and a composite `(created_at, id)` index removes
even that.
 Postgres breaks ties per page, so paging
over a non-unique column repeated and skipped rows (PGlite: 60 read, 50 distinct). Each column's or
expression's `asc`/`desc` SQL node is built once and reused in a `WeakMap` keyed by the column/`SQL`
object (`_orderNodeCache`) - drizzle 0.45 wraps order nodes, never mutates them - which took `build()`
with one include from 870 to 446 ns.

**Each entry is read through `Sorts.parseEntry` (`@venizia/ignis-filter`), not a private parser.**
`FilterBuilder`, `TypesenseQueryDialect` and `MeilisearchQueryDialect` used to each carry their own
copy of the same `entry.trim().split(/\s+/)` logic; all three now call the one shared function (V-P-08,
in the VULCAN base rules). It throws a `400` naming the whole entry for an empty field, an invalid
direction, or more than two tokens - the last one is a genuine behavior change: an entry like
`'createdAt DESC NULLS LAST'` used to silently sort on `createdAt DESC` and drop the tail, since
`NULLS LAST`/`FIRST` was never wired to any clause. Only ASCII whitespace separates tokens; the old
`split(/\s+/)` also split on a non-breaking space, so `'name<NBSP>DESC'` now reads as one field name
instead of two tokens.

**`toOrderBy`'s `expressions` option resolves a key that a schema column cannot: a column on a joined
table, or a computed `SQL` (a `COALESCE`, for instance).** It is `Readonly<Record<string, AnyColumn |
SQLWrapper>>`; a key is checked with `Object.hasOwn` before the JSON-path and schema-column checks, so
an inherited name like `constructor` never resolves through the prototype chain. An expression keyed
`id` never counts toward suppressing the `id ASC` tie-breaker - the tie-breaker question is "does an
entry sort by the real `id` column", not "does an entry's key spell `id`".

**`FilterBuilder` also caches the *parsed* entry, not only the order node** - a constraint the code
does not show anywhere in one place: `_orderEntryCache` is a plain `Map<string, TParsedOrderEntry>`,
one per engine class, not per instance - `AbstractPostgresDataSource.queryDialect ??= new
PostgresQueryDialect()` (and the same shape for SQLite) makes the dialect a process-wide static
singleton, so the cache is shared by every datasource, tenant, and request in the process. It is
capped at `ORDER_ENTRY_CACHE_CAP = 1024` entries and, since fix round 1, at
`ORDER_ENTRY_CACHE_MAX_LENGTH = 256` characters per entry - memory is bounded by count *and* by
length together (roughly 1024 x 256 characters, about 0.25-0.5 MB per engine class), not by count
alone. The map is cleared (not LRU-evicted) once it reaches the cap: deleting from the front of a
JSC `Map` measured slower than accepting one extra parse on the next miss. An entry is cached as soon
as it parses and fits the length bound - before the column or expression it names is looked up - so
an entry naming an unknown column is cached too, as long as it is 256 characters or fewer. Only a
value `Sorts.parseEntry` itself rejects (empty field, invalid direction, more than two tokens) is
never cached. Measured on the built dist (`score DESC`, request-shaped): about 53 ns/call before
this change, about 250 ns/call for the parser running uncached on every call, about 37 ns/call with
the cache.

## Every published sub-path is probed, and eight rows are waived

`scripts/checks/purity/manifest.ts` derives its rows from this package's `exports` map, so all 16 entries
(the root and the 15 sub-paths) are measured. It used to carry three hand-written rows - the root, `relational/core` and the PGlite
driver - and reported `11/11` green while saying nothing about the other eleven. No ESLint rule
guards this package either: `.configs/lints/eslint.config.mjs` is `namingConventionConfigs` alone, unlike `core-worker`,
which adds a `no-restricted-globals` and `no-restricted-imports` layer.

Seven rows cannot pass, so the claim names them in `impure` and `make purity-connectors` exits 0.
The waiver is exact in both directions: a listed row that turns out to be pure fails as loudly as an
unlisted one that is not, and deriving still owns the row set, so a sub-path added later is claimed
pure by default. The list lived in `.github/workflows/ci.yml` before, which meant `make
purity-connectors` could never pass on its own - and that failed a connectors release outright,
because the release workflow calls that target directly.

| Row | Why |
|---|---|
| `postgres/node-postgres` (import, require) | `pg` - node builtins, never browser-capable |
| `postgres/postgres-js` (import, require) | `postgres` - reaches for `tls` |
| `sqlite/libsql` (require) | `@libsql/client` - `child_process`; the `import` twin is pure |
| `typesense` (import, require) | 17 node builtins from the client |

`postgres/supabase [import]` is measured, and the verdict depends on the Bun version. Bun 1.4.0
dropped the `export { anonRole, ... } from 'drizzle-orm/supabase'` re-export under
`--target=browser` while still listing the names in the bundle's export block, and the row failed
with `drizzle-orm/supabase` as an unresolved external import. Bun 1.4.1 binds them and the row is
pure. The row carried a waiver for the 1.4.0 defect until a connectors release on 1.4.1 failed the
gate with "STALE WAIVER"; the gate needs Bun >= 1.4.1 for that row. Every workflow pins
`bun-version: '1.4.5'`.

`/postgres` and `/sqlite` were red too, on `node:async_hooks`. Both user-audit enrichers imported
`tryGetContext` from `hono/context-storage`, whose module body runs `var asyncLocalStorage = new
AsyncLocalStorage();` - a `TypeError` at import in a browser, not a lazy failure at first use, and
the Postgres model barrel re-exports the enricher, so merely importing the model tier killed a Worker
before any route was registered.

They now read the request context through `RequestContextRegistry` in the kernel. The enricher still
distinguishes the same three states, and each still carries its own message and its own
`allowAnonymous` behaviour:

The user is the frame's `userId`, else the request's `AUDIT_USER_ID`; a frame user stamps even with no request.
Without a frame user:

| `resolve()` | Means | `allowAnonymous: true` | `allowAnonymous: false` |
|---|---|---|---|
| `undefined` | no request context - a Worker, a migration, a background job | stamps `null` | throws `Invalid request context to identify user` |
| a context, no `AUDIT_USER_ID` | a request with no authenticated user | stamps `null` | throws `No AUDIT_USER_ID found in request context` |
| a context with one | a request with an authenticated user | stamps the id | stamps the id |

core-server opens a frame for every request (`RequestFrameMiddleware`, in `registerDefaultMiddlewares()`, on the server
and on the root router; a request already in its own frame keeps it) and installs
`ExecutionRunner` when an application is constructed; the registry reads the frame. A test that boots none uses
`ExecutionTestHarness` from `@venizia/ignis/testing`.
Both tiers reach `LoggerFactory` nowhere either: `drivers/libsql.ts`, `query/executor.ts` and
`query/operators.ts` all resolve their logger through `BaseHelper` from
`@venizia/ignis-helpers/core`, so the ioredis edge that once failed `/sqlite` on `require('tls')` is
gone. What that costs is in [logging](#a-connectors-only-process-logs-to-the-console) below.

## Why the PGlite row uses `external`

`connectors/postgres/pglite` is the only entry with an `external` list, and it names one specifier:
`@electric-sql/pglite`. PGlite ships ONE universal Emscripten build and relies on its own
`package.json` `browser` field to remap `fs`, `path`, `util` and the rest to `false`. Vite honours
that remap; `bun build` does not. Probed without it, the driver entry drags in 18 node builtins and
three fatal global reads. That measures PGlite's packaging, not IGNIS's code. `drizzle-orm` is a
peer the sub-path imports and stays in the graph - measured, the entry is pure with it bundled.

## A connectors-only process logs to the console

Every driver reaches its logger through `BaseHelper` from `@venizia/ignis-helpers/core`, which is what
makes them browser-pure - and which means an import graph containing connectors but not
`@venizia/ignis` never selects Winston. `BaseHelper.logger` then writes to the console, the default
provider, with no warning. The script chooses another with `LoggerFactory.use({ provider })`
(`LoggerFactory` is exported from `/core`) - see [helpers](/packages/helpers.md).

Measured: a script importing `@venizia/ignis-connectors/postgres` plus a driver logs
`[SeamProbe] hello` to stdout and writes **zero** files, with `APP_ENV_LOGGER_FOLDER_PATH` set. The
same script importing `@venizia/ignis` writes two. A migration or seed script that never constructs
an application is the case this hits.

`PurityManifest.assertNoWorkspaceExternal` runs at manifest module-evaluation time and refuses any `external` under
the `@venizia/` scope. An `external` on our own source would hide the exact leak the gate exists to
catch rather than prove it absent.

## Gotchas

- The neutral relational tier gained a `core` segment during the connectors lift: `relational/repositories` is now `relational/core/repositories`.
- `@venizia/ignis-connectors/postgres` and `@venizia/ignis-connectors/postgres` resolve to the same module.
  Application code should keep importing from `@venizia/ignis`; install this package directly only
  for the browser case.
- `drizzle-orm` and `drizzle-zod` are optional peers, yet the relational tier value-imports
  `getTableColumns`, `sql`, `relations` and `createSchemaFactory` - a relational sub-path needs them
  installed. Optional spares `./http` and the three search entries, which import neither. `@venizia/ignis` still requires them.
- `make build` type-checks `src` and `src/__tests__` before emitting, so a type error in a test blocks
  the production build. See [build system](/process/build-system.md).
- `isoTimestamp` (`relational/{postgres,sqlite}/models/columns.ts`) declares its column's
  `data` as `string | TIsoTimestamp`, not bare `string`. `TIsoTimestamp` is a branded type owned by
  `filter` (`connectors` depends on `filter`, never the other way), and it is what lets
  `TWhereValue<V>` admit a `Date` for this column only - its own `toDriver` already converts one. The
  union, not a bare brand, is deliberate: `$inferSelect` and `$inferInsert` read the same `data`
  field, so a bare-brand `data` would have also blocked inserting a plain string literal. See
  [filter](/packages/filter.md).
- A request filter value on a Drizzle `Date` column (pg `timestamp`/`date`, SQLite
  `integer({ mode: 'timestamp' | 'timestamp_ms' })`) is parsed by `FilterBuilder` through
  `DateOperandUtility` (`query/date-operand.ts`): an ISO 8601 string or epoch
  milliseconds becomes a `Date`, anything else is a 400. `isoTimestamp` is a custom type
  (`dataType: 'custom'`) and keeps taking its string as written. Details in
  [filter system](/architecture/filter-system.md).

## Related

- [core](/packages/core-server.md)
- [kernel](/packages/kernel.md)
- [core-worker](/packages/core-worker.md)
- [Filter system](/architecture/filter-system.md)
- [Relational connector](/architecture/relational-connector.md)
- [SQLite connector](/architecture/sqlite-connector.md)
- [Typesense search connector](/architecture/search-typesense.md)
- [Repository hierarchy](/architecture/repository-hierarchy.md)
- [DataSource hierarchy](/architecture/datasource-hierarchy.md)
- [Transactions](/architecture/transactions.md)
- [browser-bff](/examples/browser-bff.md)


## Include statement and virtual columns

In `include`, one Core select drives both executors: each related level is a correlated subquery that returns JSON, cast to text so no application JSON parser reads it.

| Item | Rule or fact |
|---|---|
| Core select | `include` is one Core select (`relational/core/query/include-statement.ts`, `IncludeStatement.build` then `toSelection`); both executors' `findMany` and `findFirst` call it |
| Drizzle API | Drizzle's relational query API is not used |
| PostgreSQL JSON build | `json_build_array` and `array_to_json(array(select ...))` |
| SQLite JSON build | `json_array` and `json_group_array` |
| Root columns | The root's columns are read as in a plain read |
| PostgreSQL codec | A column is written into the JSON by a codec keyed by SQL type name (`POSTGRES` map, `TEXT_COLUMNS`, `ARRAY_ELEMENTS`); an unlisted type is refused with `cannot be included exactly` |
| SQLite codec | Keyed by the stored type (`sqliteValue`: a one-letter tag for text, real and blob) |
| SQLite ordered aggregate | The sort of a many level stays inside `json_group_array(... order by ...)` when `SqliteQueryExecutor.hasOrderedAggregate` says the connector accepts it - one probe `select json_group_array(x order by x) ... from (select 1 as x)` per connector, cached in a WeakMap; only a syntax error means no, any other error reaches the caller; the version number is not used, the remote libSQL server proves it unreliable |
| SQLite fallback ordering | Otherwise (`IBuildIncludeOptions.isOrderInAggregate` false) rows are numbered with `row_number() over (order by ...)` after the level's own limit (window functions: SQLite 3.25.0, sqlite.org; JSON functions built in: 3.38.0) and the reader sorts by that number (`RelationRows.byRank`) |
| `MAX_ITEMS` | 100 columns and relations per level below the root (`json_array` takes 127 arguments) |
| Refusals | All a 500 `[IncludeStatement] ...` before SQL runs: the reserved prefix `__ignis_`, empty or unequal key lists, keys of another table object, an unregistered or twice-declared table, `extras` that IGNIS did not build |
| UTF-8 check | `SqliteQueryExecutor.assertUtf8` refuses a UTF-16 database once per connector |
| `IncludeQuery.prepare` | `IncludeQuery.prepare` (`include-query.ts`) checks the tree and leaves hidden columns out at every level |
| Declared object | Any level of an include whose table is not the registered object of its name, a leaf too, is refused (`declared more than once`) |
| Shared source | `query/refusal.ts` holds the one `refuse`, `RESERVED_PREFIX` and engine type of `include-statement.ts` and `virtual-columns.ts` |
| Table name reading | `TableConfig.tableOf` reads the table's name and schema without running Drizzle's extra-config callback |
| Shared-model include | `ScopeThroughLink.entryOf` refuses an include through a table that several models share (no name fallback), also for a schema written by hand |
| Virtual columns check | `VirtualColumns.assertEntry` runs once per declaration at datasource discovery and again when a read meets a hand-given schema |
| PostgreSQL virtual columns | PostgreSQL reads `integer`, `real` and `json` virtual columns as text (`sendsAsText`) and decodes them strictly |
| Model names | A key held by another class is refused; a subclass with the same Drizzle schema takes it over (`registerModel`) |

**Virtual columns** (`core/query/virtual-columns.ts`, `VirtualColumns`) are declared in `settings.properties.virtual` as `{ sql: ({ table }) => SQL, type }`.

| Item | Rule or fact |
| --- | --- |
| `IVirtualColumn` | The kernel type. |
| `VirtualColumnTypes` | text, integer, real, boolean, json. |
| `assertDeclared` | Runs when the repository is built. |
| `assertDeclared` | Refuses a name that is a column. |
| `assertDeclared` | Refuses a name that is a relation. |
| `assertDeclared` | Refuses a name that starts with `__ignis_`. |
| `assertDeclared` | Refuses an unknown type. |
| `assertDeclared` | Refuses an `sql` that does not return a Drizzle `SQL`. |
| Default read | Selects none. |
| `fields` | Names the virtual columns to select. |
| `buildQuery` | Moves each named virtual column from `columns` to `extras` as an expression marked in a WeakMap by object identity (`VirtualColumns.find`). |
| `planBuiltQuery` | Accepts marked entries only. |
| `planBuiltQuery` | An application's own `extras` stay refused. |
| `FilterBuilder.resolveVirtual` | Leaves hidden virtual columns out. |
| `where` or `order` on a hidden virtual column | Answers as an unknown name. |
| `where` or `order` on a visible virtual column | 400 "read-only". |
| A value that does not fit its type | 500. |
| `SearchRepository` | Refuses a model that declares `virtual`. |
| `VirtualSchema.extend` | A kernel controller factory. |
| `VirtualSchema.extend` | Adds each visible virtual column to the OpenAPI select schema as an optional, nullable, typed property. |

**Equality with an SQL operand** - an `eq` or `in` whose operand holds SQL is wrapped so it cannot alter grouping.

| Item | Rule or fact |
|---|---|
| Where | `FilterBuilder.toGroupedCondition` |
| Which operators | `eq` and `in` whose operand holds SQL |
| How the condition is written | `(<condition>\n)` - parenthesized with a trailing newline |
| Why the parentheses | The operand cannot change how the condition groups with its neighbours |
| Why the newline | It ends a trailing `--` comment |
