---
title: Filter Operators
description: Every relational where operator, PostgreSQL vs SQLite differences, edge cases, empty groups, nesting limits, and security notes.
difficulty: intermediate
---

# Filter Operators

All relational `where` operators with their SQL behavior, dialect differences, and traps. For JSON path keys (`'column.path'`), see [JSON Filtering](./json-filtering).

```typescript
const users = await userRepository.find({
  filter: {
    where: {
      status: { in: ['active', 'pending'] },
      age: { between: [18, 65] },
      email: { ilike: '%@example.com' },
      deletedAt: null,
      or: [{ role: 'admin' }, { tags: { overlaps: ['staff'] } }],
    },
    limit: 20,
  },
});
```

> [!WARNING] An undefined value removes its condition
> A `where` key whose value is `undefined` is dropped, so `updateBy` and `deleteBy` can write more rows than you meant. Check each value first; see [Filter System Overview](./).

## Comparison operators

| Operator | SQL | Edge cases |
| --- | --- | --- |
| `eq` | `=` / `IS NULL` | Bare `{ field: 'a' }` is identical. `{ eq: null }` becomes `IS NULL`. Bare `{ field: [1, 2] }` compiles to `IN`; bare `{ field: [] }` becomes `WHERE false`. Explicit `{ eq: [1, 2] }` compares to an array value instead of `IN`. |
| `ne` / `neq` | `<>` / `IS NOT NULL` | `neq` aliases `ne`. `{ ne: null }` becomes `IS NOT NULL`. Three-valued logic excludes `NULL` rows; add `{ or: [{ field: { ne: value } }, { field: null }] }` to include them. |
| `gt`, `gte`, `lt`, `lte` | `>`, `>=`, `<`, `<=` | Numbers, dates, and strings (lexicographic). Combine in one object (`{ age: { gte: 18, lt: 65 } }`). Passing `null` binds `NULL` and matches no rows; use `is` or `exists` for null checks. |

### SQL operands

In server code, an operator operand (such as an `eq` value or an `in` item) may be a Drizzle `sql` fragment. Requests cannot send SQL fragments.

`FilterBuilder` wraps every SQL-holding condition as ``(${condition}\n)`` so a trailing `--` comment cannot swallow the rest of the query and inner `OR` stays grouped. Plain values, `Column`, `Param`, `Placeholder`, and `inSql`/`ninSql` emit unchanged.

## Null operators

| Operator | SQL | Edge cases |
| --- | --- | --- |
| `is` | `IS NULL` / `=` | Bare `{ deletedAt: null }` is identical to `{ deletedAt: { is: null } }`. Non-null values compile to `=`. |
| `isn` | `IS NOT NULL` / `<>` | Non-null values compile to `<>` and exclude `NULL` rows (three-valued logic). |
| `exists` | `IS NOT NULL` / `IS NULL` | Only literal `false` emits `IS NULL`. Every other value (including `0` or a string) emits `IS NOT NULL`. |
| `notExists` | `IS NULL` / `IS NOT NULL` | Exact inverse: only literal `false` emits `IS NOT NULL`. |

Both `exists` and `notExists` work on JSON path keys such as `{ 'metadata.score': { exists: true } }`.

## List operators

| Operator | SQL | Edge cases |
| --- | --- | --- |
| `in` / `inq` | `IN` | `inq` aliases `in`. `{ in: [] }` becomes `WHERE false`. Non-array falls back to `=`; `{ in: null }` becomes `= NULL` (matches no rows). |
| `nin` | `NOT IN` | Excludes `NULL` rows; add `{ or: [{ status: { nin: [...] } }, { status: { is: null } }] }` to keep them. `{ nin: [] }` becomes `WHERE true`. Non-array falls back to `<>`; `{ nin: null }` becomes `<> NULL` (matches no rows). |
| `inSql` | `IN (subquery)` | Server code only (see below). Empty subquery matches no rows. |
| `ninSql` | `NOT IN (subquery)` | Server code only (see below). Empty subquery matches all rows. Any `NULL` returned by the subquery makes `NOT IN` match no rows; add `WHERE ... IS NOT NULL` inside it. |

### `inSql` and `ninSql` rules

```typescript
import { orderRepository } from '#src/repositories';
import { tagTable } from '#src/schemas';
import { sql } from 'drizzle-orm';

const label = 'priority';
const taggedOrders = sql`SELECT ${tagTable.orderId} FROM ${tagTable} WHERE ${tagTable.label} = ${label}`;

const orders = await orderRepository.find({
  filter: { where: { id: { inSql: taggedOrders } }, limit: 50 },
});
```

- `Subquery.build` requires a Drizzle SQL wrapper (`isSQLWrapper`) and throws HTTP `400` otherwise. Bind values via `${...}`; strings and JSON payloads cannot carry a subquery.
- Return a single column matching the filtered column type.
- Typesense and Meilisearch reject `inSql` and `ninSql` with `SearchErrors.UNSUPPORTED_OPERATOR` (HTTP `400`).

