---
title: SoftDeletableRepository
description: Repository with soft-delete and restore operations using deletedAt timestamps
difficulty: intermediate
---

# SoftDeletableRepository

Reference for `SoftDeletableRepository`. Delete methods set a `deletedAt` timestamp instead of removing the row, with matching restore methods. For the common tasks, start with the [Repositories overview](/references/base/repositories/).

## Setup

### 1. Define the model with a `deletedAt` column

Use the `PostgresTzEnricher.generateColumnDefs` enricher with the `deleted` option enabled:

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import {
  BaseEntity,
  model,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis';

@model({
  settings: {
    properties: { hidden: ['deletedAt'] },
    query: { filter: { where: { deletedAt: null } } },
  },
})
export class Category extends BaseEntity<typeof Category.schema> {
  static override schema = pgTable('Category', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs({
      deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
    }),
    name: text('name').notNull(),
  });
}
```

> [!IMPORTANT]
> - The model **must** have a `deletedAt` column. `SoftDeletableRepository` requires `TSoftDeletableTableSchema`, which enforces `{ deletedAt: AnyColumn<{ data: Date | string | null }> }`. The bound is Drizzle's dialect-free `AnyColumn`, the exact twin of `AnyPgColumn`, so the same column satisfies it on SQLite too.
> - Set `query: { filter: { where: { deletedAt: null } } }` in `@model` settings so soft-deleted records are excluded by default.
> - Optionally add `deletedAt` to `properties.hidden` to hide it from API responses.
> - Use `PostgresTzEnricher.generateColumnDefs` with `deleted: { use: true, ... }` (which uses `isoTimestamp`) to add the column, or define it manually with `timestamp('deleted_at', { mode: 'date', withTimezone: true })`.

### 2. Extend `SoftDeletableRepository`

```typescript
import { repository, SoftDeletableRepository } from '@venizia/ignis';
import { Category } from '#src/models/category.model';
import { PostgresDataSource } from '#src/datasources/postgres.datasource';

@repository({ model: Category, dataSource: PostgresDataSource })
export class CategoryRepository extends SoftDeletableRepository<typeof Category.schema> {}
```

## Delete Operations

- **Delete sets a timestamp, not a `DELETE`.** All delete methods set `deletedAt = new Date()` instead of removing the row, in one `UPDATE`. They do not go through `updateById` or `updateBy`, which refuse `deletedAt`.
- **Extra columns in the same statement.** `deleteById`, `deleteBy` take an optional `data`, written with `deletedAt` in that one `UPDATE`. See [Writing other columns with a soft delete](#writing-other-columns-with-a-soft-delete).
- **Bypass with `shouldHardDelete`.** Pass `options.shouldHardDelete: true` to skip soft delete and delegate to the parent's real `DELETE`.

### deleteById

The snippets below call `repository`, an instance of the `CategoryRepository` above.

```typescript
declare const repository: CategoryRepository;

// Soft delete: sets deletedAt timestamp
const result = await repository.deleteById({ id: '123' });
// { count: 1, data: { id: '123', name: 'Electronics', deletedAt: '2026-03-06T...' } }

// Without returning data
const result = await repository.deleteById({
  id: '123',
  options: { shouldReturn: false },
});

// Soft delete and set another column in the same statement
const result = await repository.deleteById({ id: '123', data: { status: 'ARCHIVED' } });

// Hard delete: physically removes the row
const result = await repository.deleteById({
  id: '123',
  options: { shouldHardDelete: true },
});
```

### deleteBy

`where` only needs `options.force: true` when `where` is empty. A non-empty condition never needs `force`.

```typescript
// Soft delete matching records (non-empty where, no force needed)
const result = await repository.deleteBy({
  where: { status: 'archived' },
});

// Soft delete every row (empty where requires force)
const result = await repository.deleteBy({
  where: {},
  options: { force: true },
});

// Hard delete matching records
const result = await repository.deleteBy({
  where: { status: 'archived' },
  options: { shouldHardDelete: true },
});
```

## Restore Operations

- **Restore clears the timestamp.** Restore methods set `deletedAt = null`.
- **Default filter is bypassed automatically.** Restore methods internally pass `shouldSkipDefaultFilter: true`, so they can find the soft-deleted records the default filter would otherwise hide. You don't need to set this yourself.

### restoreById

```typescript
const result = await repository.restoreById({ id: '123' });
// { count: 1, data: { id: '123', name: 'Electronics', deletedAt: null } }

