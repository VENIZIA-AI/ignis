---
title: Filter System
description: Shape a query with which rows, which fields, what order, and how many results to return
difficulty: intermediate
---

# Filter System

`find`, `findOne`, `findEvery` and `findById` take a `filter` object (`findById` takes an `id` and an optional `filter`); `count`, `existsWith`, `updateBy` and `deleteBy` take its `where`. The `filter` selects rows (`where`), columns (`fields`), sort order (`order`), and page size or offset (`limit`, `skip`, `offset`).

The filter vocabulary ships as **`@venizia/ignis-filter`**. Applications using `@venizia/ignis` already get every export re-exported from the core package. Install `@venizia/ignis-filter` directly only when you need the filter language without the server framework, such as in a browser or a Web Worker:

```typescript
import { QueryOperators, Sorts, type TFilter } from '@venizia/ignis-filter';
import { FilterSchema, WhereSchema } from '@venizia/ignis-filter/schemas';
```

On a server, import the schemas from `@venizia/ignis` instead. The subpath schemas carry no OpenAPI metadata, so routes built with them do not emit OpenAPI documentation.

## In one example

`where` filters rows, `fields` picks columns, `order` sorts, and `limit` bounds the result:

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

`postRepository` is a `@repository({ model: Post, dataSource })`-bound repository whose `Post` schema comes from `#src/schemas`. See [Models](/references/base/models) and [Repositories](../repositories/).

```sql
-- Equivalent SQL
SELECT "id", "title", "rating", "published_at"
FROM "post"
WHERE "status" = 'published' AND ("featured" = true OR "rating" >= 4.5)
ORDER BY "rating" DESC, "published_at" DESC, "id" ASC
LIMIT 20
```

## How it works

- **`TFilter` maps directly to SQL.** Each property corresponds to one clause of the generated query.
- **`where` accepts a bare value or an operator object.** A bare value is implicit equality (`null` becomes `IS NULL`, an array becomes `IN`). An operator object uses keys from the operator families below. On a relational column, an object containing any key that is not a valid operator fails with HTTP `400` naming the key and column. On a JSON or custom-type column, an object with no operator keys is compared as a value; to compare an object that happens to contain a key such as `in` or `is`, wrap it as `{ eq: object }`.
- **Multiple `where` keys form an implicit `AND`.** A dot-notation key (`'metadata.path'`) targets a JSON or JSONB column instead of a top-level column and supports the same filter operators on PostgreSQL and SQLite, except the array operators, which do not work on a JSON path (see [Quick Reference](./quick-reference)).
- **A model's `settings.query.filter` merges into every query for that model.** See [Default filter](#default-filter) below.

> [!WARNING] A key whose value is undefined is dropped
> `updateBy` and `deleteBy` with `where: { status, ownerId: undefined }` write every owner's rows with that status, also when the key sits inside `and`. Only a `where` that ends up wholly empty is refused. Check each value before the call.
> `{ eq: undefined }`, an `undefined` item in `inq`, and an `or` clause holding only an `undefined` key match nothing.

| Filter property | SQL equivalent | Purpose |
|---|---|---|
| `where` | `WHERE` | Filter rows by conditions |
| `fields` | `SELECT col1, col2` | Select specific columns |
| `order` | `ORDER BY` | Sort results |
| `limit` | `LIMIT` | Limit the number of results |
| `skip` / `offset` | `OFFSET` | Skip rows for pagination (`skip` wins if both are set) |
| `include` | Correlated subquery in the same statement (no `JOIN`) | Eager-load related rows ([Relations & Includes](../repositories/relations)) |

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
| JSON path | comparison, null, list, range, and pattern operators on `'column.path'` | `{ 'metadata.score': { gt: 80 } }` |

See [Quick Reference](./quick-reference) for one-line lookups of every operator and dialect difference.

### Timestamp and date values

