---
title: Filter Operators Quick Reference
description: Single-page cheat sheet of all filter operators
difficulty: intermediate
---

# Filter Operators Quick Reference

Single-page lookup for every `where` operator and `filter` property. Start at [Filter System Overview](./) for the overview and validation rules.

## Comparison Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `eq` | `=` / `IS NULL` | `{ status: { eq: 'active' } }` | Equal to (`null` becomes `IS NULL`) |
| `ne` / `neq` | `<>` / `IS NOT NULL` | `{ status: { ne: 'deleted' } }` | Not equal to (`neq` is an alias for `ne`) |
| `gt` | `>` | `{ age: { gt: 18 } }` | Greater than |
| `gte` | `>=` | `{ age: { gte: 18 } }` | Greater than or equal |
| `lt` | `<` | `{ price: { lt: 100 } }` | Less than |
| `lte` | `<=` | `{ price: { lte: 100 } }` | Less than or equal |

> [!NOTE]
> `ne`/`neq` follow SQL three-valued logic and never match `NULL` rows. To include `NULL` rows, add an `or` branch: `{ or: [{ field: { neq: value } }, { field: null }] }`.

**See:** [Comparison Operators](./comparison-operators)

## Null / Presence Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `is` | `IS NULL` / `=` | `{ deletedAt: { is: null } }` | `IS NULL` for `null`, equality otherwise |
| `isn` | `IS NOT NULL` / `<>` | `{ email: { isn: null } }` | `IS NOT NULL` for `null`, inequality otherwise |
| `exists` | `IS NOT NULL` / `IS NULL` | `{ deletedAt: { exists: false } }` | `IS NULL` for literal `false`, `IS NOT NULL` otherwise |
| `notExists` | `IS NULL` / `IS NOT NULL` | `{ verifiedAt: { notExists: true } }` | Inverse of `exists` |

Bare `{ deletedAt: null }` is identical to `{ deletedAt: { is: null } }`. `exists` and `notExists` also work on JSON paths.

**See:** [Null Operators](./null-operators)

## List Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `in` / `inq` | `IN` | `{ status: { in: ['active', 'pending'] } }` | Value matches any item (`inq` is an alias for `in`) |
| `nin` | `NOT IN` | `{ status: { nin: ['deleted', 'banned'] } }` | Value matches no item (excludes `NULL`) |
| `inSql` | `IN (subquery)` | `` { id: { inSql: sql`SELECT ...` } } `` | Matches Drizzle subquery rows (server code only) |
| `ninSql` | `NOT IN (subquery)` | `` { id: { ninSql: sql`SELECT ...` } } `` | Excludes Drizzle subquery rows (server code only) |

> [!NOTE]
> `{ in: [] }` and `{ inq: [] }` match no rows (`WHERE false`); `{ nin: [] }` matches every row (`WHERE true`). Typesense and Meilisearch reject `inSql`/`ninSql` with `SearchErrors.UNSUPPORTED_OPERATOR` (HTTP `400`).

**See:** [List Operators](./list-operators)

## Range Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `between` | `BETWEEN` | `{ age: { between: [18, 65] } }` | Within range, inclusive |
| `notBetween` | `NOT BETWEEN` | `{ age: { notBetween: [0, 18] } }` | Strictly outside range |

Both require a 2-element array `[min, max]`; anything else throws.

**See:** [Range Operators](./range-operators)

## Pattern Matching Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `like` | `LIKE` | `{ name: { like: '%john%' } }` | Pattern match (ASCII case-insensitive on SQLite) |
| `nlike` | `NOT LIKE` | `{ name: { nlike: '%test%' } }` | Negated pattern match (excludes `NULL`) |
| `ilike` | `ILIKE` / `LIKE` | `{ email: { ilike: '%@gmail.com' } }` | Case-insensitive (`LIKE` on SQLite) |
| `nilike` | `NOT ILIKE` / `NOT LIKE` | `{ email: { nilike: '%spam%' } }` | Negated case-insensitive (`NOT LIKE` on SQLite) |
| `regexp` | `~` | `{ code: { regexp: '^[A-Z]{3}$' } }` | Case-sensitive regex (PostgreSQL only) |
| `iregexp` | `~*` | `{ code: { iregexp: '^[a-z]{3}$' } }` | Case-insensitive regex (PostgreSQL only) |

