---
title: JSON/JSONB Filtering
description: Query nested fields within JSON/JSONB columns using dot notation on PostgreSQL and SQLite
difficulty: intermediate
---

# JSON/JSONB Filtering

Query nested fields within JSON and JSONB columns using dot or bracket notation. Both PostgreSQL and SQLite support JSON-path filtering and ordering.

| Format | Example | PostgreSQL path | SQLite path |
|---|---|---|---|
| Simple field | `metadata.name` | `{"name"}` | `$."name"` |
| Nested field | `metadata.user.email` | `{"user","email"}` | `$."user"."email"` |
| Array index | `metadata.tags[0]` | `{"tags","0"}` | `$."tags"[0]` or `$."tags"."0"` |
| Nested with array | `metadata.items[2].name` | `{"items","2","name"}` | `$."items"[2]."name"` or `$."items"."2"."name"` |
| Kebab-case | `metadata.user-id` | `{"user-id"}` | `$."user-id"` |

> [!NOTE]
> A key is recognized as a JSON path if it contains a `.` or `[`. The column named by the first path segment must be a `json` or `jsonb` column, or the query throws.

## Typed JSON-path keys

`TWhere<T>` type-checks a JSON-path key against the columns of `T` without casts or `TWhere<any>`:

```typescript
import type { TWhere } from '@venizia/ignis-filter';

type Product = { id: number; metadata: unknown };

const where: TWhere<Product> = { 'metadata.a.b': 'value' }; // compiles: metadata is a JSON column
```

| Checked | Not checked |
|---|---|
| The column part of the key | The value on a JSON path |

