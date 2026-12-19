---
title: Advanced Repository Features
description: Class hierarchy, ExtraOptions, default-filter bypass, connector access, and links to advanced guides
difficulty: intermediate
---

# Advanced Repository Features

This hub covers repository features beyond basic CRUD: the class hierarchy, `ExtraOptions`, default-filter bypass rules, and direct connector access. For CRUD basics, start with [Repositories overview](/references/base/repositories/).

## Sub-pages

| Page | Topics |
|---|---|
| [Locking and read retry](/references/base/repositories/advanced/locking-and-read-retry) | Row-level locking, `LockStrengths`, SQLite 501, `IReadRetryOptions`, `IDuration` |
| [Bulk and nested updates](/references/base/repositories/advanced/bulk-and-nested-updates) | `createAll`, `upsert`, `updateEach`, `findEvery`, empty `where`, nested JSON updates |
| [Return types and debugging](/references/base/repositories/advanced/return-types-and-debugging) | Core vs relational queries, limits, caches, `shouldReturn`, `<R, F>`, `options.log` |

## Repository class hierarchy

All behavior lives on the engine-neutral `*RelationalRepository` ladder. Each engine adds one thin subclass per rung, binding its datasource and `ExtraOptions` generics so single-argument subclasses stay fully typed.

| Neutral class | Scope | Role |
|---|---|---|
| `AbstractRepository` | N/A | Engine-neutral base (`@venizia/ignis-kernel`) |
| `RelationalBaseRepository` | N/A | Adds builders, hidden columns, default filter, row scope |
| `ReadableRelationalRepository` | `READ_ONLY` | Reads only; write methods throw `OPERATION_NOT_ALLOWED` |
| `PersistableRelationalRepository` | `READ_WRITE` | Adds `create`, `upsert`, `update`, `delete` |
| `DefaultRelationalRepository` | `READ_WRITE` | Extends `PersistableRelationalRepository`; default choice |
| `SoftDeletableRelationalRepository` | `READ_WRITE` | Adds soft delete, `restoreById`, `restoreBy` |

Each engine subclass extends its own neutral rung directly. For example, `DefaultCRUDRepository` extends `DefaultRelationalRepository`, not `PersistableRepository`.

| Neutral class | PostgreSQL binding | SQLite binding |
|---|---|---|
| `RelationalBaseRepository` | `PostgresBaseRepository` | `SqliteBaseRepository` |
| `ReadableRelationalRepository` | `ReadableRepository` | `ReadableSqliteRepository` |
| `PersistableRelationalRepository` | `PersistableRepository` | `PersistableSqliteRepository` |
| `DefaultRelationalRepository` | `DefaultCRUDRepository` | `DefaultSqliteRepository` |
| `SoftDeletableRelationalRepository` | `SoftDeletableRepository` | `SoftDeletableSqliteRepository` |

For PGlite, import `PGliteCRUDRepository` from `@venizia/ignis-connectors/postgres`. It is `DefaultCRUDRepository` pre-bound to `TPGliteDataSource` and `IDatabaseExtraOptions` at the type level (same class at runtime). A `pg.Pool` datasource is a compile error on it.

```typescript
import {
  BaseEntity,
  PGliteCRUDRepository,
  ReadableRepository,
} from '@venizia/ignis-connectors/postgres';
import type { IPostgresDataSource, TPGliteDataSource } from '@venizia/ignis-connectors/postgres';
import type { TClass } from '@venizia/ignis-helpers/common';
import { repository } from '@venizia/ignis';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const auditLogTable = pgTable('AuditLog', {
  id: integer('id').primaryKey(),
  message: text('message').notNull(),
});
const noteTable = pgTable('Note', {
  id: integer('id').primaryKey(),
  body: text('body').notNull(),
});

class AuditLog extends BaseEntity<typeof auditLogTable> {
  static override schema = auditLogTable;
}
class Note extends BaseEntity<typeof noteTable> {
  static override schema = noteTable;
}

declare const PostgresDataSource: TClass<IPostgresDataSource>;
declare const PGliteDataSource: TClass<TPGliteDataSource>;

@repository({ model: AuditLog, dataSource: PostgresDataSource })
export class AuditLogRepository extends ReadableRepository<typeof AuditLog.schema> {}

@repository({ model: Note, dataSource: PGliteDataSource })
export class NoteRepository extends PGliteCRUDRepository<typeof Note.schema> {}
```

Neutral classes are imported from `@venizia/ignis-connectors/relational`, not from `@venizia/ignis` or `@venizia/ignis-connectors/postgres`.

## ExtraOptions reference

Every repository verb accepts `options` typed as `IExtraOptions`, narrowed to `IDatabaseExtraOptions` on PostgreSQL and `ISqliteExtraOptions` on SQLite.

