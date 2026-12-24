---
title: Use Case Gallery
description: Real-world filter examples with corresponding PostgreSQL SQL
difficulty: intermediate
---

# Use Case Gallery

Runnable `filter` objects paired with the PostgreSQL SQL `FilterBuilder` emits. For operator rules, start at [Filter System Overview](./).

> [!NOTE]
> Every `find()` emits a `LIMIT`. Omitting `limit` defaults to `settings.query.limit.default ?? 10` rows (see [Default limit resolution](./fields-order-pagination#default-limit-resolution)). Always pass an explicit `limit` on `find()` calls.

SQL comments below show PostgreSQL output with bound `$n` parameters. Whenever `order` is set and the table has an `id` column, a trailing `"id" asc` is appended as a tie-breaker. SQLite rejects array operators (`contains`, `containedBy`, `overlaps`) and `regexp`/`iregexp` with HTTP `501`, maps `ilike`/`nilike` to `LIKE`/`NOT LIKE`, and uses `json_extract` for JSON paths.

## Shared declarations

```typescript
import type {
  documentTable,
  eventTable,
  productTable,
  taskTable,
  userTable,
} from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import type { TTableObject } from '@venizia/ignis-connectors/relational';

type TDocumentSchema = TTableObject<typeof documentTable>;
type TProductSchema = TTableObject<typeof productTable>;
type User = TTableObject<typeof userTable>;

declare const productRepository: DefaultCRUDRepository<typeof productTable>;
declare const userRepository: DefaultCRUDRepository<typeof userTable>;
declare const taskRepository: DefaultCRUDRepository<typeof taskTable>;
declare const eventRepository: DefaultCRUDRepository<typeof eventTable>;
declare const documentRepository: DefaultCRUDRepository<typeof documentTable>;
declare const currentUserId: string;
declare const currentUser: User & { role: string; teamIds: string[] };
```

## E-commerce product search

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
// select "id", "name", "price", "rating", "image_url" from "Product"
// where ("Product"."category" = $1 and "Product"."price" between $2 and $3 and "Product"."quantity" > $4 and "Product"."status" = $5)
// order by "Product"."rating" desc, "Product"."review_count" desc, "Product"."id" asc
// limit $6
// params: ["electronics", 100, 500, 0, "active", 24]
```

## Recent verified users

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
// select "id", "email", "name", "created_at", "status" from "User"
// where ("User"."created_at" >= $1 and "User"."status" not in ($2, $3) and "User"."email_verified_at" is not null)
// order by "User"."created_at" desc, "User"."id" asc
// limit $4
```

`nin` silently excludes rows where `status` is `NULL`. See [Tips & Edge Cases](./tips).

## Multi-tenant isolation at the call site

Use [Default Filter](./default-filter) for model-wide scoping. When tenant isolation is applied per call, always take `tenantId` from the verified session or auth context (never from caller input):

```typescript
import type { TFilter } from '@venizia/ignis-filter';

const getTenantProducts = (opts: { tenantId: string; filter: TFilter<TProductSchema> }) => {
  const { tenantId, filter } = opts;

  return productRepository.find({
    filter: {
      ...filter,
      where: { ...filter.where, tenantId, deletedAt: { is: null } },
      limit: filter.limit ?? 20,
    },
  });
};

await getTenantProducts({
  tenantId: 'tenant-abc',
  filter: { where: { category: 'electronics' }, order: ['createdAt DESC'], limit: 20 },
});
```

Because `tenantId` and `deletedAt` are spread last, they overwrite same-named keys in `filter.where` (unlike `mergeFilter`, which AND-composes collisions).

## Tasks with array overlap and relation include

```typescript
const priorityTasks = await taskRepository.find({
  filter: {
    where: {
      status: { nin: ['completed', 'cancelled'] },
      tags: { overlaps: ['urgent', 'high-priority'] },
      assigneeId: currentUserId,
    },
    order: ['dueDate ASC', 'createdAt ASC'],
    limit: 20,
    include: [{ relation: 'project' }],
  },
});
```

`include` runs in the same SQL statement as a correlated subquery returning JSON (`json_build_array`/`array_to_json` on PostgreSQL; `json_array`/`json_group_array` on SQLite), not a `JOIN` and not a second round trip. A to-many relation without `scope.limit` uses the related model's `settings.query.limit.default ?? 10`; an explicit `scope.limit` has no ceiling. See [Relations & Includes](../repositories/relations).

## Date range queries

```typescript
const startOfWeek = new Date('2024-12-29');
const endOfWeek = new Date('2025-01-04');

const weekEvents = await eventRepository.find({
  filter: {
    where: { eventDate: { between: [startOfWeek, endOfWeek] } },
    order: ['eventDate ASC'],
    limit: 50,
  },
});
// where "Event"."event_date" between $1 and $2
// order by "Event"."event_date" asc, "Event"."id" asc
// limit $3
```

HTTP JSON callers send ISO 8601 strings or epoch milliseconds instead of `Date` instances (see [Timestamp and date values](./#timestamp-and-date-values)):

```json
{ "where": { "eventDate": { "between": ["2024-12-29", "2025-01-04T23:59:59Z"] } } }
```

## Nested `or`/`and` with JSON paths

```typescript
const lowStockProducts = await productRepository.find({
  filter: {
    where: {
      status: 'active',
      quantity: { lte: 10 },
      'metadata.reorderPoint': { isn: null },
      or: [
        { quantity: { lt: 5 } },
        { and: [{ quantity: { lte: 10 } }, { 'metadata.fastMoving': true }] },
      ],
    },
    order: ['quantity ASC'],
    fields: ['id', 'name', 'quantity', 'metadata'],
    limit: 50,
  },
});
// where ("Product"."status" = $1 and "Product"."quantity" <= $2
//   and "Product"."metadata" #>> '{"reorderPoint"}' is not null
//   and ("Product"."quantity" < $3 or ("Product"."quantity" <= $4 and "Product"."metadata" #>> '{"fastMoving"}' = $5)))
```

HTTP requests cap `and`/`or` nesting at depth `20` via `WhereDepthGuard`.

## Role-scoped document filter

Build a `where` object from the verified authenticated user (never from client-supplied identity fields):

```typescript
import type { TWhere } from '@venizia/ignis-filter';

const getAuthorizedFilter = (opts: {
  user: User & { role: string; teamIds: string[] };
}): TWhere<TDocumentSchema> => {
  const { user } = opts;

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
  filter: { where: getAuthorizedFilter({ user: currentUser }), order: ['updatedAt DESC'], limit: 100 },
});
```

## Dynamic search from optional inputs

Filtering by caller-supplied search parameters narrows results only; it does not authorize access.

```typescript
import type { TWhere } from '@venizia/ignis-filter';

const searchProducts = async (opts: {
  query?: string;
  minRating?: number;
  maxPrice?: number;
  categories?: string[];
}) => {
  const { query, minRating, maxPrice, categories } = opts;
  const where: TWhere<TProductSchema> = { status: 'active', deletedAt: { is: null } };

  if (query) {
    where.or = [
      { name: { ilike: `%${query}%` } },
      { description: { ilike: `%${query}%` } },
      { 'metadata.keywords': { ilike: `%${query}%` } },
    ];
  }
  if (minRating !== undefined) {
    where.rating = { gte: minRating };
  }
  if (maxPrice !== undefined) {
    where.price = { lte: maxPrice };
  }
  if (categories?.length) {
    where.categories = { contains: categories };
  }

  return productRepository.find({
    filter: { where, order: ['rating DESC', 'createdAt DESC'], limit: 50 },
  });
};
```

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Default Filter](./default-filter): model-level scoping instead of call-site spreading
- [Tips & Edge Cases](./tips): `NULL` handling, empty arrays, and safety checks
