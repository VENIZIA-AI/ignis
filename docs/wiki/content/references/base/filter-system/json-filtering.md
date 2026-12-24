---
title: JSON/JSONB Filtering
description: Query nested fields within JSON/JSONB columns using dot notation on PostgreSQL and SQLite
difficulty: intermediate
---

# JSON/JSONB Filtering

Query nested fields within JSON and JSONB columns using dot or bracket notation on both PostgreSQL and SQLite.

| Format | Example | PostgreSQL path | SQLite path |
|---|---|---|---|
| Simple field | `metadata.name` | `{"name"}` | `$."name"` |
| Nested field | `metadata.user.email` | `{"user","email"}` | `$."user"."email"` |
| Array index | `metadata.tags[0]` | `{"tags","0"}` | `$."tags"[0]` or `$."tags"."0"` |
| Nested with array | `metadata.items[2].name` | `{"items","2","name"}` | `$."items"[2]."name"` or `$."items"."2"."name"` |
| Kebab-case | `metadata.user-id` | `{"user-id"}` | `$."user-id"` |

A key containing `.` or `[` is parsed as a JSON path. The first segment must name a `json` or `jsonb` column; otherwise the query throws `Column '<name>' is not a JSON column | dataType: '<type>'`.

## Typed JSON-path keys

`TWhere<T>` type-checks the root column of a JSON-path key against `T` with no cast:

```typescript
import type { TWhere } from '@venizia/ignis-filter';

type Product = { id: number; metadata: unknown };

const where: TWhere<Product> = { 'metadata.a.b': 'value' }; // compiles: metadata is a JSON column
```

- A typo (`'metdata.a'`) or a path on a non-JSON column (`'score.a'` on a `number` column) fails at compile time.
- The value on a JSON path is typed `unknown`, so runtime checks ([Path Validation](#path-validation), [Numeric Casting](#numeric-casting-postgresql)) still apply.
- A column counts as JSON when its TypeScript type is `unknown`, `any`, or an object other than `Date` or `TIsoTimestamp`.

> [!NOTE]
> A relation-shaped object property counts as a JSON column at the type level, so `'creator.name'` compiles when `creator` is a related entity shape. At runtime, the query still throws `Column 'creator' is not a JSON column`.

## Basic usage

```typescript
// Table: Product, column: metadata jsonb
{ where: { 'metadata.user.role': 'admin' } }
// PostgreSQL: "Product"."metadata" #>> '{"user","role"}' = 'admin'
// SQLite:     json_extract("Product"."metadata", '$."user"."role"') = 'admin'

{ where: { 'metadata.score': { gt: 80 }, 'metadata.level': { ilike: '%high%' } } }
```

The column renders through Drizzle's column object (qualified with the table or relation alias); only the path literal is raw SQL. All comparison, list, range, null, and pattern operators work on JSON paths; array operators (`contains`, `containedBy`, `overlaps`) compile and fail at the database because extraction yields text, not an array column. If a path is absent in a row's JSON, extraction returns `NULL` and excludes the row without throwing.

## PostgreSQL vs SQLite

| Aspect | PostgreSQL | SQLite |
|---|---|---|
| `where` extraction | `col #>> '{...}'` (text) | `json_extract(col, '$.path')` (native type) |
| `order` extraction | `col #> '{...}'` (JSONB) | `json_extract(col, '$.path')` (native type) |
| Numeric casting | Regex-guarded `CASE ... ::numeric` | None needed (`json_extract` stays typed) |
| All-digit segment | `{"c","0"}` matches array or object | `coalesce(...)` over both forms (max 4 all-digit segments) |
| JSON `blob` column | Not applicable | Rejected (use `text(name, { mode: 'json' })`) |

Because SQLite cannot match both an array index (`$."c"[0]`) and an object key (`$."c"."0"`) in one path literal, each all-digit segment doubles the candidate paths in a `coalesce(json_extract(...), ...)`, capped at `4`. Exceeding `4` throws `[SqliteJSONPath.toPaths] Ambiguous JSON path components over the limit`.

SQLite also rejects `blob(name, { mode: 'json' })` columns because SQLite reads BLOB JSON arguments as JSONB while Drizzle stores UTF-8 text. Use `text(name, { mode: 'json' })`.

## Numeric casting (PostgreSQL)

PostgreSQL `#>>` returns text, so IGNIS wraps numeric comparisons in a regex-guarded `CASE` expression per operator:

```typescript
{ where: { 'metadata.score': { gt: 50 } } }
// SQL: CASE WHEN ("Product"."metadata" #>> '{"score"}') ~ '^-?[0-9]+(\.[0-9]+)?$'
//      THEN ("Product"."metadata" #>> '{"score"}')::numeric ELSE NULL END > 50
```

| Operators | Casts to `numeric` when |
|---|---|
| `gt`, `gte`, `lt`, `lte`, `eq`, `ne`, `neq` | Operand is a `number` |
| `between`, `notBetween` | Both bounds are numbers |
| `in`, `inq`, `nin` | Non-empty array where every element is a `number` |
| `like`, `ilike`, `nlike`, `nilike`, `regexp`, `iregexp` | Never (always text) |
| Bare value | `typeof value === 'number'` or non-empty all-number array |

- A numeric string in JSON (`"85"`) still passes the regex and casts to `85`; a non-numeric string or `null` yields `NULL` and never matches.
- Casting is chosen per operator, so `{ 'metadata.score': { gte: 1, like: '%a%' } }` casts `gte` to numeric while keeping `like` as text. `not` recurses into its nested operator, so `{ not: { gt: 50 } }` still casts.
- On PostgreSQL JSON paths, an invalid `between`/`notBetween` operand throws `[QueryOperators][hasNumericComparison] Invalid '<op>' value` before dialect translation (SQLite falls through to `[SqliteQueryOperators][BETWEEN]` / `[SqliteQueryOperators][NOT_BETWEEN]`).

## Ordering

PostgreSQL `order` uses `#>` (returning JSONB to preserve native type sort order) instead of `#>>` (text); SQLite uses `json_extract`. See [Fields, Ordering & Pagination](./fields-order-pagination) for examples and the PostgreSQL JSONB type sort order.

## Path validation

Every path component must match `/^[a-zA-Z_][a-zA-Z0-9_-]*$|^\d+$/`: a letter or underscore followed by letters, digits, underscores, or hyphens, or a bare digit run for an array index.

```typescript
'metadata.fieldName'        // valid
'data.meta-data'            // valid: kebab-case allowed
'data.123invalid'           // invalid: starts with a digit
'metadata.field;DROP TABLE' // invalid: throws
```

`FilterKey.parseJSONPath` splits on `/[.[\]]+/` and drops empty parts, so `'[meta].pin'`, `'.meta.pin'`, and `'meta.pin'` all parse to column `meta` and path `['pin']`. On PostgreSQL, `PostgresJSONPath.toElements` double-quotes every segment (for example `'{"null"}'`), so a JSON key named `null` is not read as SQL `NULL`.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Fields, Order & Pagination](./fields-order-pagination): JSON path ordering and the JSONB sort-order table
- [Nested JSON Updates](../repositories/advanced/bulk-and-nested-updates#nested-json-updates): writing to JSON paths
