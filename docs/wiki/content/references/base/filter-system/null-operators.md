---
title: Null Check Operators
description: Operators for checking null and non-null values
difficulty: intermediate
---

# Null Check Operators

Null check operators test whether a field is `NULL` or has a value.

| Operator | SQL | Meaning |
|---|---|---|
| `is` | `IS NULL` / `=` | `IS NULL` for `null`, equality otherwise |
| `isn` | `IS NOT NULL` / `<>` | `IS NOT NULL` for `null`, inequality otherwise |
| `exists` | `IS NOT NULL` / `IS NULL` | Presence check |
| `notExists` | `IS NULL` / `IS NOT NULL` | Inverse presence check |

## `is` and `isn`

```typescript
const deleted = { deletedAt: { is: null } };    // WHERE "deleted_at" IS NULL
const verified = { verifiedAt: { isn: null } }; // WHERE "verified_at" IS NOT NULL
```

- Bare `{ deletedAt: null }` is identical to `{ deletedAt: { is: null } }`.
- With a non-null operand, `is` compiles to `=` (same as `eq`) and `isn` compiles to `<>` (same as `ne`/`neq`).
- `{ isn: value }` with a non-null `value` follows SQL three-valued logic and never matches `NULL` rows.

## `exists` and `notExists`

```typescript
const hasVerified = { verifiedAt: { exists: true } };     // WHERE "verified_at" IS NOT NULL
const unverified = { verifiedAt: { notExists: true } };   // WHERE "verified_at" IS NULL
```

- Only literal `false` flips the branch: for `exists`, literal `false` compiles to `IS NULL` and every other value (including `0` or a string) compiles to `IS NOT NULL`.
- `notExists` is the exact inverse: literal `false` compiles to `IS NOT NULL` and every other value compiles to `IS NULL`.
- Both work on JSON path keys such as `{ 'metadata.score': { exists: true } }`.

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [JSON Filtering](./json-filtering): using `exists` and `notExists` on `'column.path'` keys
- [Quick Reference](./quick-reference): every operator on one page
