---
title: Decorators and Entities
description: The model decorator and its options, the entity base classes, row scope, and virtual columns
difficulty: intermediate
---

# Decorators and Entities

This page covers the `@model` decorator, the entity classes it decorates, the row scope (`settings.access`), and virtual columns. For an introduction, see the [Models overview](/references/base/models). The other model pages are listed in the [hub](/references/base/models-reference).

## `AbstractEntity` and `BaseRelationalEntity`

IGNIS separates the engine-neutral entity root from the relational implementation.

- **Engine-neutral root.** `AbstractEntity` has no Drizzle, no `pgTable`, and no `drizzle-zod`.
- **Minimal surface.** It carries a `name`, an abstract `getSchema()`, a `getIdType(): TIdSchemaType` method (default `'string'`), and `toObject()`/`toJSON()`.
- **Relational core.** `BaseRelationalEntity` holds the Drizzle-backed schema and the `drizzle-zod` schema generation. It lives in the engine-neutral relational core (`@venizia/ignis-connectors/relational`), shared by PostgreSQL and SQLite.
- **Connector-owned.** The schema enrichers belong to each connector. See [Connectors](/references/base/connectors) for the base-vs-connector architecture.

```typescript
// Declaration. BaseHelper, TSchemaType and TIdSchemaType come from the kernel.
export abstract class AbstractEntity<Schema = unknown> extends BaseHelper {
  name: string;

  constructor(opts: { name: string }) {
    super({ scope: opts.name });
    this.name = opts.name;
  }

  abstract getSchema<T = Schema>(opts: { type: TSchemaType }): T;

  getIdType(): TIdSchemaType {
    return 'string';
  }

  toObject() {
    return { ...this };
  }

  toJSON() {
    return this.toObject();
  }
}
```

> [!TIP] Naming
> `BaseRelationalEntity` is the canonical class. `BaseEntity` and `BasePostgresEntity` are aliases of it, exported from `@venizia/ignis-connectors/postgres`, and all three behave identically at runtime. `BaseSqliteEntity` is an empty subclass of `BaseRelationalEntity`, not an alias. The datasource and repository names beside them are distinct subclasses.

## The `@model` decorator

