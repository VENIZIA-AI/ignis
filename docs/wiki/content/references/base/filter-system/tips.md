---
title: Pro Tips & Edge Cases
description: Practical tips and common edge cases for IGNIS filters
difficulty: intermediate
---

# Pro Tips & Edge Cases

A filter can return unexpected rows or open a security hole even when every operator name looks valid. Watch for these behaviors.

## Two security checks

- Parse socket, queue, and Kafka payloads before a repository sees them: an object inside `where` is read as an operator. See [Request validation and untrusted payloads](./#request-validation-and-untrusted-payloads).
- Clamp `include[].scope.limit` on public routes: it has no ceiling. See [Limit ceiling](./fields-order-pagination#limit-ceiling-maxlimit).

## `NOT IN` and `!=` silently exclude `NULL`

Under SQL three-valued logic, a row whose column is `NULL` never matches `nin`, `ne`, `neq`, `nlike`, or `nilike`, because comparing or matching `NULL` (`NULL <> value` / `NULL NOT LIKE pattern`) evaluates to `UNKNOWN`:

```typescript
{ where: { status: { nin: ['deleted'] } } }
// Rows where status IS NULL are NOT returned

// Include NULL rows explicitly:
{ where: { or: [{ status: { nin: ['deleted'] } }, { status: { is: null } }] } }
```

## Empty arrays are not no-ops

```typescript
{ where: { id: { in: [] } } }   // SQL: WHERE false (matches nothing)
{ where: { id: { nin: [] } } }  // SQL: WHERE true (matches everything)
```

Guard caller-supplied lists before building a filter:

```typescript
declare function getUserSelectedIds(): string[];

const ids = getUserSelectedIds();
if (ids.length === 0) {
  return [];
}
```

## Store numbers as JSON numbers (PostgreSQL)

On PostgreSQL, JSON path numeric comparisons wrap text extraction in a regex-guarded `CASE ... ::numeric`. A numeric string (`"3"`) casts to `3`, while a non-numeric string (`"high"`) yields `NULL` and never matches. Store numeric values as JSON numbers (`{ "priority": 3 }`). SQLite `json_extract` already reads native JSON types.

## Chunk very large `in` arrays with an explicit `limit`

Chunk multi-thousand-element `in` arrays for query-plan and payload-size reasons, and pass an explicit `limit` on every chunk. Omitting `limit` defaults to `settings.query.limit.default ?? 10` rows and silently drops the rest:

```typescript
import { repository } from '#src/repositories';

declare function getLargeIdList(): string[];

const allIds = getLargeIdList();
const chunkSize = 500;
const results = [];

for (let i = 0; i < allIds.length; i += chunkSize) {
  const chunk = allIds.slice(i, i + chunkSize);
  const rows = await repository.find({
    filter: { where: { id: { in: chunk } }, limit: chunkSize },
  });
  results.push(...rows);
}
```

> [!WARNING] Keep chunkSize within the model limit ceiling
> `chunkSize` must stay at or below `settings.query.limit.max` (default `1000`). An explicit `limit` above the ceiling throws before running SQL. Raise it with `@model({ settings: { query: { limit: { max } } } })` if larger chunks are needed. See [Limit ceiling](./fields-order-pagination#limit-ceiling-maxlimit).

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Debug what a filter compiles to](./application-usage#debug-what-a-filter-compiles-to): `buildQuery`, and why `options.log` ignores reads
- [JSON Filtering](./json-filtering): JSON path rules for PostgreSQL and SQLite
