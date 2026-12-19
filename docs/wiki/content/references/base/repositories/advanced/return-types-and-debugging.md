---
title: Return Types and Debugging
description: Query routing, limits, data-range pagination, caches, shouldReturn inference, generics, and debugging tools
difficulty: intermediate
---

# Return Types and Debugging

This page covers how relational repositories choose between Core and relational queries, enforce limits, cache metadata, infer return types, and validate queries. For the hub, see [Advanced Repository Features](/references/base/repositories/advanced).

## Performance optimization

### Query routing: Core API, `planBuiltQuery`, and `IncludeStatement`

Repositories route each read according to filter shape:

| Filter shape | Path | Notes |
|---|---|---|
| No `include`, no `fields` | Core `select` | Plain `select().from(table)` |
| `fields` only, no `include` | `planBuiltQuery` to Core `select` | Splits `properties.virtual` into `extras` |
| `fields` selects zero columns | Relational path (`columns: {}`) | Refused with HTTP `400` |
| Has `include` | `IncludeStatement` | Single Core select with nested JSON |

On the `fields`-only path, `planBuiltQuery` refuses (HTTP `500`) any non-SQL `where`, function `orderBy`, or non-virtual `extras` entry. On the `include` path, `IncludeStatement` rejects aliased tables, circular configs, and more than `100` columns and relations on any nested level.

### Default and maximum limits

- **Default limit:** `find` without `limit` applies `settings.query.limit.default` if set, otherwise `DEFAULT_LIMIT` (`10`). `findOne` and `findById` always force `limit: 1`.
- **Maximum limit:** `limit` must be a non-negative integer at most `settings.query.limit.max` (default `DEFAULT_MAX_LIMIT` = `1000`). Negative, non-integer, or over-ceiling limits throw before running SQL.
- **Tie-breaker:** when `order` is provided and the table has an `id` column not already in `order`, `FilterBuilder` appends `id ASC` so pages stay deterministic.
- **Relation limits:** relation `scope.limit` receives the shape check (non-negative integer) only, not the parent model's `limit.max`.

### Pagination with data range (`shouldQueryRange`)

Pass `options.shouldQueryRange: true` on `find` to return both rows and the total count.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  status: text('status').notNull(),
});
declare const userRepository: DefaultCRUDRepository<typeof users>;

const page = await userRepository.find({
  filter: { where: { status: 'active' }, limit: 20, skip: 40, order: ['id DESC'] },
  options: { shouldQueryRange: true },
});
// page.range -> { start: 40, end: 59, total: 150 }
```

- **Empty page rule:** `DataRange.build` sets `end = start` when `data.length === 0`. `DataRange.toContentRange` formats empty pages as `records */<total>`.
- **Parallel by default:** data and `count` run concurrently via `Promise.all`.
- **Sequential in two cases:** data runs before `count` when (1) `options.transaction` is set (single client cannot run parallel statements), or (2) `ReadPermissionRegistry.resolve() !== undefined` and the merged filter has `include` (so a refused read does not run `count`).

### Internal caches

No configuration is needed; all caches are automatic:

| Cache | Storage | Bounds / scope |
|---|---|---|
| `TableColumnCache` | `WeakMap` | Per schema; null-prototype column map |
| `_relationsCache` | `WeakMap` | Per model entry or schema |
| `_orderNodeCache` | `WeakMap` | Per column or SQL wrapper |
| `OrderRecords` | `WeakMap` | Per built order node |
| `_orderEntryCache` | `Map` | Cap `1024`, max key length `256`; clears when full |
| SQLite `utf8Connectors` | `WeakSet` | Per passed UTF-8 connector |
| SQLite `orderedAggregates` | `WeakMap` | Per SQLite connector |

## TypeScript return types

### `shouldReturn` inference

On supported write verbs, literal `shouldReturn` narrows the return type of `data`:

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});
declare const userRepository: DefaultCRUDRepository<typeof users>;

const withoutData = await userRepository.create({
  data: { id: 1, name: 'Alice' },
  options: { shouldReturn: false },
});
// withoutData: { count: number; data: undefined | null }

const withData = await userRepository.create({
  data: { id: 2, name: 'Bob' },
});
// withData: { count: number; data: { id: number; name: string } }
```

- **Literal inference supported:** `create`, `createAll`, `upsert`, `updateById`, `updateBy`, `deleteById`, `deleteBy`.
- **No literal inference:** `updateEach` always types `data` as `TNullable<Array<TNullable<R>>>`. `restoreById` and `restoreBy` always return nullable `data`.

### Generic return types (`<R, F>`)

Pass `<R>` (and optionally `F` on reads) to type included relations or narrow projected fields:

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});
type UserWithPosts = { id: number; name: string; posts: Array<{ id: number; title: string }> };
declare const userRepository: DefaultCRUDRepository<typeof users>;

const user = await userRepository.findOne<UserWithPosts>({
  filter: { where: { id: 1 }, include: [{ relation: 'posts' }] },
});

if (user) {
  console.log(user.posts[0].title);
}
```

| Verb group | Generic signature |
|---|---|
| Read verbs | `find<R, F>()`, `findOne<R, F>()`, `findById<R, F>()`, `findEvery<R, F>()` |
| Write verbs | `create<R>()`, `createAll<R>()`, `upsert<R>()`, `updateById<R>()`, `updateEach<R>()`, `updateBy<R>()` |
| Delete / restore | `deleteById<R>()`, `deleteBy<R>()`, `restoreById<R>()`, `restoreBy<R>()` |

## Debugging

### Log option

Pass `options.log` to trace a single write operation without raising the global log level.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});
declare const userRepository: DefaultCRUDRepository<typeof users>;

await userRepository.create({
  data: { id: 1, name: 'Alice' },
  options: { log: { use: true, level: 'debug' } },
});
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `use` | `boolean` | required | Enables or disables logging; non-boolean throws |
| `level` | `TLogLevel` | `'info'` | `'debug'`, `'info'`, `'warn'`, or `'error'` |

- **Writes only:** supported on `create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, and `restoreBy`. Ignored on reads.
- **Validation:** `log: null` or a non-boolean `use` throws before writing.

### Query interface validation

Schema registration is checked inside `findMany` when a query uses `include`, or when zero-column `fields` routes to the relational path. Valid `fields`-only reads run on Core `select` and do not trigger `findMany`.

If `connector.query` is missing, the executor throws:

```text
Error: [UserRepository] Connector query interface not available | Ensure datasource is properly configured with schema
```

If the entity key is missing from `connector.query`, it throws:

```text
Error: [UserRepository] Schema key mismatch | Entity name 'User' not found in connector.query | Available keys: [Configuration, Post] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key
```

### Connector resolution errors

Before executing SQL, every verb awaits `acquireConnector()`, which opens a deferred datasource and delegates to `resolveConnector()`.

- Inactive transaction: `[<Repo>][resolveConnector] Transaction is no longer active`
- Non-relational handle: `[<Repo>][resolveConnector] Transaction is not a relational transaction`
