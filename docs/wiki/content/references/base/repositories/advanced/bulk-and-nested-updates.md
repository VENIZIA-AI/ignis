---
title: Bulk and Nested Updates
description: createAll, upsert, updateEach, bulk writes, empty-where protection, findEvery, and nested JSON updates
difficulty: intermediate
---

# Bulk and Nested Updates

Reference for bulk writes (`createAll`, `upsert`, `updateEach`, `updateBy`, `deleteBy`, `restoreBy`), empty-`where` protection, cursor pagination (`findEvery`), and nested JSON path updates. For `ExtraOptions`, see [Advanced Repository Features](../advanced).

## Shared schema

Snippets below use this schema:

```typescript
import { DefaultCRUDRepository, SoftDeletableRepository } from '@venizia/ignis-connectors/postgres';
import { UniqueKey } from '@venizia/ignis-connectors/relational';
import { integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const settingsTable = pgTable(
  'Setting',
  {
    id: integer('id').primaryKey(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    metadata: jsonb('metadata'),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => {
    return [uniqueIndex('setting_key').on(table.key)];
  },
);

export const settingKey = UniqueKey.of({ table: settingsTable, index: 'setting_key' });

export declare const settingRepository: DefaultCRUDRepository<typeof settingsTable>;
export declare const softSettingRepository: SoftDeletableRepository<typeof settingsTable>;
```

## Bulk writes

### `createAll`

Inserts multiple rows in one statement and returns `{ count, data }`. Pass `options: { shouldReturn: false }` to skip `RETURNING`.

```typescript
const created = await settingRepository.createAll({
  data: [
    { id: 1, key: 'theme', value: 'light' },
    { id: 2, key: 'locale', value: 'en' },
  ],
});
```

### `upsert`

Runs one `INSERT ... ON CONFLICT (key) DO UPDATE` statement with no prior read:

```typescript
const saved = await settingRepository.upsert({
  data: { id: 1, key: 'theme', value: 'dark' },
  on: settingKey,
  update: ['value'],
});
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `data` | `PersistObject` | required | Row to insert and source of conflict values |
| `on` | `IUniqueKey<Schema>` | primary key | Conflict key created with `UniqueKey.of` |
| `update` | `ReadonlyArray<key>` | all sent non-key columns | Columns written on conflict |
| `options.shouldReturn` | `boolean` | `true` | Supports literal type narrowing |
| `options.log` | `TRepositoryLogOptions` | `undefined` | Logs `_upsert` when `use: true` |
| `options.transaction` | `IRelationalTransaction` | `undefined` | Active transaction handle |

Rules and errors:

- `on` built for another table or unknown column throws before any guard or SQL.
- `update` cannot name a key column, primary key, `createdAt`, `createdBy`, or a column absent from `data`. Throws if no columns remain to update.
- Every conflict key column must hold a value (`write.mode: 'assign'` counts). An explicit `null` throws `400` unless the key sets `nullsNotDistinct`.
- Insert passes the `CREATE` guard; `update` columns pass the `UPDATE` guard. Existing row must match both the `UPDATE` scope and default filter; zero returned rows throws HTTP `403` (`core.repository.scope_write_denied`) without modifying the row.
- `options.shouldSkipDefaultFilter` is ignored by `upsert`.
- Defaults apply on insert; `$onUpdate` columns (`modifiedAt`, `modifiedBy`) apply on conflict; hidden fields are written but omitted from `RETURNING`.
- Models with `settings.access.through` wrap themselves in `runInTransaction` when no transaction is passed.
- Columns relying on Drizzle connector `casing` are not supported; declare explicit DB column names.

### `updateEach`

Updates multiple rows with per-row `data` inside one transaction (joins `options.transaction` or opens its own):

```typescript
const result = await settingRepository.updateEach({
  rows: [
    { id: 1, data: { value: 'dark' } },
    { id: 2, data: { value: 'vi' } },
  ],
  options: { shouldReturn: true },
});
```

- `rows: []` returns `{ count: 0, data: shouldReturn ? [] : null }` without opening a transaction.
- **Pre-transaction validation:** every row passes `checkedUpdateData` AND `validateId` before any transaction or write starts. A `null`, `undefined`, or non-scalar `id` rejects the entire batch with no query (HTTP `400`, `core.repository.id.validate.not_scalar` for non-scalar types).
- **Per-row errors and partial writes:** mixing whole column and JSON path, unknown column, empty JSON path, and scope denial run inside the loop. If row N fails in an owned transaction, rows 1 to N-1 roll back. In a caller-supplied transaction, you must roll back on error or a commit keeps earlier rows.
- Missing, out-of-scope, or soft-deleted rows yield `null` at their index in `data` and add `0` to `count`.
- No literal `shouldReturn` overload: `data` is always typed `TNullable<Array<TNullable<R>>>`.

### `updateBy`, `deleteBy`, and `restoreBy`

Apply one operation to all rows matching `where`:

```typescript
await settingRepository.updateBy({
  where: { key: 'theme' },
  data: { value: 'system' },
});

