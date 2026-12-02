---
title: Models - Full Reference
description: Complete reference for model architecture, the @model decorator, entity members, and schema enrichers
difficulty: intermediate
---

# Models - Full Reference

Exhaustive reference for the `@model` decorator, the entity class hierarchy, and every schema enricher. For a readable introduction and the common tasks, start with the [Models overview](/references/base/models).

**Files:**

- [`packages/kernel/src/base/models/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/models/base.ts) - neutral `AbstractEntity`
- [`packages/connectors/src/relational/core/models/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/base.ts) - relational entity `BaseRelationalEntity`
- [`packages/connectors/src/relational/core/models/factory.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/factory.ts) - `ModelFactory.defineEntity`, `TDefinedEntityClass`
- [`packages/connectors/src/relational/core/models/relations.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/relations.ts) - `one`, `many`, `toRelationConfigs`
- [`packages/connectors/src/relational/core/models/one-relation.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/one-relation.ts) - how a `one` relation finds its columns
- [`packages/connectors/src/relational/postgres/models/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/index.ts) - the `BaseEntity`/`BasePostgresEntity` aliases
- [`packages/kernel/src/base/metadata/persistents/model.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/metadata/persistents/model.ts) - `@model` decorator
- [`packages/connectors/src/relational/postgres/models/enrichers`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers) - schema enrichers

## `AbstractEntity` (neutral) vs. `BaseEntity` (connector)

IGNIS separates the engine-neutral entity root from the connector-specific implementation.

- **Engine-neutral root.** `AbstractEntity` has no Drizzle, no `pgTable`, and no `drizzle-zod`.
- **Minimal surface.** It carries only a `name`, an abstract `getSchema()`, a `getIdType(): TIdSchemaType` method (default `'string'`), and `toObject()`/`toJSON()`.
- **Everything else is connector-owned.** The Drizzle-backed entity, `drizzle-zod` schema generation, and all schema enrichers belong to the PostgreSQL connector, not the neutral base. See [Connectors](/references/base/connectors) for the full base-vs-connector architecture.

`Source ->` [`packages/kernel/src/base/models/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/models/base.ts)

```typescript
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
> The canonical class is `BaseRelationalEntity`, and it is engine-neutral. `BaseEntity` and `BasePostgresEntity` are compatibility aliases re-exporting the same class from `connectors/postgres/models/index.ts` - all three resolve to identical runtime behavior. This is the one real alias in the persistence layer; the datasource and repository names beside it are distinct subclasses. Code samples use `BaseEntity`, the most common import today.

## The `@model` Decorator

Marks a class as a database entity and configures its behavior.

`Source ->` [`packages/kernel/src/base/metadata/persistents/model.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/metadata/persistents/model.ts)

```typescript
@model({
  type?: 'entity',
  name?: string,
  migration?: { use?: boolean },
  settings?: {
    properties?: { hidden?: string[]; stamped?: ReadonlyArray<string> | ReadonlySet<string> },
    query?: {
      filter?: TFilter,
      limit?: { default?: number, max?: number },
    },
    access?: IModelAccessSettings,
    authorize?: {
      principal: string,
      [extra: string | symbol]: unknown,
    },
  },
})
```

### Options

