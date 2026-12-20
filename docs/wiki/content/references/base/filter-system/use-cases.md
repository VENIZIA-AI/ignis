---
title: Use Case Gallery
description: Real-world filter examples with corresponding PostgreSQL SQL
difficulty: intermediate
---

# Use Case Gallery

Runnable `filter` objects paired with the PostgreSQL SQL `FilterBuilder` emits. Copy the shape closest to your query. For operator details, start at the [Filter System Overview](./).

> [!NOTE]
> Every `find()` emits a `LIMIT`. A filter that omits `limit` gets `settings.query.limit.default ?? 10`, so examples below without `limit` still return at most 10 rows. See [Default limit resolution](./fields-order-pagination#default-limit-resolution).

The SQL under each example is the real output of `PostgresFilterBuilder` and Drizzle's PostgreSQL dialect for a sample schema with snake_case column names, split over lines for reading. Values are bound as `$n` parameters and listed on the `params` line. Whenever `order` is given and the table has an `id` column, a trailing `"id" asc` is added as the tie-breaker. A read without `fields` selects every column, written out one by one. SQLite rejects array operators (`contains`, `containedBy`, `overlaps`) and `regexp`/`iregexp` with HTTP `501`, maps `ilike`/`nilike` to `LIKE`/`NOT LIKE`, and uses `json_extract` for JSON paths without numeric casting.

## Shared example declarations

Later snippets assume these repositories and types are declared in your app:

```typescript
import type {
  documentTable,
  eventTable,
  orderTable,
  productTable,
  recordTable,
  taskTable,
  userTable,
} from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import type { TTableObject } from '@venizia/ignis-connectors/relational';

type TDocumentSchema = TTableObject<typeof documentTable>;
type TProductSchema = TTableObject<typeof productTable>;
type User = TTableObject<typeof userTable>;

declare const repository: DefaultCRUDRepository<typeof recordTable>;
declare const productRepository: DefaultCRUDRepository<typeof productTable>;
declare const userRepository: DefaultCRUDRepository<typeof userTable>;
declare const taskRepository: DefaultCRUDRepository<typeof taskTable>;
declare const eventRepository: DefaultCRUDRepository<typeof eventTable>;
declare const orderRepository: DefaultCRUDRepository<typeof orderTable>;
declare const documentRepository: DefaultCRUDRepository<typeof documentTable>;
declare const currentUserId: string;
declare const currentUser: User & { role: string; teamIds: string[] };
```

## Soft delete

Return only non-deleted rows, or only soft-deleted ones.

```typescript
// Active (non-deleted) records
const activeRecords = await repository.find({
  filter: { where: { deletedAt: { is: null } } },
});
// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Record"
// where "Record"."deleted_at" is null
// limit $1
// params: [10]

// Only soft-deleted records
const deletedRecords = await repository.find({
  filter: { where: { deletedAt: { isn: null } } },
});
// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Record"
// where "Record"."deleted_at" is not null
// limit $1
// params: [10]
```

`is` and `isn` against a nullable timestamp avoid a separate `deleted: boolean` column.

If every query on a model should exclude deleted rows, configure `settings.query.filter` once instead of repeating it. See [Default Filter](./default-filter).

## E-commerce product search

Filter by price range, stock, and status, sorted and paged for a listing page.

```typescript
const products = await productRepository.find({
  filter: {
    where: {
      category: 'electronics',
      price: { between: [100, 500] },
      quantity: { gt: 0 },
      status: 'active',
    },
    order: ['rating DESC', 'reviewCount DESC'],
    fields: ['id', 'name', 'price', 'rating', 'imageUrl'],
    limit: 24,
  },
});

// SQL (PostgreSQL; values are bound as $n parameters):
// select "id", "name", "price", "rating", "image_url"
// from "Product"
// where ("Product"."category" = $1 and "Product"."price" between $2 and $3 and "Product"."quantity" > $4 and "Product"."status" = $5)
// order by "Product"."rating" desc, "Product"."review_count" desc, "Product"."id" asc
// limit $6
// params: ["electronics", 100, 500, 0, "active", 24]
```

Four `where` keys AND-compose automatically; no explicit `and` is needed for a flat condition list.

## Admin dashboard: recent users

Find users created in the last 30 days, excluding banned or suspended accounts, with a verified email.

```typescript
const thirtyDaysAgo = new Date();
thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

const recentUsers = await userRepository.find({
  filter: {
    where: {
      createdAt: { gte: thirtyDaysAgo },
      status: { nin: ['banned', 'suspended'] },
      emailVerifiedAt: { isn: null },
    },
    order: ['createdAt DESC'],
    fields: ['id', 'email', 'name', 'createdAt', 'status'],
    limit: 50,
  },
});

// SQL (PostgreSQL; values are bound as $n parameters):
// select "id", "email", "name", "created_at", "status"
// from "User"
// where ("User"."created_at" >= $1 and "User"."status" not in ($2, $3) and "User"."email_verified_at" is not null)
// order by "User"."created_at" desc, "User"."id" asc
// limit $4
// params: ["2026-11-20T00:00:00.000Z", "banned", "suspended", 50]
// (transcript run with thirtyDaysAgo = 2026-11-20T00:00:00.000Z)
```

`nin` on `status` silently drops any row where `status` is `NULL`. See [Tips & Edge Cases](./tips) before using it on a nullable column.

## Multi-tenant isolation at the call site

`settings.query.filter` (see [Default Filter](./default-filter)) enforces a tenant scope at the model level. Use the helper below when tenant isolation is a caller concern rather than a per-model constant.

```typescript
import type { TFilter } from '@venizia/ignis-filter';

const getTenantProducts = (tenantId: string, filter: TFilter<TProductSchema>) =>
  productRepository.find({
    filter: {
      ...filter,
      where: { ...filter.where, tenantId, deletedAt: { is: null } },
    },
  });

await getTenantProducts('tenant-abc', {
  where: { category: 'electronics' },
  order: ['createdAt DESC'],
  limit: 20,
});

// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Product"
// where ("Product"."category" = $1 and "Product"."tenant_id" = $2 and "Product"."deleted_at" is null)
// order by "Product"."created_at" desc, "Product"."id" asc
// limit $3
// params: ["electronics", "tenant-abc", 20]
```

This is a plain object spread, not `mergeFilter`'s narrowing merge. `tenantId` and `deletedAt` overwrite same-named keys from `filter.where` because they are spread last.

## Task management: priority tags

Load open tasks assigned to the current user that carry an urgent or high-priority tag, with the parent project included.

```typescript
const priorityTasks = await taskRepository.find({
  filter: {
    where: {
      status: { nin: ['completed', 'cancelled'] },
      tags: { overlaps: ['urgent', 'high-priority'] },
      assigneeId: currentUserId,
    },
    order: ['dueDate ASC', 'createdAt ASC'],
    include: [{ relation: 'project' }],
  },
});

// SQL (PostgreSQL, abridged where marked with "..."; values are bound as $n parameters).
// One statement: the Task read is a derived table, and `project` is a correlated subquery that returns its row as JSON.
// select "__ignis_a0"."__ignis_c0_0", ..., "__ignis_a0"."__ignis_c0_6",
//   ((select json_build_array("__ignis_a1"."__ignis_c1_0", ...)
//     from (select "Project"."id" as "__ignis_c1_0", ... from "Project"
//           where ("Project"."id" = "__ignis_a0"."__ignis_k0_0") limit $1) as "__ignis_a1"))::text
// from (select "Task"."id" as "__ignis_c0_0", ... from "Task"
//       where (("Task"."status" not in ($2, $3)
//         and "Task"."tags"::text[] && ARRAY[$4, $5]::text[]
//         and "Task"."assignee_id" = $6))
//       order by "Task"."due_date" asc, "Task"."created_at" asc, "Task"."id" asc
//       limit $7) as "__ignis_a0"
// order by "__ignis_a0"."__ignis_o0_0" asc, "__ignis_a0"."__ignis_o0_1" asc, "__ignis_a0"."__ignis_o0_2" asc
// params: [1, "completed", "cancelled", "urgent", "high-priority", "user-123", 10]
```

`include` runs in the same statement: each relation is a correlated subquery that returns its rows as JSON (`json_build_array` and `array_to_json` on PostgreSQL, `json_array` and `json_group_array` on SQLite), not a SQL `JOIN` and not a second query. A to-many relation without its own `limit` gets its model's default limit (10 unless `settings.query.limit.default` says otherwise). See [Relations & Includes](../repositories/relations).

## Date range queries

Query a closed window (a specific week) or a rolling window (the last 7 days).

```typescript
const startOfWeek = new Date('2024-12-29');
const endOfWeek = new Date('2025-01-04');

const weekEvents = await eventRepository.find({
  filter: {
    where: { eventDate: { between: [startOfWeek, endOfWeek] } },
    order: ['eventDate ASC'],
  },
});
// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Event"
// where "Event"."event_date" between $1 and $2
// order by "Event"."event_date" asc, "Event"."id" asc
// limit $3
// params: ["2024-12-29T00:00:00.000Z", "2025-01-04T00:00:00.000Z", 10]
```

```typescript
const sevenDaysAgo = new Date();
sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

const recentOrders = await orderRepository.find({
  filter: {
    where: {
      createdAt: { gte: sevenDaysAgo },
      status: { in: ['completed', 'shipped'] },
      total: { gte: 100 },
    },
    order: ['total DESC'],
    limit: 100,
  },
});
// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Order"
// where ("Order"."created_at" >= $1 and "Order"."status" in ($2, $3) and "Order"."total" >= $4)
// order by "Order"."total" desc, "Order"."id" asc
// limit $5
// params: ["2026-12-13T00:00:00.000Z", "completed", "shipped", 100, 100]
// (transcript run with sevenDaysAgo = 2026-12-13T00:00:00.000Z)
```

`between` requires exactly two elements; `FilterBuilder` throws on any other array length.

JSON requests cannot send a `Date`, so HTTP callers send strings or epoch milliseconds instead (see [Timestamp and date values](./#timestamp-and-date-values)):

```json
{ "where": { "eventDate": { "between": ["2024-12-29", "2025-01-04T23:59:59Z"] } } }
```

## Inventory low-stock alert

Find active products at or under a reorder threshold, flagged critical below 5 units or fast-moving stock at 10 or fewer.

```typescript
const lowStockProducts = await productRepository.find({
  filter: {
    where: {
      status: 'active',
      quantity: { lte: 10 },
      'metadata.reorderPoint': { isn: null },
      or: [
        { quantity: { lt: 5 } }, // Critical: below 5
        { and: [{ quantity: { lte: 10 } }, { 'metadata.fastMoving': true }] },
      ],
    },
    order: ['quantity ASC'],
    fields: ['id', 'name', 'quantity', 'metadata'],
  },
});

// SQL (PostgreSQL; values are bound as $n parameters):
// select "id", "name", "quantity", "metadata"
// from "Product"
// where ("Product"."status" = $1 and "Product"."quantity" <= $2 and "Product"."metadata" #>> '{"reorderPoint"}' is not null and ("Product"."quantity" < $3 or ("Product"."quantity" <= $4 and "Product"."metadata" #>> '{"fastMoving"}' = $5)))
// order by "Product"."quantity" asc, "Product"."id" asc
// limit $6
// params: ["active", 10, 5, 10, true, 10]
```

`FilterBuilder` recurses through logical groups, so nesting is not limited to one level (HTTP requests are capped at depth `20` by `WhereDepthGuard`).

## Complex authorization filter

Admins see everything; other users see only rows they own, public rows, or rows shared with them.

```typescript
import type { TWhere } from '@venizia/ignis-filter';

const getAuthorizedFilter = (
  user: User & { role: string; teamIds: string[] },
): TWhere<TDocumentSchema> => {
  if (user.role === 'admin') {
    return { deletedAt: { is: null } };
  }

  return {
    deletedAt: { is: null },
    or: [
      { ownerId: user.id },
      { isPublic: true },
      { sharedWithTeams: { overlaps: user.teamIds } },
      { sharedWithUsers: { contains: [user.id] } },
    ],
  };
};

const documents = await documentRepository.find({
  filter: { where: getAuthorizedFilter(currentUser), order: ['updatedAt DESC'], limit: 100 },
});

// SQL (regular user; PostgreSQL, values bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Document"
// where ("Document"."deleted_at" is null and ("Document"."owner_id" = $1 or "Document"."is_public" = $2 or "Document"."shared_with_teams"::text[] && ARRAY[$3, $4]::text[] or "Document"."shared_with_users"::text[] @> ARRAY[$5]::text[]))
// order by "Document"."updated_at" desc, "Document"."id" asc
// limit $6
// params: ["user-123", true, "team-1", "team-2", "user-123", 100]
```

A plain TypeScript function builds the `where` object by branching on role. A filter is data, not a DSL with control flow.

## Full-text search with metadata

Assemble a `where` clause from optional caller input, adding each condition only when supplied.

```typescript
import type { TWhere } from '@venizia/ignis-filter';

const searchProducts = async (
  query: string,
  filters: { minRating?: number; maxPrice?: number; categories?: string[] },
) => {
  const where: TWhere<TProductSchema> = { status: 'active', deletedAt: { is: null } };

  if (query) {
    where.or = [
      { name: { ilike: `%${query}%` } },
      { description: { ilike: `%${query}%` } },
      { 'metadata.keywords': { ilike: `%${query}%` } },
    ];
  }
  if (filters.minRating) where.rating = { gte: filters.minRating };
  if (filters.maxPrice) where.price = { lte: filters.maxPrice };
  if (filters.categories?.length) where.categories = { contains: filters.categories };

  return productRepository.find({
    filter: { where, order: ['rating DESC', 'createdAt DESC'], limit: 50 },
  });
};

// searchProducts('wireless', { minRating: 4, maxPrice: 200, categories: ['electronics'] })
//
// SQL (PostgreSQL; values are bound as $n parameters):
// select <every column of the table, listed one by one>
// from "Product"
// where ("Product"."status" = $1 and "Product"."deleted_at" is null and ("Product"."name" ilike $2 or "Product"."description" ilike $3 or "Product"."metadata" #>> '{"keywords"}' ilike $4) and "Product"."rating" >= $5 and "Product"."price" <= $6 and "Product"."categories"::text[] @> ARRAY[$7]::text[])
// order by "Product"."rating" desc, "Product"."created_at" desc, "Product"."id" asc
// limit $8
// params: ["active", "%wireless%", "%wireless%", "%wireless%", 4, 200, "electronics", 50]
```

`ilike` reaches into a JSON path (`'metadata.keywords'`) the same way it reaches a top-level column.

## Everything at once

Combine every operator family, a JSON path, a three-way `or`, and a scoped relation include in one `TFilter`.

```typescript
import type { TFilter } from '@venizia/ignis-filter';

const massiveFilter: TFilter<TProductSchema> = {
  where: {
    status: 'active',
    deletedAt: { is: null },
    price: { gte: 50, lte: 500 },
    quantity: { gt: 0 },
    tags: { contains: ['electronics', 'portable'] },
    'metadata.priority': { gte: 3 },
    'metadata.features.wireless': true,
    or: [
      { rating: { gte: 4.5 } },
      {
        and: [
          { isFeatured: true },
          { 'metadata.promotion.active': true },
          { 'metadata.promotion.discount': { gte: 20 } },
        ],
      },
      { createdAt: { gte: new Date('2024-12-01') }, 'metadata.isNewArrival': true },
    ],
    category: { nin: ['discontinued', 'recalled'] },
    suppliers: { overlaps: ['supplier-a', 'supplier-b'] },
  },
  fields: ['id', 'name', 'price', 'rating', 'tags', 'metadata'],
  order: ['metadata.priority DESC', 'rating DESC', 'createdAt DESC'],
  limit: 20,
  skip: 0,
  include: [
    { relation: 'category' },
    { relation: 'reviews', scope: { where: { rating: { gte: 4 } }, order: ['createdAt DESC'], limit: 5 } },
  ],
};

const products = await productRepository.find({ filter: massiveFilter });

// SQL of the read without `include` (PostgreSQL; values are bound as $n parameters):
// select "id", "name", "price", "rating", "tags", "metadata"
// from "Product"
// where ("Product"."status" = $1 and "Product"."deleted_at" is null and "Product"."price" >= $2 and "Product"."price" <= $3 and "Product"."quantity" > $4 and "Product"."tags"::text[] @> ARRAY[$5, $6]::text[] and CASE WHEN ("Product"."metadata" #>> '{"priority"}') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN ("Product"."metadata" #>> '{"priority"}')::numeric ELSE NULL END >= $7 and "Product"."metadata" #>> '{"features","wireless"}' = $8 and ("Product"."rating" >= $9 or ("Product"."is_featured" = $10 and "Product"."metadata" #>> '{"promotion","active"}' = $11 and CASE WHEN ("Product"."metadata" #>> '{"promotion","discount"}') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN ("Product"."metadata" #>> '{"promotion","discount"}')::numeric ELSE NULL END >= $12) or ("Product"."created_at" >= $13 and "Product"."metadata" #>> '{"isNewArrival"}' = $14)) and "Product"."category" not in ($15, $16) and "Product"."suppliers"::text[] && ARRAY[$17, $18]::text[])
// order by "Product"."metadata" #> '{"priority"}' DESC, "Product"."rating" desc, "Product"."created_at" desc, "Product"."id" asc
// limit $19
// params: ["active", 50, 500, 0, "electronics", "portable", 3, true, 4.5, true, true, 20, "2024-12-01T00:00:00.000Z", true, "discontinued", "recalled", "supplier-a", "supplier-b", 20]
//
// The two `include` entries wrap this read as a derived table with one correlated subquery each, the way the Task example above shows.
// Those subqueries were not run for this page.
```

`'metadata.priority': { gte: 3 }` gets the numeric `CASE` cast because its operand is a number. `'metadata.isNewArrival': true` compares as text. See [Tips & Edge Cases](./tips) for the casting rule.

`"Product"."metadata"` carries the table qualifier just like a plain column in a join. Examples above shorten plain columns to bare names for readability, though both plain columns and JSON paths render qualified.

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Default Filter](./default-filter): model-level scoping instead of call-site spreading
- [Application Usage](./application-usage): how a filter reaches the repository from an HTTP request
- [Tips & Edge Cases](./tips): `NULL` handling, empty-array semantics, and common gotchas
