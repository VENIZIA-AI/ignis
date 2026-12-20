---
title: Filter Operators Quick Reference
description: Single-page cheat sheet of all filter operators
difficulty: intermediate
---

# Filter Operators Quick Reference

This page lists every `where` operator and filter property on one sheet. Start at the [Filter System Overview](./) for the mental model, and follow the **See** links below for full examples.

## Comparison Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `eq` | `=` | `{ status: { eq: 'active' } }` | Equal to |
| `ne` | `<>` | `{ status: { ne: 'deleted' } }` | Not equal to |
| `neq` | `<>` | `{ status: { neq: 'deleted' } }` | Alias for `ne` |
| `gt` | `>` | `{ age: { gt: 18 } }` | Greater than |
| `gte` | `>=` | `{ age: { gte: 18 } }` | Greater than or equal |
| `lt` | `<` | `{ price: { lt: 100 } }` | Less than |
| `lte` | `<=` | `{ price: { lte: 100 } }` | Less than or equal |

> [!NOTE]
> `ne`/`neq` follow SQL three-valued logic. A row whose field is `NULL` never matches `{ field: { neq: value } }`, because `NULL <> value` is UNKNOWN, not TRUE. To include NULL rows too, use `{ or: [{ field: { neq: value } }, { field: null }] }`.

**See:** [Comparison Operators Guide](./comparison-operators)

## Null / Presence Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `is` | `IS NULL` / `=` | `{ deletedAt: { is: null } }` | `IS NULL` when the value is `null`, equality otherwise |
| `isn` | `IS NOT NULL` / `<>` | `{ email: { isn: null } }` | `IS NOT NULL` when the value is `null`, not-equal otherwise |
| `exists` | `IS NOT NULL` / `IS NULL` | `{ deletedAt: { exists: false } }` | `IS NOT NULL` for `true`, `IS NULL` for `false` |
| `notExists` | `IS NULL` / `IS NOT NULL` | `{ verifiedAt: { notExists: true } }` | Inverse of `exists` |

A bare `null` is implicit `IS NULL`. `{ deletedAt: null }` is identical to `{ deletedAt: { eq: null } }` and `{ deletedAt: { is: null } }`.

**See:** [Null Operators Guide](./null-operators)

## List Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `in` | `IN` | `{ status: { in: ['active', 'pending'] } }` | Value matches any item in the array |
| `inq` | `IN` | `{ status: { inq: ['active', 'pending'] } }` | Alias for `in` |
| `nin` | `NOT IN` | `{ status: { nin: ['deleted', 'banned'] } }` | Value matches no item in the array |
| `inSql` | `IN (subquery)` | `` { id: { inSql: sql`SELECT ...` } } `` | Matches rows returned by a Drizzle subquery (server code only) |
| `ninSql` | `NOT IN (subquery)` | `` { id: { ninSql: sql`SELECT ...` } } `` | Excludes rows returned by a Drizzle subquery (server code only) |

> [!NOTE]
> An empty array is a hard edge. `{ in: [] }` and `{ inq: [] }` match no rows; `{ nin: [] }` matches every row, because an empty exclusion list excludes nothing.

Typesense and Meilisearch reject `inSql` and `ninSql` with `SearchErrors.UNSUPPORTED_OPERATOR` (HTTP `400`).

**See:** [List Operators Guide](./list-operators)

## Range Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `between` | `BETWEEN` | `{ age: { between: [18, 65] } }` | Value is within range, inclusive |
| `notBetween` | `NOT BETWEEN` | `{ age: { notBetween: [0, 18] } }` | Value is outside range |

Both require a 2-element array `[min, max]`. Anything else throws.

**See:** [Range Operators Guide](./range-operators)

## Pattern Matching Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `like` | `LIKE` | `{ name: { like: '%john%' } }` | Pattern match, case-sensitive |
| `nlike` | `NOT LIKE` | `{ name: { nlike: '%test%' } }` | Inverse, case-sensitive |
| `ilike` | `ILIKE` / `LIKE` | `{ email: { ilike: '%@gmail.com' } }` | Case-insensitive (`LIKE` on SQLite) |
| `nilike` | `NOT ILIKE` / `NOT LIKE` | `{ email: { nilike: '%spam%' } }` | Inverse (`NOT LIKE` on SQLite) |
| `regexp` | `~` | `{ code: { regexp: '^[A-Z]{3}$' } }` | Case-sensitive regex (PostgreSQL only) |
| `iregexp` | `~*` | `{ code: { iregexp: '^[a-z]{3}$' } }` | Case-insensitive regex (PostgreSQL only) |

