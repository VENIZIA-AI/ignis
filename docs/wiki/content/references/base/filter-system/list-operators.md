---
title: List Operators
description: Operators for matching values against arrays or subqueries
difficulty: intermediate
---

# List Operators

List operators match a field against a candidate array or a SQL subquery.

| Operator | SQL | Meaning |
|---|---|---|
| `in` / `inq` | `IN` | Value matches any item in the array (`inq` is an alias for `in`) |
| `nin` | `NOT IN` | Value matches no item in the array |
| `inSql` | `IN (subquery)` | Value appears in a Drizzle SQL subquery (server code only) |
| `ninSql` | `NOT IN (subquery)` | Value does not appear in a Drizzle SQL subquery (server code only) |

## `in` / `inq`

```typescript
const where = { status: { in: ['active', 'pending', 'review'] } };
// SQL: WHERE "status" IN ('active', 'pending', 'review')
```

- `{ in: [] }` matches no rows (`WHERE false`).
- `{ in: 'value' }` (non-array) falls back to `=`.
- `{ in: null }` falls back to `= NULL` (not `IS NULL`) and matches no rows. Use `is` or `eq` for null checks.

## `nin`

```typescript
const where = { status: { nin: ['deleted', 'archived', 'banned'] } };
// SQL: WHERE "status" NOT IN ('deleted', 'archived', 'banned')
```

- `NOT IN` excludes rows where the column is `NULL`. Add an explicit branch to keep them: `{ or: [{ status: { nin: ['deleted', 'archived'] } }, { status: { is: null } }] }`.
- `{ nin: [] }` matches all rows (`WHERE true`).
- `{ nin: 'value' }` (non-array) falls back to `<>`; `{ nin: null }` falls back to `<> NULL` and matches no rows.

## `inSql` / `ninSql` (subquery)

Pass a Drizzle subquery to filter against another table in one SQL statement without fetching an intermediate ID list:

```typescript
import { orderRepository } from '#src/repositories';
import { tagTable } from '#src/schemas';
import { sql } from 'drizzle-orm';

const label = 'priority';
const taggedOrders = sql`SELECT ${tagTable.orderId} FROM ${tagTable} WHERE ${tagTable.label} = ${label}`;

const orders = await orderRepository.find({
  filter: { where: { id: { inSql: taggedOrders } }, limit: 50 },
});
// WHERE "order"."id" in (SELECT "tag"."order_id" FROM "tag" WHERE "tag"."label" = $1) LIMIT 50
```

- **Server code only.** `Subquery.build` requires a Drizzle SQL wrapper (`isSQLWrapper`) and throws HTTP `400` otherwise. Always bind values through `${...}` template placeholders; strings and JSON payloads cannot carry a subquery.
- **Single-column subquery.** Return one column compatible with the filtered column.
- **Empty subquery.** Matches no rows under `inSql` and all rows under `ninSql`.
- **`ninSql` and `NULL`.** If the subquery returns any `NULL`, SQL `NOT IN` matches no rows. Add `WHERE ... IS NOT NULL` inside the subquery for nullable columns.
- **Relational only.** Typesense and Meilisearch reject `inSql` and `ninSql` with `SearchErrors.UNSUPPORTED_OPERATOR` (HTTP `400`).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Array Operators](./array-operators): `contains`, `containedBy`, and `overlaps` for PostgreSQL array columns
- [Quick Reference](./quick-reference): every operator on one page