// Without returning data
const result = await repository.restoreById({
  id: '123',
  options: { shouldReturn: false },
});
```

### restoreBy

```typescript
// Restore all soft-deleted records (empty where requires force)
const result = await repository.restoreBy({
  where: {},
  options: { force: true },
});

// Restore matching records
const result = await repository.restoreBy({
  where: { name: 'Electronics' },
});
```

## Read Operations

### findById with isStrict

`SoftDeletableRepository` overrides `findById` to support an `isStrict` option that throws a `404 Not Found` error when the record doesn't exist:

```typescript
// Returns null if not found (default)
const category = await repository.findById({ id: '123' });

// Throws 404 if not found
const category = await repository.findById({
  id: '123',
  options: { isStrict: true },
});
// Throws 404 (RepositoryErrors.ENTITY_NOT_FOUND, code 'core.repository.entity_not_found'):
// [CategoryRepository][findById] Entity with id 123 not found
```

- **`isStrict` is the only thing the override adds.** Every other `findById` option (`retry`, `transaction`, `shouldSkipDefaultFilter`, `lock`) behaves as on `DefaultCRUDRepository`, as does `filter`. `log` is accepted on the type but ignored on reads.
- **Everything else is inherited unchanged.** `find`, `findOne`, `count`, `existsWith` behave as on `DefaultCRUDRepository`.
- **The default filter excludes soft-deleted rows.** IGNIS applies `{ deletedAt: null }` automatically; pass `options: { shouldSkipDefaultFilter: true }` to include them.

You can combine `isStrict` with [read retry](./advanced/locking-and-read-retry#read-retry-replica-lag). The retry loop runs first, so a strict read waits out replica lag before it throws:

```typescript
const category = await repository.findById({
  id: '123',
  options: { retry: { maxAttempts: 4 }, isStrict: true },
});
```

## Options Reference

### Delete Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shouldHardDelete` | `boolean` | `false` | Bypass soft delete and physically remove the row. Refused when the call also passes `data` |
| `shouldReturn` | `boolean` | `true` | Return the updated/deleted record |
| `force` | `boolean` | `false` | Allow an empty `where` condition (`deleteBy`) |
| `transaction` | `IDatabaseTransaction` | none | Transaction context (neutral: `IRelationalTransaction`) |
| `log` | `{ use: boolean; level?: TLogLevel }` | none | Enable operation logging |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Bypass the default filter |

### Restore Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shouldReturn` | `boolean` | `true` | Return the restored record |
| `force` | `boolean` | `false` | Allow an empty `where` (`restoreBy` only; `restoreById` has no `force`) |
| `transaction` | `IDatabaseTransaction` | none | Transaction context (neutral: `IRelationalTransaction`) |
| `log` | `{ use: boolean; level?: TLogLevel }` | none | Enable operation logging |
| `shouldSkipDefaultFilter` | `boolean` | `true` (forced) | Always forced to `true` so soft-deleted rows can be found |

## How It Works

| Operation | SQL Behavior |
|-----------|-------------|
| `deleteById` | `UPDATE SET deletedAt = new Date() [, ...data] WHERE id = ?` |
| `deleteBy` | `UPDATE SET deletedAt = new Date() [, ...data] WHERE ...` |
| `restoreById` | `UPDATE SET deletedAt = NULL WHERE id = ?` (with `shouldSkipDefaultFilter: true`) |
| `restoreBy` | `UPDATE SET deletedAt = NULL WHERE ...` (with `shouldSkipDefaultFilter: true`) |
| `find` / `findOne` / `count` | Default filter automatically adds `WHERE deletedAt IS NULL` |
| `deleteById({ shouldHardDelete: true })` | `DELETE FROM ... WHERE id = ?` (delegates to the parent repository) |

> [!TIP]
> `shouldHardDelete` bypasses soft delete entirely and calls `super`, which is `DefaultRelationalRepository`'s delete implementation: a real SQL `DELETE`.

## Writing deletedAt

`deletedAt` changes only through `deleteById`, `deleteBy` and the restore methods. `updateById`, `updateBy`, `updateEach` and `upsert` refuse a `data` that carries it, with any value including `null`: the call fails with a 400 and writes nothing.