`%` matches any sequence of characters and `_` matches any single character. On SQLite, `ilike` and `nilike` map to `LIKE` and `NOT LIKE` (ASCII case-insensitive), and `regexp` and `iregexp` fail with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`).

**See:** [Pattern Matching Guide](./pattern-matching)

## Logical Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `and` | `AND` | `{ and: [{ age: { gt: 18 } }, { status: 'active' }] }` | Every condition must be true |
| `or` | `OR` | `{ or: [{ role: 'admin' }, { role: 'moderator' }] }` | At least one condition must be true |
| `not` | `NOT` | `{ status: { not: 'archived' } }` | Negates a nested condition or bare value |
| (implicit) | `AND` | `{ status: 'active', age: { gte: 18 } }` | Multiple top-level `where` keys combine with `AND` |
| `and: []` | (dropped) | `{ and: [] }` | Vacuously true; no condition added |
| `or: []` | `false` | `{ or: [] }` | Vacuously false; matches no rows |

`not` recurses: `{ not: { gt: 100 } }` becomes `NOT col > 100`, `{ not: 5 }` becomes `NOT col = 5`, and `{ not: null }` becomes `NOT col IS NULL`.

`exists` and `notExists` also work on JSON paths, such as `{ 'metadata.score': { exists: true } }`.

**See:** [Logical Operators Guide](./logical-operators)

## Array Operators (PostgreSQL)

Use these on array columns (`varchar[]`, `text[]`, `integer[]`). Do not confuse them with `in`/`nin`, which compare a scalar against a list.

| Operator | SQL | Example | Description |
|---|---|---|---|
| `contains` | `@>` | `{ tags: { contains: ['typescript', 'nodejs'] } }` | Column array contains all given elements |
| `containedBy` | `<@` | `{ tags: { containedBy: ['ts', 'js', 'go', 'rust'] } }` | Column array is a subset of the given array |
| `overlaps` | `&&` | `{ tags: { overlaps: ['react', 'vue', 'angular'] } }` | Arrays share at least one element |

A scalar operand is wrapped into a single-element array automatically. On SQLite, `contains`, `containedBy`, and `overlaps` fail with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`).

**See:** [Array Operators Guide](./array-operators)

## JSON Path Operators

A dot-notation key targets a JSON or JSONB column instead of a top-level column. JSON path filtering and ordering work on both **PostgreSQL** (`#>>` and `#>` with numeric `CASE` casting) and **SQLite** (`json_extract`, natively typed with no numeric cast needed; `blob(..., { mode: 'json' })` columns are rejected; at most 4 all-digit ambiguous segments).

| Syntax | Example | Description |
|---|---|---|
| Dot notation | `{ 'metadata.user.name': 'John' }` | Access a nested property |
| Array index | `{ 'metadata.tags[0]': 'urgent' }` | Access an array element |
| Combined | `{ 'metadata.users[0].email': value }` | Nested arrays and objects |

JSON paths accept the same operator table as top-level columns, except array operators fail at runtime.

> [!WARNING]
> The array operators (`contains`/`containedBy`/`overlaps`) are **not** rejected on a JSON path. They compile and then fail at the database because a JSON extraction is text, not an array column. Use a `varchar[]`/`text[]` column for array algebra.

On PostgreSQL, the numeric cast to `numeric` is chosen per operator when the **operand** is numeric (SQLite skips this cast because `json_extract` already returns native types):

| Operator | Casts on PostgreSQL when |
|---|---|
| `gt`, `gte`, `lt`, `lte` | The operand is a number (`{ gt: '80' }` stays text) |
| `between`, `notBetween` | Both bounds are numbers |
| `eq`, `ne`, `neq` | The operand is a number |
| `in`, `inq`, `nin` | The array is non-empty and every element is a number |

So `{ 'metadata.score': { gt: 80 } }` compares as a number, while `{ 'metadata.code': { gt: 'A' } }` compares as text.

**See:** [JSON Filtering Guide](./json-filtering)

## Fields, Order & Pagination

| Property | Syntax | Example | Result |
|---|---|---|---|
| `fields` (array) | `string[]` | `fields: ['id', 'name', 'email']` | `SELECT` only those columns |
| `fields` (object) | `{ field: true }` | `fields: { id: true, name: true }` | Inclusion-only; `false` is ignored |
| `order` | `'field ASC'` / `'field DESC'` | `order: ['createdAt DESC']` | `ORDER BY`; default direction is `ASC` |
| `order` (JSON path) | `'a.b DESC'` | `order: ['metadata.priority DESC']` | `ORDER BY` on a JSON path |
| `limit` | number | `limit: 10` | `LIMIT`; uses model default when omitted |
| `skip` | number | `skip: 20` | `OFFSET`; `skip` wins if both are set |
| `offset` | number | `offset: 20` | `OFFSET`; alias of `skip` |

`order: ['name']` means `'name ASC'`; more than two tokens or an empty entry returns HTTP `400`. An omitted `limit` resolves to `query.limit ?? settings.query.limit.default ?? 10`. Explicit `limit` values must be non-negative integers (`0` is allowed), and values above `settings.query.limit.max` (default `1000`) throw. The `limit.max` check does not run when `limit` is omitted.

`expressions` is not a `filter` property. It is a separate option on the query dialect's `toOrderBy` for repository code that sorts by a joined column or a computed `SQL` expression. See [Sorting by a joined column or a computed expression](./fields-order-pagination#sorting-by-a-joined-column-or-a-computed-expression).

**See:** [Fields, Ordering & Pagination Guide](./fields-order-pagination)

## Default Filter

A model's `settings.query.filter` merges into every read, update, and delete for that model.

| Collision shape | Result |
|---|---|
| Different keys | AND-composed |
| Same key, scalar vs. scalar | Equal values collapse to one condition; different values AND-compose |
| Same key, scalar vs. operator object (either side) | AND-composed |
| Same key, both `and` | Concatenated so both groups hold |
| Same key, both `or` | Kept as two separate conjuncts, never unioned |

A `{ isDeleted: false }` default plus a `{ status: 'published' }` caller filter produces `WHERE "isDeleted" = false AND "status" = 'published'`. A caller cannot replace the default. Server code can pass `shouldSkipDefaultFilter: true`:

```typescript
import { userRepository } from '#src/repositories';

// Skip the default filter for this query
await userRepository.find({
  filter: { where: { status: 'published' } },
  options: { shouldSkipDefaultFilter: true },
});
```

**See:** [Default Filter Guide](./default-filter)

## See also

- [Filter System Overview](./): the `filter` shape, `where` families, and links to every guide
