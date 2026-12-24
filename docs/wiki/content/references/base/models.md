---
title: Models
description: Declare a database table's schema and behavior with a model class
difficulty: intermediate
---

# Models

A model class pairs a Drizzle table with `@model` metadata so repositories and controllers share one schema, validation rules, and query policies.

## In one example

Export the Drizzle table first so `bun --bun drizzle-kit` sees it, then build the entity class with `ModelFactory.defineEntity`.

```typescript
// src/models/user.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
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

Bind this model to a datasource with `@repository`. The datasource discovers the table automatically from that binding.

## Two layers

| Layer | Class | Carries |
|---|---|---|
| Engine-neutral root | `AbstractEntity` | `name`, `getSchema({ type })`, `getIdType()`, `toObject()`, `toJSON()` |
| Relational core | `BaseRelationalEntity` (aliases: `BaseEntity`, `BasePostgresEntity`) | Drizzle table schema and lazy `drizzle-zod` schema generation |

`@model` registers the class in `MetadataRegistry` under `name` (default: the class name), validates metadata at decoration time, and stores `table: { name, schema? }` from the Drizzle table. It never changes the SQL table name. See [Decorators and entities](/references/base/models-reference/decorators-and-entities#the-model-decorator) for every option and boot error.

## Common tasks

### Add id and timestamp columns

Spread enrichers into the table definition for standard `id`, `createdAt`, and `modifiedAt` columns. See [Enrichers](/references/base/models-reference/enrichers) for audit, principal, and data-type columns.

```typescript
// src/models/article.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis-connectors/postgres';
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

Point every relation at a **table**, never at another entity class. `one()` reads its columns from the table's foreign key, and `many()` names the `one()` it pairs with.

```typescript
// src/models/author-post.model.ts
import { model } from '@venizia/ignis';
import {
  many,
  ModelFactory,
  one,
  PostgresIdEnricher,
} from '@venizia/ignis-connectors/postgres';
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const authorTable = pgTable('Author', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  authorId: text('author_id')
    .notNull()
    .references((): AnyPgColumn => {
      return authorTable.id;
    }),
  title: text('title').notNull(),
});

@model()
export class Author extends ModelFactory.defineEntity({
  table: authorTable,
  relations: () => {
    return { posts: many(postTable, { relationName: 'author' }) };
  },
}) {}

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => {
    return { author: one(authorTable) };
  },
}) {}

export type TAuthor = TEntityObject<typeof Author>;
```

With two foreign keys to the same table, pass `fields` and `references`. See [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns) and [Pairing the inverse side](/references/base/models-reference/model-factory#pairing-the-inverse-side).

### Hide fields, set defaults, and name an authorization principal

Combine `@model` settings on any entity:

```typescript
// src/models/account.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

export const accountTable = pgTable('Account', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
  password: text('password'),
  isDeleted: boolean('is_deleted').notNull().default(false),
});

@model({
  settings: {
    properties: { hidden: ['password'] },
    query: {
      filter: { where: { isDeleted: false } },
      limit: { default: 50, max: 200 },
    },
    authorize: { principal: 'Account' },
  },
})
export class Account extends ModelFactory.defineEntity({ table: accountTable }) {}
```

- `properties.hidden`: excludes columns at the SQL level. See [Hidden properties](/references/base/models-reference/hidden-properties).
- `query.filter`: merges into every read, count, update, and delete (not create). Bypass it per call with `options: { shouldSkipDefaultFilter: true }`. That flag does not lift `settings.access`; see [Row scope and the write guard](/references/base/models-reference/decorators-and-entities#row-scope-and-the-write-guard).
- `query.limit`: `default` defaults to `DEFAULT_LIMIT` (`10`) and `max` defaults to `DEFAULT_MAX_LIMIT` (`1000`). Both must be positive integers. A `limit` on a nested `many` relation in `include` defaults to the target's default or `10`, with no `max` ceiling.
- `authorize.principal`: sets the static `AUTHORIZATION_SUBJECT` (otherwise inherited, or the class name). Set it explicitly because minification renames classes.

For hand-written `BaseEntity` subclasses, see [Definition patterns](/references/base/models-reference/model-factory#definition-patterns).

## See also

- [Models Full Reference](/references/base/models-reference)
- [Model Factory](/references/base/models-reference/model-factory)
- [Filter System](/references/base/filter-system/)
