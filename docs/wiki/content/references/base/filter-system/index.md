---
title: Filter System
description: Shape a query with which rows, which fields, what order, and how many results to return
difficulty: intermediate
---

# Filter System

`find`, `findOne`, `findEvery`, and `findById` take a `filter` object (`findById` takes an `id` and an optional `filter`); `count`, `existsWith`, `updateBy`, and `deleteBy` take its `where`. The `filter` selects rows (`where`), columns (`fields`), sort order (`order`), and page size or offset (`limit`, `skip`, `offset`).

The filter vocabulary ships as **`@venizia/ignis-filter`**, and `@venizia/ignis` re-exports every symbol. Install `@venizia/ignis-filter` directly only when you need the filter language without the server framework, such as in a browser or a Web Worker:

```typescript
import { QueryOperators, Sorts, type TFilter } from '@venizia/ignis-filter';
import { FilterSchema, WhereSchema } from '@venizia/ignis-filter/schemas';
```

On a server, import `FilterSchema` and `WhereSchema` from `@venizia/ignis`. The subpath schemas carry no OpenAPI metadata, so routes built with them do not emit OpenAPI documentation.

## In one example

```typescript
import { postRepository } from '#src/repositories';

const posts = await postRepository.find({
  filter: {
    where: {
      status: 'published',
      or: [{ featured: true }, { rating: { gte: 4.5 } }],
    },
    fields: ['id', 'title', 'rating', 'publishedAt'],
    order: ['rating DESC', 'publishedAt DESC'],
    limit: 20,
  },
});
```

```sql
-- Equivalent SQL
SELECT "id", "title", "rating", "published_at"
FROM "post"
WHERE "status" = 'published' AND ("featured" = true OR "rating" >= 4.5)
ORDER BY "rating" DESC, "published_at" DESC, "id" ASC
LIMIT 20
```

## How it works

- **One property per SQL clause.** `where` maps to `WHERE`, `fields` to `SELECT`, `order` to `ORDER BY`, `limit` to `LIMIT`, and `skip`/`offset` to `OFFSET` (`skip` wins if both are set). `include` eager-loads relations through correlated subqueries in the same statement, never a `JOIN` (see [Relations & Includes](../repositories/relations)).
- **Bare values or operator objects.** A bare value in `where` means equality (`null` compiles to `IS NULL`; an array compiles to `IN`). On a relational column, an object with any unknown operator key fails with HTTP `400`. On a JSON or custom-type column, an object with no operator keys compares as a value; wrap an object that contains an operator key such as `in` or `is` in `{ eq: value }`.
- **Multiple `where` keys form an implicit `AND`.** A dot-notation key (`'metadata.path'`) targets a JSON or JSONB column on PostgreSQL and SQLite, supporting every operator family except array operators.
- **Default filters merge automatically.** A model's `settings.query.filter` merges into every read, update, and delete (see [Default filter](#default-filter)).

### The `where` operator families

| Family | Operators | Example |
|---|---|---|
| Comparison | `eq`, `ne`/`neq`, `gt`, `gte`, `lt`, `lte` | `{ age: { gte: 18, lte: 65 } }` |
| Null / presence | `is`, `isn`, `exists`, `notExists` | `{ deletedAt: null }` or `{ verifiedAt: { exists: true } }` |
| List | `in`/`inq`, `nin` | `{ status: { inq: ['active', 'pending'] } }` |
| Subquery (SQL) | `inSql`, `ninSql` | `` { id: { inSql: sql`SELECT ...` } } `` (server code only) |
| Range | `between`, `notBetween` | `{ score: { between: [40, 60] } }` |
| Pattern | `like`, `nlike`, `ilike`, `nilike`, `regexp`, `iregexp` | `{ email: { ilike: '%@company.com' } }` |
| Logical | `and`, `or`, `not` | `{ or: [{ role: 'admin' }, { role: 'moderator' }] }` |
| Array (PostgreSQL) | `contains`, `containedBy`, `overlaps` | `{ tags: { contains: ['typescript'] } }` |
| JSON path | comparison, null, list, range, and pattern on `'column.path'` | `{ 'metadata.score': { gt: 80 } }` |

See [Quick Reference](./quick-reference) for one-line lookups and dialect differences.

### Timestamp and date values

HTTP JSON has no `Date` type. On a relational column that Drizzle maps from a `Date` (`timestamp` and `date` in PostgreSQL, `integer({ mode: 'timestamp' })` and `integer({ mode: 'timestamp_ms' })` in SQLite), the filter builder parses values for bare equality, `eq`, `ne`, `neq`, `gt`, `gte`, `lt`, `lte`, `is`, `isn`, each element and non-array operand of `in`/`inq`/`nin` (except `null`), both ends of `between`/`notBetween`, and nested `not`/`and`/`or`.

| Value | Parsed as |
|---|---|
| `'2026-11-07'` | Midnight UTC of that date |
| `'2026-11-07T10:30Z'`, `'2026-11-07T10:30:00Z'`, `'2026-11-07T17:30:00+07:00'` | That instant (`T` and `Z` or `±HH:mm` required; seconds optional) |
| `1794009600000` | Epoch milliseconds (also on SQLite `timestamp` columns stored in seconds) |
| `Date` instance | Itself (unless invalid) |
| `null` | `IS NULL` (or SQL `NULL` inside a list) |

Anything else fails with HTTP `400` naming the table, column, and accepted forms (locale strings, words, invalid dates like `'2026-02-31'`, timestamps without time zones, numeric strings, `NaN`, `Infinity`, invalid `Date`, booleans, objects).

