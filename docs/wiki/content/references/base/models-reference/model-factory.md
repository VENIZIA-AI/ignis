---
title: Model Factory
description: Build an entity class with ModelFactory.defineEntity, declare relations with one and many, and see how a one relation finds its columns
difficulty: intermediate
---

# Model Factory

`ModelFactory.defineEntity` builds an entity class from a Drizzle table, so the table name, the id and the relations are each stated once. This page covers the three ways to write a model, the factory contract, the relation helpers, and the rules that resolve a `one` relation. For an introduction, see the [Models overview](/references/base/models).

## Definition patterns

A model can be written three ways. New models use the first; the other two keep working.

### `ModelFactory.defineEntity` (recommended)

Declare the table, then build the class from it. The smallest example is in [In one example](/references/base/models#in-one-example). The full contract is in [`ModelFactory.defineEntity`](#modelfactory-defineentity).

### Static properties

Define the schema and the relations as static properties of a `BaseEntity` subclass. Repositories auto-resolve them, so you pass no `relations` in a repository constructor.

```typescript
// src/models/user.model.ts
import { BaseEntity, model, PostgresIdEnricher, RelationTypes } from '@venizia/ignis';
import type { TRelationConfig } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { commentTable } from './comment.model';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  email: text('email').notNull(),
});

@model()
export class User extends BaseEntity<typeof userTable> {
  static override schema = userTable;

  // A resolver returning a plain array of relation configs (lazy, avoids circular imports).
  static override relations = (): TRelationConfig[] => [
    {
      name: 'comments',
      type: RelationTypes.MANY,
      schema: commentTable,
      metadata: { relationName: 'author' },
    },
  ];
}
```

`commentTable` is a Drizzle table declared in `comment.model.ts` with an `author_id` foreign key to `userTable`. To build the array from keyed `one()` and `many()` declarations instead of writing it out, use [`RelationDeclaration.toConfigs`](#relation-helpers).

### Constructor-based (legacy)

Pass the schema in the constructor.

```typescript
// src/models/user.model.ts
import { BaseEntity, model } from '@venizia/ignis';
import { userTable } from './user-table';

@model()
export class User extends BaseEntity<typeof userTable> {
  constructor() {
    super({ name: 'User', schema: userTable });
  }
}
```

## ModelFactory.defineEntity

`defineEntity` returns an entity class built from a Drizzle table and, optionally, its relations.

```typescript
import { many, ModelFactory, one } from '@venizia/ignis-connectors/postgres';
import type { TDefinedEntityClass, TEntityObject } from '@venizia/ignis-connectors/postgres';
```

```typescript
// Declaration.
class ModelFactory {
  static defineEntity<
    Schema extends TTableSchemaWithId,
    Relations extends TRelationDefinitions = {},
  >(opts: { table: Schema; relations?: () => Relations }): TDefinedEntityClass<Schema, Relations>;
}
```

`ModelFactory`, `one`, `many`, `RelationDeclaration` and the related types ship from `@venizia/ignis-connectors/relational`, `@venizia/ignis-connectors/postgres` and `@venizia/ignis-connectors/sqlite`. `@venizia/ignis` re-exports them.

### Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `table` | `TTableSchemaWithId` | required | A plain Drizzle table with an `id` column |
| `relations` | `() => TRelationDefinitions` | none | Relations keyed by name, built with `one()` and `many()` |

`table` is a `pgTable`, `pgSchema(...).table` or `sqliteTable`. The `id` column is usually `...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } })`, which gives a UUID v7 id. `relations` is read once, on first use, so it may name a table declared later in the file.

### The returned class

The model name is the class name unless `@model({ name })` sets one. It is not the SQL table name. A `schema` built by hand for a datasource keys on the model name, and a registry-built datasource is unaffected.

`TDefinedEntityClass<Schema, Relations>` is `typeof BaseRelationalEntity<Schema>` plus these `readonly` statics, typed precisely:

| Static | Type | Value |
|---|---|---|
| `schema` | `Schema` | The table you passed |
| `relationDefinitions` | `Relations \| undefined` | The keyed relations, `undefined` when there are none |
| `relations` | `TValueOrResolver<Array<TRelationConfig>>` | The array form the query dialect reads, built once |

Every other member is inherited: the instance `schema`, `getSchema({ type })`, `getIdType()` and `AUTHORIZATION_SUBJECT`. Extend the class and decorate it with `@model` as usual.

### Relation helpers

| Helper | Signature | Builds |
|---|---|---|
| `one` | `one(table, metadata?)` | A to-one relation. `metadata` is Drizzle's `one()` options, every field optional |
| `many` | `many(table, metadata?)` | A to-many relation. `metadata.relationName` names the `one` it pairs with |
| `RelationDeclaration.toConfigs` | `RelationDeclaration.toConfigs({ relations })` | Flattens the keyed form into `Array<TRelationConfig>` |

A relation points at a **table**, never at an entity class. Passing a class does not compile. That is why two entities that relate both ways, a self relation (parent and children), and relations across files all keep their row types.

A `one` relation's name is also its Drizzle `relationName`, unless its metadata sets one. So `many(featureTable, { relationName: 'policy' })` pairs with the `policy: one(policyTable)` declared on the feature entity.

`metadata` is optional in `many()`, but the `metadata` key is required in a `TRelationConfig` of type `many`. Its value may be `undefined`, which is what `toConfigs` copies from a `many()` call without metadata.

`toConfigs` names each relation by its key. A hand-written class form uses it to build the `relations` array:

```typescript
// src/models/author-configs.ts
import { many, RelationDeclaration } from '@venizia/ignis-connectors/postgres';
import { postTable } from './author-post.model';

const relations = { posts: many(postTable, { relationName: 'author' }) };

export const configs = RelationDeclaration.toConfigs({ relations });
// [{ name: 'posts', type: 'many', schema: postTable, metadata: { relationName: 'author' } }]
```

## How `one` finds its columns

The same rules apply to a hand-written `relations` array. Every `one` resolves to one of two sides: the owning side carries `fields` and `references` (written, or read off this table's foreign key), and the inverse side carries nothing and is paired from the key on the target. Internal constants `OneRelationSides.OWNING` and `OneRelationSides.INVERSE` (not exported from package barrels) name them.

| The source table has | `one(target)` resolves to |
|---|---|
| `fields` and `references` both written | Those, as written |
| Only one of `fields` and `references` | An error |
| Exactly one foreign key to the target (`.references(() => target.id)`) | That key's columns |
| Two or more foreign keys to the target, one not claimed by a `one` written out on the same entity | That key's columns |
| Two or more foreign keys to the target, otherwise | An error naming the columns left: write `fields` and `references` |
| No key, but the target has one back | The inverse side of a one-to-one, see [Pairing the inverse side](#pairing-the-inverse-side) |
| No key, but the target has two or more back | An error naming the columns: write `fields` and `references` on this side, reversed |
| No key either way | An error: add `.references()` to the column, or write `fields` and `references` |

A key is claimed when a `one` on the same entity writes exactly its columns as `fields`, in order. With `author_id` and `editor_id` both keying users, write `author` out and `editor: one(usersTable)` reads `editor_id`. Add a third key and `editor` is refused again.

A `one` to its own table follows the same rules, plus one: only one such `one` per entity may leave out `fields`. One self key cannot back both `previous` and `next`, so the second writes its columns, reversed.

Each error is thrown when the datasource builds its schema, with the relation's name and the tables in the message.

## Pairing the inverse side

The inverse side carries no columns. Drizzle reads them off the `one()` on the table that owns the key, so that entity must declare one:

```typescript
// src/models/user-profile.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, one, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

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
  relations: () => ({ user: one(userTable) }), // owns the key: `profile` pairs with it
}) {}
```

Leave out `user` and schema discovery fails. The datasource pairs every relation once, when it builds its schema, the way Drizzle does on a query. That is at boot when `configure()` reads `getSchema()`, otherwise on the datasource's first query. An inverse `one` with nothing back fails there, with the entity and the relation named. Any other relation it cannot pair, such as a `many` whose `relationName` matches no `one`, logs a warning there and fails the queries that include it. A relation to a table that no model on this datasource uses logs nothing at warn level: a datasource that carries a subset of models is a normal shape, so they collapse into one debug line per datasource.

The inverse side takes no `relationName`. When the key's table has more than one key or relation back, or you cannot declare the `one()` back, write the columns on this side, reversed. The fragment below sits inside a `relations` thunk; the file after it shows the same pattern on a self relation:

```typescript
// On User, using the tables above: walks profileTable.userId back
profile: one(profileTable, { fields: [userTable.id], references: [profileTable.userId] }),
```

```typescript
// src/models/list-node.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, one, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const nodeTable = pgTable('ListNode', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  previousId: text('previous_id').references((): AnyPgColumn => nodeTable.id),
});

@model()
export class ListNode extends ModelFactory.defineEntity({
  table: nodeTable,
  relations: () => ({
    previous: one(nodeTable), // owns the self key `previousId`
    next: one(nodeTable, { fields: [nodeTable.id], references: [nodeTable.previousId] }), // walks the self key back
  }),
}) {}
```

## `TEntityObject`

`TEntityObject<typeof Entity>` is a row of the entity plus its relations. A `many` relation is an optional array of the related table's rows, and a `one` relation an optional row. An entity without relations gives a plain row.

```typescript
// src/models/policy.model.ts
import { model } from '@venizia/ignis';
import { many, ModelFactory, one, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import type { TEntityObject, TTableObject } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const policyTable = pgTable('Policy', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: text('title').notNull(),
});

export const featureTable = pgTable('Feature', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  policyId: text('policy_id').notNull().references((): AnyPgColumn => policyTable.id),
});

@model()
export class Policy extends ModelFactory.defineEntity({
  table: policyTable,
  relations: () => ({ features: many(featureTable, { relationName: 'policy' }) }),
}) {}

@model()
export class Feature extends ModelFactory.defineEntity({
  table: featureTable,
  relations: () => ({ policy: one(policyTable) }),
}) {}

export type TPolicy = TEntityObject<typeof Policy>;
// { id: string; title: string; features?: Array<TTableObject<typeof featureTable>> }
```

The row is read off the instance's `$inferData`, not off the static `schema`, so an unknown key is refused.