HTTP JSON has no `Date` type. On a relational column that Drizzle maps from a `Date` (`timestamp` and `date` in PostgreSQL, `integer({ mode: 'timestamp' })` and `integer({ mode: 'timestamp_ms' })` in SQLite), the filter builder parses values for bare equality, `eq`, `ne`, `neq`, `gt`, `gte`, `lt`, `lte`, `is`, `isn`, each element of `in`/`inq`/`nin`, non-array operands of `in`/`inq`/`nin` (except `null`), both ends of `between`/`notBetween`, and nested values inside `not`, `and`, and `or`.

| Value | Parsed as |
|---|---|
| `'2026-11-07'` | Midnight UTC of that date |
| `'2026-11-07T10:30Z'`, `'2026-11-07T10:30:00Z'`, `'2026-11-07T17:30:00+07:00'` | That instant (`T` and `Z` or `±HH:mm` required; seconds and fractional seconds are optional) |
| `1794009600000` | Epoch milliseconds (also on SQLite `timestamp` columns stored in seconds) |
| `Date` instance | Itself (unless invalid) |
| `null` | `IS NULL` (or passed through as SQL `NULL` inside a list) |

Anything else fails with HTTP `400` naming the table, column, and accepted forms. Refused values include locale strings (`'11/07/2026'`), words (`'tomorrow'`), invalid calendar dates (`'2026-02-31'`), date-times without a time zone, numeric strings, `NaN`, `Infinity`, `-Infinity`, invalid `Date` instances, booleans, and objects.

At the type level, `TIsoTimestamp` columns also accept `Date` values in `where`. At runtime, however, `DateOperand.isColumn` only converts columns whose Drizzle `dataType` is `'date'`, so columns with a custom driver mapping (such as `isoTimestamp`) or `mode: 'string'` pass string values through unchanged. JSON paths (`'metadata.at'`) read text or numbers and are not converted.

### Fields, order, and pagination

- **`fields`** selects columns as an array or an inclusion-only `{ field: true }` object (`false` is ignored).
- **`order`** takes `'field ASC'` or `'field DESC'` strings, including JSON paths.
- **`limit`**, when omitted, resolves to `query.limit ?? settings.query.limit.default ?? 10`. Explicit values must be non-negative integers (`0` is allowed), and values above `settings.query.limit.max` (default `1000`) throw before the query runs.
- **`skip` and `offset`** both map to SQL `OFFSET`.
- **Hidden columns** are guarded on request filters: `RequestFilterGuard` rejects hidden columns in request `where`, `order`, and `include[].scope` with the same HTTP `400` `Column NOT FOUND` error as unknown columns (JSON paths are checked by their root column). Direct repository calls bypass this guard.
- **Virtual columns** are read-only and cannot be used in `where` or `order`. Referencing one throws HTTP `400` (`Virtual column '<key>' is read-only: it cannot be used in 'where'|'order'`).

### Request validation and unknown keys

`FilterSchema` validates request filter payloads before they reach the repository:

- **`limit`, `offset`, and `skip`** must be non-negative integers. Negative or fractional numbers are rejected.
- **JSON string parsing** catches syntax errors and reports them as a validation issue instead of throwing a 500 `SyntaxError`. The custom text (`filter must be valid JSON` or `where must be valid JSON`) sits inside the nested `errors` of an `invalid_union` issue, so the HTTP `422` body shows only `Invalid input` with code `invalid_union`.
- **Empty strings** parse to `{}` for `filter` and `undefined` for `where`.
- **Nesting depth** is checked by `WhereDepthGuard` (`DEFAULT_MAX_WHERE_DEPTH = 20`) before the recursive `where` schema parses. A flat `where` has depth `1`; each nested `and` or `or` level adds `1`. Deeper payloads fail validation. The text `where is nested deeper than 20 levels` sits inside the nested `errors` of an `invalid_union` issue, so the HTTP `422` body shows only `Invalid input` with code `invalid_union`.
- **Strict keys** reject unknown properties at any depth. A request `filter` allows only `where`, `fields`, `include`, `order`, `limit`, `offset`, and `skip`. An `include` entry allows only `relation` and `scope` (`shouldSkipDefaultFilter` is not on the wire schema). Any other key returns HTTP `422` with code `unrecognized_keys`, and `details.cause` lists each issue's `path` (`root` when empty), `message`, and `code`, plus `expected` and `received` when Zod supplies them:

