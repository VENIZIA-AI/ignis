---
title: Repositories
description: Perform type-safe CRUD reads, batch writes, upserts, cursor scans, relation includes, and soft deletes with IGNIS repositories.
difficulty: beginner
---

# Repositories

**How do services read and write database rows without writing Drizzle boilerplate on every query?** Through repositories, which bind a `@model` and a `@datasource` into one typed CRUD class.

If a model is the table's blueprint and a datasource is the connection, a repository is the storekeeper who fetches, checks, and saves rows while applying hidden columns, default filters, and row access scopes automatically. Without repositories, every service repeats query builders and forgets model guards.

For repositories backed by another service's HTTP API (`RepositoryTypes.REMOTE`) or raw SQL (`RepositoryTypes.RAW`), see [Repositories Reference](/references/base/repositories/#read-and-write-another-service-s-api).

## Your first repository

Decorate a class extending `DefaultCRUDRepository` with `@repository({ model, dataSource })`. IGNIS auto-injects the datasource and resolves the model schema with no constructor required:

```ts
// src/repositories/configuration.repository.ts
import { DefaultCRUDRepository, repository } from '@venizia/ignis';
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Configuration, configurationTable } from '#src/models/entities';

@repository({ model: Configuration, dataSource: PostgresDataSource })
export class ConfigurationRepository extends DefaultCRUDRepository<typeof configurationTable> {}
```

With `artifacts: AutoArtifacts` in your application config, IGNIS discovers and registers `@repository()` classes at boot before `preConfigure()`.

### Injecting extra dependencies

When a repository needs additional dependencies (or extends `ReadableRepository` for read-only access), add a constructor whose **first parameter** injects the datasource with `@inject({ target })` (placing `@inject` at index 0 disables auto-injection):

```ts
// src/repositories/user.repository.ts
import { inject, ReadableRepository, repository } from '@venizia/ignis';
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { User, userTable } from '#src/models/entities';
import { AuditService } from '#src/services/audit.service';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends ReadableRepository<typeof userTable> {
  constructor(
    @inject({ target: PostgresDataSource })
    dataSource: PostgresDataSource,

    @inject({ target: AuditService })
    private readonly auditService: AuditService,
  ) {
    super(dataSource);
  }

  async findAudited(opts: { id: string }) {
    const user = await this.findById({ id: opts.id });
    await this.auditService.recordRead({ userId: opts.id });
    return user;
  }
}
```

Do not serve cached rows from a repository by id alone: a cache hit skips the row access scope, so one tenant can receive another tenant's row.

## Choosing a base class

| PostgreSQL class | Capabilities |
|---|---|
| `ReadableRepository` | Read-only (`find`, `findOne`, `findById`, `findEvery`, `count`, `existsWith`); writes throw `OPERATION_NOT_ALLOWED` |
| `PersistableRepository` | Reads + writes (`create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`) |
| `DefaultCRUDRepository` | Same methods as `PersistableRepository` - recommended default |
| `SoftDeletableRepository` | Sets `deletedAt` on delete instead of removing rows, adds `restoreById`/`restoreBy` and `findById({ options: { isStrict } })` |

