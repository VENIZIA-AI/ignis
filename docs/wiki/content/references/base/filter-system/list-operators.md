---
title: List Operators
description: Operators for matching values against arrays or subqueries
difficulty: intermediate
---

# List Operators

List operators match a field against a set of candidate values or a SQL subquery.

| Operator | SQL | Meaning |
|---|---|---|
| `in` | `IN` | Value matches any item in the array |
| `inq` | `IN` | Alias for `in` |
| `nin` | `NOT IN` | Value matches no item in the array |
| `inSql` | `IN (subquery)` | Value appears in a Drizzle SQL subquery (server code only) |
| `ninSql` | `NOT IN (subquery)` | Value does not appear in a Drizzle SQL subquery (server code only) |

## in / inq

```typescript
// filter.where value
const where = { status: { in: ['active', 'pending', 'review'] } };
// SQL: WHERE "status" IN ('active', 'pending', 'review')
```

`in` and `inq` are the same operator under two names.

**Edge cases:**
- `{ in: [] }` (empty array) matches no rows (`WHERE false`).
- `{ in: 'value' }` (non-array operand) falls back to `=`.
- `{ in: null }` falls back to `= NULL` (not `IS NULL`) and matches no rows. Use `is` or `eq` for null checks.

## nin

```typescript
// filter.where value
const where = { status: { nin: ['deleted', 'archived', 'banned'] } };
// SQL: WHERE "status" NOT IN ('deleted', 'archived', 'banned')
```

`NOT IN` excludes rows where the column is `NULL`.

**Edge cases:**
- Include `NULL` rows with an explicit `or` branch: `{ or: [{ status: { nin: ['deleted', 'archived'] } }, { status: { is: null } }] }`.
- `{ nin: [] }` (empty array) matches all rows (`WHERE true`).
- `{ nin: 'value' }` (non-array operand) falls back to `!=`.
- `{ nin: null }` falls back to `!= NULL` (not `IS NOT NULL`) and matches no rows.

## inSql / ninSql (subquery)

To filter rows whose column appears in another table, pass a Drizzle subquery instead of fetching an ID list first:

```typescript
import { orderRepository } from '#src/repositories';
import { tagTable } from '#src/schemas';
import { sql } from 'drizzle-orm';

const label = 'priority';
const taggedOrders = sql`SELECT ${tagTable.orderId} FROM ${tagTable} WHERE ${tagTable.label} = ${label}`;

const orders = await orderRepository.find({
  filter: { where: { id: { inSql: taggedOrders } } },
});
// WHERE "order"."id" in (SELECT "tag"."order_id" FROM "tag" WHERE "tag"."label" = $1)
```

The database runs one query with no intermediate ID list and no list-size cap. `inSql` and `ninSql` work wherever `where` is accepted: `find`, `findOne`, `count`, updates, deletes, nested `and`/`or` groups, and merged with the default filter.

- **Server code only.** `Subquery.build` checks `isSQLWrapper` (an object with a `getSQL` function) and throws HTTP `400` otherwise. Bind values through `${...}` template placeholders; strings and JSON payloads cannot carry a subquery.
- **Single-column subquery.** The subquery must return one column compatible with the filtered key's column.
- **Empty subquery.** Matches no rows under `inSql` and all rows under `ninSql`.
- **`ninSql` and `NULL`.** If the subquery returns any `NULL`, SQL `NOT IN` matches no rows. Add `WHERE ... IS NOT NULL` inside the subquery when the column is nullable.
- **Relational only.** Typesense and Meilisearch reject both `inSql` and `ninSql` with `SearchErrors.UNSUPPORTED_OPERATOR` (HTTP `400`).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Array Operators](./array-operators): `contains`, `containedBy`, and `overlaps` match array columns rather than scalar lists
- [Quick Reference](./quick-reference): every operator on one page