`@model` marks a class as a database entity and configures its behavior. Every model option is optional.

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
|--------|------|---------|---------|
| `type` | `ModelTypes` (`'entity'`) | `'entity'` | `ModelTypes.ENTITY` is the only value |
| `name` | `string` | the class name | Model name and registry key. Not the SQL table name |
| `migration.use` | `boolean` | `true` | `false` marks a model that migration tooling leaves alone |
| `settings.properties.hidden` | `string[]` | none | Property names excluded from repository results at SQL level |
| `settings.properties.virtual` | `Record<string, { sql, type }>` | none | Columns the server computes, see [Virtual columns](#virtual-columns) |
| `settings.properties.stamped` | `ReadonlyArray<string> \| ReadonlySet<string>` | `AuditFields.values()` | Properties left out of generated create and update bodies |
| `settings.query.filter` | `TFilter` | none | Filter applied to repository queries, see [Default Filter](/references/base/filter-system/default-filter) |
| `settings.query.limit.default` | `number` | `DEFAULT_LIMIT` (`10`) | Row limit when a query omits `limit` |
| `settings.query.limit.max` | `number` | `DEFAULT_MAX_LIMIT` (`1000`) | Largest `limit` a caller may ask for |
| `settings.access` | `TModelAccessSettings` | none | Row scope ANDed into every read and write. Relational repositories only |
| `settings.authorize.principal` | `string` | parent's value, else the class name | Authorization subject name, becomes `AUTHORIZATION_SUBJECT` |

Notes on the options:

- `type`: any value other than `ModelTypes.ENTITY` throws when the decorator runs.
- `migration.use`: IGNIS generates no migrations. This is a marker in the public registry, see [Migrations](/guides/core-concepts/persistent/models#migrations).
- `settings.properties.hidden`: see [Hidden properties](/references/base/models-reference/hidden-properties).
- `settings.query.limit.default`: a positive integer, validated at decoration time. See [Pagination](/references/base/filter-system/fields-order-pagination#default-limit-resolution).
- `settings.query.limit.max`: a positive integer, validated at decoration time. An explicit `limit` above it throws before the query runs. See [Limit ceiling](/references/base/filter-system/fields-order-pagination#limit-ceiling-maxlimit).
- `settings.access`: an `IModelAccessSettings` with a `resolve({ operation, scope })` function, or an `IModelAccessThroughSettings` with `through` (see [Scope a child through its parent](/guides/core-concepts/persistent/model-settings#scope-a-child-through-its-parent)). `resolve()` returns the scope `where`, `ScopeFilters.UNRESTRICTED` for no scope on this call, or null to fall to `onMissing` (default `'deny'`, matching zero rows).
- `settings.authorize`: see [Authorization](/extensions/components/authorization/usage#model-based-resource-references).
- The flat keys `skipMigrate`, `defaultFilter`, `defaultLimit`, `maxLimit` and `scopeFilter` are ignored. The types refuse them as excess properties.

### `settings.properties.stamped`

`stamped` lists the properties the server fills on every write. The generated controller leaves them out of its default request bodies.

- The default is `AuditFields.values()`: `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt` and `deletedAt`.
- An array or a `Set` is accepted. Only `undefined` or `null` falls back to the default, so `stamped: []` keeps every column writable.
- Generated `create`, `updateById` and `updateBy` bodies omit the stamped keys. The update bodies also omit `id`.
- A stamped key that the table schema does not declare is ignored.
- A route with its own `request.body` bypasses this rule entirely.
- A refined or transformed schema that would have to drop a key throws when the controller is built. Pass `routes.<route>.request.body` in that case.
- With a plain (non-strict) body schema, a client that sends a dropped key has it stripped silently. With `z.strictObject`, the request is rejected.

To let clients write `deletedAt`, declare `stamped` without it.

### Row scope and the write guard

`settings.access` also holds writes to the scope. A `create`, `createAll` or an update payload that names a scope column is checked against the scope `resolve()` returns. A row outside it is refused with HTTP 403 and the code `core.repository.scope_write_denied`, and nothing is written (for `createAll`, not even the valid rows). The error names the entity and the column, never a value.

| Setting | Default | Meaning |
|---|---|---|
| `access.onMissing` | `'deny'` | What a query does when `resolve()` returns null. `'deny'` matches zero rows |
| `access.write.mode` | `'reject'` | `'reject'` refuses a conflicting write. `'assign'` also fills an absent scope column |
| `access.write.sharedRows` | `false` | `true` lets a restricted caller write shared rows |
| `access.columns` | all constrained columns | Property names the guard checks, validated at boot against the model |

- `assign` fills a scope column that is absent from a created row when the scope is a single equality. A value that is present and disagrees is refused.
- `sharedRows: true` lets a restricted caller create rows with `null` (or no value) in the scope columns, move a row into that shared set, and update or delete rows that are already in it. Reading shared rows is a separate matter, see below.
- A resolved scope that constrains a column outside `access.columns` is refused.

The columns and allowed values come from the resolved `where`: equality, `eq`, `inq` or `in`, an array, `and` of those, and an `or` whose branches all constrain the same column. Any other shape (an `or` over several columns, ranges, `like`, a nested path) cannot be checked. The write is refused with a "cannot be verified" message instead of being skipped.

A shared-rows scope such as `{ or: [{ merchantId: { in: ids } }, { merchantId: null }] }` lets the caller READ shared rows. Writing one is a different permission:

- A restricted caller who writes `null` (or leaves the column out on create) is refused unless the model sets `write.sharedRows: true`.
- An update, delete, soft delete or restore does not reach a shared row at all. The scope it runs under has the `null` branch removed, so the count is 0.
- The ids in the list are accepted either way, and any other id is refused.
- If your resolver lists `null`, restricted callers cannot write shared rows unless `write.sharedRows` is true.

An empty list scope, `{ merchantId: { in: [] } }`, refuses every create and every update that names the column.

To write across scopes on purpose (a system job, an admin role), return `ScopeFilters.UNRESTRICTED` from `resolve()`. It bypasses the guard and nothing is stamped. Not checked: an update that does not name the scope column (the scoped `where` already confines it) and raw statements that bypass the repository.

> [!WARNING] `settings.access` is not a default filter
> `shouldSkipDefaultFilter` clears `settings.query.filter`. It does **not** clear `settings.access`: the row scope stays applied on every query. That is the point: a scope is a security boundary, and an options flag must not be able to lift it.

### Registration steps

Applying the `@model` decorator does four things, in order.

1. **Validate the metadata.** `type`, `migration`, `settings.query.limit.default` and `settings.query.limit.max` are checked, and a legacy `settings.hiddenProperties` throws. The decorator throws at decoration (boot) time.
2. **Define `AUTHORIZATION_SUBJECT`.** If `settings.authorize.principal` is given and not empty, and the class has no own `AUTHORIZATION_SUBJECT`, the decorator defines it with the principal. It is defined, not assigned, so it goes over the getter of the entity base. Without a principal the model inherits its parent's value, or the base returns the class name.
3. **Register in `MetadataRegistry`.** The key is `metadata.name`, else the class name. The entry gets `table: { name, schema? }`, read once from the Drizzle table, `undefined` when the entity has no Drizzle table.
4. **Store `relations`.** The static `relations` property is stored as a resolver, not resolved at once, to avoid circular dependency issues between models.

Two classes that claim the same Drizzle table mark the entry `shared`, and `getBySchema` returns `undefined` for that table.

### Errors at boot

Each of these throws when the decorator runs.

- `type` is not `'entity'`.
- `migration` is not a plain object, or `migration.use` is not a boolean (500).
- `settings.hiddenProperties` is present. Use `settings.properties.hidden`.
- `settings.query.limit.default` or `settings.query.limit.max` is not a positive integer.
- The decorated target is not a class (500).
- `name` is an empty or non-string value (500).
- The `name` is already registered by another class (500). A subclass on the same schema may reuse it.
- The class passes `@model({ tableName })` or sets a static `TABLE_NAME` (500). The message names `@model({ name })`. The SQL table comes from the Drizzle table.
- `AUTHORIZATION_SUBJECT` cannot be defined because the class is not extensible.
- `settings.access.columns` names a property that is not on the model.

## Virtual columns

A virtual column is a value the server computes inside the query that reads the row. Declare it in `settings.properties.virtual`. Each entry has an `sql` function that takes `{ table }` (the model's own columns) and returns SQL built with Drizzle's `sql` tag, and a `type` that says how the value is read: `text`, `integer`, `real`, `boolean` or `json`.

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
        fullName: { sql: ({ table }) => sql`${table.first} || ' ' || ${table.last}`, type: 'text' },
        itemCount: {
          sql: ({ table }) => sql`(select count(*) from items i where i.owner_id = ${table.id})`,
          type: 'integer',
        },
      },
    },
  },
})
export class Owner extends ModelFactory.defineEntity({ table: ownerTable }) {}
```

| Rule | What happens |
|---|---|
| Default read | No virtual column is selected. A caller names the ones it wants in `fields` |
| `where` or `order` on a virtual column | 400, "read-only" |
| Hidden virtual column | Dropped from the select, and an unknown name in `where` and `order` |
| A name | Must not be a table column, a relation of the model, or start with `__ignis_` |
| A value that does not fit its `type` | 500, never a wrong value |
| A search model | `SearchBaseRepository` throws a 500 when it is constructed |
| `extras` in a query | Throws a 500 at every level of an include |
| Scope | The SQL of a virtual column is not scoped |
| Generated controllers | Each visible virtual column is an optional, nullable, typed property of the select schema |

Details behind the rules:

- **Reading.** `fields: { id: true, fullName: true }` selects `fullName`. A virtual column also works in an `include`: name it in the related level's `fields`. A column listed in `properties.hidden` returns as an unknown name instead of "read-only".
- **Names.** The `__ignis_` prefix check is case-insensitive. `sql` runs once with the table columns during validation and must return a Drizzle `SQL` object.
- **When it is checked.** Declarations are validated when a repository is constructed with an `entityClass`, during `discoverSchema()`, and on the first `resolveVirtual()` for a schema passed by hand. A bad declaration is refused there.
- **Types.** On PostgreSQL, `integer`, `real` and `json` are cast to `::text` and checked against strict canonical patterns. On SQLite, `boolean` accepts `0` and `1`, and a string is refused for a numeric type.
- **Search models.** A model that declares `virtual` cannot be used by a search repository. The constructor throws a 500 naming the model.
- **Include `extras`.** An `extras` entry that is a function, or not an expression IGNIS built from a declaration, throws a 500 with `[IncludeStatement] Query keys that are not supported: extras`.
- **OpenAPI.** Generated controllers add each visible virtual column to the select schema as `.nullable().optional()`: `text` is a string, `integer` an integer, `real` a number, `boolean` a boolean, and `json` is `z.unknown()`. Hidden virtual columns are omitted. Request bodies never contain virtual columns.

> [!WARNING] Virtual SQL is not scoped
> IGNIS does not add the row scope, the default filter or the soft-delete condition to a subquery you write, so write them into it. `itemCount` above counts every `items` row of the owner.

## `BaseRelationalEntity` members

The relational entity class wraps a Drizzle ORM schema and extends the neutral `AbstractEntity`.

| Feature | Description |
|---------|-------------|
| Schema encapsulation | Holds the Drizzle table schema for consistent repository access |
| Metadata | Works with `@model` to mark database entities |
| Schema generation | Uses `drizzle-zod` to generate Zod schemas (`select`, `create`, `update`) |
| Static properties | Supports static `schema`, `relations`, `getTableConfig()`, `table` and `AUTHORIZATION_SUBJECT` |
| Convenience | Inherits `toObject()` and `toJSON()` from `AbstractEntity` |

### Static properties

| Property | Type | Description |
|----------|------|-------------|
| `schema` | `Table` | The Drizzle table, typed `Table` on the base |
| `relations` | `TValueOrResolver<Array<TRelationConfig>>` | Relation definitions, or a function that returns them (lazy) |
| `table` | `{ name: string; schema?: string } \| undefined` | The SQL name and, on PostgreSQL, the schema |
| `getTableConfig()` | method | Drizzle's own table config, cached per table |
| `AUTHORIZATION_SUBJECT` | `string` | The authorization principal name |

- `getTableConfig()` returns the PostgreSQL config (with `schema` and `policies`) or the SQLite config, and `undefined` for another table.
- `AUTHORIZATION_SUBJECT` is the `settings.authorize.principal` of `@model`. Without one it is the parent's value, else the class name. It is a getter on the base, and a minified build renames classes, so give the principal to any model an authorization rule names. A class may declare its own.
- The static `schema` is typed `Table` on the base so a factory-built class can carry its precise table. A subclass that assigns its own keeps the precise type. The instance `schema` is the typed contract.

### Instance members

| Member | Description |
|--------|-------------|
| `schema` | Instance copy of the Drizzle schema (`opts.schema`, else the static `schema`) |
| `getSchema({ type })` | A Zod schema for validation (`'select'`, `'create'`, `'update'`) |
| `getIdType()` | `'number'` when the id column's `dataType` is `'number'`, else `'string'` |
| `toObject()` | A plain object (shallow spread of `this`) |
| `toJSON()` | Delegates to `toObject()` (used by `JSON.stringify`) |

### `IEntity` interface

Models that implement the static properties conform to `IEntity`:

```typescript
// TTableSchemaWithId, TValueOrResolver and TRelationConfig come from the connectors and helpers.
interface IEntity<Schema extends TTableSchemaWithId = TTableSchemaWithId> {
  schema: Schema;
  relations?: TValueOrResolver<Array<TRelationConfig>>;
}
```

### `getSchema` method

`getSchema` generates a Zod validation schema from the Drizzle table schema with `drizzle-zod`.

```typescript
getSchema(opts: { type: TSchemaType }): ZodSchema
```

`SchemaTypes` defines four values:

| Type | Value | Zod schema generated | Description |
|------|-------|---------------------|-------------|
| `SchemaTypes.SELECT` | `'select'` | `createSelectSchema(schema)` | Schema for query results |
| `SchemaTypes.CREATE` | `'create'` | `createInsertSchema(schema)` | Schema for insert operations |
| `SchemaTypes.UPDATE` | `'update'` | `createUpdateSchema(schema)` | Schema for update operations |
| `SchemaTypes.EXECUTE` | `'execute'` | none | Not a schema type: `getSchema()` throws |

```typescript
import { Product } from './product.model';

const product = new Product();
const createSchema = product.getSchema({ type: 'create' });
const selectSchema = product.getSchema({ type: 'select' });
const updateSchema = product.getSchema({ type: 'update' });
```

An invalid `type`, including `'execute'`, throws `[getSchema] Invalid schema type | type: <type> | valid: select,update,create`. The Zod generator is a lazy singleton, created once through `drizzle-zod`'s `createSchemaFactory()` and shared by every entity. It is private to the module, so there is no `schemaFactory` member to call.

### Class listing

```typescript
// Declarations only.
export class BaseRelationalEntity<Schema extends TTableSchemaWithId = TTableSchemaWithId>
  extends AbstractEntity
  implements IEntity<Schema>
{
  schema: Schema;

  // Phantom type carriers (no runtime value)
  declare readonly $inferData?: TTableObject<Schema>;
  declare readonly $inferPersist?: TTableInsert<Schema>;

  static get AUTHORIZATION_SUBJECT(): string;
  // A subclass's `static readonly AUTHORIZATION_SUBJECT = '...'` is compiled by tsc to an assignment: the setter defines it.
  static set AUTHORIZATION_SUBJECT(value: string);

  static schema: Table;
  static relations?: TValueOrResolver<Array<TRelationConfig>>;

  static getTableConfig(): TPgTableConfig | TSqliteTableConfig | undefined;
  static get table(): IModelTable | undefined;
  static set table(value: IModelTable | undefined);

  constructor(opts?: { name?: string; schema?: Schema });

  override getIdType(): TIdSchemaType;

  getSchema<T = unknown>(opts: { type: TSchemaType }): T;
}
```

The name is `opts.name`, else the model name the registry resolves (`@model({ name })`, else the class name). The schema is `opts.schema`, else the static `schema`.
