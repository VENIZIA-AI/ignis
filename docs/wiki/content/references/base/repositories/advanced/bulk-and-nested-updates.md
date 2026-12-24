---
title: Bulk and Nested Updates
description: createAll, upsert, updateEach, bulk writes, empty-where protection, findEvery, and nested JSON updates
difficulty: intermediate
---

# Bulk and Nested Updates

This page is the reference for bulk repository writes (`createAll`, `upsert`, `updateEach`, `updateBy`, `deleteBy`, `restoreBy`), empty-`where` safety guards, cursor pagination with `findEvery`, and nested JSON path updates. For the `ExtraOptions` summary, see [Advanced Repository Features](/references/base/repositories/advanced).

## Shared example schema

Later snippets import from `schema.ts`:

```typescript
// schema.ts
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
  (table) => [uniqueIndex('setting_key').on(table.key)],
);

export const settingKey = UniqueKey.of({ table: settingsTable, index: 'setting_key' });

export declare const settingRepository: DefaultCRUDRepository<typeof settingsTable>;
export declare const softSettingRepository: SoftDeletableRepository<typeof settingsTable>;
```

## Bulk operations

### `createAll`

`createAll` inserts multiple rows in one statement and returns `{ count, data }`. Pass `shouldReturn: false` to skip `RETURNING`.

```typescript
import { settingRepository } from './schema';

const created = await settingRepository.createAll({
  data: [
    { id: 1, key: 'theme', value: 'light' },
    { id: 2, key: 'locale', value: 'en' },
  ],
});

const skippedReturn = await settingRepository.createAll({
  data: [{ id: 3, key: 'tz', value: 'UTC' }],
  options: { shouldReturn: false },
});
```

### `upsert`

`upsert` runs one `INSERT ... ON CONFLICT (key) DO UPDATE` statement with no prior read.

```typescript
import { settingKey, settingRepository } from './schema';

const saved = await settingRepository.upsert({
  data: { id: 1, key: 'theme', value: 'dark' },
  on: settingKey,
  update: ['value'],
});
```

| Option | Type | Default | Behavior |
|---|---|---|---|
| `data` | `PersistObject` | required | Row to insert; also source of conflict values |
| `on` | `IUniqueKey<Schema>` | primary key | Conflict key created with `UniqueKey.of` |
| `update` | `ReadonlyArray<key>` | all sent non-key columns | Columns written on conflict |
| `options.shouldReturn` | `boolean` | `true` | Supports literal type narrowing |
| `options.log` | `TRepositoryLogOptions` | `undefined` | Logs `_upsert` call when `use: true` |
| `options.transaction` | `IRelationalTransaction` | `undefined` | Joins active transaction |

Key rules and error conditions:

- **`on` table check:** a key built for a different table, or naming a column not on the table, throws before any guard or SQL runs.
- **`update` exclusions:** `update` cannot name a key column, primary key column, `createdAt`, `createdBy`, or a column missing from `data`. When omitted, `upsert` updates every sent column except the key, primary key, and creation audit columns. It throws if no columns remain to update.
- **Null key values:** every column in the conflict key must hold a value (a scope column filled by `write.mode: 'assign'` counts). An explicit `null` throws HTTP `400` unless the key sets `nullsNotDistinct`.
- **Guards and 403:** the inserted row passes the `CREATE` guard; the `update` columns pass the `UPDATE` guard. An existing row holding the key must satisfy both the `UPDATE` scope and the default filter (`setWhere`). If zero rows are returned, `upsert` throws HTTP `403` (`core.repository.scope_write_denied`) without modifying the row.
- **Default filter cannot be skipped:** `options.shouldSkipDefaultFilter` is ignored by `upsert`.
- **Audit and hidden fields:** defaults apply on insert, `$onUpdate` columns (`modifiedAt`, `modifiedBy`) apply on conflict, and hidden fields are written but omitted from `RETURNING`.
- **Transaction for `through` models:** if `settings.access.through` is set and no transaction is passed, `upsert` wraps itself in `runInTransaction`.
- **Drizzle `casing`:** `upsert` does not support columns whose DB name relies on a connector `casing` option. Declare explicit DB column names in the table schema.

### `updateEach`

`updateEach` updates multiple rows with a different `data` payload per row. It runs one update per row inside a single transaction (joining `options.transaction` if provided, or opening its own).

```typescript
import { settingRepository } from './schema';

const result = await settingRepository.updateEach({
  rows: [
    { id: 1, data: { value: 'dark' } },
    { id: 2, data: { value: 'vi' } },
  ],
  options: { shouldReturn: true },
});
```

- **Empty input:** passing `rows: []` returns `{ count: 0, data: shouldReturn ? [] : null }` without opening a transaction.
- **Validation order:** every row passes `checkedUpdateData` before the transaction begins. That check covers only the update shape. Per-row checks run inside the loop when each row is reached: mixing a column whole and by JSON path, an unknown column, an empty JSON path, scope denial, and a `null` `id`.
- **Partial writes:** if row N is refused (HTTP `400`), rows 1 to N-1 are already written. In its own transaction `updateEach` rolls them back. In a transaction you passed, nothing is rolled back for you: roll back when you get the error, because a commit keeps those rows.
- **Missing rows:** a row that is missing, outside the access scope, or soft-deleted produces `null` at its index in `data` and adds `0` to `count`.
- **Return type:** unlike `upsert` and `updateBy`, `updateEach` has no literal `shouldReturn` overload. `data` is always typed `TNullable<Array<TNullable<R>>>`.
- **Logging:** supports `options.log` through the underlying `_update` call.

