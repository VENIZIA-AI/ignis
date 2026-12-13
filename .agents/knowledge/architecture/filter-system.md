---
type: Architecture
title: Filter system
description: The engine-neutral filter vocabulary, how FilterBuilder translates it into Drizzle, and why find() silently switches between two different Drizzle query APIs.
resource: packages/connectors/src/relational/core/query/filter.ts
tags: [architecture, filter, query, drizzle, postgres]
---

<!-- okf:generated:contents start -->
**Contents**

- [Operators](#operators)
- [Order entries share one parser](#order-entries-share-one-parser)
- [Translation](#translation)
- [The dual query API](#the-dual-query-api)
- [JSON path pitfalls](#json-path-pitfalls)
- [Hidden fields and a request filter](#hidden-fields-and-a-request-filter)
- [mergeFilter and arrays](#mergefilter-and-arrays)
- [Related](#related)
<!-- okf:generated:contents end -->

A filter is a plain options object: `{ where, order, limit, offset, skip, fields, include }`. The vocabulary lives in its own package, [`@venizia/ignis-filter`](/packages/filter.md), and is **engine-neutral** - support differs per engine, and an unsupported operator throws at translation time rather than being quietly dropped from the list.

The vocabulary is also **browser-safe**, and that is enforced rather than assumed - centrally, not per package. `devz check purity` (the engine in `packages/dev-configs/src/checks/purity/`; this repository owns only the claims in `scripts/checks/purity/manifest.ts`) bundles each claimed package's built `dist` entry with `bun build --target=browser` and fails on any leftover node builtin import, any unresolved external import, or any node global (`process.`, `__dirname`, `__filename`, `createRequire(`) surviving in the bundled text. `make purity` checks every entry in the manifest, `make purity-filter` only this package.

The zod schemas that validate a filter arriving over HTTP come in two layers. `packages/filter/src/schemas/builder.ts` builds them with plain `zod`, so a browser can use them; `packages/kernel/src/base/repositories/query-schemas/index.ts` calls `QuerySchemaFactory.build({ decorate })` to add the `@hono/zod-openapi` documentation metadata - a server concern, and the load-bearing side-effect `import '@hono/zod-openapi'` that patches `.openapi()` onto the shared prototype sits in that kernel file. The repository base classes live in the browser-pure `@venizia/ignis-kernel` package, not in `core/src/base/repositories/`, and kernel re-exports the filter package from `base/repositories/common/index.ts`, so every existing `@venizia/ignis-core` import keeps resolving.

## Operators

`QueryOperators` is a const-class, not a string union:

| Group | Values |
| --- | --- |
| Comparison | `eq`, `ne`, `neq`, `gt`, `gte`, `lt`, `lte` |
| Pattern | `like`, `nlike`, `ilike`, `nilike`, `regexp`, `iregexp` |
| Null / presence | `is`, `isn`, `exists`, `notExists` |
| Membership | `in`, `inq`, `nin` |
| Subquery | `inSql`, `ninSql` - operand is a Drizzle `SQL`/`SQLWrapper` (`TSqlFragment`), never a request value; anything else is a 400; relational only |
| Range | `between`, `notBetween` |
| Postgres array | `contains` (`@>`), `containedBy` (`<@`), `overlaps` (`&&`) |
| Logical | `not`, `and`, `or` |

**Unknown operators (relational).** `toOperatorObject` reads an object as operators only when every key is one, so `FilterBuilder.assertKnownOperators` runs first (following `not`) and refuses with a 400 a plain object that mixes operators with other keys, on any column, and one with no operator key unless the column's `dataType` is `json` or `custom`. A JSON path refuses both. A date column is left to `DateOperandUtility`, which refuses every such object. The search dialects refuse an object value on their own.

**Timestamp operands (relational).** `FilterBuilder.buildWhereKeyConditions` (`connectors/src/relational/core/query/filter.ts`) parses the operand of a `where` key whose Drizzle column has `dataType === 'date'` (pg `timestamp`/`date` in `mode: 'date'`, SQLite `integer({ mode: 'timestamp' | 'timestamp_ms' })`) before it builds the condition, because the driver mapping calls `toISOString` (pg) or `getTime` (SQLite) on whatever it gets and a JSON request cannot carry a `Date`. `DateOperandUtility` (`query/date-operand.ts`) does the parsing: a `Date`, a finite number (epoch ms) or a string in ISO 8601 (`YYYY-MM-DD`, or a date-time with `T` and `Z` or `+HH:mm`; a date-time with no zone is refused, since `Date` would read it in the host's zone) that names a real calendar date. The conversion covers the bare value, bare arrays, `eq`/`ne`/`neq`/`gt`/`gte`/`lt`/`lte`/`is`/`isn`, each element of `in`/`inq`/`nin` and both ends of `between`/`notBetween`, and recurses through `not`; `and`/`or` reach it through `toWhere`. `null` is kept (it is `IS NULL`, and a `null` list element stays SQL NULL). Anything else (locale string, numeric string, `NaN`, boolean, object, an invalid `Date`, `undefined`) is a 400 that names the table, the column and the accepted forms and echoes the value only through `EchoUtility.toSafeEcho` (cut at 64 characters). Not converted: a column with a custom driver type (`isoTimestamp`, `dataType: 'custom'`) or a string mode, a JSON path (its column is JSON, its operand text or a number), `like`-family and other operators, and the search tier. SQLite behaves as Postgres does.

`Sorts` carries `asc`/`desc`. `DEFAULT_LIMIT` is `10` - `find()` applies `filter.limit ?? getDefaultLimit() ?? DEFAULT_LIMIT`, so an unbounded query is not the default.

## Order entries share one parser

Every `order` entry - relational and both search dialects (Typesense, Meilisearch) - is read by
`Sorts.parseEntry` (`packages/filter/src/common/operators.ts`), a single static method replacing three
private copies of the same `entry.trim().split(/\s+/)` logic (V-P-08). It returns `TParsedOrderEntry`
(`{ field: string; direction: TSortDirection }`) and throws a `400` naming the whole entry for:

| Case | Example | Before this parser |
|---|---|---|
| Empty field | `''`, `'   '` | Relational: read as an unknown column. Search: an empty field, silently |
| Invalid direction | `'name sideways'` | Same 400, table name or field name in the message instead of the whole entry |
| More than two tokens | `'name DESC NULLS LAST'` | Silently accepted - the tail was dropped, since IGNIS never gave `NULLS LAST`/`FIRST` any effect |

Only ASCII whitespace (space, tab, `\n`, `\v`, `\f`, `\r`) separates the two tokens. The replaced
`split(/\s+/)` matched a non-breaking space too, so `'name<NBSP>DESC'` used to split into two tokens
and now reads as one field name.

`toOrderBy` also gained an `expressions?: Readonly<Record<string, AnyColumn | SQLWrapper>>` option -
a way to sort by a column on a joined table or a computed `SQL` (a `COALESCE`, for instance), which no
schema column can name. A key resolves as an own key of `expressions` first (`Object.hasOwn`, so an
inherited name like `constructor` never resolves), then a JSON path, then a schema column. The `id
ASC` tie-breaker still closes the list unless an entry names `id`; an expression keyed `id` never
counts as naming it.

**A constraint the code alone does not show:** `_orderEntryCache` (`Map<string,
TParsedOrderEntry>`) lives on `FilterBuilder`, but each engine's query dialect is a process-wide
static singleton, not one per instance - `AbstractPostgresDataSource.queryDialect ??= new
PostgresQueryDialect()`, the same shape for SQLite - so one cache is shared by every datasource,
tenant, and request in the process. It is capped at 1024 entries and, since fix round 1, at 256
characters per entry, so memory is bounded by count *and* by length together (roughly 1024 x 256
characters, about 0.25-0.5 MB per engine class) - the entry-count cap alone only bounded the count,
not the bytes. The map is **cleared**, not LRU-evicted, once full: deleting from the front of a JSC
`Map` measured slower than accepting one more parse on the next miss. An entry is cached as soon as
its tokens parse and it fits the length bound - before the column or expression it names is looked
up - so an entry naming an unknown column is cached too, as long as it is 256 characters or fewer;
only a value `Sorts.parseEntry` itself rejects (empty field, invalid direction, more than two tokens)
is never cached. Measured on the built dist (`score DESC`, request-shaped): about 53 ns/call before
this change, about 250 ns/call for the parser running uncached on every call, about 37 ns/call with
the cache.

The vocabulary is shared, the support is not. An operator an engine cannot express throws
NotSupported (HTTP 501) at translation time rather than being dropped from the list:

| Operator | On SQLite (`SqliteQueryOperators`) |
|---|---|
| `regexp`, `iregexp` | **Throws.** `X REGEXP Y` is sugar for a `regexp()` user function SQLite never defines and libsql never registers |
| `contains`, `containedBy`, `overlaps` | **Throws.** SQLite has no array storage class, so there is no operand for `@>` / `<@` / `&&` |
| `ilike`, `nilike` | Compile to `LIKE` / `NOT LIKE`. SQLite's `LIKE` is already ASCII case-insensitive, so refusing `ilike` would only push the caller to write `like` and get identical SQL |
| `like`, `nlike` | Compile to `LIKE` / `NOT LIKE`, which is **wider than Postgres** - `LIKE` folds ASCII case, and non-ASCII is folded by neither (`'ÉCOLE' LIKE 'é%'` is false without ICU) |

Do not enable `PRAGMA case_sensitive_like=ON` on a SQLite datasource: it makes `ilike` case-sensitive.

## Translation

`FilterBuilder` (`packages/connectors/src/relational/core/query/filter.ts`) turns a filter into Drizzle pieces: `toWhere()`, `toOrderBy()`, `toInclude()`, plus column selection. It is **abstract** and emits no engine-specific SQL: `operators`, `buildJsonWhereCondition` and `buildJsonOrderBy` are all `protected abstract`, so every engine subclasses to supply its operator table and its own JSON extraction syntax. It has zero `drizzle-orm/pg-core` imports.

Three classes, in a line:

| Class | Declared in | Adds |
|---|---|---|
| `FilterBuilder` (abstract) | `packages/connectors/src/relational/core/query/filter.ts` | The whole `where`/`order`/`include`/columns walk; `operators` and both JSON extractions left abstract |
| `PostgresFilterBuilder` | `packages/connectors/src/relational/postgres/query/filter.ts` | `operators` returns `PostgresQueryOperators.FNS`, plus the `#>>`/`#>` extractions and the `::numeric` guard cast |
| `PostgresQueryDialect` | `packages/connectors/src/relational/postgres/query/dialect.ts` | `implements IRelationalQueryDialect`; adds `transformUpdate()`/`toUpdateData()`, backed by `UpdateBuilder` |

SQLite mirrors the last two: `SqliteFilterBuilder` (`packages/connectors/src/relational/sqlite/query/filter.ts`) supplies `SqliteQueryOperators.FNS` plus `json_extract` path syntax, and `SqliteQueryDialect` backs its update transform with `SqliteUpdateBuilder` (`json_set`).

The update transform has the same two-tier shape: `RelationalUpdateBuilder` (`packages/connectors/src/relational/core/query/update.ts`) is abstract with one abstract member, `composeJsonSet()`, and each engine overrides only that.

**Export placement matters.** `FilterBuilder` resolves only from `@venizia/ignis-connectors/relational`. `PostgresFilterBuilder` resolves from `@venizia/ignis` and `@venizia/ignis-connectors/postgres`. There is no `FilterBuilder` alias in the Postgres tier - it would publish two different classes under one name across sibling sub-paths.

A repository never constructs any of them; it asks its datasource for `getQueryDialect()`, which caches one `PostgresQueryDialect` instance statically on `AbstractPostgresDataSource`. `FilterBuilder` memoizes resolved relations per schema in a `WeakMap` (registry lookups are safe to cache because `@model` settings are immutable after boot); `TableColumnCache.get()` does the same for table columns. It declares the JSON-path methods `abstract` and spells no `#>>`/`#>` itself, so a second SQL engine gets a compile error rather than Postgres SQL. See [Relational connector](/architecture/relational-connector.md) for the exact override list.

## The dual query API

`find()` and `findOne()` pick their execution path from the filter merged with the model's default filter. A locked `findOne` is the exception: it is chosen by the caller's own filter, so the default `fields` and `include` do not apply to it:

```typescript
protected canUseCoreAPI(filter: TFilter<DataObject>): boolean {
  const hasInclude = filter.include && filter.include.length > 0;
  const hasFields = /* fields present and non-empty */;
  return !hasInclude && !hasFields;
}
```

- **Core API** (`connector.select().from(table).$dynamic()`) - roughly 15-20% faster, but supports neither relations nor field selection. This is the path that supports row-level locking (`.for(strength, config)`).
- **Query API** (`connector.query.<table>.findMany()`) - supports relations (`include`) and field selection (`fields`).
  A `fields` selection with no `true` entry puts no `columns` key in the built query, so every visible column is read.

The switch is automatic and invisible to the caller, which is why lock options are rejected when `include`/`fields` force the Query API: `validateLockOptions()` throws rather than dropping the lock.

## JSON path pitfalls

Any `where` key containing `.` or `[` is treated as a JSON path (`JsonPathUtility.isJsonPath`). These things bite here:

1. **The column must actually be a JSON column.** `JsonPathUtility.validateJsonColumnType()` throws `Column 'x' is not a JSON column` otherwise - a dotted key against a `text` column is an error, not a literal column name. The message names no engine type: `jsonb` is unreachable on SQLite.
2. **Path components are validated.** `JSON_PATH_PATTERN` allows identifiers, kebab-case, and array indices; anything else throws. This is what keeps a caller-supplied path out of the generated SQL as an injection vector.
3. **Where extraction is text, numeric operands need a cast.** Postgres `#>>` yields text; comparing it to a number without a cast produces `operator does not exist: text = integer`. `jsonNeedsNumericCast()` decides this from the operand: true for any numeric comparison (`gt`/`gte`/`lt`/`lte`/`between`/`notBetween` with numbers), and true for `eq`/`ne`/`neq` with a number operand or `in`/`inq`/`nin` with an all-number array. A mixed-type array is *not* cast. It only picks between the two extractions the engine passed in, so `SqliteFilterBuilder` returns `false` and `json_extract` stays cast-free - including under `not`, which routes through the same predicate rather than testing `typeof` itself.
4. **The column renders through the Drizzle column object, not a hand-quoted name.** `buildJsonWhereCondition`/`buildJsonOrderBy` build one flat `sql.fromList([...])` node - the Drizzle column chunk plus `StringChunk`s for the operator, path and (on Postgres) the cast guard - rather than a nested `sql\`...\`` template, because every nested `SQL` level costs a render pass. The column chunk is qualified with the table - or the query alias, on an included relation - exactly like a plain key. Only the path (`'{"a","b"}'`, `'$."a"."b"'`) stays raw text - Postgres quotes every element, because an unquoted `NULL` element is SQL NULL, built only from segments `JsonPathUtility.validateJsonPathComponents` already passed. A test asserting the exact rendered SQL string sees the qualifier too.
5. **An update writes a column one way.** `RelationalUpdateBuilder.transform` refuses (400) a column given whole and by a path.
6. **A rejected key is escaped in the error message.** `Column NOT FOUND`, `Invalid JSON path component` and the search `Field NOT FOUND` quote the key through the internal `EchoUtility.toSafeEcho` (connectors `common/internal`); `parseOrderEntry` escapes on top of `JSON.stringify`. C0, DEL, C1, U+2028 and U+2029 become `\uXXXX`, so a crafted key cannot split a log line.

As of 2026-09-26, one layer up from these catches typos before the query ever runs:
`TJsonPathKey<T>` in [filter](/packages/filter.md) type-checks the column part of a JSON-path key
against `T`'s JSON columns. It stops at the column - the path's own components (`JSON_PATH_PATTERN`
above) and the value are still runtime-only, and it cannot tell a relation field from a JSON column
(both are object-shaped at the type level), so `'creator.name'` type-checks and still throws
`Column 'creator' is not a JSON column` here.

## Hidden fields and a request filter

`AbstractRepository.assertRequestFilter({ filter })` (kernel, on `RequestFilterGuard`) refuses a request-supplied filter that names a hidden property: its `where` (through `and`/`or`), its `order` entries, and the `scope` of each `include`, each level judged by the model it reads. The repository supplies the judge (`createRequestFilterJudge`): it reads a key the way its own query does, so every spelling of a relational JSON path (`meta.pin`, `[meta].pin`, `.meta.pin`, `[meta]pin`) names its first part through the one shared reader `FilterKeys` (filter package), and a search model refuses a hidden name, a path under it, and the parent of a hidden nested name (`meta` for `meta.pin`). The refusal is a 400 with the very error the query gives for a column or field that does not exist (relational `FilterBuilder.columnNotFoundError`, search `ISearchQueryDialect.fieldNotFoundError`), byte for byte for the same key, so a caller cannot tell hidden from missing. A filter that names a hidden key and also holds something the query refuses on its own gets the first refusal the query would meet with the hidden name missing: the judge's optional hooks say the read order (`readOrder`: relational Core API where, order; relational `build` and every include scope order, where, include; search order, where), the refusal of the whole filter before any key (`filterRefusal`: relational `mergeFilter` with the default filter, a search `include`), and the query's own error for one piece (`queryRefusal`: the dialect compiles a one-key `where`, one `order` entry, one unknown or malformed `include` entry). The guard walks in that order and throws, at the first hidden key, the first refusal it met or else the hidden refusal; a filter with no hidden key is left to the query. Meilisearch `toOrderBy` checks declared fields (`assertKnownField`) as Typesense does, so an undeclared order field is refused like a hidden one. Not mirrored (the guard does not know the verb): the relational `limit` checks, the search `limit` ceiling, and the Typesense three-sort-field limit, each refused before any key. The generated CRUD controllers call it on what the client sent (before the base `where` joins it; `count`, `find`, `findOne`, `findById` with its `where` dropped because the read by id never reads it, `updateBy`, `deleteBy`), and `AbstractSearchController.search` calls it on `filter` for the non-raw modes. The repository's own verbs do not call it, so server code and a model's default filter can still name a hidden property.

## mergeFilter and arrays

`mergeFilter({ defaultFilter, userFilter })` composes a model's default filter (soft delete, tenancy, visibility) with the caller's. It merges `where` at the **top key level, never index-wise** - index-wise merging corrupts operator arrays like `inq` and `or`. The rules, as implemented in `mergeWhere()`:

- a user value of `undefined` never overrides a defined default, so a caller cannot blow away a tenant or soft-delete scope by passing `undefined`;
- scalar-over-scalar on the same key AND-composes like every other collision (equal scalars collapse to one condition): a caller cannot replace the soft-delete default and read deleted rows; server code opts out with `shouldSkipDefaultFilter`, which is not on the wire schema;
- the row scope of `access.resolve` is NOT merged by key: `composeScope({ scopeWhere, userFilter })` ANDs it with the caller's `where` (`{ and: [scope, userWhere] }`), so a caller can only narrow it, whatever shape the scope has. Order: the default filter is merged with the caller's filter first (the caller can only narrow it there), then the scope is composed last and outermost (`applyDefaultFilter`; for includes `toInclude`). Only the model's default filter (`query.filter`) uses the key merge below;
- **any other collision AND-composes** into the reserved `and` group, so a default scope can only ever be narrowed - `status: 'active'` plus `status: { neq: 'archived' }` keeps both;
- a caller key named `__proto__`, `constructor` or `prototype` is refused as an unknown column (400) in `mergeWhere`, so `merged[key] = ...` can never change the merged object's prototype; column lookups in `toWhere`, `toOrderBy` and the update transform read OWN columns only (`Object.hasOwn`);
- an `and` collision concatenates the two conjunct lists (concatenating *is* the AND of the groups);
- an `or` collision does **not** concatenate - that would union the disjunctions and widen the query. Each group becomes its own conjunct, so both must hold.

Everything outside `where` (`order`, `limit`, `offset`, `skip`, `fields`, `include`) is user-wins.

`applyDefaultFilter()` runs once at the top of `find()`, which then passes `shouldSkipDefaultFilter: true` down to the Core/Query executor so the default is not merged twice.

## Related

- [Relational connector](/architecture/relational-connector.md)
- [Repository Hierarchy](/architecture/repository-hierarchy.md)
- [DataSource Hierarchy](/architecture/datasource-hierarchy.md)
- [Transactions](/architecture/transactions.md)
- [Const Classes](/conventions/const-classes.md)
