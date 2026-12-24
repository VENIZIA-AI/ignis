---
title: Logical Operators
description: Combine multiple conditions with AND, OR, and NOT logic
difficulty: intermediate
---

# Logical Operators

Logical operators combine conditions using `AND`, `OR`, and `NOT`.

| Form | Where shape | SQL |
|---|---|---|
| Implicit AND | Multiple keys in one object | `AND` between keys |
| Explicit AND | `{ and: [...] }` | `AND` between clauses |
| OR | `{ or: [...] }` | `OR` between clauses |
| NOT | `{ field: { not: ... } }` | `NOT` before the negated condition |

## `and` and `or`

Multiple keys in one object combine with `AND`. Use `and` and `or` arrays to group or nest conditions:

```typescript
// Implicit AND: "status" = 'active' AND "role" = 'admin'
const flat = { status: 'active', role: 'admin' };

// Top-level key AND-composes with `or`: status = 'active' AND (role = 'admin' OR role = 'moderator')
const mixed = {
  status: 'active',
  or: [{ role: 'admin' }, { role: 'moderator' }],
};

// Nested: (status = 'active' AND verified = true) OR (role = 'admin')
const nested = {
  or: [
    { and: [{ status: 'active' }, { verified: true }] },
    { role: 'admin' },
  ],
};
```

### Nesting depth limit

On request schemas, `WhereDepthGuard` checks `and`/`or` nesting before Zod parses. A flat `where` has depth `1`, and each nested `and` or `or` level adds `1`.

The default ceiling is `DEFAULT_MAX_WHERE_DEPTH = 20` (configurable via `limits.whereDepth` in `QuerySchemaFactory.build`). Deeper payloads fail validation; the text `where is nested deeper than 20 levels` sits inside nested `invalid_union` errors, so the HTTP `422` body shows `Invalid input` with code `invalid_union`.

## `not`

`not` negates a bare value (`eq`) or a nested operator object on every relational dialect:

```typescript
const notArchived = { status: { not: 'archived' } };
// SQL: WHERE NOT "status" = 'archived'

const notPopular = { views: { not: { gt: 100 } } };
// SQL: WHERE NOT "views" > 100
```

For single-operator negations, dedicated operators (`ne`/`neq`, `nin`, `nlike`, `nilike`, `isn`, `notBetween`) are often clearer. Note that `ne`, `neq`, `nin`, `nlike`, and `nilike` follow SQL three-valued logic and never match `NULL` rows unless you add an explicit `{ field: null }` branch.

## Empty groups

An empty `and` or `or` resolves to its logical identity:

```typescript
const emptyAnd = { and: [] }; // Vacuously TRUE: dropped with no condition added
const emptyOr = { or: [] };   // SQL: WHERE false (vacuously FALSE: matches no rows)
```

> [!NOTE]
> `or: []` matching zero rows is the safe default for caller-built permission lists: an empty list of permitted IDs returns zero rows rather than every row.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Null Operators](./null-operators): `isn` and `exists`/`notExists` for nullable columns
- [Quick Reference](./quick-reference): every operator on one page