```bash
# A misspelled "where" key is refused instead of ignored
curl -g 'http://localhost:3000/api/posts?filter={"wher":{"id":1}}'
# 422 { "message": "Unrecognized key: \"wher\"", "normalized": { "code": "unrecognized_keys", ... } }
```

Keys inside `where` are column names checked when the query is built. Search filters follow the same strict-key rule and do not support `include`.

### Default filter

- **Applies automatically.** A model's `settings.query.filter` merges into every read, update, and delete for that model.
- **AND-composes on collision.** When both the default filter and caller filter constrain the same field, IGNIS AND-composes both conditions instead of replacing either one.
- **No caller override.** A caller's `where` can only narrow the default, so a client cannot read rows hidden by soft-delete or visibility defaults. Server code that needs those rows passes `shouldSkipDefaultFilter: true`, which is not exposed on the wire schema. See [Default Filter](./default-filter) for the full collision table.

```typescript
import { postRepository } from '#src/repositories';
import { postTable } from '#src/schemas';
import { BaseEntity, model } from '@venizia/ignis';

@model({
  settings: { query: { filter: { where: { isDeleted: false } } } },
})
export class Post extends BaseEntity<typeof postTable> {
  static override schema = postTable;
}

await postRepository.find({ filter: { where: { status: 'published' } } });
// WHERE "isDeleted" = false AND "status" = 'published'

await postRepository.find({
  filter: { where: { status: 'published' } },
  options: { shouldSkipDefaultFilter: true },
});
// WHERE "status" = 'published'
```

## Operators

Each operator family and filter topic has its own page:

| Page | Covers |
|---|---|
| [Quick Reference](./quick-reference) | Every operator on one page for fast lookup |
| [Comparison Operators](./comparison-operators) | `eq`, `ne`/`neq`, `gt`, `gte`, `lt`, `lte` |
| [Null Operators](./null-operators) | `is`, `isn`, bare `null`, `exists`/`notExists` |
| [List Operators](./list-operators) | `in`/`inq`, `nin`, and subquery operators `inSql`/`ninSql` |
| [Range Operators](./range-operators) | `between`, `notBetween` |
| [Pattern Matching](./pattern-matching) | `like`, `nlike`, `ilike`, `nilike`, `regexp`, `iregexp` |
| [Logical Operators](./logical-operators) | Implicit/explicit `and`, `or`, `not`, empty groups, nesting limit |
| [Array Operators](./array-operators) | `contains`, `containedBy`, `overlaps` (PostgreSQL only) |
| [JSON Filtering](./json-filtering) | Dot-path queries into JSON/JSONB columns (PostgreSQL and SQLite) |
| [Fields, Order & Pagination](./fields-order-pagination) | `fields`, `order`, `limit`/`skip`/`offset`, `settings.query.limit.default` |
| [Default Filter](./default-filter) | `settings.query.filter`, collision/narrowing rules, `shouldSkipDefaultFilter` |
| [Application Usage](./application-usage) | How a filter flows from controller to service to repository |
| [Use Case Gallery](./use-cases) | Real-world filters with generated SQL |
| [Tips & Edge Cases](./tips) | Performance notes and common gotchas |

## See also

- [Repositories](../repositories/): the `find`, `findOne`, `findEvery`, and `findById` verbs that take a `filter`, and the `count`, `existsWith`, `updateBy`, and `deleteBy` verbs that take its `where`
- [Models](/references/base/models): `settings.query.filter` and `settings.properties.hidden`
- [Building a CRUD API](/guides/tutorials/building-a-crud-api): filters in a complete endpoint
- [Quick Reference Card](/references/quick-reference): all IGNIS APIs on one page
