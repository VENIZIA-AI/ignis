---
title: Pattern Matching Operators
description: Operators for string pattern matching and regular expressions
difficulty: intermediate
---

# Pattern Matching Operators

Pattern matching operators test string fields against SQL `LIKE` patterns or POSIX regular expressions.

| Operator | SQL | Meaning |
|---|---|---|
| `like` | `LIKE` | Case-sensitive match (ASCII case-insensitive on SQLite) |
| `nlike` | `NOT LIKE` | Negated pattern match |
| `ilike` | `ILIKE` / `LIKE` | Case-insensitive match (`LIKE` on SQLite) |
| `nilike` | `NOT ILIKE` / `NOT LIKE` | Negated case-insensitive match (`NOT LIKE` on SQLite) |
| `regexp` | `~` | Case-sensitive POSIX regex (PostgreSQL only) |
| `iregexp` | `~*` | Case-insensitive POSIX regex (PostgreSQL only) |

> [!NOTE] SQLite differences
> `ilike` and `nilike` map to `LIKE` and `NOT LIKE` because SQLite's `LIKE` is already ASCII case-insensitive (non-ASCII characters still require ICU). `regexp` and `iregexp` fail with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`) because SQLite defines no `regexp()` function and libsql registers none.

## `like` and `nlike`

`%` matches zero or more characters; `_` matches exactly one character.

```typescript
const gmail = { email: { like: '%@gmail.com' } };
// SQL: WHERE "email" LIKE '%@gmail.com'

const nonTest = { email: { nlike: '%@test.com' } };
// SQL: WHERE "email" NOT LIKE '%@test.com'
```

- A `null` operand compiles to `LIKE NULL` and matches no rows.
- `NOT LIKE` excludes rows where the column is `NULL`.
- On PostgreSQL, case sensitivity follows the column collation (case-sensitive by default). On SQLite, `LIKE` is ASCII case-insensitive.

## `ilike` and `nilike`

```typescript
const byName = { name: { ilike: '%john%' } };
// PostgreSQL: WHERE "name" ILIKE '%john%'
// SQLite:     WHERE "name" like '%john%'

const nonExample = { email: { nilike: '%@example%' } };
// PostgreSQL: WHERE NOT "email" ILIKE '%@example%'
// SQLite:     WHERE "email" not like '%@example%'
```

- `nilike` excludes `NULL` rows, just like `nlike`.

## `regexp` and `iregexp` (PostgreSQL only)

```typescript
const upperCode = { code: { regexp: '^[A-Z]' } };     // WHERE "code" ~ '^[A-Z]'
const startsJohn = { name: { iregexp: '^john' } };    // WHERE "name" ~* '^john'
```

- Escape backslashes in TypeScript strings (`'\\d'` for regex `\d`).
- Any string operand passes through as the regex pattern without shape validation.
- SQLite rejects both operators with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [JSON Filtering](./json-filtering): pattern operators on `'column.path'` keys without numeric casting
- [Quick Reference](./quick-reference): every operator on one page
