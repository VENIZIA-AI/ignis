---
title: Models
description: Declare a database table's schema and behavior with a model class
difficulty: intermediate
---

# Models

A model is a class that declares a database table's schema and behavior in one place.

## In one example

The smallest real model: a Drizzle table, and an entity class built from it with `@model`.

```typescript
// src/models/user.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
```

A `@repository` binds this model to a datasource, and the datasource auto-discovers the schema from that binding. You register no schema by hand.

## How it works

`@model` decoration wires a class to a Drizzle table and to Zod validation.

- **Table first.** Export a plain Drizzle table (`pgTable`, `pgSchema(...).table` or `sqliteTable`) so drizzle-kit sees it. The SQL table name and schema come from this table. `@model({ name })` sets the model's name (default: the class name), not the table name.
- **Registration.** `@model` registers the class in the framework's metadata registry under the model name. `entry.table` holds the SQL `{ name, schema? }`, read once from the Drizzle table.
- **Validation at decoration time.** It validates `type`, `migration`, `name`, `settings.query.limit.default` and `settings.query.limit.max`. A legacy `settings.hiddenProperties` throws. When you declare an authorization principal, it copies the principal onto the static `AUTHORIZATION_SUBJECT`. The full list is in [Decorators and entities](/references/base/models-reference/decorators-and-entities#the-model-decorator).
- **Enrichers.** `PostgresIdEnricher.generateColumnDefs` and its siblings return column definitions you spread into the table, so common columns (id, timestamps, audit, principal) stay standardized across models.
- **Zod on demand.** The entity generates Zod schemas from the table via `getSchema({ type })`: `'select'`, `'create'` and `'update'` variants for validating query results, inserts and updates. The generator is a shared lazy singleton, so there is no per-entity cost.

**Two layers**

| Layer | Class | Carries |
|-------|-------|---------|
| Engine-neutral root | `AbstractEntity` | A name, `getSchema()`, `getIdType()`, and `toObject()`/`toJSON()` |
| Relational core | `BaseRelationalEntity` (aliases `BaseEntity`, `BasePostgresEntity`) | The Drizzle-backed schema and Zod generation, shared by PostgreSQL and SQLite |

`defineEntity` returns a subclass of `BaseRelationalEntity`. See the [full reference](/references/base/models-reference) and [Connectors](/references/base/connectors) for the base-vs-connector split.

## Common tasks

### Add id and timestamp columns

Enrichers return column definitions that you spread into the table. `PostgresIdEnricher.generateColumnDefs` adds the primary key; `PostgresTzEnricher.generateColumnDefs` adds `createdAt` and `modifiedAt`.

```typescript
// src/models/article.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, PostgresTzEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const articleTable = pgTable('Article', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  title: text('title').notNull(),
});

@model()
export class Article extends ModelFactory.defineEntity({ table: articleTable }) {}
```

### Declare relations

Point each relation at a **table**, never at another entity class. `one` reads its columns off the table's foreign key; `many` names the `one` it pairs with.

```typescript
// src/models/author-post.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, many, ModelFactory, one } from '@venizia/ignis-connectors/postgres';
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const authorTable = pgTable('Author', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  authorId: text('author_id').notNull().references((): AnyPgColumn => authorTable.id),
  title: text('title').notNull(),
});

@model()
export class Author extends ModelFactory.defineEntity({
  table: authorTable,
  relations: () => ({ posts: many(postTable, { relationName: 'author' }) }),
}) {}

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => ({ author: one(authorTable) }),
}) {}

export type TAuthor = TEntityObject<typeof Author>;
// { id, name, posts?: Array<{ id, authorId, title }> }
```

`one(authorTable)` needs no `fields` because `postTable` has exactly one foreign key to `authorTable`. With two keys to the same table, write `fields` and `references`. See [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns).

A `one` to a table that keys back to it, such as `profile: one(profileTable)` on an author, is the inverse side of a one-to-one. The entity that owns the key must declare the `one()` back, or schema discovery fails (the app stops at boot). See [Pairing the inverse side](/references/base/models-reference/model-factory#pairing-the-inverse-side).

### Hide a field

List a column in `settings.properties.hidden`. Hidden columns are excluded at the SQL level: repositories never select or return them. The full behavior (including HTTP requests) is in [Hidden properties](/references/base/models-reference/hidden-properties).

```typescript
// src/models/account.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const accountTable = pgTable('Account', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
  password: text('password'),
});

@model({
  settings: { properties: { hidden: ['password'] } },
})
export class Account extends ModelFactory.defineEntity({ table: accountTable }) {}
```

### Apply a default filter

`settings.query.filter` is merged into every repository read, count, update and delete for the model (not create). A common use is soft delete.

```typescript
// src/models/note.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

export const noteTable = pgTable('Note', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  body: text('body').notNull(),
  isDeleted: boolean('is_deleted').notNull().default(false),
});

@model({
  settings: { query: { filter: { where: { isDeleted: false } } } },
})
export class Note extends ModelFactory.defineEntity({ table: noteTable }) {}
```

Pass `options: { shouldSkipDefaultFilter: true }` on a query to bypass it. The flag does not lift `settings.access`: a row scope applies to every query (see [Row scope and the write guard](/references/base/models-reference/decorators-and-entities#row-scope-and-the-write-guard)). See [Default Filter](/references/base/filter-system/default-filter).

### Set a default limit

`settings.query.limit.default` caps queries that omit `limit`. It must be a positive integer (validated at decoration time) and defaults to the global `DEFAULT_LIMIT` (`10`). `settings.query.limit.max` is the largest `limit` a caller may ask for. It must be a positive integer and defaults to `DEFAULT_MAX_LIMIT` (`1000`); an explicit `limit` above it throws before the query runs.

```typescript
// src/models/event.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const eventTable = pgTable('Event', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

@model({
  settings: { query: { limit: { default: 50, max: 200 } } },
})
export class Event extends ModelFactory.defineEntity({ table: eventTable }) {}
```

See [Pagination](/references/base/filter-system/fields-order-pagination#default-limit-resolution).

### Declare an authorization principal

`settings.authorize.principal` names the model as an authorization subject. The decorator sets the static `AUTHORIZATION_SUBJECT` from it. Without a principal, the static is a `string` all the same: the parent's value, else the class name.

```typescript
// src/models/member.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const memberTable = pgTable('Member', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
});

@model({
  settings: { authorize: { principal: 'User' } },
})
export class Member extends ModelFactory.defineEntity({ table: memberTable }) {}
```

See [Authorization](/extensions/components/authorization/usage#model-based-resource-references).

### Write the class by hand

The class form is the compatibility path, and existing models need no change. New code uses `ModelFactory.defineEntity` (see the [models guide](/guides/core-concepts/persistent/models)). Pass the table to `BaseEntity` as a type argument and assign it to a static `schema`:

```typescript
// src/models/tag.model.ts
import { BaseEntity, PostgresIdEnricher, model } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const tagTable = pgTable('Tag', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  label: text('label').notNull(),
});

@model()
export class Tag extends BaseEntity<typeof tagTable> {
  static override schema = tagTable;
}
```

See [Definition patterns](/references/base/models-reference/model-factory#definition-patterns) for relations in this form.

## See also

- [Full reference](/references/base/models-reference): every `@model` option, entity member, enricher and edge case
- [Tutorial](/guides/core-concepts/persistent/models): creating models step by step
- [Relations](/references/base/repositories/relations): including related rows in a query
- [Connectors](/references/base/connectors): the base-vs-connector architecture
- [DataSources](/references/base/datasources): binding a model's schema to a connection
- [Repositories](/references/base/repositories/): the CRUD layer built on top of a model
- [Filter System](/references/base/filter-system/): querying the model through a repository
