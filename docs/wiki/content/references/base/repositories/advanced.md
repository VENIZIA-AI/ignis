---
title: Advanced Repository Features
description: Class hierarchy, ExtraOptions, default-filter bypass, and direct connector access
difficulty: intermediate
---

# Advanced Repository Features

Reference for the repository class hierarchy, `ExtraOptions`, default-filter bypass rules, and direct connector access.

| Sub-page | Topics |
|---|---|
| [Locking and read retry](./advanced/locking-and-read-retry) | `LockStrengths`, `TLockConfig`, SQLite `501`, `IReadRetryOptions` |
| [Bulk and nested updates](./advanced/bulk-and-nested-updates) | `createAll`, `upsert`, `updateEach`, `force`, `findEvery`, JSON paths |
| [Return types and debugging](./advanced/return-types-and-debugging) | Query routing, limits, `shouldQueryRange`, `shouldReturn`, `options.log`, validation |

## Repository class hierarchy

Behavior lives on the engine-neutral `*RelationalRepository` chain (`@venizia/ignis-connectors/relational`). Each engine subclass extends its own neutral rung directly (for example, `DefaultCRUDRepository` extends `DefaultRelationalRepository`, not `PersistableRepository`) and rebinds `ExtraOptions` and `TDataSource`:

| Neutral class | PostgreSQL binding | SQLite binding | Scope | Adds |
|---|---|---|---|---|
| `AbstractRepository` | - | - | - | Engine-neutral base (`@venizia/ignis-kernel`) |
| `RelationalBaseRepository` | `PostgresBaseRepository` | `SqliteBaseRepository` | - | Builders, hidden columns, default filter, row scope |
| `ReadableRelationalRepository` | `ReadableRepository` | `ReadableSqliteRepository` | `READ_ONLY` | Read verbs (writes throw `OPERATION_NOT_ALLOWED`) |
| `PersistableRelationalRepository` | `PersistableRepository` | `PersistableSqliteRepository` | `READ_WRITE` | `create`, `createAll`, `upsert`, `update*`, `delete*` |
| `DefaultRelationalRepository` | `DefaultCRUDRepository` | `DefaultSqliteRepository` | `READ_WRITE` | Default CRUD entry point |
| `SoftDeletableRelationalRepository` | `SoftDeletableRepository` | `SoftDeletableSqliteRepository` | `READ_WRITE` | Soft delete, `restoreById`, `restoreBy`, strict `findById` |

For PGlite, import `PGliteCRUDRepository` from `@venizia/ignis-connectors/postgres`. It is `DefaultCRUDRepository` at runtime, pre-bound to `TPGliteDataSource` and `IDatabaseExtraOptions` so a `pg.Pool` datasource is a compile error.

Import PostgreSQL classes from `@venizia/ignis` or `@venizia/ignis-connectors/postgres`, SQLite classes from `@venizia/ignis-connectors/sqlite`, and neutral classes from `@venizia/ignis-connectors/relational`.

## ExtraOptions reference

Every verb accepts `options` typed as `IExtraOptions` (narrowed to `IDatabaseExtraOptions` on PostgreSQL and `ISqliteExtraOptions` on SQLite):

| Option | Type | Default | Applies to |
|---|---|---|---|
| `transaction` | `IRelationalTransaction` | `undefined` | All verbs |
| `log` | `TRepositoryLogOptions` | `undefined` | Write verbs only (ignored on reads) |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skips `settings.query.filter` (ignored by `upsert`) |
| `lock` | `TLockOptions` | `undefined` | `find`, `findOne`, `findById`, `findEvery` |
| `retry` | `IReadRetryOptions` | `undefined` | `find`, `findOne`, `findById` (skipped in tx) |
| `shouldQueryRange` | `boolean` | `false` | `find` only (returns `{ data, range }`) |
| `shouldReturn` | `boolean` | `true` | Write verbs only |
| `force` | `boolean` | `false` | `updateBy`, `deleteBy`, `restoreBy` |

`retry` on a write verb is a compile error.

## Default filter bypass

> [!WARNING] Row scope and upsert cannot be bypassed
> `shouldSkipDefaultFilter: true` skips only `@model` `settings.query.filter`. It never skips `settings.access` row scoping. `upsert` ignores `shouldSkipDefaultFilter` so a conflict never modifies a row hidden by the default filter.

## Direct connector access

Use `repository.connector` only when the repository API cannot express a query:

```typescript
import { eq, sql } from 'drizzle-orm';

const rows = await userRepository.connector
  .select({ userId: userTable.id, postCount: sql<number>`count(${postTable.id})` })
  .from(userTable)
  .leftJoin(postTable, eq(userTable.id, postTable.authorId))
  .groupBy(userTable.id);
```

> [!WARNING] Bypasses repository guards
> Queries through `repository.connector` bypass hidden-property exclusion, default filters, and `settings.access` row scoping.

For `acquireConnector()` and `resolveConnector()` errors, see [Return types and debugging](./advanced/return-types-and-debugging#query-interface-validation).

## Moved sections

### Read retry (replica lag)

See [Locking and read retry: Read retry (replica lag)](./advanced/locking-and-read-retry#read-retry-replica-lag).

### Moved from the removed mixins

`FieldsVisibilityMixin` and `DefaultFilterMixin` are removed. Their methods (`getHiddenProperties()`, `getVisibleProperties()`, `hasHiddenProperties()`, `getDefaultFilter()`, `hasDefaultFilter()`, and `applyDefaultFilter()`) now live on `RelationalBaseRepository`.

## See also

- [Repositories](./)
- [Relations & Includes](./relations)
- [SoftDeletableRepository](./soft-deletable)
