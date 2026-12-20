---
title: PostgreSQL Array Operators
description: Operators for PostgreSQL array columns
difficulty: intermediate
---

# PostgreSQL Array Operators

Operators for PostgreSQL array columns (`varchar[]`, `text[]`, `integer[]`, and similar types). PostgreSQL only: SQLite has no array storage class and rejects `contains`, `containedBy`, and `overlaps` with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

| Operator | PostgreSQL | Description |
|---|---|---|
| `contains` | `@>` | Array contains **all** specified elements |
| `containedBy` | `<@` | Array is a **subset** of specified elements |
| `overlaps` | `&&` | Array shares **any** element with specified |

## `contains` (`@>`)

Find rows where the array column contains **all** specified elements.

```typescript
// Schema: tags varchar(100)[]
// Data: Product A has ['electronics', 'featured', 'sale']

{ where: { tags: { contains: ['electronics', 'featured'] } } }
// SQL: "tags"::text[] @> ARRAY['electronics', 'featured']::text[]
```

> [!NOTE]
> A single value is wrapped in an array automatically: `{ contains: 'featured' }` is treated as `{ contains: ['featured'] }`.

## `containedBy` (`<@`)

Find rows where **all** array elements are within the specified set.

```typescript
{ where: { tags: { containedBy: ['sale', 'featured', 'new', 'popular'] } } }
// SQL: "tags"::text[] <@ ARRAY['sale', 'featured', 'new', 'popular']::text[]
```

> [!NOTE]
> An empty array is a subset of every set, so `tags: []` always matches `containedBy`.

## `overlaps` (`&&`)

Find rows where the arrays share at least one common element.

```typescript
{ where: { tags: { overlaps: ['premium', 'sale'] } } }
// SQL: "tags"::text[] && ARRAY['premium', 'sale']::text[]
```

## Visual comparison

| Product | `tags` | `contains ['featured']` | `containedBy ['a','b','featured']` | `overlaps ['sale','premium']` |
|---|---|---|---|---|
| A | `['featured', 'sale']` | Yes | No (has `'sale'`) | Yes (has `'sale'`) |
| B | `['featured']` | Yes | Yes | No |
| C | `['a', 'b']` | No | Yes | No |
| D | `['premium']` | No | No | Yes (has `'premium'`) |
| E | `[]` | No | Yes (empty subset) | No |

## Decision guide

| Question | Use |
|---|---|
| "Must have ALL these tags" | `contains` |
| "Tags must only be from this list" | `containedBy` |
| "Must have AT LEAST ONE of these tags" | `overlaps` |

## Type handling

The cast in generated SQL is decided by `typeof value[0]` (`'number'` or `'boolean'`), not by the column's schema type:

```typescript
// String arrays (varchar[], text[], char[]): both sides cast to text[]
{ where: { tags: { contains: ['a', 'b'] } } }
// SQL: "tags"::text[] @> ARRAY['a', 'b']::text[]

// Numeric arrays (integer[], numeric[]): no cast
{ where: { scores: { contains: [100, 200] } } }
// SQL: "scores" @> ARRAY[100, 200]

// Boolean arrays: no cast
{ where: { flags: { contains: [true, false] } } }
// SQL: "flags" @> ARRAY[true, false]
```

Keep operand arrays homogeneous. Because only the first element is inspected, a mixed array such as `[1, 'a']` omits the `::text[]` cast, whereas `['a', 1]` casts both sides to `text[]`.

## Empty array behavior

| Operator | SQL generated | Behavior |
|---|---|---|
| `contains: []` | `WHERE true` | Returns **all** rows |
| `containedBy: []` | `WHERE "col" = '{}'` | Returns only rows with **empty arrays** |
| `overlaps: []` | `WHERE false` | Returns **no** rows |

## Security: parameterized values

Every element of `contains`, `containedBy`, and `overlaps` is bound as a query parameter. Only the operator token (`@>`, `<@`, or `&&`) is raw SQL.

## Defining array columns

```typescript
import { integer, pgTable, text, varchar } from 'drizzle-orm/pg-core';

export const productTable = pgTable('Product', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),

  tags: varchar('tags', { length: 100 }).array(), // varchar(100)[]
  categories: text('categories').array(),         // text[]
  scores: integer('scores').array(),              // integer[]
});
```

## See also

- [Filter System Overview](./): the `filter` shape and the full `where` operator table
- [List Operators](./list-operators): `in` and `nin` match scalar values against a list
- [Quick Reference](./quick-reference): every operator on one page