await settingRepository.deleteBy({
  where: { key: 'legacy' },
  options: { shouldReturn: false },
});

await softSettingRepository.restoreBy({
  where: { key: 'theme' },
});
```

## Empty `where` protection

`updateBy`, `deleteBy`, and `restoreBy` refuse an empty caller `where` unless `options.force: true` is passed:

| Caller `where` | `force: false` (default) | `force: true` |
|---|---|---|
| Empty (`{}`) | Throws error | Logs warning, executes within write scope |
| Non-empty | Executes normally | Executes normally |

The guard checks the `where` you passed before the default filter or `settings.access` row scope joins it. A scope or default filter never satisfies an empty caller `where`.

## Keyset pagination with `findEvery`

`findEvery` is an async generator reading rows sorted ascending by `id` (`where: { id: { gt: lastId } }`):

```typescript
for await (const page of settingRepository.findEvery({
  filter: { where: { value: 'dark' } },
  pageSize: 200,
})) {
  console.log(page.length);
}
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `filter` | `Omit<TFilter, 'order' \| 'limit' \| 'skip' \| 'offset' \| 'include'>` | `{}` | Optional `where` and `fields` |
| `pageSize` | `number` | `Math.min(500, ceiling)` | Integer from `1` to `ceiling` |
| `options` | `ExtraOptions` | `undefined` | Forwarded with `shouldQueryRange: false` and `retry: undefined` |

`ceiling` is `Math.min(10_000, modelMaxLimit ?? 1000)`.

First-iteration HTTP `400` refusals:

- `filter` includes `order`, `limit`, `skip`, `offset`, or `include`.
- `pageSize` is not an integer between `1` and `ceiling`.
- `id` is neither primary nor unique (for example, composite primary key).
- `id` is listed in `settings.properties.hidden`.

When `fields` excludes `id`, `findEvery` fetches `id` internally to advance the cursor and strips it before yielding.

## Nested JSON updates

Update `json` or `jsonb` columns in place using dot-notation keys (compiles to chained `jsonb_set` on PostgreSQL and `json_set` on SQLite):

```typescript
await settingRepository.updateById({
  id: 1,
  data: {
    value: 'dark',
    'metadata.theme': 'dark',
    'metadata.addresses[0].primary': true,
  },
});
```

- **Nesting and arrays:** supports arbitrary depth; missing intermediate keys are created while siblings stay intact. An array index equal to array length appends on both engines; past the end appends on PostgreSQL and is a no-op on SQLite.
- **Scalars and NULLs:** scalar parent or SQL `NULL` leaves the column unchanged. A scalar root throws `cannot set path in scalar` on PostgreSQL and is a no-op on SQLite.
- **One mode per column:** mixing whole column and path (for example `metadata` and `'metadata.theme'`) in the same `data` object throws HTTP `400` before that row's write.
- **Validation:** path segments must match `/^[a-zA-Z_][a-zA-Z0-9_-]*$|^\d+$/`. Only `json` and `jsonb` columns are accepted. Columns relying on connector `casing` are not supported.
- **SQLite limits:** rejects `blob(name, { mode: 'json' })` (use `text(name, { mode: 'json' })`). `SqliteJSONPath` allows at most 4 all-digit segments per path (each doubles candidate paths).

## See also

- [Repositories](../)
- [SoftDeletableRepository](../soft-deletable)
- [Return types and debugging](./return-types-and-debugging)