At the type level, `TIsoTimestamp` columns accept `Date` in `where`. At runtime, `DateOperand.isColumn` only converts columns whose Drizzle `dataType` is `'date'`, so custom-mapped columns (`isoTimestamp`) and `mode: 'string'` pass strings through unchanged. JSON paths read text or numbers without date conversion.

### Fields, order, and pagination

- **`fields`** accepts an array or an inclusion-only `{ field: true }` object (`false` is ignored).
- **`order`** takes `'field ASC'` or `'field DESC'` strings, including JSON paths.
- **Top-level `limit`** resolves to `query.limit ?? settings.query.limit.default ?? 10` when omitted. Explicit values must be non-negative integers up to `settings.query.limit.max` (default `1000`).
- **Relation `include[].scope.limit` has no ceiling.** It accepts any non-negative integer, so a request can ask for an arbitrary relation limit. See [Limit ceiling](./fields-order-pagination#limit-ceiling-maxlimit).
- **Hidden and virtual columns:** `RequestFilterGuard` rejects hidden columns in request `where`, `order`, and `include[].scope` with HTTP `400` `Column NOT FOUND` (direct repository calls bypass it). Virtual columns are read-only and throw HTTP `400` in `where` or `order`.

### Request validation and untrusted payloads

`FilterSchema` validates HTTP filter payloads before they reach a repository:

- **`limit`, `offset`, and `skip`** must be non-negative integers.
- **JSON string parsing** turns syntax errors into validation issues instead of a `500` `SyntaxError`. The custom text (`filter must be valid JSON` or `where must be valid JSON`) sits inside nested `invalid_union` errors, so the HTTP `422` body shows `Invalid input` with code `invalid_union`. Empty strings parse to `{}` for `filter` and `undefined` for `where`.
- **Nesting depth** is capped at `DEFAULT_MAX_WHERE_DEPTH = 20` by `WhereDepthGuard` (a flat `where` has depth `1`; each nested `and`/`or` adds `1`). Deeper payloads fail with HTTP `422` `invalid_union`.
- **Strict keys** reject unknown keys at any depth with HTTP `422` `unrecognized_keys`. A request `filter` allows only `where`, `fields`, `include`, `order`, `limit`, `offset`, and `skip`; an `include` entry allows only `relation` and `scope` (`shouldSkipDefaultFilter` is excluded).

> [!WARNING] Validate untrusted payloads before calling a repository
> Socket, queue, and Kafka payloads never pass a route schema. Type them as `unknown` and parse them with Zod, because `where` reads a plain object as an operator. With `where: { ownerId: payload.ownerId }`, a client that sends `{ "ownerId": { "ne": null } }` matches every owner's rows. By-id methods such as `findById`, `updateById` and `deleteById` refuse an id that is not a string, a number or a bigint; a `where` still reads the object.

> [!WARNING] A key whose value is undefined is dropped
> `updateBy` and `deleteBy` with `where: { status, ownerId: undefined }` write every owner's rows with that status, also when the key sits inside `and`. Only a `where` that ends up wholly empty is refused. Check each value before the call.
> `{ eq: undefined }`, an `undefined` item in `inq`, and an `or` clause holding only an `undefined` key match nothing.

### Default filter

A model's `settings.query.filter` merges into every read, update, and delete for that model. On key collision, IGNIS AND-composes both conditions so a caller can only narrow the default, never widen or bypass it. Server code that needs hidden rows passes `options: { shouldSkipDefaultFilter: true }` (not exposed on wire schemas). See [Default Filter](./default-filter).

```typescript
import { postRepository } from '#src/repositories';
import { postTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { filter: { where: { isDeleted: false } } } },
})
export class Post extends ModelFactory.defineEntity({ table: postTable }) {}

await postRepository.find({ filter: { where: { status: 'published' }, limit: 20 } });
// WHERE "isDeleted" = false AND "status" = 'published' LIMIT 20

await postRepository.find({
  filter: { where: { status: 'published' }, limit: 20 },
  options: { shouldSkipDefaultFilter: true },
});
// WHERE "status" = 'published' LIMIT 20
```

## Topic pages

| Page | Covers |
|---|---|
| [Quick Reference](./quick-reference) | Every operator on one page |
| [Comparison Operators](./comparison-operators) | `eq`, `ne`/`neq`, `gt`, `gte`, `lt`, `lte`, SQL operands |
| [Null Operators](./null-operators) | `is`, `isn`, bare `null`, `exists`/`notExists` |
| [List Operators](./list-operators) | `in`/`inq`, `nin`, `inSql`/`ninSql` |
| [Range Operators](./range-operators) | `between`, `notBetween` |
| [Pattern Matching](./pattern-matching) | `like`, `nlike`, `ilike`, `nilike`, `regexp`, `iregexp` |
| [Logical Operators](./logical-operators) | `and`, `or`, `not`, empty groups, nesting limit |
| [Array Operators](./array-operators) | `contains`, `containedBy`, `overlaps` (PostgreSQL only) |
| [JSON Filtering](./json-filtering) | Dot-path queries on PostgreSQL and SQLite |
| [Fields, Order & Pagination](./fields-order-pagination) | `fields`, `order`, `limit`/`skip`/`offset`, range headers |
| [Default Filter](./default-filter) | `settings.query.filter`, narrowing rules, `shouldSkipDefaultFilter` |
| [Application Usage](./application-usage) | Controller, service, and repository filter flow |
| [Use Case Gallery](./use-cases) | Real-world filters with generated SQL |
| [Tips & Edge Cases](./tips) | Gotchas and safety checks |

## See also

- [Repositories](../repositories/): the repository verbs that take `filter` or `where`
- [Models](/references/base/models): `settings.query.filter`, `settings.query.limit`, and hidden properties
- [Building a CRUD API](/guides/tutorials/building-a-crud-api): filters in a complete endpoint