| Option | Type | Description |
|--------|------|-------------|
| `type` | `ModelTypes` (`'entity'`) | Optional. `ModelTypes.ENTITY` is the only value and the default |
| `name` | `string` | Optional model name and registry key. Default: the class name. Not the SQL table name (see `getTableConfig()`) |
| `migration.use` | `boolean` | Default `true`. `false` marks the model as one your migration tooling leaves alone |
| `settings.properties.hidden` | `string[]` | Property names excluded from all repository query results (at SQL level) |
| `settings.properties.virtual` | `Record<string, { sql, type }>` | Columns the server computes; see [Virtual columns](#virtual-columns) |
| `settings.properties.stamped` | `ReadonlyArray<string> \| ReadonlySet<string>` | Property names the server fills, left out of the generated create and update bodies |
| `settings.query.filter` | `TFilter` | Filter applied to all repository queries, see [Default Filter](/references/base/filter-system/default-filter) |
| `settings.access` | `TModelAccessSettings` | Row scope resolved per query, ANDed into every read and write. Relational repositories only |
| `settings.query.limit.default` | `number` | Default row limit when a query omits `limit`. Falls back to `DEFAULT_LIMIT` (10) |
| `settings.query.limit.max` | `number` | Largest `limit` a caller may ask for. Falls back to `DEFAULT_MAX_LIMIT` (1000) |
| `settings.authorize` | `IModelAuthorizeSettings` | Authorization settings: declares the model's authorization principal |
| `settings.authorize.principal` | `string` | The authorization subject name for this model. Becomes the static `AUTHORIZATION_SUBJECT`; without it the model inherits its parent's subject, or answers its class name |

Notes on the options:

- `type`: any value other than `ModelTypes.ENTITY` throws when the decorator runs.
- `migration.use`: IGNIS generates no migrations; this is a marker in the public registry, see [Migrations](/guides/core-concepts/persistent/models#migrations).
- `settings.properties.stamped`: the default is `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt`, `deletedAt`.
- `settings.access`: a `resolve` (`IModelAccessSettings`) or a `through` (`IModelAccessThroughSettings`, see [Scope a child through its parent](/guides/core-concepts/persistent/model-settings#scope-a-child-through-its-parent)). `resolve()` returns the scope `where`, `ScopeFilters.UNRESTRICTED` for no scope this call, or null to fall to `onMissing` (default `deny`, matching zero rows).
- `settings.query.limit.default`: must be a positive integer, validated at decoration time. See [Pagination](/references/base/filter-system/fields-order-pagination#default-limit-resolution).
- `settings.query.limit.max`: must be a positive integer, validated at decoration time. An explicit `limit` above it throws before the query runs. See [Limit ceiling](/references/base/filter-system/fields-order-pagination#limit-ceiling-maxlimit).
- `settings.authorize`: see [Authorization](/extensions/components/authorization/usage#model-based-resource-references).

#### Write guard

`settings.access` also holds writes to the scope. A `create`, `createAll` or an update payload that names a scope column is checked against the scope `resolve()` returns; a row outside it is refused with HTTP 403 and the code `core.repository.scope_write_denied`, and nothing is written (for `createAll`, not even the valid rows). The error names the entity and the column, never a value.

| Setting | Meaning |
|---|---|
| `access.write.mode` | `'reject'` (default) or `'assign'` |
| `access.write.sharedRows` | `true` lets a restricted caller write shared rows. Default `false` |
| `access.columns` | Optional list of property names, checked at boot against the model |

`assign` fills a scope column that is absent from a created row when the scope is a single equality; a value that is present and disagrees is still refused.

`sharedRows: true` lets a restricted caller create rows with `null` (or no value) in the scope columns, move a row into that shared set, and update or delete rows that are already in it. Reading shared rows is a separate matter, see below.

A resolved scope that constrains a column outside `access.columns` is refused.

The columns and allowed values come from the resolved `where`: equality, `eq`, `inq` or `in`, an array, `and` of those, and an `or` whose branches all constrain the same column. Any other shape (an `or` over several columns, ranges, `like`, a nested path) cannot be checked, and the write is refused with a "cannot be verified" message instead of being skipped.

A shared-rows scope such as `{ or: [{ merchantId: { in: ids } }, { merchantId: null }] }` lets the caller READ shared rows. Writing one is a different permission: a restricted caller who writes `null` (or leaves the column out on create) is refused unless the model sets `write.sharedRows: true`, and an update, delete, soft delete or restore does not reach a shared row at all (the scope it runs under has the `null` branch removed, so the count is 0). The ids in the list are accepted either way, and any other id is refused. If your resolver lists `null`, restricted callers still cannot write shared rows unless `write.sharedRows` is true; `ScopeFilters.UNRESTRICTED` bypasses the guard.

An empty list scope, `{ merchantId: { in: [] } }`, refuses every create and every update that names the column.

To write across scopes on purpose (a system job, an admin role), return `ScopeFilters.UNRESTRICTED` from `resolve()`: it bypasses the guard and nothing is stamped. Not checked: an update that does not name the scope column (the scoped `where` already confines it) and raw statements that bypass the repository.

> [!WARNING] `settings.access` is not a default filter
> `shouldSkipDefaultFilter` clears `settings.query.filter`. It does **not** clear `settings.access` - the row scope stays applied on every query. That is the point: a scope is a security boundary, and an options flag must not be able to lift it.

### Behavior

Applying the `@model` decorator does four things, in order.

| # | Step | Detail |
|---|---|---|
| 1 | Validate query limits | `settings.query.limit.default` and `settings.query.limit.max` must be positive integers. Otherwise the decorator throws at decoration (boot) time. |
| 2 | Define `AUTHORIZATION_SUBJECT` | If `settings.authorize.principal` is given and not empty, and `AUTHORIZATION_SUBJECT` is not already an own property of the class, it defines `AUTHORIZATION_SUBJECT` with the principal. It is defined, not assigned, so it goes over the getter an entity base answers. Without a principal it does nothing: the model inherits its parent's value, or the base answers the class name. |
| 3 | Register in `MetadataRegistry` | Keyed by `metadata.name`, else the class name. A class still setting `tableName` or static `TABLE_NAME` throws here (a 500 at boot); the message names `@model({ name })`. The entry also gets `table: { name, schema? }`, read from the Drizzle table once, `undefined` when the entity has no Drizzle table. |
| 4 | Store `relations` | The static `relations` property is stored as a resolver (not immediately resolved) to avoid circular dependency issues between models. |

## Virtual columns

```typescript
@model({
  type: 'entity',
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

A virtual column is a value the server computes inside the query that reads the row.

Declare it in `settings.properties.virtual`. Each entry has an `sql` function that takes `{ table }` - the model's own columns - and returns SQL built with Drizzle's `sql` tag, and a `type` that says how the value is read: `text`, `integer`, `real`, `boolean` or `json`.

| Rule | What happens |
|---|---|
| Default read | No virtual column is selected. A caller names the ones it wants in `fields`, for example `fields: { id: true, fullName: true }` |
| `where` or `order` on a virtual column | 400, "read-only". A column that is in `properties.hidden` answers as an unknown name instead |
| A name | Must not be a column of the table, a relation of the model, or start with `__ignis_`; the repository refuses it when it is built |
| A value that does not fit its `type` | 500, not a wrong value |
| A search model | A search model that declares `virtual` is refused |
| `extras` in a query | Still refused when the application writes them, at every level of an include. Only the entries IGNIS builds from a declaration are accepted |
| Scope | The SQL of a virtual column is not scoped: IGNIS does not add the row scope, default filter or soft-delete condition to a subquery you write, so write them into it (`itemCount` above counts every `items` row of the owner) |
| Generated controllers | Each visible virtual column is an optional, nullable, typed property of the select schema in the OpenAPI document |

A virtual column also works in an `include`: name it in the related level's `fields`.

## `BaseEntity` (`BaseRelationalEntity`)

Relational entity class, wrapping a Drizzle ORM schema. Extends the neutral `AbstractEntity`.

`Source ->` [`packages/connectors/src/relational/core/models/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/base.ts) - `packages/connectors/src/relational/postgres/models/index.ts` re-exports it

### Purpose

| Feature | Description |
|---------|-------------|
| Schema encapsulation | Holds the Drizzle `pgTable` schema for consistent repository access |
| Metadata | Works with the `@model` decorator to mark database entities |
| Schema generation | Uses `drizzle-zod` to generate Zod schemas (`select`, `create`, `update`) |
| Static properties | Supports static `schema`, `relations`, `getTableConfig()`, `table` and `AUTHORIZATION_SUBJECT` |
| Convenience | Inherits `toObject()` and `toJSON()` from `AbstractEntity` |

### Static properties

| Property | Type | Description |
|----------|------|-------------|
| `schema` | `Table` | The Drizzle table, typed `Table` on the base |
| `relations` | `TValueOrResolver<Array<TRelationConfig>>` | Relation definitions (can be a function for lazy loading to avoid circular deps) |
| `table` | `{ name: string; schema?: string } \| undefined` | The SQL name and, on PostgreSQL, the schema |
| `getTableConfig()` | method | Drizzle's own table config, cached per table. Only PostgreSQL's has `schema` and `policies` |
| `AUTHORIZATION_SUBJECT` | `string` | Authorization principal name: `@model` `settings.authorize.principal`; without it the parent's value, else the class name (a getter on the base; a minified build renames classes, so give the principal to any model a rule names). A class may declare its own |

The static `schema` is typed `Table` on the base so a factory-built class can carry its precise table; a subclass that assigns its own keeps the precise type.

The instance `schema` is the typed contract.

### Instance members

| Member | Description |
|--------|-------------|
| `schema` | Instance copy of the Drizzle schema (`opts.schema` > static `schema`) |
| `getSchema({ type })` | Get a Zod schema for validation (`'select'`, `'create'`, `'update'`) |
| `getIdType()` | Maps the id column's Drizzle `dataType` to `'number'` (serial/integer) or `'string'` (everything else) |
| `toObject()` | Convert to a plain object (shallow spread of `this`) |
| `toJSON()` | Delegates to `toObject()` (used by `JSON.stringify`) |

### `IEntity` interface

Models implementing static properties conform to `IEntity`:

```typescript
interface IEntity<Schema extends TTableSchemaWithId = TTableSchemaWithId> {
  schema: Schema;
  relations?: TValueOrResolver<Array<TRelationConfig>>;
}
```

### `getSchema` method

Generates a Zod validation schema from the Drizzle table schema using `drizzle-zod`.

```typescript
getSchema(opts: { type: TSchemaType }): ZodSchema
```

The `type` parameter accepts lowercase string values defined in the `SchemaTypes` class:

| Type | Value | Zod schema generated | Description |
|------|-------|---------------------|-------------|
| `SchemaTypes.SELECT` | `'select'` | `createSelectSchema(schema)` | Schema for query results |
| `SchemaTypes.CREATE` | `'create'` | `createInsertSchema(schema)` | Schema for insert operations |
| `SchemaTypes.UPDATE` | `'update'` | `createUpdateSchema(schema)` | Schema for update operations |

```typescript
const user = new User();
const createSchema = user.getSchema({ type: 'create' });
const selectSchema = user.getSchema({ type: 'select' });
const updateSchema = user.getSchema({ type: 'update' });
```

An invalid `type` throws. The Zod generator is a lazy singleton, created once through `drizzle-zod`'s `createSchemaFactory()` and shared by every entity. It is private to the module - there is no `schemaFactory` member to call.

### Class definition

```typescript
export class BaseRelationalEntity<Schema extends TTableSchemaWithId = TTableSchemaWithId>
  extends AbstractEntity
  implements IEntity<Schema>
{
  schema: Schema;

  // Phantom type carriers (no runtime value)
  declare readonly $inferData?: TTableObject<Schema>;
  declare readonly $inferPersist?: TTableInsert<Schema>;

  static get AUTHORIZATION_SUBJECT(): string {
    return this.name;
  }
  // A subclass's `static readonly AUTHORIZATION_SUBJECT = '...'` is compiled by tsc to an assignment: the setter defines it.
  static set AUTHORIZATION_SUBJECT(value: string) { /* defines an own property */ }
  static schema: Table;
  static relations?: TValueOrResolver<Array<TRelationConfig>>;

  constructor(opts?: { name?: string; schema?: Schema });

  override getIdType(): TIdSchemaType;

  getSchema<T = unknown>(opts: { type: TSchemaType }): T;
}
```

The listing shows the declarations only. The name is `opts.name`, else the model name the registry resolves (`@model({ name })`, else the class name), and the schema is `opts.schema`, else the static `schema`. `getSchema` builds the Zod schema through the shared lazy `drizzle-zod` factory and throws on a type other than `create`, `update` or `select`. The bodies narrow the Drizzle and `drizzle-zod` values to the caller's type with casts that stay inside the framework; an application never writes them.

## Definition patterns

A model can be written three ways. New models use the first; the other two keep working.

### `ModelFactory.defineEntity` (recommended)

Declare the table, then build the class from it. The full contract is in [`ModelFactory.defineEntity`](#modelfactory-defineentity).

```typescript
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}
```

### Static properties

Define schema and relations as static properties. Repositories auto-resolve them.

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import { BaseEntity, model, PostgresIdEnricher, RelationTypes } from '@venizia/ignis';
import type { TRelationConfig } from '@venizia/ignis-connectors/postgres';
import { Comment } from './comment.model';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  email: text('email').notNull(),
});

@model()
export class User extends BaseEntity<typeof User.schema> {
  static override schema = userTable;

  // A resolver returning a plain array of relation configs (lazy - avoids circular imports).
  static override relations = (): TRelationConfig[] => [
    {
      name: 'comments',
      type: RelationTypes.MANY,
      schema: Comment.schema,
      metadata: { relationName: 'author' },
    },
  ];
}
```

- **Auto-resolved.** Schema and relations are auto-resolved by repositories.
- **Less ceremony.** No need to pass `relations` in a repository constructor.
- **Declarative.** Cleaner than wiring dependencies through a constructor.

### Constructor-based (legacy)

Pass schema in the constructor.

```typescript
@model()
export class User extends BaseEntity<typeof userTable> {
  constructor() {
    super({ name: 'User', schema: userTable });
  }
}
```

## `ModelFactory.defineEntity`

Builds an entity class from a drizzle table, so the table name, the id and the relations are each stated once.

`Source ->` [`packages/connectors/src/relational/core/models/factory.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/factory.ts)

```typescript
import { many, ModelFactory, one } from '@venizia/ignis-connectors/postgres';
import type { TDefinedEntityClass, TEntityObject } from '@venizia/ignis-connectors/postgres';
```

```typescript
class ModelFactory {
  static defineEntity<
    Schema extends TTableSchemaWithId,
    Relations extends TRelationDefinitions = {},
  >(opts: { table: Schema; relations?: () => Relations }): TDefinedEntityClass<Schema, Relations>;
}
```

It ships from `@venizia/ignis-connectors/postgres` and from `@venizia/ignis-connectors/relational`, `/postgres` and `/sqlite`.

### Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `table` | `TTableSchemaWithId` | - | A plain drizzle table with an `id` column |
| `relations` | `() => TRelationDefinitions` | none | Relations keyed by name, built with `one()` and `many()` |

`table` is a `pgTable`, `pgSchema(...).table` or `sqliteTable`; the `id` column is usually `...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } })` for a UUID v7 id. `relations` is read once, on first use, so it may name a table declared later in the file.

### The returned class

The model name is the class name unless `@model({ name })` says otherwise. It is no longer the SQL table name: a `schema` built by hand for a datasource keys on the model name; a registry-built datasource is unaffected.

`TDefinedEntityClass<Schema, Relations>` is `typeof BaseRelationalEntity<Schema>` plus these statics, typed precisely:

| Static | Type | Value |
|---|---|---|
| `schema` | `Schema` | The table you passed |
| `relationDefinitions` | `Relations \| undefined` | The keyed relations - `undefined` when there are none |
| `relations` | `TValueOrResolver<Array<TRelationConfig>>` | The array form the query dialect reads, built once |

Every other member is inherited: the instance `schema`, `getSchema({ type })`, `getIdType()`, and `AUTHORIZATION_SUBJECT`. Extend the class and decorate it with `@model` as usual.

### Relation helpers

| Helper | Signature | Builds |
|---|---|---|
| `one` | `one(table, metadata?)` | A to-one relation. `metadata` is drizzle's `one()` options, every field optional |
| `many` | `many(table, metadata?)` | A to-many relation. `metadata.relationName` names the `one` on the other table it pairs with |
| `toRelationConfigs` | `toRelationConfigs({ relations })` | Flattens the keyed form into `Array<TRelationConfig>`, each named by its key |

A relation points at a **table**, never at an entity class - passing a class does not compile. That is why two entities that relate both ways, a self relation (parent and children), and relations across files all keep their row types.

A `one` relation's name is also its drizzle `relationName`, unless its metadata sets one. So `many(featureTable, { relationName: 'policy' })` pairs with the `policy: one(policyTable)` declared on the feature entity.

### How `one` finds its columns

The same rules apply to a hand-written `relations` array.

| The source table has | `one(target)` resolves to |
|---|---|
| `fields` and `references` both written | Those, as written |
| Only one of `fields` and `references` | An error |
| Exactly one foreign key to the target (`.references(() => target.id)`) | That key's columns |
| Two or more foreign keys to the target, one not claimed by a `one` written out on the same entity | That key's columns |
| Two or more foreign keys to the target, otherwise | An error naming the columns left - write `fields` and `references` |
| No key, but the target has one back | The inverse side of a one-to-one - see [Pairing the inverse side](#pairing-the-inverse-side) |
| No key, but the target has two or more back | An error naming the columns - write `fields` and `references` on this side, reversed |
| No key either way | An error - add `.references()` to the column, or write `fields` and `references` |

A key is claimed when a `one` on the same entity writes exactly its columns as `fields`. With `author_id` and `editor_id` both keying users, write `author` out and `editor: one(usersTable)` reads `editor_id`. Add a third key and `editor` is refused again.

A `one` to its own table follows the same rules, plus one: only one such `one` per entity may leave out `fields`. One self key cannot back both `previous` and `next`, so the second writes its columns, reversed.

Each error is thrown when the datasource builds its schema, with the relation's name and the tables in the message.

### Pairing the inverse side

The inverse side carries no columns. drizzle reads them off the `one()` on the table that owns the key, so that entity must declare one:

```typescript
export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
});

export const profileTable = pgTable('Profile', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  userId: text('user_id').notNull().references((): AnyPgColumn => userTable.id),
});

@model()
export class User extends ModelFactory.defineEntity({
  table: userTable,
  relations: () => ({ profile: one(profileTable) }), // the inverse side
}) {}

@model()
export class Profile extends ModelFactory.defineEntity({
  table: profileTable,
  relations: () => ({ user: one(userTable) }), // owns the key - `profile` pairs with it
}) {}
```

Leave out `user` and schema discovery fails. The datasource pairs every relation once, when it builds its schema, the way drizzle does on a query. That is at boot when `configure()` reads `getSchema()`, otherwise on the datasource's first query. An inverse `one` with nothing back fails there, with the entity and the relation named. Any other relation it cannot pair - a `many` whose `relationName` matches no `one` - logs a warning there, and still fails the queries that include it. A relation to a table that no model on this datasource uses logs nothing at warn level: a datasource that carries a subset of models is a normal shape, so they collapse into one debug line per datasource.

The inverse side takes no `relationName`. When the key's table has more than one key or relation back, or you cannot declare the `one()` back, write the columns on this side, reversed:

```typescript
// On User: walks profileTable.userId back
profile: one(profileTable, { fields: [userTable.id], references: [profileTable.userId] }),

// On a linked-list node, beside previous: one(nodeTable): walks the self key back
next: one(nodeTable, { fields: [nodeTable.id], references: [nodeTable.previousId] }),
```

### `TEntityObject`

`TEntityObject<typeof Entity>` is a row of the entity plus its relations. A `many` relation is an optional array of the related table's rows, and a `one` relation an optional row. An entity without relations gives a plain row.

```typescript
export type TPolicy = TEntityObject<typeof Policy>;
// { id: string; title: string; features?: Array<TTableObject<typeof featureTable>> }
```

The row is read off the instance's `$inferData`, not off the static `schema`, so an unknown key is still refused.

## Hidden properties

Hidden properties are excluded at the SQL level - they are never fetched from the database when querying through repositories.

- **Security.** Sensitive data like passwords is never accidentally exposed.
- **Performance.** Less data is transferred.
- **Consistency.** Exclusion applies across all repository operations.

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import { BaseEntity, model, PostgresIdEnricher } from '@venizia/ignis';

@model({
  settings: { properties: { hidden: ['password', 'secret'] } },
})
export class User extends BaseEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    email: text('email').notNull(),
    password: text('password'),
    secret: text('secret'),
  });
}
```

### Behavior matrix

| Operation | Hidden properties |
|-----------|-------------------|
| `find()`, `findOne()`, `findById()` | Excluded from SELECT |
| `create()`, `createAll()` | Excluded from RETURNING |
| `updateById()`, `updateBy()` | Excluded from RETURNING |
| `deleteById()`, `deleteBy()` | Excluded from RETURNING |
| `count()`, `existsWith()` | Can filter by hidden fields |
| Direct connector query | Included (bypasses repository) |

Notes:

- Hidden properties can still be used in `where` clauses for filtering.
- Data is still stored in the database - only excluded from query results.
- Use a direct connector query when you need to access hidden data:

```typescript
// Repository query - password/secret NOT included
const user = await userRepository.findById({ id: '123' });
// user = { id: '123', email: 'john@example.com' }

// Direct connector query - ALL fields included
const connector = userRepository.connector;
const [fullUser] = await connector
  .select()
  .from(User.schema)
  .where(eq(User.schema.id, '123'));
// fullUser = { id: '123', email: '...', password: 'hashed...', secret: '...' }
```

## Default filter

Default filters are automatically applied to all repository queries for a model. Useful for soft delete, multi-tenancy, active-record filtering, and query limits.

```typescript
import { model, BaseEntity } from '@venizia/ignis';
import { postTable } from '@/schemas';

@model({
  settings: {
    query: {
      filter: {
        where: { isDeleted: false },
        limit: 100,
      },
    },
  },
})
export class Post extends BaseEntity<typeof Post.schema> {
  static override schema = postTable;
}
```

### Behavior matrix

| Operation | Default filter |
|-----------|----------------|
| `find()`, `findOne()`, `findById()` | Applied to WHERE clause |
| `count()`, `existsWith()` | Applied to WHERE clause |
| `updateById()`, `updateBy()` | Applied to WHERE clause |
| `deleteById()`, `deleteBy()` | Applied to WHERE clause |
| `create()`, `createAll()` | Not applied |

### Bypassing

Use `shouldSkipDefaultFilter: true` to bypass it:

```typescript
// Normal query - includes default filter
await postRepository.find({ filter: {} });
// WHERE isDeleted = false LIMIT 100

// Admin query - bypass default filter
await postRepository.find({
  filter: {},
  options: { shouldSkipDefaultFilter: true },
});
// No default WHERE clause (includes deleted), and no default LIMIT 100 either
```

`shouldSkipDefaultFilter` drops the whole `settings.query.filter`, its `limit` included, so the query falls back to `settings.query.limit.default ?? 10`. It does **not** drop `settings.access` - a row scope stays applied on every query.

> [!TIP]
> See [Default Filter](/references/base/filter-system/default-filter) for full documentation including merge strategies and common patterns.

## Schema enrichers

- **What they are.** Helper classes in the PostgreSQL connector whose static methods return an object of Drizzle ORM column definitions.
- **How to use them.** Spread a `generateColumnDefs` result into a `pgTable` definition to add common, standardized fields.
- **Convenience wrappers.** Each `enrich` method takes one object, `{ baseColumns, opts }` for the id enricher and `{ baseSchema, opts }` for the others, and merges the generated columns into the column definitions it names.

| Enricher class | Purpose |
| :--- | :--- |
| `PostgresIdEnricher` | Adds a primary key `id` column (string, integer, or big integer) |
| `PostgresTzEnricher` | Adds `createdAt`, `modifiedAt`, and optional `deletedAt` timestamp columns |
| `PostgresUserAuditEnricher` | Adds `createdBy` and `modifiedBy` columns tracking user audit info |
| `PostgresPrincipalEnricher` | Adds polymorphic principal columns (`{discriminator}Id` and `{discriminator}Type`) |
| `PostgresDataTypeEnricher` | Adds generic value columns (`dataType`, `nValue`, `tValue`, `bValue`, `jValue`, `boValue`) |

Each class has a static `generateColumnDefs` and a static `enrich`. SQLite has the same classes under `Sqlite*` names.

### Combined example

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import {
  PostgresIdEnricher,
  PostgresTzEnricher,
  PostgresUserAuditEnricher,
} from '@venizia/ignis';

export const myTable = pgTable('MyTable', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...PostgresUserAuditEnricher.generateColumnDefs({
    created: { dataType: 'string', columnName: 'created_by' },
    modified: { dataType: 'string', columnName: 'modified_by' },
  }),
  name: text('name').notNull(),
});
```

### `PostgresIdEnricher.generateColumnDefs`

Adds a primary key `id` column with full TypeScript type inference.

`Source ->` [`packages/connectors/src/relational/postgres/models/enrichers/id.enricher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers/id.enricher.ts)

```typescript
PostgresIdEnricher.generateColumnDefs<Opts extends TIdEnricherOptions | undefined>(opts?: Opts): TIdColumnDef<Opts>
```

Options (`TIdEnricherOptions`):

```typescript
type TIdEnricherOptions = {
  id?: { columnName?: never } & (
    | { dataType: 'string'; generator?: () => string }
    | { dataType: 'number'; sequenceOptions?: PgSequenceOptions }
    | {
        dataType: 'big-number';
        numberMode: 'number' | 'bigint';
        sequenceOptions?: PgSequenceOptions;
      }
  );
};
```

Default: `id.dataType` defaults to `'number'` (auto-incrementing integer).

The column is always named `id`. `columnName` is a type error; a value of a wider type can still carry the key, and it changes nothing.

Emitted columns:

| Data type | Column type | Constraints | Description |
|-----------|------------|-------------|-------------|
| `'string'` | `text` | Primary key, default `crypto.randomUUID()` | Text column with customizable ID generator |
| `'number'` | `integer` | Primary key, `GENERATED ALWAYS AS IDENTITY` | Auto-incrementing integer |
| `'big-number'` | `bigint` | Primary key, `GENERATED ALWAYS AS IDENTITY` | Auto-incrementing big integer (mode `'number'` or `'bigint'`) |

Notes:

- For `dataType: 'string'`, a `text` column is used for maximum database compatibility. Provide a custom `generator` (nanoid, cuid, etc.); the default is `crypto.randomUUID()`.
- For `dataType: 'big-number'`, `numberMode` is required - `'number'` (values up to 2^53-1, safe for JavaScript numbers) or `'bigint'` (larger values, requires `BigInt`).
- `sequenceOptions` (available for `number` and `big-number`) customizes identity generation, e.g. `{ startWith: 1000, increment: 1 }`.

Convenience wrapper:

```typescript
PostgresIdEnricher.enrich(opts: { baseColumns: TColumnDefinitions; opts?: TIdEnricherOptions }): TColumnDefinitions
```

### `PostgresTzEnricher.generateColumnDefs`

Adds timestamp columns for creation, modification, and soft deletion.

`Source ->` [`packages/connectors/src/relational/postgres/models/enrichers/tz.enricher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers/tz.enricher.ts)

```typescript
PostgresTzEnricher.generateColumnDefs<Opts extends TTzEnricherOptions | undefined>(opts?: Opts): TTzEnricherResult<Opts>
```

Options (`TTzEnricherOptions`):

```typescript
type TTzEnricherOptions = {
  created?: { columnName: string; withTimezone: boolean };
  modified?: TToggle<{ columnName: string; withTimezone: boolean }> & { enable?: never };
  deleted?: TToggle<{ columnName: string; withTimezone: boolean }> & { enable?: never };
};
```

`modified` and `deleted` are switches (`TToggle`):

- **`{ use: false }`.** No other properties are needed.
- **`{ use: true, ... }`.** `columnName` and `withTimezone` are required.

Only a plain object with its own boolean `use` switches a column; anything else throws when the columns are generated. An option that is missing or `undefined` keeps its default. The old `enable` key is no longer read, and is a type error, also beside `use`.

Defaults:

- `created`: `{ columnName: 'created_at', withTimezone: true }`
- `modified`: `{ use: true, columnName: 'modified_at', withTimezone: true }`
- `deleted`: `{ use: false }` (disabled by default)

Emitted columns:

| Column | Type | Constraints | Default | Description |
|--------|------|-------------|---------|-------------|
| `createdAt` | timestamp | `NOT NULL` | `NOW()` | When the record was created (always included) |
| `modifiedAt` | timestamp | `NOT NULL` | `NOW()`, auto-updates via `$onUpdate(() => new Date().toISOString())` | When the record was last modified (enabled by default) |
| `deletedAt` | timestamp | nullable | none | When the record was soft-deleted (disabled by default) |

**Type inference**

- **`createdAt`.** Always present.
- **`modifiedAt`.** Present unless `modified: { use: false }`.
- **`deletedAt`.** Absent unless `deleted: { use: true, ... }`.

A generated CRUD route never takes `createdAt` or `modifiedAt` from the request body, so over HTTP the clock always sets them. `deletedAt` stays in the body. See [`CrudControllerFactory`](/references/base/controllers#crudcontrollerfactory).

Convenience wrapper:

```typescript
PostgresTzEnricher.enrich(opts: { baseSchema: TColumnDefinitions; opts?: TTzEnricherOptions }): TColumnDefinitions
```

<details>
<summary>Soft delete pattern</summary>

The `deletedAt` column enables soft delete - records are marked deleted rather than physically removed.

```typescript
import { eq, isNull, isNotNull } from 'drizzle-orm';

// Soft delete: set deletedAt timestamp
await db.update(myTable).set({ deletedAt: new Date() }).where(eq(myTable.id, id));

// Query only active (non-deleted) records
const active = await db.select().from(myTable).where(isNull(myTable.deletedAt));

// Query deleted records
const deleted = await db.select().from(myTable).where(isNotNull(myTable.deletedAt));

// Restore a soft-deleted record
await db.update(myTable).set({ deletedAt: null }).where(eq(myTable.id, id));
```

</details>

### `PostgresUserAuditEnricher.generateColumnDefs`

Adds `createdBy` and `modifiedBy` columns tracking which user created or modified a record.

`Source ->` [`packages/connectors/src/relational/postgres/models/enrichers/user-audit.enricher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers/user-audit.enricher.ts)

```typescript
PostgresUserAuditEnricher.generateColumnDefs(opts?: TUserAuditEnricherOptions): {
  createdBy: PgIntegerBuilderInitial | PgTextBuilderInitial;
  modifiedBy: PgIntegerBuilderInitial | PgTextBuilderInitial;
}
```

Options:

```typescript
type TUserAuditColumnOpts = {
  dataType: 'string' | 'number';  // Required - type of user ID
  columnName: string;             // Column name in database
  allowAnonymous?: boolean;       // Allow null user ID (default: true)
};

type TUserAuditEnricherOptions = {
  created?: TUserAuditColumnOpts;
  modified?: TUserAuditColumnOpts;
};
```

Defaults:

- `created`: `{ dataType: 'number', columnName: 'created_by', allowAnonymous: true }`
- `modified`: `{ dataType: 'number', columnName: 'modified_by', allowAnonymous: true }`

**How it works**

- **Retrieval.** At insert or update time the enricher takes the `userId` of the current [execution frame](/references/utilities/promise#frames), else the `Authentication.AUDIT_USER_ID` of its request, read through `RequestContextRegistry`. A job or a system run names its user in `Execution.run`. With neither a user nor a request, the `allowAnonymous` case below applies.
- **`createdBy`.** Set via `$default()` - creation only.
- **`modifiedBy`.** Set via both `$default()` and `$onUpdate()` - creation and every modification.
- **A value in the data wins.** `$default()` and `$onUpdate()` fill only a key the data leaves out, so server code can still set these columns. A generated CRUD route never takes them from the request body, so over HTTP the request context always decides them. See [`CrudControllerFactory`](/references/base/controllers#crudcontrollerfactory).

Emitted columns:

| Column | Data type | Default column name | Description |
|--------|-----------|---------------------|-------------|
| `createdBy` | `integer` or `text` | `created_by` | User ID who created the record |
| `modifiedBy` | `integer` or `text` | `modified_by` | User ID who last modified the record |

`allowAnonymous` behavior:

| `allowAnonymous` | No request and no frame user | No user ID | Has user ID |
|------------------|------------|------------|-------------|
| `true` (default) | Returns `null` | Returns `null` | Returns user ID |
| `false` | Throws error | Throws error | Returns user ID |

- **`allowAnonymous: false`.** Use for sensitive audit trails, tables that forbid anonymous operations, and compliance requirements mandating user attribution.
- **`allowAnonymous: true` (default).** Use for background jobs, migrations, seed scripts, and system-generated records.

The enricher validates `dataType` and throws for invalid values (only `'number'` and `'string'` are valid).

> [!WARNING]
> A promise still running after its request or run keeps that frame. Work handed to a queue does not carry the request: name the user in the frame where it is handled.

Convenience wrapper:

```typescript
PostgresUserAuditEnricher.enrich<ColumnDefinitions extends TColumnDefinitions>(opts: {
  baseSchema: ColumnDefinitions;
  opts?: TUserAuditEnricherOptions;
}): TUserAuditEnricherResult<ColumnDefinitions>
```

### `PostgresPrincipalEnricher.generateColumnDefs`

Adds polymorphic principal columns for associating a record with different entity types (a comment can belong to a Post, User, or Product).

`Source ->` [`packages/connectors/src/relational/postgres/models/enrichers/principal.enricher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers/principal.enricher.ts)

```typescript
PostgresPrincipalEnricher.generateColumnDefs<
  Discriminator extends string = 'principal',
  IdType extends 'number' | 'string' = 'number',
  Nullable extends boolean = false,
  NullableDiscriminator extends boolean = true,
>(
  opts: TPrincipalEnricherOptions<Discriminator, IdType, Nullable, NullableDiscriminator>,
): TPrincipalColumnDef<Discriminator, IdType, Nullable, NullableDiscriminator>
```

Options (`TPrincipalEnricherOptions`):

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `discriminator` | `string` | `'principal'` | Prefix for generated column names |
| `defaultPolymorphic` | `string` | `''` | Default value for the type discriminator column |
| `polymorphicIdType` | `'number' \| 'string'` | (required) | Data type of the ID column |
| `isNullableId` | `boolean` | `false` | When `true`, the ID column is nullable (omits `NOT NULL`) |
| `isNullableDiscriminator` | `boolean` | `true` | When `false`, the type discriminator column is `NOT NULL`; the default leaves it nullable |

Emitted columns, given `discriminator = 'principal'`:

| Column | DB column name | Type | Constraints | Description |
|--------|---------------|------|-------------|-------------|
| `principalId` | `principal_id` | `integer` or `text` | `NOT NULL` (unless `isNullableId`) | ID of the associated entity |
| `principalType` | `principal_type` | `text` | `DEFAULT ''` (or `defaultPolymorphic`); `NOT NULL` when `isNullableDiscriminator` is `false` | Type discriminator (e.g. `'User'`, `'Post'`) |

With a custom discriminator such as `'owner'`, columns become `ownerId` / `owner_id` and `ownerType` / `owner_type`.

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import { PostgresIdEnricher, PostgresPrincipalEnricher } from '@venizia/ignis';

export const commentTable = pgTable('Comment', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresPrincipalEnricher.generateColumnDefs({ polymorphicIdType: 'number' }),
  content: text('content').notNull(),
});
// principalId: integer('principal_id').notNull()
// principalType: text('principal_type').default('')
```

Convenience wrapper:

```typescript
PostgresPrincipalEnricher.enrich<ColumnDefinitions extends TColumnDefinitions>(opts: {
  baseSchema: ColumnDefinitions;
  opts: TPrincipalEnricherOptions;
}): ColumnDefinitions & TPrincipalColumnDef
```

### `PostgresDataTypeEnricher.generateColumnDefs`

Adds polymorphic data storage columns for entities that store values of different types in a single table (key-value stores, settings tables).

`Source ->` [`packages/connectors/src/relational/postgres/models/enrichers/data-type.enricher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/models/enrichers/data-type.enricher.ts)

`generateColumnDefs(opts?: TDataTypeEnricherOptions)` is static and returns the six columns below. The source declares no return type: it is inferred from the drizzle builders.

Options (`TDataTypeEnricherOptions`):

```typescript
type TDataTypeEnricherOptions = {
  defaultValue: Partial<{
    dataType: string;
    nValue: number;
    tValue: string;
    bValue: Buffer;
    jValue: TJsonValue[] | { [key: string]: TJsonValue };
    boValue: boolean;
  }>;
};
```

Emitted columns:

| Column | SQL type | DB column name | TypeScript type | Purpose |
|--------|----------|----------------|-----------------|---------|
| `dataType` | `text` | `data_type` | `string` | Type discriminator (`'number'`, `'text'`, `'json'`) |
| `nValue` | `double precision` | `n_value` | `number` | Numeric values |
| `tValue` | `text` | `t_value` | `string` | Text values |
| `bValue` | `bytea` | `b_value` | `Buffer` | Binary values |
| `jValue` | `jsonb` | `j_value` | `TJsonValue` | Any JSON value: an object, an array or a scalar |
| `boValue` | `boolean` | `bo_value` | `boolean` | Boolean values |

All columns are nullable by default (no `NOT NULL`), since typically only one value column is populated per row depending on the `dataType` discriminator. Pass `defaultValue` to attach SQL defaults to individual columns.

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import { BaseEntity, model, PostgresIdEnricher, PostgresDataTypeEnricher } from '@venizia/ignis';

@model()
export class AppConfig extends BaseEntity<typeof AppConfig.schema> {
  static override schema = pgTable('AppConfig', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresDataTypeEnricher.generateColumnDefs(),
    key: text('key').notNull().unique(),
  });
}
// { key: 'max_retries', dataType: 'number', nValue: 3 }
// { key: 'feature_flags', dataType: 'json', jValue: { darkMode: true } }
```

Convenience wrapper:

```typescript
PostgresDataTypeEnricher.enrich(opts: { baseSchema: TColumnDefinitions; opts?: TDataTypeEnricherOptions }): TColumnDefinitions
```

## Key types

`Source ->` [`packages/connectors/src/relational/core/models/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/common/types.ts)