SQLite rejects `regexp` and `iregexp` with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`).

**See:** [Pattern Matching](./pattern-matching)

## Logical Operators

| Operator | SQL | Example | Description |
|---|---|---|---|
| `and` | `AND` | `{ and: [{ age: { gt: 18 } }, { status: 'active' }] }` | Every condition must be true |
| `or` | `OR` | `{ or: [{ role: 'admin' }, { role: 'moderator' }] }` | At least one condition must be true |
| `not` | `NOT` | `{ status: { not: 'archived' } }` | Negates a nested condition or bare value |
| (implicit) | `AND` | `{ status: 'active', age: { gte: 18 } }` | Multiple top-level `where` keys combine with `AND` |
| `and: []` | (dropped) | `{ and: [] }` | Vacuously true; no condition added |
| `or: []` | `false` | `{ or: [] }` | Vacuously false; matches no rows |

`not` recurses into operators, bare values, and `null`.

**See:** [Logical Operators](./logical-operators)

## Array Operators (PostgreSQL)

Use on array columns (`varchar[]`, `text[]`, `integer[]`). A scalar operand wraps into a single-element array automatically. SQLite rejects all three with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`).

| Operator | SQL | Example | Description |
|---|---|---|---|
| `contains` | `@>` | `{ tags: { contains: ['typescript', 'nodejs'] } }` | Column array contains all given elements |
| `containedBy` | `<@` | `{ tags: { containedBy: ['ts', 'js', 'go'] } }` | Column array is a subset of the given array |
| `overlaps` | `&&` | `{ tags: { overlaps: ['react', 'vue'] } }` | Arrays share at least one element |

**See:** [Array Operators](./array-operators)

## JSON Path Operators

Dot or bracket notation targets a JSON or JSONB column on both PostgreSQL (`#>>` in `where` with per-operator numeric `CASE` casting; `#>` in `order`) and SQLite (`json_extract`, native types; `blob` JSON columns rejected; max 4 all-digit segments).

| Syntax | Example | Description |
|---|---|---|
| Dot notation | `{ 'metadata.user.name': 'John' }` | Nested property |
| Array index | `{ 'metadata.tags[0]': 'urgent' }` | Array element |
| Combined | `{ 'metadata.users[0].email': value }` | Nested arrays and objects |

> [!WARNING]
> Array operators (`contains`, `containedBy`, `overlaps`) are **not** rejected on a JSON path. They compile and fail at the database because extraction yields text, not an array column.

See [JSON Filtering](./json-filtering#numeric-casting-postgresql) for PostgreSQL numeric casting rules.

## Fields, Order & Pagination

| Property | Syntax | Example | Result |
|---|---|---|---|
| `fields` (array) | `string[]` | `fields: ['id', 'name', 'email']` | `SELECT` only those columns |
| `fields` (object) | `{ field: true }` | `fields: { id: true, name: true }` | Inclusion-only; `false` is ignored |
| `order` | `'field ASC\|DESC'` | `order: ['createdAt DESC']` | `ORDER BY` (defaults to `ASC`; supports JSON paths) |
| `limit` | number | `limit: 10` | `LIMIT`; defaults to `settings.query.limit.default ?? 10` |
| `skip` / `offset` | number | `skip: 20` | `OFFSET`; `skip` wins if both are set |

Top-level `limit` must be a non-negative integer at most `settings.query.limit.max` (default `1000`). `include[].scope.limit` accepts any non-negative integer with **no ceiling**. For joined or computed sort expressions, use `expressions` on `queryDialect.toOrderBy` (see [Sorting by a joined column or a computed expression](./fields-order-pagination#sorting-by-a-joined-column-or-a-computed-expression)).

**See:** [Fields, Ordering & Pagination](./fields-order-pagination)

## Default Filter

A model's `settings.query.filter` merges into every read, update, and delete; same-key collisions AND-compose so a caller can only narrow it. Server code can pass `options: { shouldSkipDefaultFilter: true }` (excluded from wire schemas; never lifts `settings.access`). See [Default Filter](./default-filter).

## See also

- [Filter System Overview](./): the `filter` shape, date parsing, validation rules, and links to every topic
