---
title: Logical Operators
description: Combine multiple conditions with AND, OR, and NOT logic
difficulty: intermediate
---

# Logical Operators

Logical operators combine multiple conditions using `AND`, `OR`, and `NOT`.

| Form | Where shape | SQL |
|---|---|---|
| Implicit AND | Multiple keys in one object | `AND` between each key |
| Explicit AND | `{ and: [...] }` | `AND` between grouped clauses |
| OR | `{ or: [...] }` | `OR` between grouped clauses |
| NOT | `{ field: { not: ... } }` | `NOT` before the negated condition |

## Implicit AND

Multiple keys in the same object combine with `AND`.

```typescript
// filter.where value
const where = { status: 'active', role: 'admin', verified: true };
// SQL: WHERE ("status" = 'active' AND "role" = 'admin' AND "verified" = true)
```

## Explicit AND

Use an `and` array to group conditions explicitly.

```typescript
// filter.where value
const where = {
  and: [
    { status: 'active' },
    { role: { in: ['admin', 'moderator'] } },
  ],
};
// SQL: WHERE ("status" = 'active' AND "role" IN ('admin', 'moderator'))
```

## OR

Use an `or` array to match any of several conditions.

```typescript
// filter.where value
const where = {
  or: [
    { status: 'active' },
    { isPublished: true },
  ],
};
// SQL: WHERE ("status" = 'active' OR "is_published" = true)
```

## NOT

`not` negates whatever it wraps. A bare value negates `eq`, and a nested operator object negates that operator.

```typescript
// filter.where values
const notArchived = { status: { not: 'archived' } };
// SQL: WHERE NOT "status" = 'archived'

const notPopular = { views: { not: { gt: 100 } } };
// SQL: WHERE NOT "views" > 100
```

> [!NOTE]
> `not` is engine-neutral. `FilterBuilder.buildNotCondition` lives in the shared relational layer, so every SQL engine supports it. For a single condition, one of the dedicated negation operators below is often clearer.

## Dedicated Negation Operators

| Operator | Example | SQL |
|---|---|---|
| `ne` / `neq` | `{ status: { ne: 'deleted' } }` | `<>` |
| `nin` | `{ status: { nin: ['deleted', 'banned'] } }` | `NOT IN` |
| `nlike` | `{ email: { nlike: '%@test.com' } }` | `NOT LIKE` |
| `nilike` | `{ email: { nilike: '%@test.com' } }` | `NOT ILIKE` (`NOT LIKE` on SQLite) |
| `isn` / `ne: null` | `{ verifiedAt: { isn: null } }` | `IS NOT NULL` |
| `notBetween` | `{ score: { notBetween: [40, 60] } }` | `NOT BETWEEN` |

> [!NOTE]
> `ne`, `neq`, and `nin` follow SQL three-valued logic. A row whose field is `NULL` never matches them because `NULL <> value` is UNKNOWN, not TRUE. Use `exists`/`notExists` or an explicit `{ field: null }` branch to include `NULL` rows.

## Nested AND/OR

Combine `and` and `or` for multi-level logic:

```typescript
// (status = 'active' AND verified = true) OR (role = 'admin')
const where = {
  or: [
    { and: [{ status: 'active' }, { verified: true }] },
    { role: 'admin' },
  ],
};
```

A top-level key alongside `or` combines with it using `AND`. These two filters are equivalent:

```typescript
// status = 'active' AND (role = 'admin' OR role = 'moderator')
const withOr = {
  status: 'active',
  or: [{ role: 'admin' }, { role: 'moderator' }],
};

// Same result using `in`
const withIn = {
  status: 'active',
  role: { in: ['admin', 'moderator'] },
};
```

### Nesting depth limit

On request schemas, `WhereDepthGuard` checks `and` and `or` nesting iteratively before the recursive Zod schema parses. A flat `where` is depth `1`, and each nested `and` or `or` level increments the depth.

The default ceiling is `DEFAULT_MAX_WHERE_DEPTH = 20` (configurable via `limits.whereDepth` in `QuerySchemaFactory.build`). Deeper payloads fail validation. The text `where is nested deeper than 20 levels` sits inside the nested `errors` of an `invalid_union` issue, so the HTTP `422` body shows only `Invalid input` with code `invalid_union`.

## Empty Groups

An empty `and` or `or` array resolves to its logical identity with zero conditions:

```typescript
// Vacuously TRUE: dropped from the query with no condition added
const emptyAnd = { and: [] };

// SQL: WHERE false (vacuously FALSE: matches no rows)
const emptyOr = { or: [] };
```

> [!NOTE]
> This matters for caller-built lists such as `{ or: permittedOrgIds.map((id) => ({ orgId: id })) }`. An empty permission list must return zero rows, so `or: []` matching nothing is the safe default.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Null Operators](./null-operators): `isn`, one of the dedicated negation operators above
- [Comparison Operators](./comparison-operators): `ne` and `neq`
- [Quick Reference](./quick-reference): every operator on one page