### `TTableSchemaWithId`

Any Drizzle table with an `id` column. `PgTable` and `SQLiteTable` both extend `Table`, so both fit:

```typescript
type TTableSchemaWithId<TC extends TableConfig = TableConfig> = Table<TC> & {
  id: TIdColumn;
};
```

### `TTableObject` / `TTableInsert`

Infer the select (output) and insert (input) types from a table schema:

```typescript
type TTableObject<T extends TTableSchemaWithId> = T['$inferSelect'];
type TTableInsert<T extends TTableSchemaWithId> = T['$inferInsert'];
```

### `TRelationConfig`

Configuration for entity relationships.

`Source ->` [`packages/connectors/src/relational/core/models/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/common/types.ts)

```typescript
type TRelationConfig = {
  name: string;
} & (
  | { type: 'one'; schema: TTableSchemaWithId; metadata?: /* Partial<Drizzle one() params> */ }
  | { type: 'many'; schema: TTableSchemaWithId; metadata: /* Drizzle many() params */ }
);
```

A `one` relation may leave out `fields` and `references`: they are read off the table's foreign key, by the rules in [How `one` finds its columns](#how-one-finds-its-columns).

Relation types are defined in the `RelationTypes` class: `RelationTypes.ONE` (`'one'`, one-to-one or many-to-one) and `RelationTypes.MANY` (`'many'`, one-to-many). See [Relations](/references/base/repositories/relations).

### `TValueOrResolver`

From `@venizia/ignis-helpers`, enables lazy resolution to avoid circular dependencies:

```typescript
type TValueOrResolver<T> = T | TResolver<T>;  // T or () => T
```

Used for `relations` on `BaseEntity` - store a function that returns the relations array, resolved lazily when `MetadataRegistry.getInstance().datasources.schema()` is called.

## Schema utilities

`Source ->` [`packages/kernel/src/base/models/common/schemas.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/models/common/schemas.ts)

