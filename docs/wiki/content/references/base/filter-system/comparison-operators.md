---
title: Comparison Operators
description: Equality and comparison operators for filtering records
difficulty: intermediate
---

# Comparison Operators

Comparison operators test a field against a value for equality, inequality, or ordering.

| Operator | SQL | Meaning |
|---|---|---|
| `eq` | `=` / `IS NULL` | Equal to |
| `ne` | `<>` / `IS NOT NULL` | Not equal to |
| `neq` | `<>` / `IS NOT NULL` | Alias for `ne` |
| `gt` | `>` | Greater than |
| `gte` | `>=` | Greater than or equal |
| `lt` | `<` | Less than |
| `lte` | `<=` | Less than or equal |

## eq

```typescript
// filter.where value
const where = { status: { eq: 'active' } };
// SQL: WHERE "status" = 'active'
```

The bare shorthand `{ status: 'active' }` (no operator key) produces the same SQL.

**Edge cases:**
- `{ eq: null }` compiles to `IS NULL`, never `= NULL`.
- Bare array `{ field: [1, 2, 3] }` (no operator key) compiles to `IN (1, 2, 3)`.
- Explicit `{ eq: [1, 2, 3] }` does not become `IN`. It compares the column to an array value.
- Bare empty array `{ field: [] }` matches no rows (`WHERE false`).

## ne / neq

```typescript
// filter.where value
const where = { status: { ne: 'deleted' } };
// SQL: WHERE "status" <> 'deleted'
```

`ne` and `neq` are the same operator under two names.

**Edge cases:**
- `{ ne: null }` compiles to `IS NOT NULL`.
- SQL three-valued logic applies: a `NULL` field never matches `{ ne: value }`, because `NULL <> value` is UNKNOWN.
- Add an `or` branch to include `NULL` rows: `{ or: [{ field: { ne: value } }, { field: null }] }`.

## gt

```typescript
// filter.where value
const where = { price: { gt: 100 } };
// SQL: WHERE "price" > 100
```

Works on numbers, dates, and strings (lexicographic comparison).

**Edge cases:**
- `{ gt: null }` binds `NULL` as the operand (`"price" > $1` with `$1` = `NULL`), which is never true and matches no rows.
- Use `is` or `exists` to check for `NULL`.
- Combine with other operators in the same object: `{ gte: 18, lt: 65 }`.

## gte

```typescript
// filter.where value
const where = { quantity: { gte: 10 } };
// SQL: WHERE "quantity" >= 10
```

Inclusive of the boundary value. `{ gte: null }` matches no rows.

## lt

```typescript
// filter.where value
const where = { stock: { lt: 5 } };
// SQL: WHERE "stock" < 5
```

Exclusive of the boundary value. `{ lt: null }` matches no rows.

## lte

```typescript
// filter.where value
const where = { rating: { lte: 3 } };
// SQL: WHERE "rating" <= 3
```

Inclusive of the boundary value. `{ lte: null }` matches no rows.

## SQL operands

In server code, an operator operand (such as an `eq` value or an `in` item) can be a Drizzle `sql` fragment.

`FilterBuilder`'s `toGroupedCondition` wraps every SQL-holding comparison as ``(${condition}\n)``. The trailing newline terminates any `--` line comment inside the fragment so it cannot swallow the rest of the query, and the parentheses keep operators such as `OR` inside one condition.

This grouping applies to bare values (equality and bare-array `IN`) and to all operators except `inSql` and `ninSql` (which already stand in their own parentheses). The helper `holdsSQL` recurses into arrays at any depth and ignores Drizzle `Column`, `Param`, and `Placeholder` objects, so plain values, columns, and bound parameters are emitted unchanged.

Requests cannot send SQL fragments; this applies only to filters your server code builds.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Range Operators](./range-operators): `between` and `notBetween` as an alternative to `gte` and `lte`
- [Quick Reference](./quick-reference): every operator on one page
