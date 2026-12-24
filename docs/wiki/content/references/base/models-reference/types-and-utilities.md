---
title: Types and Utilities
description: Table types, TRelationConfig, UniqueKey, TableColumnCache, EntityId, OpenAPI helpers, and getIdType
difficulty: intermediate
---

# Types and Utilities

Shared model types and utilities live in `@venizia/ignis-connectors/{relational,postgres,sqlite}` and `@venizia/ignis-kernel`.

## Table types

`@venizia/ignis-connectors/relational` exports engine-neutral bounds; `/postgres` and `/sqlite` export narrower twins bound to `PgTable` and `SQLiteTable`.

| Type | Definition | Purpose |
|---|---|---|
| `TTableSchemaWithId<TC>` | `Table<TC> & { id: TIdColumn }` | Any Drizzle table with an `id` column (`number`, `string`, or `bigint`) |
| `TTableObject<T>` | `T['$inferSelect']` | Select (output) row type |
| `TTableInsert<T>` | `T['$inferInsert']` | Insert (input) row type |
| `TGetIdType<T>` | `TTableObject<T>['id']` | Type of the `id` column (distinct from `getIdType()`) |
| `TTableColumnKey<S>` | `keyof S['_']['columns'] & string` | Property key on the table object (not the SQL column name) |

## `TRelationConfig` and `TValueOrResolver`

`TRelationConfig` is one entry in an entity's `relations` array (`RelationTypes.ONE` is `'one'`, `RelationTypes.MANY` is `'many'`):

```typescript
// Declaration.
type TRelationConfig = { name: string } & (
  | {
      type: typeof RelationTypes.ONE;
      schema: TTableSchemaWithId;
      metadata?: Partial<DrizzleOneOptions>;
    }
  | { type: typeof RelationTypes.MANY; schema: TTableSchemaWithId; metadata: DrizzleManyOptions }
);
```

A `one` entry may omit `fields` and `references`; see [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns).

`TValueOrResolver<T>` (`@venizia/ignis-helpers/common`) is `T | (() => T)`. Entities use it so `relations` resolves lazily and avoids circular imports.

## `UniqueKey`

`UniqueKey.of({ table, index })` returns a typed `IUniqueKey<Schema>` handle for `repository.upsert({ on })`. It ships only from `@venizia/ignis-connectors/relational` (not `/postgres` or `/sqlite`). Omit `on` in `upsert` to target the primary key.

```typescript
// src/models/cache.model.ts
import { UniqueKey } from '@venizia/ignis-connectors/relational';
import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

export const cacheTable = pgTable(
  'SelfOrderCache',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    merchantId: text('merchant_id').notNull(),
    cacheKey: text('cache_key').notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => {
    return [
      uniqueIndex('self_order_cache_merchant_key')
        .on(t.merchantId, t.cacheKey)
        .where(sql`${t.deletedAt} is null`),
    ];
  },
);

export const merchantCacheKey = UniqueKey.of({
  table: cacheTable,
  index: 'self_order_cache_merchant_key',
});
```

Call `UniqueKey.of` at module load so bad index names fail at boot. Returned members:

| Member | Type | Meaning |
|---|---|---|
| `table` | `Schema` | Owning table (cross-table keys fail type-check and runtime check) |
| `name` | `string` | Declared index or constraint name |
| `columns` | `ReadonlyArray<TTableColumnKey<Schema>>` | Column properties in declared order |
| `where` | `SQL \| undefined` | Partial index predicate (use SQL literals, not bound params, for SQLite) |
| `nullsNotDistinct` | `boolean` | Postgres `NULLS NOT DISTINCT`; `false` refuses null key columns |

`UniqueKey.of` throws if the name is missing (unnamed Postgres indexes cannot be resolved), non-unique, contains an expression (such as `lower(email)`), or the table is neither Postgres nor SQLite.

## `TableColumnCache`

`TableColumnCache.get(schema)` caches `getTableColumns(schema)` in a `WeakMap` with a **null prototype** (`Object.setPrototypeOf(columns, null)`). Keys like `toString` or `constructor` resolve as missing instead of hitting `Object.prototype` functions.

Use `Object.hasOwn(TableColumnCache.get(schema), key)` (the returned object has no `hasOwnProperty` method). Exported from `@venizia/ignis-connectors/relational` and `/postgres` (not `/sqlite`).

## `EntityId` and id types

Exported from `@venizia/ignis-kernel`:

- `IdType`: `number | string | bigint` (value type of an `id` column; distinct from `TIdSchemaType`, `'number' | 'string'`).
- `TEntityId`: branded `string`. Opt a column in with `.$type<TEntityId>()`.
- `EntityId.from({ value })`: the only way to construct a `TEntityId`. Throws on `''` (an empty string collapses a `where` condition). It validates nothing else.
- `EntityId.assertScalar({ id, operationName })`: allows `string`, `number`, `bigint`, `null`, and `undefined`; rejects objects, arrays, and booleans with HTTP 400 (`core.repository.id.validate.not_scalar`, `RepositoryErrors.ID_NOT_SCALAR`) without repeating the value. By-id repository methods call it so an object like `{ inq: [...] }` cannot act as a filter operator.

## OpenAPI helpers

Exported from `@venizia/ignis-kernel`.

### `OpenAPISchema`

| Method | Returns |
|---|---|
| `idParams({ idType })` | `z.object({ id })` with OpenAPI metadata. `idType` is required (`'string'` or `'number'`; anything else throws) |
| `requiredString({ min?, max?, fixed? })` | Non-empty `z.string()` with optional length constraints (ignores `0`) |

`idParams({ idType: 'number' })` uses `z.coerce.number()` because path params arrive as strings.

### `OpenAPIResponse`

| Method | Returns |
|---|---|
| `jsonContent({ schema, description, required? })` | `{ description, content: { 'application/json': { schema } }, required }` |
| `json({ schema, description?, required?, headers? })` | `{ 200: ..., '4XX': ..., '5XX': ... }` (`description` defaults to `'Success Response'`) |
| `errors()` | `{ '4XX': ..., '5XX': ... }` referencing `ErrorSchema` |
| `htmlContent({ description, required? })` | `text/html` content object (`required` defaults to `false`) |
| `html({ description, required? })` | `{ 200: htmlContent, '4XX': ..., '5XX': ... }` |

### `ErrorSchema` and `TErrorOutput`

`ErrorSchema` is registered as the OpenAPI component `ErrorResponse`, and `TErrorOutput` is its inferred type:

| Field | Type |
|---|---|
| `statusCode` | `number`, optional |
| `message` | `string` |
| `normalized` | `{ text: string; code: string; args: Record<string, any> }`, optional |
| `extra` | `Record<string, any>`, optional |
| `requestId` | `string`, optional |
| `details` | `Record<string, any>`, optional |

## `getIdType`

| Form | Package | Returns |
|---|---|---|
| `AbstractEntity#getIdType()` | `@venizia/ignis-kernel` | `'string'` or `'number'` (default `'string'`) |
| `BaseRelationalEntity#getIdType()` | `@venizia/ignis-connectors/*` | `'number'` when `id.dataType === 'number'`, else `'string'` (`bigint` maps to `'string'`) |
| `RelationalEntity.getIdType({ entity })` | `@venizia/ignis-connectors/*` | Raw Drizzle `id.dataType`, or `'unknown'` if missing |

## See also

- [Models](/references/base/models)
- [Model Factory](/references/base/models-reference/model-factory)
- [Decorators and Entities](/references/base/models-reference/decorators-and-entities)
