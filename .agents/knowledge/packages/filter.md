---
type: Package
title: filter
description: The engine-neutral query filter vocabulary - the TFilter shape, QueryOperators, Sorts - isomorphic by construction so a browser data layer speaks the same filter language as a server repository.
resource: packages/filter
tags: [packages, filter, query, isomorphic, browser]
---

<!-- okf:generated:contents start -->
**Contents**

- [`TWhere<T>` types the value, not only the column](#twheret-types-the-value-not-only-the-column)
- [`TOrderEntry<T>`, opt-in](#torderentryt-opt-in)
- [Isomorphic by construction, and it is enforced](#isomorphic-by-construction-and-it-is-enforced)
- [The `./schemas` sub-path](#the-schemas-sub-path)
- [What stays behind in core](#what-stays-behind-in-core)
- [Related](#related)
<!-- okf:generated:contents end -->

`@venizia/ignis-filter` carries the filter vocabulary every connector translates from: the
`{ where, order, limit, offset, skip, fields, include }` shape (`TFilter`, `TWhere`, `TFields`,
`TInclusion`, and the scalar members), the operator set (`QueryOperators`) and the
sort direction constants (`Sorts`). It was extracted from the repository base that now lives in
`kernel/src/base/repositories/` so the vocabulary can be shared with a browser data layer.

`TFilter<T, F extends TFields<T>>` types `fields`, and the row a read returns follows it
(`common/types.ts`): `TSelectedRow<T, F>` is `Pick<T, selected keys | the model's optional keys>`, the
whole row when the selection is empty, has no `true` entry or is not a literal (`any` for a model
with no keys). `TRow<T, R, F>` is `R` when the caller named it (`find<MyRow>`), else `TSelectedRow`;
`unknown` is the "not named" marker, which is why every read signature defaults `R = unknown`.
`TByIdFilter<T, F>` is the by-id filter (`where` omitted, `fields` typed). The kernel contract, the
abstract repository, the relational, soft-deletable and search repositories and `HttpRepository`
share the `find<R = unknown, const F extends TFields<T>>` shape, so an override with the old
`<R = E>` shape stops compiling and a generic caller (`findById<DataObject>`) needs a cast. A field
list kept in a constant needs `as const`. Pinned by `kernel/src/__tests__/repository-typed-fields.ts`.

`Sorts.parseEntry(opts: { entry: string }): TParsedOrderEntry` (`common/operators.ts`) - the one parser
every relational and search dialect now shares for a `'field'`/`'field ASC|DESC'` order entry, and the
`TSortDirection`/`TParsedOrderEntry` types it returns. See
[filter system - order entries share one parser](/architecture/filter-system.md#order-entries-share-one-parser)
for the 400 cases and the `toOrderBy` `expressions` option that consumes it.

## `TWhere<T>` types the value, not only the column

`TWhere<T> = { [key in keyof T]?: TWhereValue<T[key]> } & { and?; or? }`. A key not on `T` was always
rejected (excess-property checking on a mapped type is unrelated to this change); what was missing
was the value side - it used to be `[key in keyof T]?: any`, so `{ status: 123 }` against a `string`
column compiled clean. `TWhereValue<V> = V | null | TWhereOperators<V>` - a bare scalar (implicit
`eq`), a bare `null` (implicit `is`, the common way to write `IS NULL` - `| null` is mandatory, not
an oversight), or an operator object. `TWhereOperators<V>` mirrors `QueryOperators` in
`common/operators.ts` field-by-field - all 25 field operators plus `not` (`and`/`or` live on `TWhere`
itself). `between`/`notBetween` are typed `[V, V]`, so a wrong-arity array is now a compile error, not
only a runtime one - `core-server`'s `postgres-query-operators-between.test.ts` still needs `as any`
on its two deliberately-wrong-arity cases, to reach the runtime guard from a type the compiler would
otherwise reject.

**JSON-path keys are typed too, as of 2026-09-26.** `TJsonColumnKey<T>` picks the columns of `T`
whose value can hold JSON - `unknown`, `any`, or an object other than `Date` or `TIsoTimestamp`
(`TIsJsonValue<V>`). `TJsonPathKey<T>` is a dotted or bracketed key on one of those columns
(`` `${TJsonColumnKey<T>}.${string}` | `${TJsonColumnKey<T>}[${string}` ``), and `TWhere<T>` adds
`{ [key in TJsonPathKey<T>]?: unknown }` alongside its column keys - no cast, no `TWhere<any>`,
needed to write `{ 'metadata.a.b': value }` against a row that has a `metadata` column.

The value is typed `unknown` on purpose, not `TWhereValue<string | number | boolean>` as the design
first shipped: a typed value made `TWhere<T>` reject a `Record<string, unknown>` where clause for any
row with a JSON column - the pattern index signature `` `${string}.${string}` `` then checked the
loose object's `unknown` values against the narrower type, and that shape is common downstream
(a downstream row shape and `Record<string, unknown>[]` conjuncts). Typing the value `unknown`
keeps a loose where assignable while still checking the key - the two questions turned out to be
independent, and only the second one needed a stricter type. The `0 extends 1 & T` any-guard the
first design needed to keep `TWhere<any>` open is gone with it: an `unknown`-valued pattern index
signature already accepts everything, so the guard bought nothing once the value stopped narrowing.

Two things this key check cannot tell apart, both pinned by tests rather than fixed:

- **A relation-shaped object field type-checks as a JSON column.** A model type that carries a
  relation (`{ creator?: { id; name } }`) makes `'creator.name'` a valid `TJsonPathKey`, though
  `creator` is never a real column - `JsonPathUtility.validateJsonColumnType()` still throws
  `Column 'creator' is not a JSON column` at runtime. The type layer only sees shapes, not the schema
  registry.
- **A column typed purely `TIsoTimestamp` needs the explicit exclusion.** The brand
  (`string & { readonly isoTimestampBrand: unique symbol }`) is an object type, so without excluding
  it from `TIsJsonValue<V>` a hand-written or `$type<TIsoTimestamp>()` column would count as JSON. A
  column that reads `string | TIsoTimestamp` (drizzle's real `isoTimestamp` shape) was already
  excluded by accident - the plain `string` member alone made the distributive conditional land on
  "not JSON" - so this case is invisible until a column is typed with the bare brand.

See the [2026-09-26 changelog](https://ignis.venizia.ai/changelogs/2026-09-26-typed-json-path-keys-and-order-entries.html) and
[JSON/JSONB Filtering](https://ignis.venizia.ai/references/base/filter-system/json-filtering.html#typed-json-path-keys).

## `TOrderEntry<T>`, opt-in

`TOrderEntry<T> = TOrderKey<T> | `${TOrderKey<T>} ${TOrderDirection}`` where `TOrderKey<T>` is a
column of `T` or one of its `TJsonPathKey<T>` entries, and `TOrderDirection` is `asc | desc | ASC |
DESC`. It checks a list built with `satisfies TOrderEntry<T>[]`; `TFilter<T>.order` itself stays
`string[]` - typing it strictly would break every caller that builds an order entry from a plain
`string` at runtime (measured, an owner ruling). The direction after a JSON-path key is not
type-checked: `'metadata.rank sideways'` satisfies the type, and the runtime order parser is what
rejects it.

**One narrow, branded exception: `TIsoTimestamp`.** `connectors`' `isoTimestamp` column
(`relational/{postgres,sqlite}/models/common/columns.ts`) reads back as `string`, but its `toDriver`
already accepts a `Date` and converts it - refusing a `Date` in a filter for that column would be the
type contradicting a conversion the column itself performs. `TIsoTimestamp = string & { readonly
isoTimestampBrand: unique symbol }`, and `TWhereValue<V>` widens only a `V` that extends it: `V
extends TIsoTimestamp ? V | Date : V`, applied both to the bare-scalar position and inside
`TWhereOperators<V>` (so `{ gte: new Date() }` also compiles). A plain `text` column's `V` is bare
`string`, which does not extend the brand, so it stays untouched - `{ plainText: new Date() }` is
still a compile error. The brand lives here, not in `connectors`, because `filter` has no dependency
on `connectors` and the brand is a pure type; `connectors` sets its `isoTimestamp` column's `data` to
`string | TIsoTimestamp` (a union, not a bare brand) specifically so `$inferInsert` still accepts a
plain string literal - drizzle infers insert and select from the SAME `data` field, so a brand
required on every value there (no plain-string member) would have broken inserting a string literal.
See the [2026-08-30 changelog](https://ignis.venizia.ai/changelogs/2026-08-30-typed-where-clauses.html) for the reasoning in
full and `core-server/src/__tests__/filter-builder/iso-timestamp-where.test.ts` for the compile-time
and runtime proofs (a `Date` and its `.toISOString()` compile to identical SQL and params).

Fallout was concentrated in one pattern: `packages/connectors` builds `{ id: opts.id }` (`IdType`)
against `TWhere<DataObject>` in four call sites across `persistable.ts`, `readable.ts`,
`soft-deletable.ts`, where `DataObject` is a class-level generic bound through
`EntitySchema['$inferSelect']` - too deep for `tsc` to resolve `DataObject['id']` against the
constraint. Tightening the generic constraint (`DataObject extends TTableObject<EntitySchema> & { id:
IdType }`) was tried first and rejected: the DEFAULT type parameter value then fails to satisfy its
own tightened constraint, and the failure cascades into the postgres/sqlite subclasses too, without
even fixing the original sites. Each of the four sites instead carries a narrow
`as TWhere<DataObject>` cast with a one-line comment.

It sits **beside** helpers in the dependency chain, not after it:
`dev-configs -> inversion -> {filter, helpers} -> kernel -> core`. Its only dependency is
`@venizia/ignis-inversion`, which supplies both `getError` and `TConstValue` - helpers duplicates
`TConstValue`, so depending on helpers would have been a heavier edge for no gain.

## Isomorphic by construction, and it is enforced

The guard is **not** a per-package test - it is the centralized `devz check purity` tool (`@venizia/dev-configs/checks`) that covers
every entry point the monorepo claims is browser-pure (filter, inversion, helpers `/core` and
`/common`, kernel, core-worker, connectors). `scripts/checks/purity/manifest.ts` reads filter's own
`exports` map, so both sub-paths land in the gate - two rows, `.` and
`./schemas`. Run it with `make purity-filter`, or `make purity` for all of them. It
probes `dist/`, so build the package first.

`packages/dev-configs/src/checks/purity/probe.ts` shells out to the `bun build` CLI - not the in-process `Bun.build()`, which
resolves this workspace's symlinked dependencies to directories and dies - with
`--target=browser --format=esm --env=disable --metafile=...`, then fails on any node builtin import,
any unresolved external, or any Node global (`process.`, `__dirname`, `__filename`, `createRequire(`)
surviving in the bundled text.

Three ways the measurement lies if written carelessly, all of them hit while building it: a browser
target does NOT error on `node:fs` and exits 0, so build success is not a purity signal - the
`--metafile` module graph is the only place the specifier survives; `--env=disable` is mandatory
because Bun otherwise inlines `process.env.NODE_ENV` as a compile-time constant and erases the very
read the probe exists to catch; and a bare `import ... from 'fs'` bundles identically to `'node:fs'`,
so matching on the `node:` prefix alone misses it - the check uses `node:module`'s own
`builtinModules` list.

Purity is a property of the RESOLVED graph, not of a file's own source: before the extraction this
same code pulled 13 node builtins plus `@hono/zod-openapi` and `ioredis`, purely by reaching
`getError` through the `@venizia/ignis-helpers` root barrel.
See [filter system](/architecture/filter-system.md).

## The `./schemas` sub-path

The filter object, each `include` entry and the search tier's `SearchFilterSchema` are strict: an unknown
key is an `unrecognized_keys` issue (a `422` on a route), never dropped, since a dropped `where` answers an
unfiltered list. The route's own query object (`FilterQuerySchema`, `WhereQuerySchema`) is not strict: an app
decides that with `.strict()`.

The zod schemas (`FilterSchema`, `WhereSchema`, `InclusionSchema`, and the scalar members) live here
too, on a **separate entry point**: `@venizia/ignis-filter/schemas`. Separate because the root barrel
must not drag `zod` in for consumers who only want the vocabulary - the root re-exports `common/`
only, and `zod` is reachable from the sub-path alone.

They are built with **plain `zod`**, never `@hono/zod-openapi`, so `QuerySchemaFactory.build({ decorate })`
takes an injected decorator: `.openapi()` returns a NEW schema rather than mutating, and three of the
eleven decorations sit on inner nodes of a nested tree, so a consumer cannot annotate them after the
tree is composed. `kernel/src/base/repositories/query-schemas/index.ts` calls the builder with
`(schema, metadata) => (schema as any).openapi(metadata)` and re-exports under the original names.
That file's `import { z } from '@hono/zod-openapi'` is load-bearing for its SIDE EFFECT, not only for
`z`: the package peers on `zod`, so importing it patches `.openapi()` onto the shared prototype before
the builder runs. Do not narrow it to `import type`.

The parsed filter is assignable to `TFilter<Model>` and `TByIdFilter<Model>`: `where` and
`include[].scope` are typed model-free (`TWhere`, `TFilter`), and the `fields` entry of
`FilterSchema` brands its array branch (`z.array(z.string()).brand<'ParsedFieldNames'>()`), which
`TFields<T>` accepts as `TParsedFieldNames` (`common/types.ts`, a type-only import of zod). A plain
`string[]` still does not fit a model, and no `any` is added. The exported `FieldsSchema`, which the
search filter reuses, is not branded. Pinned by
`kernel/src/__tests__/repositories/filter-query-types.test.ts` and
`connectors/src/__tests__/search/search-filter-types.test.ts`.

The same file also composes the two **query wrapper schemas** every route reuses:
`FilterQuerySchema` (`{ filter?: TFilter }`) and `WhereQuerySchema` (`{ where?: TWhere }`). They exist
because applications were hand-writing `z.object({ filter: FilterSchema.optional() }).partial()` -
measured at 47 and 22 exact copies in one consumer. That form is the same schema written longer:
`FilterSchema` already ends with `.optional()`, so a second one is a no-op and so is `.partial()` on a
lone optional key. Both wrappers are plain `ZodObject`s, so a route taking extra parameters uses
`.extend({ ... })` rather than rebuilding the shape.

`WhereSchema` does NOT carry `.optional()`, which is why the `where` wrapper adds one and the
`filter` one does not. Two consequences worth not re-deriving: the factory's `updateBy` and
`deleteBy` deliberately keep `z.object({ where: WhereSchema })` - a missing `where` there rewrites or
deletes every row - and `count` requires `where` whenever `isStrict.requestSchema` is set, which is
the DEFAULT, so `GET /x/count` with no query string is a 400 and the caller must send `?where={}`.
That last one was reviewed on 2026-08-24 and deliberately left as it is.

**Server code must import the schemas from `@venizia/ignis`, never from
`@venizia/ignis-filter/schemas`.** The sub-path exports undecorated instances of the same names for
browsers; importing those on a server yields schemas that validate identically but document nothing.
`core-server/src/__tests__/repositories/query-schema-openapi.test.ts` guards the decorated path by
generating an OpenAPI 3.1 document and asserting descriptions survive at both the top level and on
nested properties - the failure mode is otherwise silent, since undecorated schemas still compile and
still validate.

## What stays behind in core

Translation stays in core: turning a `TFilter` into SQL is engine-specific, and `mergeFilter` is a
method on the shared relational query dialect (`FilterBuilder` in
`connectors/relational/repositories/dialect/filter.ts`, inherited by `PostgresFilterBuilder` and the
other engine dialects) rather than a standalone function, so neither is extractable.

The types are **hand-written, not `z.infer`**, and that is deliberate. `TFilter<T>` is generic over
the entity, so `TFilter<User>` rejects `{ where: { notAField: 1 } }` while the inferred type accepts
it - `RecursiveWhereSchema` is `z.ZodType<any>`, and inference cannot recover the entity keys.
`connectors/search/repositories/common/constants.ts` documents a second reason: embedding the
recursive `FilterSchema` collapses optional-key inference for every sibling field, silently turning
`filter` into a required `any`. Schema and type describe different things - what arrives over the
wire versus what application code builds - and only overlap in the middle.

`kernel` re-exports this package from `base/repositories/common/index.ts`, and `core`'s root barrel
re-exports `kernel` wholesale, so every existing `@venizia/ignis` import of `TFilter` or
`QueryOperators` keeps resolving and no consumer needed to change. Install this package directly only
when you want the vocabulary WITHOUT the server framework - the browser case.

## Related

- [filter system](/architecture/filter-system.md)
- [repository hierarchy](/architecture/repository-hierarchy.md)
- [inversion](/packages/inversion.md)
- [kernel](/packages/kernel.md)