| Option | Type | Default | Scope and behavior |
|---|---|---|---|
| `transaction` | `IRelationalTransaction` | `undefined` | All verbs; joins an active transaction |
| `log` | `TRepositoryLogOptions` | `undefined` | Write verbs only; ignored on reads |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skips `settings.query.filter`; ignored by `upsert` |
| `lock` | `TLockOptions` | `undefined` | `find`, `findOne`, `findById`, `findEvery` only |
| `retry` | `IReadRetryOptions` | `undefined` | `find`, `findOne`, `findById` only; skipped in tx |
| `shouldQueryRange` | `boolean` | `false` | `find` only; returns `{ data, range }` |
| `shouldReturn` | `boolean` | `true` | Write verbs only |
| `force` | `boolean` | `false` | Bulk writes (`updateBy`, `deleteBy`, `restoreBy`) |

`retry` on a write verb is a compile error. `shouldReturn` is not on any read verb's options type.

## Default filter bypass

A model's default filter (`settings.query.filter`) applies to reads, counts, updates, and deletes unless you pass `shouldSkipDefaultFilter: true`.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  status: text('status').notNull(),
});
declare const userRepository: DefaultCRUDRepository<typeof users>;

const allRows = await userRepository.find({
  filter: { where: { status: 'active' } },
  options: { shouldSkipDefaultFilter: true },
});
```

> [!WARNING] Scope filters and `upsert`
> `shouldSkipDefaultFilter: true` never skips `@model` `settings.access` row scoping. `upsert` ignores `shouldSkipDefaultFilter` completely so a conflict never updates a row hidden by the default filter.

For configuring model default filters, see [Default Filter](/references/base/filter-system/default-filter).

## Direct connector access

`repository.connector` is a getter that returns the datasource's Drizzle connector for queries outside the repository API.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { eq, sql } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const users = pgTable('User', {
  id: integer('id').primaryKey(),
  email: text('email').notNull(),
});
const posts = pgTable('Post', {
  id: integer('id').primaryKey(),
  authorId: integer('author_id').notNull(),
});
declare const userRepository: DefaultCRUDRepository<typeof users>;

const rows = await userRepository.connector
  .select({ userId: users.id, postCount: sql<number>`count(${posts.id})` })
  .from(users)
  .leftJoin(posts, eq(users.id, posts.authorId))
  .groupBy(users.id);
```

> [!WARNING] Bypasses repository guards
> Queries run through `repository.connector` bypass hidden-property exclusion, default filters, and `settings.access` row scoping. Use it only when the repository API cannot express the query.

Every repository verb acquires its connector through `acquireConnector()`, which opens a deferred datasource first and then calls `resolveConnector()`. `resolveConnector()` throws `[<Repo>][resolveConnector] Transaction is no longer active` if a transaction already ended, or `[<Repo>][resolveConnector] Transaction is not a relational transaction` if passed a non-relational handle.

## Moved sections

### Transactions

Moved to [Transactions](/guides/core-concepts/persistent/transactions).

### Hidden properties

Moved to [Models Reference: Hidden Properties](/references/base/models-reference#hidden-properties).

### Row-level locking

Moved to [Locking and read retry: Row-level locking](/references/base/repositories/advanced/locking-and-read-retry#row-level-locking).

### Read retry (replica lag)

Moved to [Locking and read retry: Read retry (replica lag)](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag).

### Performance optimization

Moved to [Return types and debugging: Performance optimization](/references/base/repositories/advanced/return-types-and-debugging#performance-optimization).

### TypeScript return types

Moved to [Return types and debugging: TypeScript return types](/references/base/repositories/advanced/return-types-and-debugging#typescript-return-types).

### Debugging

Moved to [Return types and debugging: Debugging](/references/base/repositories/advanced/return-types-and-debugging#debugging).

### Log option

Moved to [Return types and debugging: Log option](/references/base/repositories/advanced/return-types-and-debugging#log-option).

### Query interface validation

Moved to [Return types and debugging: Query interface validation](/references/base/repositories/advanced/return-types-and-debugging#query-interface-validation).

### Safety features

Moved to [Bulk and nested updates: Safety features](/references/base/repositories/advanced/bulk-and-nested-updates#safety-features).

### Empty where protection

Moved to [Bulk and nested updates: Empty where protection](/references/base/repositories/advanced/bulk-and-nested-updates#empty-where-protection).

### Moved from the removed mixins

`FieldsVisibilityMixin` and `DefaultFilterMixin` are removed; `getHiddenProperties()`, `getVisibleProperties()`, `hasHiddenProperties()`, `getDefaultFilter()`, `hasDefaultFilter()`, and `applyDefaultFilter()` now live on `RelationalBaseRepository`.

### Nested JSON updates

Moved to [Bulk and nested updates: Nested JSON updates](/references/base/repositories/advanced/bulk-and-nested-updates#nested-json-updates).

## See also

- [Repositories overview](/references/base/repositories/)
- [Relations & Includes](/references/base/repositories/relations)
- [SoftDeletableRepository](/references/base/repositories/soft-deletable)
- [DataSources Reference](/references/base/datasources-reference)
- [Retry utility](/references/utilities/retry)
