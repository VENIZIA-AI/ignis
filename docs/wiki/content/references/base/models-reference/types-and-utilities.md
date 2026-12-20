---
title: Types and Utilities
description: Table types, TRelationConfig, UniqueKey, TableColumnCache, entity id helpers, the OpenAPI schema and response builders, and getIdType
difficulty: intermediate
---

# Types and Utilities

The types and helpers that models share. The table types and `UniqueKey` live in the connectors package. The id helpers and the OpenAPI builders live in the kernel. For an introduction, see the [Models overview](/references/base/models).

| You need | Read |
|---|---|
| The type of a table, a row or an insert | [Table types](#table-types) |
| The shape of a relation entry | [`TRelationConfig`](#trelationconfig) |
| An upsert key | [`UniqueKey`](#uniquekey) |
| A branded string id | [`EntityId`](#entityid-and-id-types) |
| OpenAPI path params, responses and errors | [OpenAPI helpers](#openapi-helpers) |
| The id type of an entity | [`getIdType`](#getidtype) |

## Table types

`@venizia/ignis-connectors/relational` exports the engine-neutral types. `@venizia/ignis-connectors/postgres` and `@venizia/ignis-connectors/sqlite` export their own `TTableSchemaWithId`, `TTableObject`, `TTableInsert` and `TGetIdType`, bound to `PgTable` or `SQLiteTable`. The neutral bound is wider, so every Postgres or SQLite table fits it.

```typescript
// src/models/user-types.ts
import type { TTableInsert, TTableObject } from '@venizia/ignis-connectors/postgres';
import { PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export type TUserRow = TTableObject<typeof userTable>; // { id: string; name: string }
export type TUserInsert = TTableInsert<typeof userTable>; // { id?: string; name: string }
```

### `TTableSchemaWithId`

Any Drizzle table with an `id` column. `PgTable` and `SQLiteTable` both extend `Table`, so both fit.

```typescript
// Declaration.
type TTableSchemaWithId<TC extends TableConfig = TableConfig> = Table<TC> & {
  id: TIdColumn;
};
```

`TIdColumn` is a column whose data type is an `IdType` (`number`, `string` or `bigint`).

### `TTableObject` and `TTableInsert`

The select (output) and insert (input) types of a table.

```typescript
// Declaration.
type TTableObject<T extends TTableSchemaWithId> = T['$inferSelect'];
type TTableInsert<T extends TTableSchemaWithId> = T['$inferInsert'];
```

`TGetIdType<T>` is the type of the `id` column, `TTableObject<T>['id']`. It is a type, not the `getIdType` method.

### `TTableColumnKey`

A column property of a table: the key it has in the table object, not the database name. `UniqueKey` columns use it.

```typescript
// Declaration.
type TTableColumnKey<Schema extends TTableSchemaWithId> = keyof Schema['_']['columns'] & string;
```

## `TRelationConfig`

One entry of a relations array, as the class form and `RelationDeclaration.toConfigs` produce it. `RelationTypes.ONE` is `'one'` and `RelationTypes.MANY` is `'many'`.

```typescript
// Declaration.
type TRelationConfig = { name: string } & (
  | {
      type: typeof RelationTypes.ONE;
      schema: TTableSchemaWithId;
      metadata?: Partial<DrizzleOneOptions>;
    }
  | {
      type: typeof RelationTypes.MANY;
      schema: TTableSchemaWithId;
      metadata: DrizzleManyOptions;
    }
);
```

`DrizzleOneOptions` and `DrizzleManyOptions` stand for the options of Drizzle's `one()` and `many()` helpers. A `one` relation may leave out `fields` and `references`: they are read off the table's foreign key, by the rules in [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns). See [Relations](/references/base/repositories/relations) for queries.

## `TValueOrResolver`

From `@venizia/ignis-helpers/common`. It lets a value be given lazily, which avoids circular imports between files.

```typescript
// Declaration.
type TValueOrResolver<T> = T | TResolver<T>; // T, or a function returning T
```

The `relations` of an entity use it: you store a function that returns the relations array, and the framework resolves it during schema discovery.

## `UniqueKey`

`UniqueKey.of` returns a typed handle on a unique index, unique constraint or unique column of a table. It is what `repository.upsert({ on })` takes. Omit `on` and `upsert` uses the primary key.

```typescript
// Declaration.
class UniqueKey {
  static of<Schema extends TTableSchemaWithId>(opts: {
    table: Schema;
    index: string;
  }): IUniqueKey<Schema>;
}
```

It ships from `@venizia/ignis-connectors/relational`, not from the `postgres` or `sqlite` barrels.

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
  (t) => [
    uniqueIndex('self_order_cache_merchant_key')
      .on(t.merchantId, t.cacheKey)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const merchantCacheKey = UniqueKey.of({
  table: cacheTable,
  index: 'self_order_cache_merchant_key',
});
```

Call `UniqueKey.of` at module load, next to the table or as a `static keys` of the entity. A wrong name then fails at boot, not at the first upsert.

The returned `IUniqueKey<Schema>` has these members:

| Member | Type | Meaning |
|---|---|---|
| `table` | `Schema` | The table. A repository refuses a key of another table |
| `name` | `string` | The index or constraint name, as declared |
| `columns` | `ReadonlyArray<TTableColumnKey<Schema>>` | Column properties, in declared order |
| `where` | `SQL` (optional) | The predicate of a partial index, used as the conflict target's `WHERE` |
| `nullsNotDistinct` | `boolean` | Postgres `NULLS NOT DISTINCT`. When `false`, a null key column is refused |

- **Name resolution.** `index` is matched by name against the table's indexes, unique constraints and `.unique()` columns that carry a name. An unnamed Postgres index cannot be asked for.
- **Partial indexes need literals.** Write the `where` of a partial index with SQL literals, not bound parameters. SQLite cannot match a partial index from a bound parameter.
- **A key of another table does not type-check.**

`UniqueKey.of` throws when:

- No key of the table has the name.
- The index is not unique.
- The index has an expression entry, such as `lower(email)`. Every entry must be a column.
- The table is neither a Postgres nor a SQLite table.

## `TableColumnCache`

`TableColumnCache.get(schema)` returns the column map of a table, copied once and cached per schema object.

```typescript
// Declaration.
class TableColumnCache {
  static get<Schema extends TTableSchemaWithId>(schema: Schema): TTableColumns;
}
```

The map has a null prototype, so a key such as `toString` or `constructor` is an unknown column, not an inherited function. `Object.keys` and `in` work. `hasOwnProperty` does not exist on the map, so use `Object.hasOwn`.

```typescript
// src/utils/has-column.ts
import { TableColumnCache } from '@venizia/ignis-connectors/postgres';
import type { TTableSchemaWithId } from '@venizia/ignis-connectors/postgres';

export const hasColumn = (opts: { schema: TTableSchemaWithId; key: string }) => {
  return Object.hasOwn(TableColumnCache.get(opts.schema), opts.key);
};
```

It is exported from `@venizia/ignis-connectors/relational` and `@venizia/ignis-connectors/postgres`, not from the `sqlite` barrel.

## `EntityId` and id types

```typescript
// Declaration.
type NumberIdType = number;
type StringIdType = string;
type BigIntIdType = bigint;
type IdType = NumberIdType | StringIdType | BigIntIdType;
type TEntityId = string & { readonly [entityIdBrand]: never };

class EntityId {
  static from(opts: { value: string }): TEntityId;
}
```

`IdType` is the value type of an id column. `TIdSchemaType` (`'number'` or `'string'`) is different: it names the path-param shape.

`TEntityId` is a string that a plain `string` cannot be assigned to, so passing a name or an email where an id belongs is a compile error. Opt a column in with `.$type<TEntityId>()`. `EntityId.from` is the only way in. It throws on an empty string, because an id of `''` would collapse a `where` to no condition. The brand validates nothing else.

```typescript
// src/models/merchant.ts
import { EntityId } from '@venizia/ignis-kernel';
import type { TEntityId } from '@venizia/ignis-kernel';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const merchantTable = pgTable('Merchant', {
  id: text('id').primaryKey().$type<TEntityId>(),
  name: text('name').notNull(),
});

export const toMerchantId = (value: string): TEntityId => {
  return EntityId.from({ value });
};
```

A branded column rejects every string literal in `create`, seeds, fixtures and path params until you convert it with `EntityId.from`. A union of `TEntityId` and `string` would erase the guarantee.

## OpenAPI helpers

`OpenAPISchema`, `OpenAPIResponse`, `ErrorSchema` and `TErrorOutput` are exported from `@venizia/ignis-kernel`.

```typescript
// src/controllers/account.route.ts
import { z, createRoute } from '@hono/zod-openapi';
import { OpenAPIResponse, OpenAPISchema } from '@venizia/ignis-kernel';

const accountSchema = z.object({
  id: z.string(),
  name: OpenAPISchema.requiredString({ min: 2, max: 40 }),
});

export const getAccountRoute = createRoute({
  method: 'get',
  path: '/accounts/{id}',
  request: { params: OpenAPISchema.idParams({ idType: 'string' }) },
  responses: OpenAPIResponse.json({ schema: accountSchema, description: 'The account' }),
});
```

### `OpenAPISchema`

| Method | Returns |
|---|---|
| `idParams({ idType })` | A Zod object `{ id }` for the path, with OpenAPI metadata and examples |
| `requiredString({ min?, max?, fixed? })` | A non-empty `z.string()`, with `min`, `max` or an exact length when set |

`idType` of `idParams` is required and is `'string'` or `'number'`. Any other value throws. `'string'` gives `z.string()` and `'number'` gives `z.number()`. An `idType` known only as `TIdSchemaType` types `id` as `string | number`.

`requiredString` ignores a `0` for `min`, `max` or `fixed`.

The generated CRUD controller does not call `idParams` for `'number'` ids. Path params arrive as strings, so it builds a `z.coerce.number()` itself. `idParams({ idType: 'number' })` alone rejects `/accounts/7`.

### `OpenAPIResponse`

| Method | Returns |
|---|---|
| `jsonContent({ schema, description, required? })` | `{ description, content: { 'application/json': { schema } }, required }` |
| `json({ schema, description?, required?, headers? })` | `{ 200: ..., '4XX': ..., '5XX': ... }` |
| `errors()` | `{ '4XX': ..., '5XX': ... }` |
| `htmlContent({ description, required? })` | A `text/html` content object. `required` defaults to `false` |
| `html({ description, required? })` | `{ 200: htmlContent, '4XX': ..., '5XX': ... }` |

`json` defaults `description` to `'Success Response'` and adds `headers` to the `200` entry when you pass them. `json()`, `html()` and the static-asset routes spread `errors()`, and so can a route of your own.

```typescript
// src/controllers/health.route.ts
import { createRoute, z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis-kernel';

export const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  responses: {
    200: OpenAPIResponse.jsonContent({
      schema: z.object({ status: z.string() }),
      description: 'The service is up',
    }),
    ...OpenAPIResponse.errors(),
  },
});
```

### `ErrorSchema` and `TErrorOutput`

`ErrorSchema` is the Zod schema of an error body, registered as the OpenAPI component `ErrorResponse`, so every `4XX` and `5XX` entry references one schema. `TErrorOutput` is its inferred type.

| Field | Type |
|---|---|
| `statusCode` | `number`, optional |
| `message` | `string` |
| `normalized` | `{ text, code, args }`, optional |
| `extra` | `Record<string, any>`, optional |
| `requestId` | `string`, optional |
| `details` | `Record<string, any>`, optional |

## `getIdType`

Three things return an id type. Do not confuse them.

| Form | Returns |
|---|---|
| `AbstractEntity#getIdType()` | `'string'` or `'number'`. Default `'string'` |
| `BaseRelationalEntity#getIdType()` | `'number'` when the id column's `dataType` is `'number'`, else `'string'` |
| `RelationalEntity.getIdType({ entity })` | The id column's `dataType`, or `'unknown'` when it has none |

- **`AbstractEntity#getIdType()`.** The engine-neutral instance method in `@venizia/ignis-kernel`. Entities of document engines keep the default.
- **`BaseRelationalEntity#getIdType()`.** The relational override. `bigint`, `text`, `uuid` and an unknown id all give `'string'`. The controller factory calls it and builds the id path params from the result.
- **`RelationalEntity.getIdType({ entity })`.** A static helper that reads a Drizzle table directly. Its return type is inferred from Drizzle's column `dataType`. It ships from `@venizia/ignis-connectors/relational`, `/postgres` and `/sqlite`.

```typescript
// src/scripts/id-type.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  RelationalEntity,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const accountTable = pgTable('Account', {
  ...PostgresIdEnricher.generateColumnDefs(),
  name: text('name').notNull(),
});

@model()
export class Account extends ModelFactory.defineEntity({ table: accountTable }) {}

const account = new Account();
account.getIdType(); // 'number'
RelationalEntity.getIdType({ entity: Account.schema }); // 'number'
```

## See also

- [Models overview](/references/base/models): introduction and common tasks
- [Model factory](/references/base/models-reference/model-factory): `defineEntity`, `one` and `many`
- [Relations](/references/base/repositories/relations): querying related rows