These are static methods of `OpenApiSchemas`, `OpenApiResponses` and `ModelUtility`. The old function names are no longer exported; `bun run devz codemod namespace-functions --write` moves a call of an old name to the class form.

### `OpenApiSchemas.idParams`

Generates a Zod schema for path parameters containing an `id` field, suitable for OpenAPI route definitions.

```typescript
OpenApiSchemas.idParams<T extends TIdSchemaType>(opts: { idType: T })
```

| `idType` | Zod type | `id` of `context.req.valid('param')` | Examples |
|----------|----------|--------------------------------------|----------|
| `'number'` | `z.number()` | `number` | `[1, 2, 3]` |
| `'string'` | `z.string()` | `string` | `['4651e634-...', 'some_unique_id']` |

`idType` is required. An `idType` known only as `TIdSchemaType` types `id` as `string | number`. Any other value throws.

### `OpenApiResponses.jsonContent`

Creates an OpenAPI JSON content specification:

```typescript
OpenApiResponses.jsonContent<T extends z.ZodType>(opts: {
  schema: T;
  description: string;
  required?: boolean;
}): { description, content: { 'application/json': { schema } }, required? }
```

### `OpenApiResponses.jsonResponse`

Creates a complete OpenAPI response specification with success and error responses:

```typescript
OpenApiResponses.jsonResponse<ContentSchema, HeaderSchema>(opts: {
  schema: ContentSchema;
  description?: string;  // Default: 'Success Response'
  required?: boolean;
  headers?: HeaderSchema;
}): {
  200: { description, content, headers? },
  ...OpenApiResponses.errorResponses()
}
```