- A typo (`'metdata.a'`) or a path on a non-JSON column (`'score.a'` when `score` is a number) is a compile error.
- The value on a JSON path has type `unknown`, so any value compiles. Runtime validation ([Path Validation](#path-validation), [Numeric Casting](#numeric-casting-postgresql)) still checks it at query time.

A column counts as a JSON column when its value can hold JSON: `unknown`, `any`, or an object other than `Date` or `TIsoTimestamp`.

> [!NOTE]
> A relation-shaped object field counts as a JSON column at the type level, so `'creator.name'` type-checks when `creator` is a related entity's shape rather than a real column. The runtime still throws `Column 'creator' is not a JSON column`, because a relation is never a JSON column in the database.

## Basic usage

```typescript
// Table: Product, column: metadata jsonb
// Data: { "user": { "id": 123, "role": "admin" } }

{ where: { 'metadata.user.role': 'admin' } }
// PostgreSQL: "Product"."metadata" #>> '{"user","role"}' = 'admin'
// SQLite:     json_extract("Product"."metadata", '$."user"."role"') = 'admin'
```

> [!NOTE]
> The column renders through the same Drizzle column object a plain key uses, so it is qualified with the table (or the query alias, on an included relation) exactly like a plain key. Only the path literal is raw SQL.

All standard comparison, list, range, null, and pattern operators work on a JSON path key:

```typescript
{ where: { 'metadata.score': { gt: 80 } } }
{ where: { 'metadata.level': { ilike: '%high%' } } }
{ where: { 'metadata.status': { in: ['pending', 'review'] } } }
{ where: { 'metadata.code': { regexp: '^[A-Z]+$' } } }
```

> [!NOTE]
> If the path does not exist in a row's JSON, extraction returns `NULL`. The row is safely excluded instead of throwing an error.

## PostgreSQL vs SQLite

| Aspect | PostgreSQL | SQLite |
|---|---|---|
| `where` extraction | `col #>> '{...}'` (text) | `json_extract(col, '$.path')` (native type) |
| `order` extraction | `col #> '{...}'` (JSONB) | `json_extract(col, '$.path')` (native type) |
| Numeric casting | Regex-guarded `CASE ... ::numeric` | None needed (`json_extract` stays typed) |
| All-digit segment | `{"c","0"}` matches array or object | `coalesce(...)` over both forms (max 4 all-digit segments) |
| JSON `blob` column | Not applicable | Rejected (use `text(name, { mode: 'json' })`) |

SQLite cannot express both an array index (`$."c"[0]`) and an object key (`$."c"."0"`) in one path literal. Each all-digit segment doubles the candidate paths in a `coalesce(json_extract(...), ...)`, capped at `4` ambiguous segments per path. More than `4` all-digit segments throws `[SqliteJSONPath.toPaths] Ambiguous JSON path components over the limit`.

SQLite also rejects `blob(name, { mode: 'json' })` columns because SQLite interprets BLOB arguments to JSON functions as JSONB while Drizzle stores UTF-8 text. Declare the column as `text(name, { mode: 'json' })`.

## Numeric casting (PostgreSQL)

A PostgreSQL `#>>` extraction returns text, so a numeric comparison needs a cast or PostgreSQL raises `operator does not exist`. IGNIS wraps the extraction in a safe `CASE` expression, decided per operator:

```typescript
{ where: { 'metadata.score': { gt: 50 } } }
// SQL: CASE WHEN ("Product"."metadata" #>> '{"score"}') ~ '^-?[0-9]+(\.[0-9]+)?$'
//      THEN ("Product"."metadata" #>> '{"score"}')::numeric ELSE NULL END > 50
```

| Operators | Casts to numeric when |
|---|---|
| `gt`, `gte`, `lt`, `lte` | The operand is a `number` |
| `between`, `notBetween` | Both bounds are numbers |
| `eq`, `ne`, `neq` | The operand is a `number` |
| `in`, `inq`, `nin` | Non-empty array and every element is a `number` |
| `like`, `ilike`, `nlike`, `nilike`, `regexp`, `iregexp` | Never (always text) |
| Direct value (no operator object) | `typeof value === 'number'` or non-empty all-number array |

On PostgreSQL JSON paths, for `between` and `notBetween`, a value that is not a two-element array throws `[QueryOperators][hasNumericComparison] Invalid '<op>' value` before dialect translation runs. SQLite skips `hasNumericComparison`, so invalid operands fall through to `[SqliteQueryOperators][BETWEEN]` / `[SqliteQueryOperators][NOT_BETWEEN]`.

> [!NOTE]
> A numeric-looking string still passes the cast (`"85"` casts to `85`). A non-numeric string or `null` falls through to `NULL` and never matches.

The cast applies per operator, not once for the whole object. A mixed object casts only the operators that need it:

```typescript
{ where: { 'metadata.score': { gte: 1, like: '%a%' } } }
// gte casts to numeric; like stays text; both read the same #>> extraction
```

`not` recurses into whatever it wraps, so a numeric operator nested under `not` still gets cast:

```typescript
{ where: { 'metadata.score': { not: { gt: 50 } } } }
// SQL: NOT (CASE WHEN ("Product"."metadata" #>> '{"score"}') ~ '^-?[0-9]+(\.[0-9]+)?$'
//           THEN ("Product"."metadata" #>> '{"score"}')::numeric ELSE NULL END > 50)
```

SQLite skips numeric casting entirely because `json_extract` already returns JSON numbers as `INTEGER` or `REAL`.

## Ordering

```typescript
{ order: ['metadata.priority DESC'] }
// PostgreSQL: ORDER BY "Product"."metadata" #> '{"priority"}' DESC
// SQLite:     ORDER BY json_extract("Product"."metadata", '$."priority"') DESC
```

> [!NOTE]
> PostgreSQL ordering uses `#>` (returns JSONB, preserves native type ordering). `where` uses `#>>` (returns text) instead.

## Path validation

Every path component must match `/^[a-zA-Z_][a-zA-Z0-9_-]*$|^\d+$/`: a letter or underscore start followed by letters, digits, underscore, or hyphen, or a bare digit run for an array index.

```typescript
'metadata.fieldName'        // valid
'data.meta-data'            // valid: kebab-case allowed
'data.123invalid'           // invalid: starts with a digit outside array-index context
'metadata.field;DROP TABLE' // invalid: throws
```

`FilterKey.parseJSONPath` splits on `/[.[\]]+/` and drops empty parts, so `'[meta].pin'`, `'.meta.pin'`, and `'meta.pin'` all parse to column `meta` and path `['pin']`.

On PostgreSQL, `PostgresJSONPath.toElements` double-quotes every segment (for example `'{"null"}'`), so a JSON key named `null` is not read as SQL `NULL`.

> [!NOTE]
> A path on a non-JSON column throws `Column 'name' is not a JSON column | dataType: '<type>'`.

## See also

- [Filter System Overview](./): the `filter` shape and the full `where` operator table
- [Fields, Order & Pagination](./fields-order-pagination): JSON path ordering and the JSONB sort-order table
- [Pattern Matching](./pattern-matching): `like`, `ilike`, and `regexp` on JSON paths (no numeric casting)
- [Nested JSON Updates](../repositories/advanced/bulk-and-nested-updates#nested-json-updates): writing to JSON paths
- [Quick Reference](./quick-reference): every operator on one page
