---
title: Default Filter
description: Automatically apply filter conditions to all repository queries
difficulty: intermediate
---

# Default Filter

A model's `settings.query.filter` merges into every `find`, `findOne`, `findById`, `count`, `upsert`, `updateById`, `updateBy`, `deleteById`, and `deleteBy` call for that model. Use it for soft delete, multi-tenancy, active-record scoping, and default query conditions without repeating `where` at every call site.

```typescript
import { userTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { filter: { where: { isDeleted: false }, limit: 100 } } },
})
export class User extends ModelFactory.defineEntity({ table: userTable }) {}
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `settings.query.filter` | `TFilter` | none | Filter merged into every query for the model |
| `settings.query.limit.default` | `number` (positive integer) | `DEFAULT_LIMIT` (`10`) | Per-model row cap, independent of `settings.query.filter` |
| `options.shouldSkipDefaultFilter` | `boolean` | `false` | Drops the entire `settings.query.filter` (including any `limit` inside it) for one call |

`settings.query.filter` takes `where`, `limit`, `offset`, `skip`, `order`, `fields`, and `include`. For how `settings.query.limit.default` resolves, see [Default limit resolution](./fields-order-pagination#default-limit-resolution).

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({ filter: { where: { status: 'active' } } });
// WHERE "isDeleted" = false AND "status" = 'active' LIMIT 100
```

## Merge semantics

`applyDefaultFilter()` merges the model's `settings.query.filter` with the caller's filter through `FilterBuilder.mergeFilter()`.

- **`where` narrows per key.** See the narrowing law below.
- **Everything else is caller-wins-if-defined.** A caller value replaces the default, while `undefined` never replaces it. Spreading an optional object cannot silently clear a default limit or sort order.

| Property | Merge strategy |
|---|---|
| `where` | Per-key narrowing (below) |
| `limit`, `offset`, `skip`, `order`, `fields`, `include` | Caller replaces default when caller value is defined |

### The `where` narrowing law

Keys present on only one side pass through unchanged. When the same key appears on both sides, the outcome depends on shape:

| Default | Caller | Result |
|---|---|---|
| scalar | scalar | Equal: one condition. Different: AND-composed |
| operator object | operator object | AND-composed into an `and: [...]` group |
| scalar | operator object | AND-composed |
| operator object | scalar | AND-composed |

A caller asking for `isDeleted: true` against a default of `isDeleted: false` gets zero rows. Server code that needs hidden rows passes `shouldSkipDefaultFilter: true`.

- **`and` collisions concatenate.** Both conjunct lists merge into one (a non-array `and` throws HTTP `400`).
- **`or` collisions cannot concatenate.** Concatenating would union instead of narrow, so each side's `or` group becomes its own conjunct.
- **Non-scalar collisions always AND-compose.** A default `createdAt` floor or tenant `inq` can be narrowed, never widened or dropped.
- **Prototype keys are refused.** `__proto__`, `constructor`, and `prototype` throw `Column NOT FOUND`.
- **There is no override.** Every collision shape composes rather than replaces, including scalar-over-scalar. Only server code can pass `options: { shouldSkipDefaultFilter: true }`; requests cannot send it. The row scope of `access.resolve` still composes outermost.

```typescript
// Default: a floor on createdAt. Caller: an upper bound on the same key.
const defaultFilter = { where: { createdAt: { gte: '2024-01-01' } } };
const userFilter = { where: { createdAt: { lte: '2024-12-31' } } };

// Both operator objects on the same key are AND-composed, so the floor survives:
// { where: { and: [{ createdAt: { gte: '2024-01-01' } }, { createdAt: { lte: '2024-12-31' } }] } }
```

Non-colliding keys combine with an implicit AND:

```typescript
// Default: { where: { isDeleted: false, tenantId: 'tenant-123' } }
// Caller:  { where: { or: [{ status: 'active' }, { priority: 'high' }] } }
// Result:  WHERE "isDeleted" = false AND "tenantId" = 'tenant-123' AND ("status" = 'active' OR "priority" = 'high')
```