### `OpenApiResponses.errorResponses`

The JSON error body of a route, under the two range keys OpenAPI accepts. `OpenApiResponses.jsonResponse()`, `OpenApiResponses.htmlResponse()` and the static-asset routes spread it, and so can a route of your own:

```typescript
OpenApiResponses.errorResponses(): {
  '4XX': { description: 'Error Response', content: { 'application/json': { schema: ErrorSchema } } },
  '5XX': { description: 'Error Response', content: { 'application/json': { schema: ErrorSchema } } }
}
```

`ErrorSchema` is the named component `ErrorResponse`, so both keys reference one schema in the generated document.

### `getIdType`

There are two distinct `getIdType`s in the framework - do not confuse them.

| Aspect | Neutral instance method | Relational utility function |
|---|---|---|
| Name | `AbstractEntity.getIdType()` | `RelationalEntityUtility.getIdType()` |
| Signature | `getIdType(): TIdSchemaType` | `getIdType<T extends TTableSchemaWithId>(opts: { entity: T }): string` |
| Returns | `'string'` \| `'number'` | The id column's `dataType`, or `'unknown'` |

- **Neutral instance method.** Declared in [`base/models/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/models/base.ts). Every engine's entity has it at the entity level, and `OpenApiSchemas.idParams` uses it to build the right Zod schema for path parameters.
- **Relational utility function.** Declared in [`connectors/relational/core/models/entity-utility.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/entity-utility.ts). It works for every relational engine: it inspects a Drizzle table schema's `id` column and returns its `dataType`, or `'unknown'` if not determinable.

```typescript
// Neutral - instance method (default 'string'; BaseEntity overrides based on the column)
const entity = new User();
entity.getIdType(); // 'string' | 'number'

// Relational connectors - standalone utility inspecting a raw Drizzle schema
import { RelationalEntityUtility } from '@venizia/ignis-connectors/postgres';
RelationalEntityUtility.getIdType({ entity: User.schema }); // the id column's dataType, such as 'number' or 'bigint'
```

## See also

- [Models overview](/references/base/models) - introduction and common tasks
- [Tutorial](/guides/core-concepts/persistent/models) - creating models step by step
- [Repositories](/references/base/repositories/) - the data access layer
- [Relations](/references/base/repositories/relations) - model relationships
- [Filter System](/references/base/filter-system/) - querying models
- [Connectors](/references/base/connectors) - the base-vs-connector architecture