Each PostgreSQL class extends its own engine-neutral `*RelationalRepository` rung rather than the PostgreSQL class above it; SQLite provides matching `*SqliteRepository` classes. See [Advanced Repository Features](/references/base/repositories/advanced#repository-class-hierarchy).

## Basic CRUD and includes

Read methods return data directly (`find` returns an array, `findOne`/`findById` return a row or `null`, `count` returns `{ count }`). Write methods return `{ count, data }`. Always pass an explicit `limit` to `find(...)`:

```ts
import type { ConfigurationRepository } from '#src/repositories/configuration.repository';

export const runConfigurationExamples = async (opts: {
  configurationRepository: ConfigurationRepository;
}) => {
  const { configurationRepository } = opts;

  // Paginated read with ordering and range metadata
  const page = await configurationRepository.find({
    filter: {
      where: { group: 'SYSTEM' },
      fields: ['id', 'code', 'group'],
      order: ['createdAt DESC'],
      limit: 20,
      skip: 0,
    },
    options: { shouldQueryRange: true },
  });
  // page = { data: [...], range: { start: 0, end: 19, total: 150 } }

  // Include a relation declared on the model
  const configWithCreator = await configurationRepository.findOne({
    filter: {
      where: { code: 'APP_NAME' },
      include: [{ relation: 'creator' }],
    },
  });

  // Bulk insert in one statement (skip RETURNING with shouldReturn: false)
  const { data: created } = await configurationRepository.createAll({
    data: [
      { code: 'FEATURE_A', group: 'SYSTEM' },
      { code: 'FEATURE_B', group: 'SYSTEM' },
    ],
  });

  // Update and delete by id
  await configurationRepository.updateById({
    id: created[0].id,
    data: { description: 'Enabled' },
  });
  await configurationRepository.deleteById({ id: created[1].id });

  return { page, configWithCreator };
};
```

For all `options` (`transaction`, `shouldReturn`, `shouldQueryRange`, `shouldSkipDefaultFilter`, `force`, `lock`, `retry`, `log`), see [ExtraOptions Reference](/references/base/repositories/advanced#extraoptions-reference). `lock` requires a transaction and cannot be combined with `include` or `fields`. For query operators and nested includes, see [Filter System](/references/base/filter-system/) and [Relations & Includes](/references/base/repositories/relations).

## Different data for each row with `updateEach`

`updateBy` writes one `data` payload to every matched row. Use `updateEach` when each row needs its own values (relational repositories only):

```ts
import type { ConfigurationRepository } from '#src/repositories/configuration.repository';

export const updateDescriptions = (opts: {
  configurationRepository: ConfigurationRepository;
  firstId: string;
  secondId: string;
}) => {
  return opts.configurationRepository.updateEach({
    rows: [
      { id: opts.firstId, data: { description: 'First' } },
      { id: opts.secondId, data: { description: 'Second' } },
    ],
  });
};
```

- Runs `N` separate updates in order inside one transaction (joins `options.transaction` if passed, otherwise opens and commits its own).
- **Partial-write warning**: if row `i` throws (`400` or `403`), `updateEach` rolls back its own transaction, but when you pass `options.transaction` you must roll back on error or rows `1..i-1` remain written if you commit.
- Applies default filter, row access scope, hidden fields, and audit stamps per row: an unmatched row returns `null` at `data[i]` and adds `0` to `count`. Repeated ids run once per occurrence.
- Empty `rows: []` returns `{ count: 0, data: [] }` (or `data: null` when `shouldReturn: false`) without opening a transaction.

## Upsert

`upsert` runs one `INSERT ... ON CONFLICT (key) DO UPDATE` statement with no prior read on PostgreSQL, PGlite, and SQLite (relational repositories only). Pass a key declared with `UniqueKey.of` ([Unique Keys](./models#unique-keys)), or omit `on` to conflict on the primary key:

```ts
import { SelfOrderCache } from '#src/models/entities';
import type { SelfOrderCacheRepository } from '#src/repositories/self-order-cache.repository';

export const saveCacheEntry = async (opts: {
  cacheRepository: SelfOrderCacheRepository;
  merchantId: string;
  cacheKey: string;
  value: Record<string, unknown>;
  expiresAt: Date;
}) => {
  const { cacheRepository, merchantId, cacheKey, value, expiresAt } = opts;

  // The type needs `merchantId`; the write guard refuses one outside the access scope.
  // Refresh only `value` on conflict; omit `update` to update all non-key columns in `data`.
  return cacheRepository.upsert({
    data: { merchantId, cacheKey, value, expiresAt },
    on: SelfOrderCache.keys.merchantCacheKey,
    update: ['value'],
  });
};
```

- **`update` columns**: defaults to every column set in `data` except the conflict key, primary key, `createdAt`, and `createdBy`. Naming a key column, primary key, `createdAt`/`createdBy`, or a column missing from `data` throws before SQL runs. `UpsertPlan.build` also throws when `data` sets no updatable column outside the key.
- **Scoped and guarded**: the insert passes the `CREATE` write guard (filling scope columns under `ScopeWriteGuards.ASSIGN`), the update columns pass the `UPDATE` guard, and an existing row holding the key must satisfy both the `UPDATE` scope and the model's default filter - otherwise the row is untouched and `upsert` throws `403` (`core.repository.scope_write_denied`). **`shouldSkipDefaultFilter` is ignored by `upsert`.**
- **Non-null keys**: every conflict key column must hold a value (or be assigned by `write.mode: 'assign'`); a `null` throws `400` unless the key is a PostgreSQL `nullsNotDistinct()` unique constraint.
- **Partial indexes**: a partial index sends its `where` as the conflict target, so a soft-deleted twin does not conflict (a new row is inserted beside it). Sending a row that already violates the partial predicate never conflicts either.
- **Defaults and `through`**: column defaults run on insert, `$onUpdate` (`modifiedAt`, `modifiedBy`) runs on conflict, hidden fields are written but omitted from `RETURNING`, and `access.through` models automatically run inside a transaction. There is no `upsertAll`.

See [Bulk and Nested Updates](/references/base/repositories/advanced/bulk-and-nested-updates) for the full `upsert`, `updateEach`, and `findEvery` option tables and JSON path updates.

## Cursor scanning with `findEvery`

For batch jobs or exports, `findEvery` yields pages in ascending `id` order using a keyset cursor (`id > lastId`) so concurrent inserts or deletes never shift pages (relational repositories only):

```ts
import type { UserRepository } from '#src/repositories/user.repository';

export const exportUsers = async (opts: {
  userRepository: UserRepository;
  onPage: (rows: Array<{ id: string; email: string }>) => Promise<void>;
}) => {
  for await (const page of opts.userRepository.findEvery({
    filter: { where: { email: { like: '%@example.com' } }, fields: ['id', 'email'] },
    pageSize: 200,
  })) {
    await opts.onPage(page);
  }
};
```

- Each page applies default filter, row access scope, and hidden fields; `break`, `return`, or throwing stops immediately with no extra query.
- `pageSize` defaults to `Math.min(500, ceiling)` where `ceiling = Math.min(10_000, limit.max ?? 1000)`.
- **First-iteration `400` refusals** (thrown when iteration starts, not when `findEvery` is called): passing `order`, `limit`, `skip`, `offset`, or `include`; an out-of-range or non-integer `pageSize`; a composite/non-unique `id`; or a hidden `id` column. When `fields` omits `id`, `findEvery` reads `id` internally and strips it from yielded rows.

## Soft deletes

Extend `SoftDeletableRepository` on a model with a `deletedAt` column (via `PostgresTzEnricher` with `deleted: { use: true, ... }`) and default filter `{ where: { deletedAt: null } }`:

```ts
// src/models/entities/category.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const categoryTable = pgTable('Category', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs({
    deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
  }),
  name: text('name').notNull(),
});

@model({
  settings: {
    properties: { hidden: ['deletedAt'] },
    query: { filter: { where: { deletedAt: null } } },
  },
})
export class Category extends ModelFactory.defineEntity({ table: categoryTable }) {}
```

```ts
// src/repositories/category.repository.ts
import { repository, SoftDeletableRepository } from '@venizia/ignis';
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Category, categoryTable } from '#src/models/entities';

@repository({ model: Category, dataSource: PostgresDataSource })
export class CategoryRepository extends SoftDeletableRepository<typeof categoryTable> {}
```

`deleteById` and `deleteBy` set `deletedAt` instead of removing rows (pass `options: { shouldHardDelete: true }` for a physical `DELETE`), and `restoreById`/`restoreBy` clear `deletedAt` while automatically bypassing the default filter. `updateById`, `updateBy`, `updateEach`, and `upsert` refuse payloads containing `deletedAt` (`400`). See [SoftDeletableRepository Reference](/references/base/repositories/soft-deletable).

## See also

- [Repositories Reference](/references/base/repositories/)
- [Transactions](./transactions)
- [Model Settings](./model-settings)
