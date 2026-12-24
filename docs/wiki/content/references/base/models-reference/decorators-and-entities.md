---
title: Decorators and Entities
description: The model decorator and its options, entity base classes, row scope, and virtual columns
difficulty: intermediate
---

# Decorators and Entities

This page documents `AbstractEntity`, `BaseRelationalEntity`, `@model` and its options, row scope (`settings.access`), and virtual columns. For a quick introduction, see [Models](/references/base/models).

## `AbstractEntity` and `BaseRelationalEntity`

IGNIS splits entity classes into an engine-neutral root and a relational core:

- `AbstractEntity` carries `name`, abstract `getSchema({ type })`, `getIdType()` (default `'string'`), `toObject()`, and `toJSON()`. It has no Drizzle dependency.
- `BaseRelationalEntity` extends `AbstractEntity` and implements `IEntity<Schema>`, holding the Drizzle table and lazy `drizzle-zod` schema generation.
- `BaseEntity` and `BasePostgresEntity` are aliases of `BaseRelationalEntity` exported from `@venizia/ignis-connectors/postgres`. `BaseSqliteEntity` is a narrowed subclass in `@venizia/ignis-connectors/sqlite`.

### `BaseRelationalEntity` members

| Kind | Member | Type / Behavior |
|---|---|---|
| Static | `schema` | The Drizzle table (widened to `Table` on the base; precise on subclasses) |
| Static | `relations` | `TValueOrResolver<Array<TRelationConfig>>` (lazy resolver avoids circular imports) |
| Static | `table` | `{ name: string; schema?: string } \| undefined`, read from the Drizzle table |
| Static | `getTableConfig()` | Cached Drizzle table config (Postgres, SQLite, or `undefined`) |
| Static | `AUTHORIZATION_SUBJECT` | `settings.authorize.principal`, else parent value, else class name |
| Instance | `schema` | `opts.schema`, else static `schema` |
| Instance | `getSchema({ type })` | Zod schema from a shared lazy `drizzle-zod` `createSchemaFactory()` singleton |
| Instance | `getIdType()` | `'number'` when the `id` column's `dataType` is `'number'`, else `'string'` |
| Instance | `toObject()`, `toJSON()` | Shallow spread of `this` (`toJSON` delegates to `toObject`) |
| Type carrier | `$inferData`, `$inferPersist` | Phantom `declare readonly` types (`TTableObject<Schema>`, `TTableInsert<Schema>`) |

`getSchema({ type })` accepts `SchemaTypes.SELECT` (`'select'`), `SchemaTypes.CREATE` (`'create'`), and `SchemaTypes.UPDATE` (`'update'`). Any other value, including `SchemaTypes.EXECUTE` (`'execute'`), throws `[getSchema] Invalid schema type | type: <type> | valid: select,update,create`.

## The `@model` decorator

`@model` marks a class as a database entity and registers it in `MetadataRegistry`. Every option is optional.

```typescript
// src/models/product.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const productTable = pgTable('Product', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  secret: text('secret'),
});

@model({
  name: 'Product',
  migration: { use: true },
  settings: {
    properties: { hidden: ['secret'] },
    query: { limit: { default: 20, max: 200 } },
    authorize: { principal: 'Product' },
  },
})
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}
```

### Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `type` | `ModelTypes` (`'entity'`) | `'entity'` | `ModelTypes.ENTITY` is the only valid value |
| `name` | `string` | Class name | Model name and registry key, not the SQL table name |
| `migration.use` | `boolean` | `true` | `false` marks a model that migration tooling skips (IGNIS generates no migrations) |
| `settings.properties.hidden` | `string[]` | none | Columns excluded at SQL level; see [Hidden properties](/references/base/models-reference/hidden-properties) |
| `settings.properties.virtual` | `Record<string, { sql, type }>` | none | Server-computed read-only columns; see [Virtual columns](#virtual-columns) |
| `settings.properties.stamped` | `ReadonlyArray<string> \| ReadonlySet<string>` | `AuditFields.values()` | Keys omitted from generated create and update bodies |
| `settings.query.filter` | `TFilter` | none | Default filter; see [Default Filter](/references/base/filter-system/default-filter) |
| `settings.query.limit.default` | `number` | `DEFAULT_LIMIT` (`10`) | Positive integer limit when a query omits `limit` |
| `settings.query.limit.max` | `number` | `DEFAULT_MAX_LIMIT` (`1000`) | Positive integer ceiling for root query `limit`. Nested `many` relation limits in `include` are not checked against `max` |
| `settings.access` | `TModelAccessSettings` | none | Row scope ANDed into every read and write (relational repositories only) |
| `settings.authorize.principal` | `string` | Parent's value, else class name | Sets static `AUTHORIZATION_SUBJECT` (always declare it because minification renames classes) |

Legacy flat keys (`skipMigrate`, `defaultFilter`, `defaultLimit`, `maxLimit`, `scopeFilter`) are rejected by types and ignored at runtime.

### `settings.properties.stamped`

Generated `create`, `updateById`, and `updateBy` bodies omit `stamped` keys (update bodies also omit `id`). The default is `AuditFields.values()`: `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt`, and `deletedAt`.

- Pass `stamped: []` to keep every column writable (only `undefined` or `null` falls back to the default).
- Keys missing from the table schema are ignored, and a route with its own `request.body` bypasses stripping.
- Non-strict body schemas strip dropped keys silently; `z.strictObject` rejects them.
- Refined or transformed schemas that must drop a key throw when the controller builds; define `routes.<route>.request.body` explicitly.

### Registration steps

`@model` runs four steps in order:

1. Validate `type`, `migration`, `settings.hiddenProperties` (forbidden), and `settings.query.limit.{default,max}`.
2. If `settings.authorize.principal` is set and the class has no own `AUTHORIZATION_SUBJECT`, define it on the class.
3. Register in `MetadataRegistry` under `metadata.name ?? target.name` with `table: { name, schema? }`.
4. Store static `relations` as a lazy resolver so circular imports resolve during schema discovery.

If two unrelated classes claim the same Drizzle table, the registry marks the table as shared and `getBySchema` returns `undefined`. A subclass on the same schema may reuse its parent's model name to override it.

### Errors at boot

Thrown when `@model` runs:

- `type` is not `'entity'`.
- `migration` is not a plain object, or `migration.use` is not a boolean (500).
- `settings.hiddenProperties` is present (replaced by `settings.properties.hidden`).
- `settings.query.limit.default` or `max` is not a positive integer.
- The decorated target is not a class (500).
- `name` is empty or not a string (500), or already held by another class on a different schema (500).
- `@model({ tableName })` or static `TABLE_NAME` is present (500).
- The class is not extensible when defining `AUTHORIZATION_SUBJECT`.

Checked at boot by `ScopeFilter.assertSupported` (not inside `@model`):

- `settings.access` declares both `resolve` and `through`, or neither.
- `through` sets `onMissing`, `columns`, or `write`.
- `write.mode` is not `'reject'` or `'assign'`.
- `access.columns` is empty or names a property not on the model.
- A table with `settings.access` is shared by two model classes (so a relation lookup would return unscoped rows).

## Row scope and the write guard

`settings.access` accepts either a `resolve({ operation, scope })` function or a `through` link to a parent entity. `resolve()` receives one concrete operation (`'read'`, `'create'`, `'update'`, or `'delete'`) and returns a `where` filter, `ScopeFilters.UNRESTRICTED`, or `null`/`undefined`.

> [!WARNING] Row scope is not a default filter
> `options: { shouldSkipDefaultFilter: true }` removes `settings.query.filter` only. It never lifts `settings.access`. Search repositories do not read `settings.access`, so mirrored search indexes need their own query-time scope.

For writes (`create`, `createAll`, and updates naming a scope column), the write guard checks every row against the resolved scope. A violation throws HTTP 403 (`core.repository.scope_write_denied`) and writes nothing (for `createAll`, not even valid rows). The error names the entity and column, never a value.

| Option | Default | Meaning |
|---|---|---|
| `access.onMissing` | `'deny'` | Behavior when `resolve()` returns `null`/`undefined`. `'deny'` matches zero rows and refuses creates |
| `access.write.mode` | `'reject'` | `'reject'` refuses absent or conflicting scope values; `'assign'` fills absent scope columns on `create`/`createAll` |
| `access.write.sharedRows` | `false` | `true` lets a restricted caller write `null` scope columns, move rows into the shared set, and update/delete shared rows |
| `access.columns` | All constrained columns | Optional allowlist of property names the guard checks; constraining another column is refused |

> [!WARNING] Runtime assignment does not loosen insert types
> `write.mode: 'assign'` fills an absent scope column only at runtime on `create` and `createAll` (when the scope is a single equality). On a `notNull` column, Drizzle's TypeScript insert type still requires the field, so callers must pass it. Conflicting values are still refused.

Guard matching rules:

- Supported `where` shapes: equality, `eq`, `inq`/`in`, arrays, `and`, and `or` where every branch constrains the same column. Any other shape (multi-column `or`, ranges, `like`, unsupported JSON paths) is refused as unverifiable rather than skipped.
- A read scope with a `null` branch (such as `{ or: [{ merchantId: { in: ids } }, { merchantId: null }] }`) allows **reading** shared rows, not writing them. Without `write.sharedRows: true`, creating with `null` is refused and updates/deletes strip the `null` branch (affecting 0 shared rows).
- An empty list scope (`{ merchantId: { in: [] } }`) refuses every create and every update naming that column.
- Return `ScopeFilters.UNRESTRICTED` to bypass scoping and the write guard for a system job or admin caller.
- Not checked: updates that omit the scope column (the scoped `where` already restricts matched rows) and raw connector queries.

## Virtual columns

Declare server-computed, read-only columns in `settings.properties.virtual`. Each entry provides `sql({ table })` returning a Drizzle `SQL` expression and `type` (`'text'`, `'integer'`, `'real'`, `'boolean'`, or `'json'`).

```typescript
// src/models/owner.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { sql } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const ownerTable = pgTable('Owner', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  first: text('first').notNull(),
  last: text('last').notNull(),
});

@model({
  settings: {
    properties: {
      virtual: {
        fullName: {
          sql: ({ table }) => {
            return sql`${table.first} || ' ' || ${table.last}`;
          },
          type: 'text',
        },
      },
    },
  },
})
export class Owner extends ModelFactory.defineEntity({ table: ownerTable }) {}
```

| Rule | Behavior |
|---|---|
| Default selection | Never selected unless named in `fields` (works in `include` levels too) |
| `where` or `order` | Throws 400 (`read-only`) |
| Hidden virtual column | Dropped from `SELECT`; a `where` or `order` that names it, over HTTP or on a direct repository call, is refused as a name that does not exist |
| Reserved names | Cannot match a table column, a model relation, or start with `__ignis_` (case-insensitive) |
| Validation timing | Runs when a repository constructs with `entityClass`, on `discoverSchema()`, and on first `resolveVirtual()` |
| Strict type decoding | Throws 500 if the returned value does not match `type` (SQLite allows `0`/`1` for `boolean`; Postgres parses `integer`/`real`/`json` from canonical text) |
| Search models | `SearchBaseRepository` throws 500 on construction if the model declares `virtual` |
| Query `extras` | Unmarked `extras` or function `extras` throw 500 at every include level |
| OpenAPI schemas | Visible virtual columns become `.nullable().optional()` on select schemas (`json` maps to `z.unknown()`); omitted from request bodies |

> [!WARNING] Virtual SQL is not scoped
> IGNIS does not inject row scopes, default filters, or soft-delete checks into subqueries inside `virtual`. Add those conditions to your SQL expression yourself.

## See also

- [Models](/references/base/models)
- [Model Factory](/references/base/models-reference/model-factory)
- [Hidden Properties](/references/base/models-reference/hidden-properties)
