---
title: Default Filter
description: Automatically apply filter conditions to all repository queries
difficulty: intermediate
---

# Default Filter

A model's `settings.query.filter` merges into every `find`, `findOne`, `findById`, `count`, `upsert`, `updateById`, `updateBy`, `deleteById`, and `deleteBy` call for that model. Use it for soft delete, multi-tenancy, or active-record scoping without repeating `where` at every call site.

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
| `settings.query.filter` | `TFilter` | none | Filter merged into every query for the model (`where`, `limit`, `offset`, `skip`, `order`, `fields`, `include`) |
| `settings.query.limit.default` | `number` (positive integer) | `DEFAULT_LIMIT` (`10`) | Per-model row cap, independent of `settings.query.filter` |
| `options.shouldSkipDefaultFilter` | `boolean` | `false` | Drops the entire `settings.query.filter` (including any `limit` inside it) for one call |

Put default row caps in `settings.query.limit.default` rather than inside `settings.query.filter` so `shouldSkipDefaultFilter` does not clear them. See [Default limit resolution](./fields-order-pagination#default-limit-resolution).

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({ filter: { where: { status: 'active' } } });
// WHERE "isDeleted" = false AND "status" = 'active' LIMIT 100
```

## Merge semantics

`applyDefaultFilter()` merges `settings.query.filter` with the caller's filter through `FilterBuilder.mergeFilter()`:

| Property | Merge strategy |
|---|---|
| `where` | Per-key narrowing (below) |
| `limit`, `offset`, `skip`, `order`, `fields`, `include` | Caller replaces default only when defined (`undefined` keeps the default) |

### The `where` narrowing law

Keys present on only one side pass through unchanged. When the same key appears on both sides:

| Default | Caller | Result |
|---|---|---|
| scalar | scalar | Equal: one condition. Different: AND-composed |
| operator object | operator object | AND-composed into an `and: [...]` group |
| scalar | operator object | AND-composed |
| operator object | scalar | AND-composed |

- **No caller override.** A caller asking for `isDeleted: true` against a default of `isDeleted: false` gets zero rows. Only server code can pass `shouldSkipDefaultFilter: true`; wire schemas do not accept it. `settings.access` row scope still composes outermost.
- **`and` collisions concatenate.** Both lists merge into one (a non-array `and` throws HTTP `400`).
- **`or` collisions never concatenate.** Each side's `or` group stays its own conjunct so the result narrows instead of unioning.
- **Prototype keys are refused.** `__proto__`, `constructor`, and `prototype` throw `Column NOT FOUND`.

```typescript
// Default: { where: { createdAt: { gte: '2024-01-01' } } }
// Caller:  { where: { createdAt: { lte: '2024-12-31' } } }
// Result:  { where: { and: [{ createdAt: { gte: '2024-01-01' } }, { createdAt: { lte: '2024-12-31' } }] } }
```

## Bypassing the default filter

Pass `options: { shouldSkipDefaultFilter: true }` to drop `settings.query.filter` for one call. `find`, `findOne`, `findById`, `count`, `updateById`, `updateBy`, `deleteById`, and `deleteBy` honor it. `upsert` ignores it and always applies the default filter to its conflict `UPDATE` predicate (`setWhere`).

```typescript
import type { userTable } from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

declare const repository: DefaultCRUDRepository<typeof userTable>;

// Default filter applies
await repository.find({ filter: { where: { role: 'admin' }, limit: 20 } });
// WHERE "isDeleted" = false AND "role" = 'admin' LIMIT 20

// Admin or recovery path: bypassed
await repository.find({
  filter: { where: { role: 'admin' }, limit: 20 },
  options: { shouldSkipDefaultFilter: true },
});
// WHERE "role" = 'admin' LIMIT 20
```

> [!WARNING] Drops the entire default filter and never lifts row access scope
> Passing `shouldSkipDefaultFilter: true` drops the entire `settings.query.filter` object, including any `limit`, `order`, `fields`, `offset`, `skip`, or `include` placed inside it (a `limit` there falls back to `settings.query.limit.default ?? 10`). It does **not** lift `settings.access`, which is always AND-composed on top. See [`@model` options](/references/base/models-reference/decorators-and-entities#options).

`updateById` and `deleteById` merge the default filter into `{ id }` the same way `updateBy` and `deleteBy` merge it into `where`:

```typescript
import { postRepository } from '#src/repositories';

declare const postId: string;

await postRepository.updateById({
  id: postId,
  data: { deletedAt: null },
  options: { shouldSkipDefaultFilter: true }, // restore soft-deleted row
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

`shouldSkipDefaultFilter` lives on `IExtraOptions` alongside `transaction`, `log` (write verbs only), and `lock`. See [Advanced Repository Features](../repositories/advanced).

## Relation include default filters

`include` applies each related model's `settings.query.filter`. Server code can bypass or narrow it per relation:

```typescript
import type { userTable } from '#src/schemas';
import type { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

declare const repository: DefaultCRUDRepository<typeof userTable>;

await repository.find({
  filter: {
    limit: 20,
    include: [
      { relation: 'posts' }, // related model's default filter applies
      { relation: 'comments', shouldSkipDefaultFilter: true }, // server-only bypass
      { relation: 'tags', scope: { limit: 10, order: ['name ASC'] } }, // merges with default filter
    ],
  },
});
```

`TInclusion.shouldSkipDefaultFilter` is absent from the wire `InclusionSchema`, so HTTP clients cannot send it.

## Merging filters directly

To merge two filters manually, call `mergeFilter()` on the datasource's query dialect:

```typescript
import type { IRelationalDataSource } from '@venizia/ignis-connectors/relational';

declare const dataSource: IRelationalDataSource;

const queryDialect = dataSource.getQueryDialect();

queryDialect.mergeFilter({
  defaultFilter: { where: { isDeleted: false }, limit: 100 },
  userFilter: { where: { status: 'active' }, limit: 10 },
});
// Returns all 7 keys:
// { where: { isDeleted: false, status: 'active' }, order: undefined, limit: 10,
//   offset: undefined, skip: undefined, fields: undefined, include: undefined }
```

## See also

- [Filter System Overview](./): the `filter` shape and every operator family
- [Fields, Order & Pagination](./fields-order-pagination): `settings.query.limit.default` and `settings.query.limit.max`
- [Advanced Repository Features](../repositories/advanced): transactions, `log`/`lock` options, and empty-where protection
