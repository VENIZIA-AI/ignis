---
title: SoftDeletableRepository
description: Repository with soft-delete and restore operations using deletedAt timestamps
difficulty: intermediate
---

# SoftDeletableRepository

`SoftDeletableRepository` overrides deletes to set `deletedAt` in one `UPDATE` and adds `restoreById`, `restoreBy`, and `findById` with `isStrict`. For general repository usage, see [Repositories](./).

## Setup

Add a nullable `deletedAt` column (`TDeletedAtColumn`: `AnyColumn<{ data: Date | string | null }>`, works on PostgreSQL and SQLite) and set the default filter to exclude deleted rows:

```typescript
import { model, repository, SoftDeletableRepository } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

import { PostgresDataSource } from '../datasources/postgres.datasource';

export const categoryTable = pgTable('Category', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs({
    deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
  }),
  name: text('name').notNull(),
  status: text('status').notNull(),
});

@model({
  settings: {
    properties: { hidden: ['deletedAt'] },
    query: { filter: { where: { deletedAt: null } } },
  },
})
export class Category extends ModelFactory.defineEntity({ table: categoryTable }) {}

@repository({ model: Category, dataSource: PostgresDataSource })
export class CategoryRepository extends SoftDeletableRepository<typeof Category.schema> {}
```

Missing `deletedAt` on the schema is a compile error. For the neutral/PostgreSQL/SQLite hierarchy, see [Repository class hierarchy](./advanced#repository-class-hierarchy).

## Delete and restore

```typescript
// Soft delete (sets deletedAt = new Date())
await categoryRepository.deleteById({ id: '123' });

// Soft delete and update another column in the same UPDATE
await categoryRepository.deleteById({ id: '123', data: { status: 'ARCHIVED' } });

// Hard delete (delegates to parent DELETE)
await categoryRepository.deleteById({ id: '123', options: { shouldHardDelete: true } });

// Bulk soft delete (empty where requires force: true)
await categoryRepository.deleteBy({ where: { status: 'archived' } });

// Restore (clears deletedAt = null; forces shouldSkipDefaultFilter: true)
await categoryRepository.restoreById({ id: '123' });
await categoryRepository.restoreBy({ where: { status: 'ARCHIVED' } });
```

### Writing `deletedAt` and extra `data`

- `updateById`, `updateBy`, `updateEach`, and `upsert` refuse any `data` containing `deletedAt` (including `null`) with HTTP `400`. This guard lives on `SoftDeletableRepository` and `SoftDeletableSqliteRepository`; another repository over the same table is not guarded.
- `deletedAt` is in the default `properties.stamped` list, so default `CRUDControllerFactory.build` `POST`/`PATCH` bodies omit it.
- Soft-delete `data` is checked against the `DELETE` row scope, not `UPDATE`. Out-of-scope values throw `403`.
- Soft-delete `data` may not contain `deletedAt` or `id` (`400`).
- `data` cannot be combined with `shouldHardDelete: true` (`400`).
- Restore methods take no `data`.

### findById with isStrict

`SoftDeletableRepository` adds `isStrict` to `findById` to throw `404` (`RepositoryErrors.ENTITY_NOT_FOUND`, code `core.repository.entity_not_found`) when no row is found:

```typescript
const category = await categoryRepository.findById({
  id: '123',
  options: { retry: { maxAttempts: 4 }, isStrict: true },
});
```

- When combined with `retry`, the retry loop runs first so a strict read waits out replica lag before throwing `404`.
- With `id: undefined`, no query runs and `isStrict: true` throws `404`. Without `isStrict`, `findById` returns `null`.
- All other read verbs (`find`, `findOne`, `count`, `existsWith`) are inherited unchanged. Pass `options: { shouldSkipDefaultFilter: true }` to include soft-deleted rows.

## Options reference

### Delete options

| Option | Type | Default | Description |
|---|---|---|---|
| `shouldHardDelete` | `boolean` | `false` | Runs real `DELETE`; cannot be combined with `data` |
| `shouldReturn` | `boolean` | `true` | Returns the affected row(s) |
| `force` | `boolean` | `false` | Allows empty `where` on `deleteBy` |
| `transaction` | `IDatabaseTransaction` | none | Active transaction handle |
| `log` | `TRepositoryLogOptions` | none | Logs write operation |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skips `settings.query.filter` |

### Restore options

| Option | Type | Default | Description |
|---|---|---|---|
| `shouldReturn` | `boolean` | `true` | Returns the restored row(s) |
| `force` | `boolean` | `false` | Allows empty `where` on `restoreBy` |
| `transaction` | `IDatabaseTransaction` | none | Active transaction handle |
| `log` | `TRepositoryLogOptions` | none | Logs write operation |
| `shouldSkipDefaultFilter` | `boolean` | `true` (forced) | Always forced `true` so soft-deleted rows match |

`restoreById` and `restoreBy` always type `data` as nullable (no literal `shouldReturn` overload).

## See also

- [Repositories](./)
- [Bulk and nested updates](./advanced/bulk-and-nested-updates)
- [Locking and read retry](./advanced/locking-and-read-retry#read-retry-replica-lag)
