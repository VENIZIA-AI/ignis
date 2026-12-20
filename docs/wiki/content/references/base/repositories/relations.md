---
title: Relations & Includes
description: Declaring model relations and eager-loading them with include
difficulty: intermediate
---

# Relations & Includes

Declare `one`/`many` relations on a model, then eager-load them with `include` on any `find`/`findOne` call: one-to-one, one-to-many, and many-to-many. For CRUD basics, start with the [Repositories overview](/references/base/repositories/).

## In one example

```typescript
// Fetch a user with their posts
const user = await userRepository.findOne({
  filter: {
    where: { id: '123' },
    include: [{ relation: 'posts' }],
  },
});

// Result:
// {
//   id: '123',
//   name: 'John',
//   posts: [
//     { id: 'p1', title: 'First Post', authorId: '123' },
//     { id: 'p2', title: 'Second Post', authorId: '123' }
//   ]
// }
```

> [!NOTE]
> An `include` builds one SQL statement with a Drizzle Core select: main rows plus every related level, with related rows as JSON. A read with `fields` and no `include` is also one Core select. A read with neither `include` nor `fields` uses the plain Core select path. See [Performance Optimization](./advanced/return-types-and-debugging#performance-optimization).

## `TInclusion` options

Each element of the `include` array accepts:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `relation` | `string` | required | Name of the relation matching the model's `relations` definition |
| `scope` | `TFilter` | none | Nested filter: `where`, `order`, `limit`, `offset`/`skip`, `fields`, `include` |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skip the related model's default filter (does not skip `settings.access` row scope) |

`scope` takes the same shape as a top-level filter. See the [Filter System](/references/base/filter-system/) reference for every `where` operator.

## How an include is read

### Reading

Each level reads its own table with its own `where`, `order`, `limit` and `offset`. Main table columns are read as in a read without include.

A related record gives one object, or `null` when none. A related list with no rows gives an empty list.

Related values are turned back into what the driver gives for the column, with the exceptions listed below.

### Matching

The database compares the parent's key columns with the child's, all of them when there are several. A null key matches nothing.

### Refusals before any SQL

| Case | Why |
|---|---|
| Key lists that are empty or of different lengths | The relation cannot be matched |
| A key column that belongs to another table object | The relation names a table it does not read |
| A related table object not registered in the schema, or a second table object with the same name | The relation cannot be told apart |
| An include through a table that several models share | Hidden columns and the row scope of the related rows are unknown. Give the table one model |
| More than 100 columns and relations on one level below the main table | Fixed size limit of the statement (the main table has no such limit) |
| A name that starts with `__ignis_` (case-insensitive) | The prefix is reserved for IGNIS |
| An aliased table | Aliased tables cannot stand in a `from` clause |
| A circular include config | A level object cannot contain itself |
| Zero selected fields on a level | At least one column, virtual column, or relation must be selected |
| Non-virtual `extras` entries | Only IGNIS-marked virtual column expressions are allowed |
| A column type that cannot be carried exactly (PostgreSQL) | A wrong value is worse than a refusal |

Rule: register all tables before the first read, and register the exact table object the relation uses. Changing a schema object after its first read is not supported.

### Order

| Order | Guaranteed? |
|---|---|
| Plain columns, ascending or descending, on main rows and related rows at every level | Yes |
| Rows with equal sort values, unless the order has a column that tells them apart | No; any order |
| An order that is raw SQL, a JSON path, or a node the application built | Not guaranteed on a related level |

Order by a column, not by a position (`order by 3`): a position may mean something else in a read without include. Never change an order node IGNIS built; build a new one.

### Column types (PostgreSQL)

Carried exactly: integers, serial types, boolean, text, varchar, char, uuid, inet, cidr, macaddr, macaddr8, bigint, numeric, date, time, timestamp (with or without time zone), interval, real, double precision, json, jsonb, bytea, enums, Drizzle point, line and binary vector columns, and one-dimensional arrays of integer, smallint, boolean, text, varchar or uuid.

Any other type is refused with the error:

```
Column '<table>.<column>' has a type that cannot be included exactly: <columnType> (<sqlType>)
```

Fix: do not select that column on related rows, or read it in a separate query.

### SQLite

No column type is refused. Each related value is carried by its stored type (integer, real, text or blob). An integer too large for a safe JavaScript number is an error, as in a plain read. A value that cannot be read back is an error, not a wrong value. A UTF-16 SQLite database is refused for an include.

### Values that differ from a read without include

| Driver | Column or value | In an include | Plain read |
|---|---|---|---|
| PGlite | bytea | `Buffer` | `Uint8Array` |
| PGlite | custom int8 | text | `bigint` |
| postgres-js | null element of a text array | `null` | the text `"NULL"` |
| SQLite | -0.0 | `0` | driver-dependent |

Application driver parsers are not applied to related values. The table above lists the behavior of local libSQL, PGlite, pg, and postgres-js; other driver setups may differ.

### SQLite version

Includes need SQLite 3.38.0 or newer (built-in JSON functions). A server without ordered aggregates (before 3.44.0) is detected by a probe, not by its version, and falls back to window functions (3.25.0 or newer). Both ways of keeping a related list's order return the same rows.


## Declaring relations on a model

A model built with `ModelFactory.defineEntity` declares its relations keyed by name, each pointing at a **table** (see [Definition patterns](/references/base/models-reference/model-factory#definition-patterns)):

```typescript
// src/models/user.model.ts
import { model } from '@venizia/ignis';
import { PostgresIdEnricher, many, ModelFactory, one } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  authorId: text('author_id').notNull().references((): AnyPgColumn => userTable.id),
  title: text('title').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({
  table: userTable,
  relations: () => ({ posts: many(postTable, { relationName: 'author' }) }),
}) {}

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => ({ author: one(userTable) }),
}) {}
```

- **`one(userTable)` needs no `fields`.** `postTable` has exactly one foreign key to `userTable`, so the columns are read off it. The full rules, including two keys to one table, are in [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns).
- **A `many` pairs with the `one` its `relationName` names.** A `one` relation's key is also its drizzle `relationName`, so `posts` pairs with `author`.
- **An inverse `one` pairs with the `one` back.** `profile: one(profileTable)` on User, where the key is on `profileTable`, needs Profile to declare `user: one(userTable)`. See [Pairing the inverse side](/references/base/models-reference/model-factory#pairing-the-inverse-side).
- **Every relation is paired once, when the datasource builds its schema.** Only an inverse `one()` with nothing pairing back throws there, naming the entity and the relation; any other unpaired relation logs a warning at schema build and fails on the first query that includes it. If both are present, schema build throws on the inverse `one()` before warning about the others.
- **The thunk runs on first use, once.** That is what lets the two models live in two files without importing each other.

### The class form

A class-based model declares a static `relations` resolver instead, returning an array of `TRelationConfig`. `MetadataRegistry` resolves the array during schema discovery and passes it to `RelationsFactory.create`. `RelationsFactory.create` builds the actual Drizzle `relations()` definition; application code never calls it directly.

```typescript
// src/models/user.model.ts
import { model, RelationTypes } from '@venizia/ignis';
import { BaseEntity } from '@venizia/ignis-connectors/postgres';
import type { TRelationConfig } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { Post } from './post.model';

export const userTable = pgTable('User', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
});

@model()
export class User extends BaseEntity<typeof userTable> {
  static override schema = userTable;

  static override relations = (): TRelationConfig[] => [
    {
      name: 'posts',
      type: RelationTypes.MANY,
      schema: Post.schema,
      metadata: { relationName: 'author' }, // pairs with the `author` one on Post
    },
  ];
}
```

Write the resolver as an arrow function (`() => [...]`), not a plain array. IGNIS defers evaluation until every `@model` class has registered, which avoids circular-import ordering issues between related models.

### `TRelationConfig` fields

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | `string` | required | Relation name used in `include` |
| `type` | `RelationTypes.ONE` \| `RelationTypes.MANY` | required | Which Drizzle relation helper to build |
| `schema` | `TTableSchemaWithId` | required | The related model's Drizzle table schema |
| `metadata` | Drizzle `one()`/`many()` params | ONE: optional; MANY: required key, value may be `undefined` | Drizzle `one()` / `many()` options |

For `ONE`, `metadata` accepts `{ fields?, references?, relationName? }`. When `fields` and `references` are left out, they are read off the foreign key. For `MANY`, `metadata` accepts `{ relationName? }` (or `undefined`).

`metadata`'s shape comes straight from Drizzle's own `one()`/`many()` parameter types, not a hand-duplicated one.

### Relation types

| Type | Drizzle function | Description | Example |
|---|---|---|---|
| `RelationTypes.ONE` (`'one'`) | `one()` | One-to-one or many-to-one | Post has one Author, User has one Profile |
| `RelationTypes.MANY` (`'many'`) | `many()` | One-to-many | User has many Posts |

> [!NOTE]
> IGNIS uses Drizzle ORM's relation model, which has only `one` and `many`. A "belongsTo" relationship is `type: RelationTypes.ONE`; its `fields` (the local foreign key) and `references` (the remote primary key) are read off the table, or written in `metadata`.

### A model with both types

A model can declare both `ONE` and `MANY` relations in the same resolver:

```typescript
@model()
export class Post extends BaseEntity<typeof postTable> {
  static override schema = postTable;

  static override relations = (): TRelationConfig[] => [
    {
      name: 'author',
      type: RelationTypes.ONE,
      schema: User.schema,
      metadata: {
        fields: [Post.schema.authorId],
        references: [User.schema.id],
      },
    },
    {
      name: 'comments',
      type: RelationTypes.MANY,
      schema: Comment.schema,
      metadata: { relationName: 'post' }, // pairs with the `post` one on Comment
    },
  ];
}
```

### Auto-resolution in the repository

The repository never receives relations through its constructor. `MetadataRegistry` resolves them from the entity's static `relations` property. `FilterBuilder.resolveRelations()` reads and caches the result in a `WeakMap` the first time an include query needs them.

```typescript
@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof User.schema> {
  // Relations auto-resolved from User.relations!
}
```

## Recipes

### Include multiple relations

```typescript
const post = await postRepository.findOne({
  filter: {
    where: { id: 'p1' },
    include: [{ relation: 'author' }, { relation: 'comments' }],
  },
});
```

### Filter, order, and limit included rows

Combine `where`, `order`, `limit`, and `fields` inside `scope` the same way you would on a top-level filter:

```typescript
// User with their 5 most recent published posts, id and title only
const user = await userRepository.findOne({
  filter: {
    where: { id: '123' },
    include: [{
      relation: 'posts',
      scope: {
        where: { status: 'published' },
        order: ['createdAt DESC'],
        limit: 5,
        fields: ['id', 'title', 'createdAt'],
      },
    }],
  },
});
```

### Skip the default filter on one inclusion

Each inclusion can independently bypass the related model's default filter:

```typescript
// Include soft-deleted posts that would normally be filtered out
const user = await userRepository.findOne({
  filter: {
    where: { id: '123' },
    include: [{ relation: 'posts', shouldSkipDefaultFilter: true }],
  },
});
```

### Nest includes two levels deep

Put an `include` inside a `scope` to load a relation of a relation:

```typescript
// User -> Posts -> Comments
const user = await userRepository.findOne({
  filter: {
    where: { id: '123' },
    include: [{
      relation: 'posts',
      scope: { include: [{ relation: 'comments' }] },
    }],
  },
});
```

> [!WARNING] Performance
> Each nested `include` adds SQL complexity. **Maximum 2 levels recommended.** For deeper relationships, run multiple queries instead. See [Performance Tips](#performance-tips).

### Many-to-many through a junction table

This is the pattern `examples/vert` uses for `Product` <-> `SaleChannel` through the `SaleChannelProduct` junction table. Include the junction relation, then nest the far side inside its `scope`.

```typescript
// Product -> SaleChannelProduct (junction) -> SaleChannel
const product = await productRepository.findOne({
  filter: {
    where: { id: 'prod1' },
    include: [{
      relation: 'saleChannelProducts',
      scope: { include: [{ relation: 'saleChannel' }] },
    }],
  },
});

// Result:
// {
//   id: 'prod1',
//   name: 'Widget',
//   saleChannelProducts: [
//     { productId: 'prod1', saleChannelId: 'ch1', saleChannel: { id: 'ch1', name: 'Online Store' } },
//     { productId: 'prod1', saleChannelId: 'ch2', saleChannel: { id: 'ch2', name: 'Retail' } }
//   ]
// }
```

### Count relations without fetching them fully

Fetch only `id` on the related rows to keep the payload small, then count the array client-side:

```typescript
const users = await userRepository.find({
  filter: {
    include: [{ relation: 'posts', scope: { fields: ['id'] } }],
  },
});

const usersWithCounts = users.map(user => {
  const posts = 'posts' in user ? user.posts : undefined;
  return { ...user, postCount: Array.isArray(posts) ? posts.length : 0 };
});
```

### Include conditionally

```typescript
async function getUser(id: string, includePosts: boolean) {
  const include = includePosts ? [{ relation: 'posts' }] : [];

  return userRepository.findOne({
    filter: { where: { id }, include },
  });
}
```

### Type included results with a generic

For a model built with `defineEntity`, `TEntityObject<typeof User>` is the row plus every declared relation, each typed optional (`| undefined` when absent; at runtime an empty `one` relation returns `null`):

```typescript
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';

const user = await userRepository.findOne<TEntityObject<typeof User>>({
  filter: { where: { id: '123' }, include: [{ relation: 'posts' }] },
});

user?.posts?.[0]?.title; // string | undefined
```

For a class-based model, compose the included shape from `TTableObject<typeof X.schema>` instead of the entity class, so the result matches the returned row shape:

```typescript
import type { TTableObject } from '@venizia/ignis-connectors/postgres';

type UserWithPosts = TTableObject<typeof User.schema> & {
  posts: TTableObject<typeof Post.schema>[];
};

const user = await userRepository.findOne<UserWithPosts>({
  filter: {
    where: { id: '123' },
    include: [{ relation: 'posts' }],
  },
});

if (user) {
  console.log(user.posts[0].title); // Fully typed
}
```

The same pattern nests for a two-level include:

```typescript
type ProductWithChannels = TTableObject<typeof Product.schema> & {
  saleChannelProducts: (TTableObject<typeof SaleChannelProduct.schema> & {
    saleChannel: TTableObject<typeof SaleChannel.schema> | null;
  })[];
};

const product = await productRepository.findOne<ProductWithChannels>({
  filter: {
    where: { id: 'prod1' },
    include: [{
      relation: 'saleChannelProducts',
      scope: { include: [{ relation: 'saleChannel' }] },
    }],
  },
});

product?.saleChannelProducts[0]?.saleChannel?.name; // Fully typed access
```

## Hidden properties in relations

`FilterBuilder.toInclude()` excludes hidden columns from every included relation at the SQL level, the same way the top-level query does. For each inclusion it resolves the related model's `properties.hidden` and default filter, and merges the default filter with your `scope` via `mergeFilter()`. It then drops hidden columns from the nested `columns` selection.

```typescript
// User model has properties: { hidden: ['password'] }
const post = await postRepository.findOne({
  filter: { include: [{ relation: 'author' }] },
});

// post.author will NOT include password; excluded at SQL level
```

See [Hidden Properties](/references/base/models-reference/hidden-properties) for the top-level equivalent.

## Errors

| Error | Cause | Fix |
|---|---|---|
| `[FilterBuilder][toInclude] Relation NOT FOUND \| relation: 'x'` | `include` names a relation absent from the model's `relations` definition | Check the model's `relations` definition and match the name exactly |
| `[FilterBuilder][toInclude] Invalid include format \| include: ...` | An `include` element has no `relation` string | Give every include element a `relation` field |
| `[<Repository>] Schema key mismatch \| Entity name 'X' not found in connector.query` | The model's name (`@model({ name })`, else the class name) doesn't match its schema registration key | See [Query Interface Validation](./advanced/return-types-and-debugging#query-interface-validation) |

## Performance tips

1. **Limit nesting depth**: max 2 levels recommended.
2. **Use `fields` in scope**: fetch only the columns you need.
3. **Set `limit` in scope**: `MANY` includes default to `limit: 10` (unless overridden by `scope.limit` or the related model's `query.limit.default`).
4. **Consider separate queries**: for complex data needs, several simple queries often outperform one deeply nested one.
5. **Use `shouldSkipDefaultFilter` sparingly**: only when you explicitly need filtered-out records.

```typescript
// Instead of deep nesting, use separate queries
const user = await userRepository.findById({ id: '123' });
const posts = await postRepository.find({
  filter: { where: { authorId: '123' }, limit: 10 },
});
const comments = await commentRepository.find({
  filter: { where: { postId: { inq: posts.map(p => p.id) } } },
});
```

## Quick reference

| Want to... | Code |
|---|---|
| Include one relation | `include: [{ relation: 'posts' }]` |
| Include multiple | `include: [{ relation: 'posts' }, { relation: 'profile' }]` |
| Filter included | `include: [{ relation: 'posts', scope: { where: { status: 'active' } } }]` |
| Order included | `include: [{ relation: 'posts', scope: { order: ['createdAt DESC'] } }]` |
| Limit included | `include: [{ relation: 'posts', scope: { limit: 5 } }]` |
| Nested include | `include: [{ relation: 'posts', scope: { include: [{ relation: 'comments' }] } }]` |
| Select fields | `include: [{ relation: 'posts', scope: { fields: ['id', 'title'] } }]` |
| Skip default filter | `include: [{ relation: 'posts', shouldSkipDefaultFilter: true }]` |

## See also

- [Repositories overview](/references/base/repositories/): CRUD basics, common tasks
- [Advanced Features](./advanced): `shouldQueryRange`, locking, bulk operations, performance
- [Filter System](/references/base/filter-system/): every `where` operator, ordering, pagination
- [Models: Full Reference](/references/base/models-reference): `@model`, entity hierarchy, schema enrichers
- [Drizzle ORM Relations](https://orm.drizzle.team/docs/rqb#relations): relation definition guide
