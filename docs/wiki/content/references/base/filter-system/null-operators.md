---
title: Null Check Operators
description: Operators for checking null and non-null values
difficulty: intermediate
---

# Null Check Operators

Null check operators test whether a field is `NULL` or has a value, without comparing against another value.

| Operator | SQL | Meaning |
|---|---|---|
| `is` | `IS NULL` / `=` | Null check or equality |
| `isn` | `IS NOT NULL` / `<>` | Not-null check or inequality |
| `exists` | `IS NOT NULL` / `IS NULL` | Presence check |
| `notExists` | `IS NULL` / `IS NOT NULL` | Inverse presence check |

## is

```typescript
// filter.where value
const where = { deletedAt: { is: null } };
// SQL: WHERE "deleted_at" IS NULL
```

`is` behaves identically to `eq`: `is: null` compiles to `IS NULL`, and `is: <value>` compiles to `=`.

**Edge cases:**
- The bare shorthand `{ deletedAt: null }` (no operator key) is identical to `{ deletedAt: { is: null } }`.
- `{ is: 'active' }` compiles to `"status" = 'active'`, the same as `eq`.

## isn

```typescript
// filter.where value
const where = { verifiedAt: { isn: null } };
// SQL: WHERE "verified_at" IS NOT NULL
```

`isn` behaves identically to `ne`/`neq`: `isn: null` compiles to `IS NOT NULL`, and `isn: <value>` compiles to `<>`.

**Edge cases:**
- Same three-valued-logic rule as `ne`: `{ isn: value }` with a non-null `value` never matches a `NULL` row.

## exists

```typescript
// filter.where value
const where = { verifiedAt: { exists: true } };
// SQL: WHERE "verified_at" IS NOT NULL
```

`exists` checks presence. Only literal `false` selects the `IS NULL` branch; every other value selects `IS NOT NULL`.

**Edge cases:**
- Values such as `0` or a non-empty string select `IS NOT NULL`.
- Works on JSON path keys, such as `{ 'metadata.score': { exists: true } }`.

## notExists

```typescript
// filter.where value
const where = { verifiedAt: { notExists: true } };
// SQL: WHERE "verified_at" IS NULL
```

`notExists` is the inverse of `exists`. Only literal `false` selects the `IS NOT NULL` branch; every other value selects `IS NULL`.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Logical Operators](./logical-operators): `not`, the general-purpose negation operator
- [JSON Filtering](./json-filtering): using `exists` and `notExists` on `'column.path'` keys
- [Quick Reference](./quick-reference): every operator on one page
