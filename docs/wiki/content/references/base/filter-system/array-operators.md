---
title: PostgreSQL Array Operators
description: Operators for PostgreSQL array columns
difficulty: intermediate
---

# PostgreSQL Array Operators

Operators for PostgreSQL array columns (`varchar[]`, `text[]`, `integer[]`, and similar types). SQLite has no array storage class and rejects `contains`, `containedBy`, and `overlaps` with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

| Operator | PostgreSQL | Meaning |
|---|---|---|
| `contains` | `@>` | Column array contains all specified elements |
| `containedBy` | `<@` | Column array is a subset of specified elements (a column holding `[]` always matches a non-empty operand; operand `[]` matches only `[]`) |
| `overlaps` | `&&` | Column array shares at least one element with specified elements |

## Examples

```typescript
// Schema: tags varchar(100)[]
{ where: { tags: { contains: ['electronics', 'featured'] } } }
// SQL: "tags"::text[] @> ARRAY['electronics', 'featured']::text[]

{ where: { tags: { containedBy: ['sale', 'featured', 'new', 'popular'] } } }
// SQL: "tags"::text[] <@ ARRAY['sale', 'featured', 'new', 'popular']::text[]

{ where: { tags: { overlaps: ['premium', 'sale'] } } }
// SQL: "tags"::text[] && ARRAY['premium', 'sale']::text[]
```

A single non-array value is wrapped in a one-element array automatically: `{ contains: 'featured' }` is equivalent to `{ contains: ['featured'] }`.

## Type handling

The cast in generated SQL is decided by `typeof value[0]` (`'number'` or `'boolean'`), not by the column's schema type:

```typescript
// String arrays (varchar[], text[], char[]): both sides cast to text[]
{ where: { tags: { contains: ['a', 'b'] } } }
// SQL: "tags"::text[] @> ARRAY['a', 'b']::text[]

// Numeric or boolean arrays: no cast
{ where: { scores: { contains: [100, 200] } } }
// SQL: "scores" @> ARRAY[100, 200]
```

Keep operand arrays homogeneous. Because only `value[0]` is inspected, a mixed array such as `[1, 'a']` omits the `::text[]` cast, whereas `['a', 1]` casts both sides to `text[]`.

## Empty array behavior

| Operator | SQL generated | Result |
|---|---|---|
| `contains: []` | `WHERE true` | Returns all rows |
| `containedBy: []` | `WHERE "col" = '{}'` | Returns only rows with empty arrays |
| `overlaps: []` | `WHERE false` | Returns no rows |

## Security: parameterized values

Every element of `contains`, `containedBy`, and `overlaps` is bound as a query parameter. Only the operator token (`@>`, `<@`, or `&&`) is raw SQL.

## See also

- [Filter System Overview](./): the `filter` shape and the full `where` operator table
- [List Operators](./list-operators): `in` and `nin` match scalar values against a list
- [Quick Reference](./quick-reference): every operator on one page