## Range operators

| Operator | SQL | Meaning |
| --- | --- | --- |
| `between` | `BETWEEN ... AND ...` | Inclusive `[min, max]` |
| `notBetween` | `NOT ... BETWEEN ... AND ...` | Strictly outside `[min, max]` |

- **2-element tuple required.** Any other shape throws `[PostgresQueryOperators|SqliteQueryOperators][BETWEEN|NOT_BETWEEN] Invalid value: expected array of 2 elements, got ...`.
- **PostgreSQL JSON paths fail earlier.** `QueryOperators.hasNumericComparison` throws `[QueryOperators][hasNumericComparison] Invalid '<op>' value | Expected: [min, max] | Got: ...`.
- **Nulls and inverted bounds.** A `NULL` column matches neither operator. If either bound is `null` or `min > max`, zero rows match.
- **Dates and timestamps.** Each bound may be an ISO 8601 string or epoch milliseconds; an unparseable bound returns HTTP `400`. See [Timestamp and date values](./#timestamp-and-date-values).

## Pattern matching operators

| Operator | PostgreSQL | SQLite | Edge cases |
| --- | --- | --- | --- |
| `like` | `LIKE` (collation, case-sensitive by default) | `LIKE` (ASCII case-insensitive) | `null` operand becomes `LIKE NULL` (matches no rows). Non-ASCII still needs ICU on SQLite. |
| `nlike` | `NOT LIKE` | `NOT LIKE` | Excludes `NULL` rows. |
| `ilike` | `ILIKE` | `LIKE` | Maps directly to `LIKE` on SQLite (ASCII case-insensitive). |
| `nilike` | `NOT ILIKE` | `NOT LIKE` | Excludes `NULL` rows. |
| `regexp` | `~` (case-sensitive POSIX) | HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`) | Escape backslashes (`'\\d'`). No regex shape validation. |
| `iregexp` | `~*` (case-insensitive POSIX) | HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`) | Same as `regexp`. SQLite defines no `regexp()` function and libsql registers none. |

`%` matches zero or more characters; `_` matches exactly one character.

## Logical operators

| Form | Shape | SQL behavior |
| --- | --- | --- |
| Implicit AND | `{ status: 'active', role: 'admin' }` | `AND` between keys |
| Explicit AND | `{ and: [...] }` | `AND` between clauses. **`{ and: [] }`** is dropped (vacuously `TRUE`). |
| OR | `{ or: [...] }` | `OR` between clauses. **`{ or: [] }`** emits `WHERE false` (vacuously `FALSE`, safe for empty permission lists). |
| NOT | `{ field: { not: ... } }` | Negates a bare value or nested operator object (`{ views: { not: { gt: 100 } } }`). |

Top-level keys AND-compose with `or`: `{ status: 'active', or: [{ role: 'admin' }, { role: 'moderator' }] }`.

### Nesting depth limit

On request schemas, `WhereDepthGuard` checks `and`/`or` nesting before Zod parses. A flat `where` has depth `1`, and each nested `and` or `or` adds `1`.

The default limit is `DEFAULT_MAX_WHERE_DEPTH = 20` (override via `limits.whereDepth` in `QuerySchemaFactory.build`). Deeper payloads fail with HTTP `422` (`invalid_union`); the message `where is nested deeper than 20 levels` sits inside the nested union errors.

## Array operators (PostgreSQL only)

SQLite has no array storage class and rejects `contains`, `containedBy`, and `overlaps` with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

| Operator | PostgreSQL | Empty array SQL | Result when empty |
| --- | --- | --- | --- |
| `contains` | `@>` | `WHERE true` | Returns all rows |
| `containedBy` | `<@` | `WHERE "col" = '{}'` | Returns only empty-array rows |
| `overlaps` | `&&` | `WHERE false` | Returns no rows |

- **Single-value wrap.** `{ contains: 'featured' }` wraps to `{ contains: ['featured'] }`.
- **Empty column subset.** A column holding `[]` always matches a non-empty `containedBy` operand.
- **Type-cast quirk.** The cast depends only on `typeof value[0]`: `'number'` or `'boolean'` omits casting; anything else casts both sides to `::text[]`. Keep operand arrays homogeneous (`[1, 'a']` omits `::text[]`, while `['a', 1]` casts both sides).
- **Security.** Every element is bound as a query parameter; only the operator token (`@>`, `<@`, or `&&`) is raw SQL.

## See also

- [Filter System Overview](./) - The `filter` shape, timestamp parsing, and validation rules
- [JSON Filtering](./json-filtering) - Operators on `'column.path'` JSON keys
- [Fields, Ordering & Pagination](./fields-order-pagination) - `fields`, `order`, `limit`, and `skip`
