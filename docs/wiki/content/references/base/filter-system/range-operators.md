---
title: Range Operators
description: Operators for matching values within or outside a range
difficulty: intermediate
---

# Range Operators

Range operators match a field against an inclusive `[min, max]` range.

| Operator | SQL | Meaning |
|---|---|---|
| `between` | `BETWEEN ... AND ...` | Value is within the range (inclusive) |
| `notBetween` | `NOT ... BETWEEN ... AND ...` | Value is outside the range |

## between

```typescript
// filter.where value
const where = { price: { between: [100, 500] } };
// SQL: WHERE "price" BETWEEN 100 AND 500
```

Both bounds are inclusive.

**Edge cases:**
- The value must be a 2-element array `[min, max]`. Anything else throws `[<Scope>][BETWEEN] Invalid value: expected array of 2 elements, got ...`, where `<Scope>` matches the dialect (`PostgresQueryOperators` on PostgreSQL, `SqliteQueryOperators` on SQLite).
- On a PostgreSQL JSON path, `QueryOperators.hasNumericComparison` validates the operand first and throws `[QueryOperators][hasNumericComparison] Invalid 'between' value | Expected: [min, max] | Got: ...`.
- If either bound is `null`, the condition matches no rows (SQL `NULL` comparison).
- If `min > max`, the condition matches no rows.
- On a timestamp or date column, each bound may be an ISO 8601 string or epoch milliseconds. An unparseable bound returns HTTP `400`. See [Timestamp and date values](./#timestamp-and-date-values).

## notBetween

```typescript
// filter.where value
const where = { score: { notBetween: [40, 60] } };
// SQL: WHERE NOT "score" BETWEEN 40 AND 60
```

Matches values strictly outside the range.

**Edge cases:**
- Uses the same 2-element array validation as `between`, throwing `[<Scope>][NOT_BETWEEN] Invalid value: expected array of 2 elements, got ...` (`PostgresQueryOperators` on PostgreSQL, `SqliteQueryOperators` on SQLite).
- On a PostgreSQL JSON path, `QueryOperators.hasNumericComparison` throws first with `[QueryOperators][hasNumericComparison] Invalid 'notBetween' value | Expected: [min, max] | Got: ...`.
- A `NULL` column matches neither `between` nor `notBetween`.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Comparison Operators](./comparison-operators): `gt`, `gte`, `lt`, and `lte` as an alternative to range operators
- [Quick Reference](./quick-reference): every operator on one page