## Bypassing the default filter

Pass `shouldSkipDefaultFilter: true` in `options` to drop `settings.query.filter` for one call. `find`, `findOne`, `findById`, `count`, `updateById`, `updateBy`, `deleteById`, and `deleteBy` honor it. `upsert` ignores it and always applies the default filter to its conflict `UPDATE` predicate (`setWhere`).

```typescript
import type { userTable } from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

declare const repository: DefaultCRUDRepository<typeof userTable>;

// Normal: default filter applies
await repository.find({ filter: { where: { role: 'admin' } } });
// WHERE "isDeleted" = false AND "role" = 'admin'

// Admin or maintenance path: bypassed
await repository.find({
  filter: { where: { role: 'admin' } },
  options: { shouldSkipDefaultFilter: true },
});
// WHERE "role" = 'admin' (includes soft-deleted rows)
```

> [!WARNING] Drops all of `settings.query.filter`, never lifts `settings.access`
> Passing `shouldSkipDefaultFilter: true` drops the entire `settings.query.filter` object, including any `limit`, `order`, `fields`, `offset`, `skip`, or `include` placed inside it (a `limit` there falls back to `settings.query.limit.default ?? 10`). It does **not** lift `settings.access`, which is always AND-composed on top. See [`@model` options](/references/base/models-reference/decorators-and-entities#options).

`updateById` and `deleteById` merge the default filter into `{ id }` the same way `updateBy` and `deleteBy` merge it into `where`. The bypass applies identically to all four:

```typescript
import { postRepository } from '#src/repositories';

declare const postId: string;

// Merges the default filter into { id: postId }; skip it to update a soft-deleted row
await postRepository.updateById({
  id: postId,
  data: { title: 'Restored' },
  options: { shouldSkipDefaultFilter: true },
});
```

It composes with transactions through `runInTransaction`:

```typescript
import type { postTable } from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

declare const repository: DefaultCRUDRepository<typeof postTable>;

await repository.runInTransaction({
  execute: async ({ transaction }) => {
    await repository.updateBy({
      where: { status: 'archived' },
      data: { isDeleted: true },
      options: { transaction, shouldSkipDefaultFilter: true },
    });
  },
});
```

For `updateBy` and `deleteBy`, `validateWhereCondition` checks the caller's own `where` before the default filter or row scope merges in. A default filter never satisfies the non-empty `where` check; an empty caller `where` still requires `force: true`. See [Empty where protection](../repositories/advanced/bulk-and-nested-updates#empty-where-protection).

| Scenario | Why bypass |
|---|---|
| Admin dashboard | View records hidden by a default scope |
| Data recovery | Restore soft-deleted rows |
| Cross-tenant analytics | Count or aggregate across tenants |
| Data migration | Update rows regardless of status |

`shouldSkipDefaultFilter` lives on `IExtraOptions`:

```typescript
interface IExtraOptions extends IWithTransaction {
  shouldSkipDefaultFilter?: boolean;
  log?: TRepositoryLogOptions;
  lock?: TLockOptions;
}

interface IWithTransaction {
  transaction?: ITransaction;
}
```

`log` and `lock` are documented in [Advanced Repository Features](../repositories/advanced). `log` applies to write verbs (`create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`), not reads.

## Configuring a default filter

Any `TFilter` property is valid inside `settings.query.filter`: `where`, `limit`, `offset`, `skip`, `order`, `fields`, and `include` (see [Filter System Overview](./)). Two shapes cover most cases.

**Soft delete or multi-tenant scoping** places a `where` clause on every query:

```typescript
import { postRepository } from '#src/repositories';
import { postTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

declare const postId: string;

@model({
  settings: { query: { filter: { where: { deletedAt: null } } } },
})
export class Post extends ModelFactory.defineEntity({ table: postTable }) {}

await postRepository.find({ filter: {} });
// WHERE "deletedAt" IS NULL

await postRepository.updateById({
  id: postId,
  data: { deletedAt: null },
  options: { shouldSkipDefaultFilter: true }, // restore
});
```

**Query-limit protection** belongs in `settings.query.limit.default` rather than inside `settings.query.filter`. It resolves independently (`query.limit ?? settings.query.limit.default ?? 10`, see [Default limit resolution](./fields-order-pagination#default-limit-resolution)) and is not dropped by `shouldSkipDefaultFilter`:

```typescript
import { logEntryRepository } from '#src/repositories';
import { logEntryTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { limit: { default: 1000 } } },
})
export class LogEntry extends ModelFactory.defineEntity({ table: logEntryTable }) {}

await logEntryRepository.find({ filter: {} }); // LIMIT 1000
await logEntryRepository.find({ filter: { limit: 50 } }); // LIMIT 50
```

`@model` validates `settings.query.limit.default` as a positive integer at decoration time.

## Relation include default filters

`include` applies the related model's `settings.query.filter`. Server code can bypass or scope it per relation:

```typescript
import type { userTable } from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

declare const repository: DefaultCRUDRepository<typeof userTable>;

await repository.find({
  filter: {
    include: [
      { relation: 'posts' }, // related model's default filter applies
      { relation: 'comments', shouldSkipDefaultFilter: true }, // server-only bypass
      { relation: 'tags', scope: { limit: 10, order: ['name ASC'] } }, // merges with default filter
    ],
  },
});
```

`TInclusion.shouldSkipDefaultFilter` is intentionally absent from the wire `InclusionSchema`. HTTP clients cannot send it.

## How it works

```
+------------------+     +--------------------------+     +------------------+
|  Model Settings  | --> | RelationalBaseRepository | --> | Repository Verb  |
|  query.filter    |     | applyDefaultFilter()     |     | find/count/etc.  |
+------------------+     +--------------------------+     +------------------+
                                     |
                                     v
                              +------------------+
                              |  FilterBuilder   |
                              |  mergeFilter()   |
                              +------------------+
```

`RelationalBaseRepository` implements default-filter behavior directly, with no mixin. `PostgresBaseRepository` extends it and inherits these methods:

```typescript
hasDefaultFilter(): boolean
getDefaultFilter(): TFilter | undefined
getDefaultLimit(): number | undefined
applyDefaultFilter<DO = DataObject>(opts: {
  userFilter?: TFilter<DO>;
  shouldSkipDefaultFilter?: boolean;
  dangerouslySkipScopeFilter?: boolean;
  mutation?: TScopeOperation;
}): TFilter<DO>
```

`dangerouslySkipScopeFilter` is framework-internal and never part of `IExtraOptions` or wire schemas.

`getDefaultFilter()` reads `this.modelSettings?.query?.filter`. `modelSettings` is a protected getter on `AbstractRepository`, resolved from `MetadataRegistry` by the entity constructor on first access and memoized.

Read verbs (`find`, `findOne`, `findById`, `count`) call `applyDefaultFilter()` directly. Write verbs route through `_update`, `_delete`, and `_upsert` before building the SQL condition.

To merge filters directly, reach `mergeFilter()` through the datasource's query dialect (`FilterBuilder` is abstract):

```typescript
import type { IRelationalDataSource } from '@venizia/ignis-connectors/relational';

declare const dataSource: IRelationalDataSource;

const queryDialect = dataSource.getQueryDialect();

queryDialect.mergeFilter({
  defaultFilter: { where: { isDeleted: false }, limit: 100 },
  userFilter: { where: { status: 'active' }, limit: 10 },
});
// Returns all 7 keys:
// {
//   where: { isDeleted: false, status: 'active' },
//   order: undefined,
//   limit: 10,
//   offset: undefined,
//   skip: undefined,
//   fields: undefined,
//   include: undefined,
// }
```

## See also

- [Filter System Overview](./): the `filter` shape and every operator family
- [Fields, Order & Pagination](./fields-order-pagination): `settings.query.limit.default` resolution in full
- [Advanced Repository Features](../repositories/advanced): transactions, `log`/`lock` options, and empty-where protection
