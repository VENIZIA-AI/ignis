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
| `ne` / `neq` | `<>` / `IS NOT NULL` | Not equal to (`neq` is an alias for `ne`) |
| `gt` | `>` | Greater than |
| `gte` | `>=` | Greater than or equal |
| `lt` | `<` | Less than |
| `lte` | `<=` | Less than or equal |

## `eq`

```typescript
const where = { status: { eq: 'active' } };
// SQL: WHERE "status" = 'active'
```

Bare shorthand `{ status: 'active' }` produces the same SQL.

- `{ eq: null }` compiles to `IS NULL`, never `= NULL`.
- Bare array `{ field: [1, 2, 3] }` compiles to `IN (1, 2, 3)`, and bare `{ field: [] }` matches no rows (`WHERE false`).
- Explicit `{ eq: [1, 2, 3] }` compares the column to an array value instead of compiling to `IN`.

## `ne` / `neq`

```typescript
const where = { status: { ne: 'deleted' } };
// SQL: WHERE "status" <> 'deleted'
```

- `{ ne: null }` compiles to `IS NOT NULL`.
- SQL three-valued logic applies: a `NULL` field never matches `{ ne: value }`, because `NULL <> value` is `UNKNOWN`. Add an `or` branch to include `NULL` rows: `{ or: [{ field: { ne: value } }, { field: null }] }`.

## `gt`, `gte`, `lt`, `lte`

```typescript
const where = { price: { gt: 100 }, quantity: { gte: 10 }, stock: { lt: 5 }, rating: { lte: 3 } };
// SQL: WHERE "price" > 100 AND "quantity" >= 10 AND "stock" < 5 AND "rating" <= 3
```

- Works on numbers, dates, and strings (lexicographic comparison).
- Combine multiple bounds in one object: `{ age: { gte: 18, lt: 65 } }`.
- Passing `null` (`{ gt: null }`, `{ gte: null }`, `{ lt: null }`, `{ lte: null }`) binds `NULL` as the operand and matches no rows. Use `is` or `exists` for null checks.

## SQL operands

In server code, an operator operand (such as an `eq` value or an `in` item) can be a Drizzle `sql` fragment. Requests cannot send SQL fragments.

`FilterBuilder` wraps every SQL-holding comparison as ``(${condition}\n)``. The trailing newline terminates any `--` line comment inside the fragment so it cannot swallow the rest of the query, and the parentheses keep operators such as `OR` inside one condition. Plain values, Drizzle `Column`, `Param`, and `Placeholder` objects are emitted unchanged, as are `inSql`/`ninSql` (which already emit their own parentheses).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Range Operators](./range-operators): `between` and `notBetween` for inclusive bounds
- [Quick Reference](./quick-reference): every operator on one page
