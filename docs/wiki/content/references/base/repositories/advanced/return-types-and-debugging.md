---
title: Return Types and Debugging
description: Query routing, limits, data-range pagination, shouldReturn inference, generics, and validation
difficulty: intermediate
---

# Return Types and Debugging

Reference for query routing, pagination limits, `shouldQueryRange`, TypeScript return-type inference, `options.log`, and schema/connector validation. For `ExtraOptions`, see [Advanced Repository Features](../advanced).

## Performance optimization

### Query routing

| Filter shape | Path | Notes |
|---|---|---|
| No `include`, no `fields` | Core `select` | Plain `select().from(table)` |
| `fields` only, no `include` | `planBuiltQuery` to Core `select` | Splits `properties.virtual` into `extras` |
| `fields` names no readable column (unknown or hidden only) | Relational path (`columns: {}`) | HTTP `400`, `No fields selected for table "<model>"` |
| Has `include` | `IncludeStatement` | Single Core select with nested JSON |

`fields: []` and `fields: { id: false }` return all visible columns.

On the `fields`-only path, `planBuiltQuery` refuses (HTTP `500`) non-SQL `where`, function `orderBy`, or non-virtual `extras`. On the `include` path, `IncludeStatement` enforces the refusals listed in [Relations & Includes](../relations#constraints-and-refusals) (including the `100`-item cap per nested level).

### Default and maximum limits

- **Default limit:** `find` without `limit` returns `settings.query.limit.default ?? 10` rows (`DEFAULT_LIMIT = 10`). `findOne` and `findById` always force `limit: 1`.
- **Maximum limit:** `limit` must be a non-negative integer at most `settings.query.limit.max` (`DEFAULT_MAX_LIMIT = 1000`). Negative, non-integer, or over-limit values throw before SQL runs: `[<Repository>][<verb>] Requested page exceeds this model's limit | requested: N | maximum: M | raise it with @model settings.query.limit.max if larger pages are genuinely needed`.
- **Tie-breaker:** when `order` is set and the table has an `id` column not in `order`, `FilterBuilder` appends `id ASC`.

The `limit` of an included relation has no maximum. See [`TInclusion` options](../relations#tinclusion-options).

### Data range pagination (`shouldQueryRange`)

Pass `options: { shouldQueryRange: true }` on `find` to return `{ data, range }`:

```typescript
const page = await userRepository.find({
  filter: { where: { status: 'active' }, limit: 20, skip: 40, order: ['id DESC'] },
  options: { shouldQueryRange: true },
});
// page.range -> { start: 40, end: 59, total: 150 }
```

- When `data.length === 0`, `DataRange.build` sets `end = start` and `DataRange.toContentRange` formats `records */<total>`.
- Runs data and `count` concurrently via `Promise.all`, except sequentially when (1) `options.transaction` is set, or (2) `ReadPermissionRegistry.resolve() !== undefined` and the merged filter has `include` (so a refused read never runs `count`).

## TypeScript return types

### `shouldReturn` literal narrowing

Passing literal `shouldReturn: false` narrows `data` to `undefined | null` on `create`, `createAll`, `upsert`, `updateById`, `updateBy`, `deleteById`, and `deleteBy`:

```typescript
const withoutData = await userRepository.create({
  data: { id: 1, name: 'Alice' },
  options: { shouldReturn: false },
});
// { count: number; data: undefined | null }
```

`updateEach` always types `data` as `TNullable<Array<TNullable<R>>>`; `restoreById` and `restoreBy` always return nullable `data`.

### Generic signatures

| Verb group | Signature |
|---|---|
| Read | `find<R, F>()`, `findOne<R, F>()`, `findById<R, F>()`, `findEvery<R, F>()` |
| Write | `create<R>()`, `createAll<R>()`, `upsert<R>()`, `updateById<R>()`, `updateEach<R>()`, `updateBy<R>()` |
| Delete / restore | `deleteById<R>()`, `deleteBy<R>()`, `restoreById<R>()`, `restoreBy<R>()` |

## Debugging

### Log option

Traces one write operation without changing the global log level:

```typescript
await userRepository.create({
  data: { id: 1, name: 'Alice' },
  options: { log: { use: true, level: 'debug' } },
});
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `use` | `boolean` | required | Non-boolean or `log: null` throws before writing |
| `level` | `TLogLevel` | `'info'` | `'debug'`, `'info'`, `'warn'`, or `'error'` |

Applies to write verbs only (`create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`). Ignored on reads.

### Query interface validation

Checked inside `findMany` when a query uses `include` or when zero-column `fields` routes to the relational path. Valid `fields`-only reads use Core `select` and skip this check.

- Missing `connector.query`: `[<Repo>] Connector query interface not available | Ensure datasource is properly configured with schema`
- Missing entity key: `[<Repo>] Schema key mismatch | Entity name '<Name>' not found in connector.query | Available keys: [...] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key`

### Connector resolution errors

Every verb calls `acquireConnector()` (opens deferred datasources) then `resolveConnector()`:

- Inactive transaction: `[<Repo>][resolveConnector] Transaction is no longer active`
- Non-relational handle: `[<Repo>][resolveConnector] Transaction is not a relational transaction`

## See also

- [Repositories](../)
- [Relations & Includes](../relations)
- [Advanced Repository Features](../advanced)
