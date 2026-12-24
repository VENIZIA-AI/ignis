---
title: Model Factory
description: Build an entity class with ModelFactory.defineEntity, declare relations with one and many, and pair inverse relations
difficulty: intermediate
---

# Model Factory

`ModelFactory.defineEntity` builds an entity class from a Drizzle table so the table name, id, and relations are declared once. `ModelFactory`, `one`, `many`, and `RelationDeclaration` ship from `@venizia/ignis-connectors/relational`, `/postgres`, and `/sqlite` (re-exported by `@venizia/ignis`).

## Definition patterns

New models use `ModelFactory.defineEntity`. The two older forms remain supported:

1. **`ModelFactory.defineEntity` (recommended).** See [In one example](/references/base/models#in-one-example) and the contract below.
2. **Static properties.** Subclass `BaseEntity<typeof table>`, assign `static override schema = table`, and set `static override relations = () => { return [...]; }` (or build the array with `RelationDeclaration.toConfigs`).
3. **Constructor-based (legacy).** Subclass `BaseEntity<typeof table>` and call `super({ name: 'User', schema: userTable })` in the constructor.

```typescript
// src/models/user-static.model.ts
import { BaseEntity, model, PostgresIdEnricher } from '@venizia/ignis';
import { many, RelationDeclaration } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { commentTable } from './comment.model';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

const relations = { comments: many(commentTable, { relationName: 'author' }) };

@model()
export class User extends BaseEntity<typeof userTable> {
  static override schema = userTable;
  static override relations = () => {
    return RelationDeclaration.toConfigs({ relations });
  };
}
```

## `ModelFactory.defineEntity`

```typescript
// Declaration.
class ModelFactory {
  static defineEntity<
    Schema extends TTableSchemaWithId,
    Relations extends TRelationDefinitions = {},
  >(opts: { table: Schema; relations?: () => Relations }): TDefinedEntityClass<Schema, Relations>;
}
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `table` | `TTableSchemaWithId` | required | Plain Drizzle table (`pgTable`, `pgSchema(...).table`, or `sqliteTable`) with an `id` column |
| `relations` | `() => TRelationDefinitions` | none | Lazy thunk returning relations keyed by name, built with `one()` and `many()` |

`relations` is read once on first use, so it may reference tables declared later in the file. The returned class inherits `BaseRelationalEntity<Schema>` and adds three `readonly` statics:

| Static | Type | Value |
|---|---|---|
| `schema` | `Schema` | The table passed to `defineEntity` |
| `relationDefinitions` | `Relations \| undefined` | The keyed relation definitions (`undefined` if none) |
| `relations` | `TValueOrResolver<Array<TRelationConfig>>` | Lazy array form read by the query dialect |

## Relation helpers

| Helper | Signature | Builds |
|---|---|---|
| `one` | `one(table, metadata?)` | To-one relation (`metadata` is optional Drizzle `one()` options) |
| `many` | `many(table, metadata?)` | To-many relation (`metadata.relationName` names the paired `one()`) |
| `RelationDeclaration.toConfigs` | `RelationDeclaration.toConfigs({ relations })` | Flattens keyed relations into `Array<TRelationConfig>` |

Point every relation at a **table**, never at an entity class (passing a class does not compile). A `one()` relation's name doubles as its Drizzle `relationName` unless `metadata.relationName` overrides it. Although `metadata` is optional in `many()`, the `metadata` property is required in `TRelationConfig` (value may be `undefined`, as `toConfigs` produces).

## How `one` finds its columns

Each `one()` resolves to an owning side (carries `fields` and `references`) or an inverse side (carries none and pairs from the target table). The same rules apply to hand-written `relations` arrays.

| Source table condition | Resolution |
|---|---|
| Both `fields` and `references` given | Uses them as written |
| Only one of `fields` or `references` given | Throws 500 |
| Exactly one foreign key to target | Uses that foreign key's columns |
| Two+ foreign keys to target, one unclaimed by another explicit `one()` on the entity | Uses the unclaimed foreign key |
| Two+ foreign keys to target, otherwise | Throws 500 listing remaining columns |
| No key here, one key on target pointing back | Inverse side of a one-to-one; see [Pairing the inverse side](#pairing-the-inverse-side) |
| No key here, two+ keys on target pointing back | Throws 500: write `fields` and `references` reversed |
| No key either way | Throws 500: add `.references()` or pass `fields` and `references` |

A key counts as claimed when another `one()` on the same entity passes its exact `fields` columns in order. For a self-referencing table, only one fieldless `one()` may omit `fields`; any second self relation must write `fields` and `references` explicitly, reversed.

## Pairing the inverse side

An inverse `one()` carries no columns, so the table owning the foreign key must declare a matching `one()` back. Do not pass `relationName` on an inverse `one()` (it throws 500).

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
  userId: text('user_id')
    .notNull()
    .references((): AnyPgColumn => {
      return userTable.id;
    }),
});

@model()
export class User extends ModelFactory.defineEntity({
  table: userTable,
  relations: () => {
    return { profile: one(profileTable) };
  },
}) {}

@model()
export class Profile extends ModelFactory.defineEntity({
  table: profileTable,
  relations: () => {
    return { user: one(userTable) };
  },
}) {}
```

When a datasource builds its schema (`discoverSchema()`):

- An unpaired inverse `one()` throws and stops boot (or the first query if `configure()` did not call `getSchema()`).
- Any other unpaired relation (such as a `many()` whose `relationName` matches no `one()`) logs a warning and fails queries that include it.
- A relation targeting a table not bound to this datasource logs one debug line per datasource (no warning).

When the target has multiple keys back, or for a second self relation, write `fields` and `references` reversed:

```typescript
// Self-relation inside a `relations` thunk on `nodeTable` (`previousId` FK to `nodeTable.id`).
previous: one(nodeTable),
next: one(nodeTable, { fields: [nodeTable.id], references: [nodeTable.previousId] }),
```

## `TEntityObject`

`TEntityObject<typeof Entity>` returns the row shape plus optional typed relations (`many` as `Array<TTableObject<...>>`, `one` as `TTableObject<...>`). It reads the row off the instance's phantom `$inferData`, never off the widened static `schema`, so unknown keys fail type-checking.

## See also

- [Models](/references/base/models)
- [Types and Utilities](/references/base/models-reference/types-and-utilities)
- [Relations](/references/base/repositories/relations)
