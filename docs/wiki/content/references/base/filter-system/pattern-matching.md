---
title: Pattern Matching Operators
description: Operators for string pattern matching and regular expressions
difficulty: intermediate
---

# Pattern Matching Operators

Pattern matching operators test string fields against SQL `LIKE` patterns or POSIX regular expressions.

| Operator | SQL | Meaning |
|---|---|---|
| `like` | `LIKE` | Case-sensitive pattern match (ASCII case-insensitive on SQLite) |
| `nlike` | `NOT LIKE` | Negated pattern match |
| `ilike` | `ILIKE` / `LIKE` | Case-insensitive match (`LIKE` on SQLite) |
| `nilike` | `NOT ILIKE` / `NOT LIKE` | Negated case-insensitive match (`NOT LIKE` on SQLite) |
| `regexp` | `~` | Case-sensitive POSIX regex match (PostgreSQL only) |
| `iregexp` | `~*` | Case-insensitive POSIX regex match (PostgreSQL only) |

> [!NOTE] On SQLite
> `ilike` and `nilike` map to `LIKE` and `NOT LIKE`, because SQLite's own `LIKE` is already ASCII case-insensitive. It is `like` that widens on SQLite, not `ilike` that is missing. `regexp` and `iregexp` are rejected with **HTTP 501** (`CoreErrorCodes.NOT_SUPPORTED`) because SQLite defines no `regexp()` function and libsql registers none.

## like

```typescript
// filter.where value
const where = { email: { like: '%@gmail.com' } };
// SQL: WHERE "email" LIKE '%@gmail.com'
```

`%` matches any sequence of characters (including none), and `_` matches exactly one character.

**Edge cases:**
- A `null` operand compiles to `LIKE NULL`, which is never true and matches no rows.
- On PostgreSQL, case sensitivity follows the column's collation (default is case-sensitive). On SQLite, `LIKE` is ASCII case-insensitive.

## nlike

```typescript
// filter.where value
const where = { email: { nlike: '%@test.com' } };
// SQL: WHERE "email" NOT LIKE '%@test.com'
```

`NOT LIKE` excludes rows where the column is `NULL`, just like `NOT IN`. It uses the same wildcard rules as `like`.

## ilike

```typescript
// filter.where value
const where = { name: { ilike: '%john%' } };
// PostgreSQL SQL: WHERE "name" ILIKE '%john%'
// SQLite SQL:     WHERE "name" like '%john%'
```

Matches `'John'`, `'JOHN'`, and `'john'` alike.

**Edge cases:**
- `ILIKE` is a PostgreSQL extension. SQLite maps `ilike` to `LIKE`, which is ASCII case-insensitive. Non-ASCII comparisons such as `'ÉCOLE' LIKE 'é%'` evaluate to false without ICU.

## nilike

```typescript
// filter.where value
const where = { email: { nilike: '%@example%' } };
// PostgreSQL SQL: WHERE NOT "email" ILIKE '%@example%'
// SQLite SQL:     WHERE "email" not like '%@example%'
```

PostgreSQL builds `nilike` as a negated `ILIKE`; SQLite emits `not like`.

**Edge cases:**
- Same `NULL` exclusion behavior as `nlike`.

## regexp

```typescript
// filter.where value
const where = { code: { regexp: '^[A-Z]' } };
// PostgreSQL SQL: WHERE "code" ~ '^[A-Z]'
```

`~` is PostgreSQL's case-sensitive POSIX regex operator. SQLite rejects it with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

**Edge cases:**
- Escape backslashes in TypeScript strings: write `'\\d'` for regex `\d`.
- Any string operand is passed through as the pattern without shape validation.

## iregexp

```typescript
// filter.where value
const where = { name: { iregexp: '^john' } };
// PostgreSQL SQL: WHERE "name" ~* '^john'
```

Same as `regexp`, but case-insensitive (`~*`). Matches `'John Doe'`, `'JOHN SMITH'`, and `'john'`. SQLite rejects it with HTTP `501` (`CoreErrorCodes.NOT_SUPPORTED`).

## See also

- [Filter System Overview](./): the `filter` shape and full `where` operator table
- [JSON Filtering](./json-filtering): pattern operators also work on `'column.path'` keys without numeric casting
- [Quick Reference](./quick-reference): every operator on one page