`deletedAt` is in the default `properties.stamped` list of a model, so the default `POST` and `PATCH` bodies of `CRUDControllerFactory.build` leave it out. A route you give your own `request.body` keeps whatever that body declares.

> [!NOTE]
> The default bodies follow the model, not the repository. The 400 is raised by `SoftDeletableRepository` and `SoftDeletableSqliteRepository`; another repository over the same table still accepts `deletedAt` in an update.

### Writing other columns with a soft delete

A call that must change another column when it deletes passes `data`. It is written in the same `UPDATE` as `deletedAt`, so the two cannot be torn apart, for example to move a row out of a partial unique index in one statement:

```typescript
await repository.deleteById({ id: '123', data: { status: 'ARCHIVED' } });
await repository.deleteBy({ where: { status: 'DRAFT' }, data: { status: 'ARCHIVED' } });
```

A soft delete is a delete to the row scope, so the row selection and the values in `data` are checked against the `DELETE` scope, not the `UPDATE` one. A value outside that scope is refused with a 403, and a row outside it is not touched.

- **`data` may not carry `deletedAt` or `id`.** The call fails with a 400.
- **`data` and `shouldHardDelete` do not mix.** A hard delete writes no columns, so the call fails with a 400.
- **Restore takes no `data`.**

## With Transactions

```typescript
const tx = await this.categoryRepository.beginTransaction();
try {
  await this.categoryRepository.deleteById({ id: '123', options: { transaction: tx } });
  await this.auditRepository.create({
    data: { action: 'soft_delete', entityId: '123' },
    options: { transaction: tx },
  });
  await tx.commit();
} catch (error) {
  try {
    await tx.rollback();
  } catch (rollbackError) {
    // Keep the original error; log rollbackError if you need it.
  }
  throw error;
}
```

## Type Constraint

`SoftDeletableRepository` enforces that the schema includes a `deletedAt` column at the type level:

```typescript
export type TDeletedAtColumn = AnyColumn<{ data: Date | string | null }>;

export type TSoftDeletableTableSchema = TTableSchemaWithId & {
  deletedAt: TDeletedAtColumn;
};

export class SoftDeletableRelationalRepository<
  EntitySchema extends TSoftDeletableTableSchema = TSoftDeletableTableSchema,
  // ...
> extends DefaultRelationalRepository<EntitySchema, ...> { }
```

If your schema does not have a `deletedAt` column, you get a TypeScript compilation error when extending `SoftDeletableRepository`.

## Class Hierarchy

The behavior lives on the engine-neutral `SoftDeletableRelationalRepository`, the last rung of the relational chain:

```
AbstractRepository (engine-neutral, @venizia/ignis-kernel)
  -> RelationalBaseRepository
    -> ReadableRelationalRepository
      -> PersistableRelationalRepository
        -> DefaultRelationalRepository
          -> SoftDeletableRelationalRepository
```

`SoftDeletableRepository` is the Postgres binding of that last rung: a subclass, not an alias:

```
SoftDeletableRelationalRepository
  -> SoftDeletableRepository (Postgres)        <-- you are here
  -> SoftDeletableSqliteRepository (SQLite)
```

It rebinds `ExtraOptions` to `IDatabaseExtraOptions` and `TDataSource` to `IPostgresDataSource`, and adds nothing else. It does **not** extend `DefaultCRUDRepository`, even though the neutral class it extends does extend `DefaultRelationalRepository`.

## Quick Reference

| Want to... | Code |
|------------|------|
| Soft delete by ID | `repository.deleteById({ id })` |
| Hard delete by ID | `repository.deleteById({ id, options: { shouldHardDelete: true } })` |
| Soft delete by condition | `repository.deleteBy({ where })` |
| Soft delete and set a column | `repository.deleteById({ id, data: { status } })` |
| Restore by ID | `repository.restoreById({ id })` |
| Restore by condition | `repository.restoreBy({ where })` |
| Find including deleted | `repository.find({ filter, options: { shouldSkipDefaultFilter: true } })` |
| Strict findById (404) | `repository.findById({ id, options: { isStrict: true } })` |

## See also

- [Repositories overview](/references/base/repositories/): CRUD basics, common tasks
- [Advanced Features](./advanced): `shouldQueryRange`, locking, bulk operations, performance
- [Default Filter](/references/base/filter-system/default-filter): configuring `@model` default filters
- [Models: Full Reference](/references/base/models-reference): `@model`, entity hierarchy, schema enrichers
