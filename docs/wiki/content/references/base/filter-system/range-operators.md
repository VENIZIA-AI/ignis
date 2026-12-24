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
| `notBetween` | `NOT ... BETWEEN ... AND ...` | Value is strictly outside the range |

## Examples

```typescript
const inRange = { price: { between: [100, 500] } };
// SQL: WHERE "price" BETWEEN 100 AND 500

const outside = { score: { notBetween: [40, 60] } };
// SQL: WHERE NOT "score" BETWEEN 40 AND 60
```

## Edge cases

- **2-element tuple required.** Any value other than a 2-element array `[min, max]` throws `[<Scope>][BETWEEN|NOT_BETWEEN] Invalid value: expected array of 2 elements, got ...` (`PostgresQueryOperators` or `SqliteQueryOperators`).
- **PostgreSQL JSON paths validate earlier.** `QueryOperators.hasNumericComparison` runs first and throws `[QueryOperators][hasNumericComparison] Invalid '<op>' value | Expected: [min, max] | Got: ...`.
- **Nulls and inverted bounds.** A `NULL` column matches neither `between` nor `notBetween`. If either bound is `null` or `min > max`, the condition matches no rows.
- **Dates and timestamps.** Each bound may be an ISO 8601 string or epoch milliseconds; an unparseable bound returns HTTP `400`. See [Timestamp and date values](./#timestamp-and-date-values).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [Comparison Operators](./comparison-operators): `gt`, `gte`, `lt`, and `lte` for half-open bounds
- [Quick Reference](./quick-reference): every operator on one page
