---
title: Pro Tips & Edge Cases
description: Practical tips and common edge cases for IGNIS filters
difficulty: intermediate
---

# Pro Tips & Edge Cases

A filter can return the wrong rows even when every operator name looks right. Watch for these behaviors when writing filters.

## `NOT IN` and `!=` silently exclude `NULL`

This is SQL three-valued logic, not an IGNIS quirk. A row whose column is `NULL` never matches `nin`, `ne`, or `neq`, because `NULL <> value` evaluates to UNKNOWN rather than TRUE.

```typescript
{ where: { status: { nin: ['deleted'] } } }
// Rows where status IS NULL are NOT returned

// To include them, add an explicit NULL branch:
{ where: { or: [{ status: { nin: ['deleted'] } }, { status: { is: null } }] } }
```

## Empty arrays are not no-ops

```typescript
{ where: { id: { in: [] } } }   // SQL: WHERE false (matches nothing)
{ where: { id: { nin: [] } } }  // SQL: WHERE true (matches everything)
```

Check input length before building the filter when the array comes from user input:

```typescript
declare function getUserSelectedIds(): string[];

const ids = getUserSelectedIds();
if (ids.length === 0) {
  return []; // early return instead of an accidental WHERE false or WHERE true
}
```

## JSON numeric comparisons need actual JSON numbers (PostgreSQL)

On PostgreSQL, a JSON path extraction returns text and wraps numeric comparisons with `CASE WHEN (...) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (...)::numeric ELSE NULL END`. If the regex fails, the cast yields `NULL` and the row is excluded:

```typescript
// { "priority": "3" } (string): regex matches "3", casts to numeric 3, 3 > 2 matches
{ where: { 'metadata.priority': { gt: 2 } } }

// { "priority": "high" }: regex fails, yields NULL, never matches
{ where: { 'metadata.priority': { gt: 2 } } }
```

Store numbers as JSON numbers (`{ "priority": 3 }`) rather than numeric strings. On SQLite, `json_extract` already returns native JSON types with no numeric cast.

## A missing JSON path is a null-safe miss, not an error

```typescript
// Table: Product, column: metadata jsonb
{ where: { 'metadata.nonexistent.field': 'value' } }
// PostgreSQL: "Product"."metadata" #>> '{"nonexistent","field"}' = 'value'
// SQLite:     json_extract("Product"."metadata", '$."nonexistent"."field"') = 'value'
// No rows match (NULL != 'value'); no exception either
```

## JSON `order` uses `#>` on PostgreSQL

On PostgreSQL, `#>` returns JSONB and preserves the value's type; `where` comparisons use `#>>` (text) instead because sorting needs JSONB's native ordering:

```typescript
// Table: Product, column: metadata jsonb
{ order: ['metadata.priority DESC'] }
// PostgreSQL: ORDER BY "Product"."metadata" #> '{"priority"}' DESC
// SQLite:     ORDER BY json_extract("Product"."metadata", '$."priority"') DESC

// PostgreSQL JSONB sorts ascending as: null < string < number < boolean < array < object
```

## Array operators accept a bare value (PostgreSQL only)

`contains`, `containedBy`, and `overlaps` wrap a non-array operand in a single-element array automatically:

```typescript
{ where: { tags: { contains: ['featured'] } } }
{ where: { tags: { contains: 'featured' } } }
// Equivalent
```

These operators are PostgreSQL-only. SQLite has no array storage class and rejects them with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

## `fields` as an object only supports inclusion

```typescript
{ fields: { id: true, name: true, email: true } }

// Setting a key to `false` does NOT exclude it; the key is ignored.
// To exclude fields, list only the ones you want as an array:
{ fields: ['id', 'name', 'email'] }
```

## Combining multiple array conditions

On PostgreSQL, `contains`, `containedBy`, and `overlaps` compose as separate keys under an implicit AND:

```typescript
import { productRepository } from '#src/repositories';

await productRepository.find({
  filter: {
    where: {
      categories: { contains: ['electronics', 'portable'] },          // must have all
      tags: { containedBy: ['new', 'sale', 'featured', 'popular'] }, // must be a subset
      suppliers: { overlaps: ['supplier-a', 'supplier-b'] },         // at least one match
    },
  },
});
```

## Chunk very large `in` arrays

PostgreSQL has no hard `IN`-list limit, but multi-thousand-element arrays are worth chunking for query-plan and payload-size reasons.

Every chunk needs its own `limit`. `find()` fills in `filter.limit ?? settings.query.limit.default ?? 10`, so a chunk without one returns at most 10 rows and silently drops the rest:

```typescript
import { repository } from '#src/repositories';

declare function getLargeIdList(): string[];

const allIds = getLargeIdList(); // e.g. 5000 IDs
const chunkSize = 500;
const results = [];

for (let i = 0; i < allIds.length; i += chunkSize) {
  const chunk = allIds.slice(i, i + chunkSize);
  const rows = await repository.find({
    // Without `limit`, this chunk returns 10 rows, not 500.
    filter: { where: { id: { in: chunk } }, limit: chunkSize },
  });
  results.push(...rows);
}
```

> [!WARNING]
> Keep `chunkSize` at or below the model's `settings.query.limit.max`. That ceiling defaults to `1000`, and an explicit `limit` above it throws before running SQL. Raise it with `@model({ settings: { query: { limit: { max } } } })` when you genuinely need larger chunks. See [Limit ceiling](./fields-order-pagination#limit-ceiling-maxlimit).

## Factor out reusable `where` and pagination fragments

A `filter` is a plain object, so common fragments compose with spreads:

```typescript
import { productRepository } from '#src/repositories';

// Valid `where` for any model that has these two columns
const activeWhere = { status: 'active', deletedAt: { is: null } };

const createPaginationFilter = (page: number, size = 20) => ({
  limit: size,
  skip: (page - 1) * size,
});

const products = await productRepository.find({
  filter: {
    where: { ...activeWhere, category: 'electronics' },
    ...createPaginationFilter(3),
  },
});
```

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Debug what a filter compiles to](./application-usage#debug-what-a-filter-compiles-to): `buildQuery`, and why `options.log` ignores reads
- [Use Case Gallery](./use-cases): full runnable filters, including date-range and multi-condition examples
- [JSON Filtering](./json-filtering): full JSON path operator reference for PostgreSQL and SQLite