### `updateBy`, `deleteBy`, and `restoreBy`

Bulk writes apply one operation to every row matching `where`.

```typescript
import { settingRepository, softSettingRepository } from './schema';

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
  options: { force: false },
});
```

On `SoftDeletableRepository`, `deleteBy` sets `deletedAt` unless `options.shouldHardDelete: true` is passed. `restoreBy` and `restoreById` clear `deletedAt`, accept `options.log`, and force `shouldSkipDefaultFilter: true`.

## Safety features

### Empty where protection

`updateBy`, `deleteBy`, and `restoreBy` refuse an empty `where` unless `options.force: true` is passed.

```typescript
import { settingRepository } from './schema';

// Throws: empty where condition without force
await settingRepository.deleteBy({ where: {} });

// Logs a warning and proceeds within the active write scope
await settingRepository.deleteBy({
  where: {},
  options: { force: true },
});
```

| Caller `where` | `force: false` (default) | `force: true` |
|---|---|---|
| Empty (`{}`) | Throws error | Logs warning, executes |
| Non-empty | Executes normally | Executes normally |

The guard checks the `where` you passed before the default filter or `settings.access` row scope joins it. A scope or default filter never makes an empty caller `where` acceptable. With `force: true`, the write still touches only rows allowed by the caller's write scope.

`updateById`, `deleteById`, `restoreById` and each `updateEach` row call `validateId`, which throws if `id` is `null`, `undefined` or anything but a string, a number or a bigint. `findById` refuses a wrong type too. That refusal of a wrong type answers 400 with code `core.repository.id.validate.not_scalar`.

## Keyset pagination with `findEvery`

`findEvery` is an async generator that reads matching rows in pages sorted ascending by `id` (`where: { id: { gt: lastId } }`).

```typescript
import { settingRepository } from './schema';

for await (const page of settingRepository.findEvery({
  filter: { where: { value: 'dark' } },
  pageSize: 200,
})) {
  console.log(page.length);
}
```

| Option | Type | Default | Behavior |
|---|---|---|---|
| `filter` | `Omit<TFilter, 'order' \| 'limit' \| 'skip' \| 'offset' \| 'include'>` | `{}` | Optional `where` and `fields` |
| `pageSize` | `number` | `Math.min(500, ceiling)` | Rows per page; integer from `1` to `ceiling` |
| `options` | `ExtraOptions` | `undefined` | Forwarded with range and retry stripped |

`ceiling` is `Math.min(10_000, modelMaxLimit ?? 1000)`.

First-iteration HTTP `400` refusals:

- `filter` contains `order`, `limit`, `skip`, `offset`, or `include`.
- `pageSize` is not an integer between `1` and `ceiling`.
- `id` is neither primary nor unique (for example, a composite primary key).
- `id` is listed in `settings.properties.hidden`.

When `fields` excludes `id`, `findEvery` fetches `id` internally to advance the cursor and strips it before yielding each page. Every forwarded call sets `shouldQueryRange: false` and `retry: undefined`.

## Nested JSON updates

Update `json` or `jsonb` columns in place with dot-notation keys. `RelationalUpdateBuilder` compiles them into chained `jsonb_set` calls on PostgreSQL and chained `json_set` calls on SQLite.

```typescript
import { settingRepository } from './schema';

await settingRepository.updateById({
  id: 1,
  data: {
    value: 'dark',
    'metadata.theme': 'dark',
    'metadata.addresses[0].primary': true,
  },
});
```

### Rules

- **Deep nesting:** update properties at any depth (for example, `settings.display.font.size`).
- **Array access:** an index equal to the array length appends on both engines. An index past the end appends on PostgreSQL and leaves the value unchanged on SQLite.
- **Auto-creation:** missing intermediate keys are created while sibling keys stay intact. A scalar parent or SQL `NULL` leaves the column unchanged. A scalar root raises `cannot set path in scalar` on PostgreSQL and is left unchanged on SQLite.
- **Multiple paths per column:** chained in one statement on both engines (`jsonb_set` on PostgreSQL, `json_set` on SQLite).
- **One column, one way:** setting a column whole and by path in the same `data` object (for example, `metadata` and `'metadata.theme'`) throws HTTP `400` before that row's write. With `updateEach`, earlier rows may already be written; see Partial writes above.
- **Drizzle `casing`:** JSON path updates do not support columns whose DB name relies on connector `casing`.

### Validation and SQLite limits

- **Allowed characters:** each path segment must match `/^[a-zA-Z_][a-zA-Z0-9_-]*$|^\d+$/`. Invalid segments throw before SQL is emitted.
- **Column type:** only `json` and `jsonb` columns are accepted.
- **Value encoding:** PostgreSQL serializes escaped JSONB literals; SQLite binds `json(...)` parameters.
- **SQLite blob refusal:** SQLite rejects `blob(name, { mode: 'json' })` columns because SQLite treats BLOB arguments to JSON functions as JSONB while Drizzle stores UTF-8 text. Use `text(name, { mode: 'json' })`.
- **SQLite ambiguous components:** each all-digit segment doubles candidate paths (array index vs object key). `SqliteJSONPath` allows at most `MAX_AMBIGUOUS_COMPONENTS = 4` all-digit segments per path.
