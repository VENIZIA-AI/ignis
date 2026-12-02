---
title: Relations & Includes
description: Declaring model relations and eager-loading them with include
difficulty: intermediate
---

# Relations & Includes

Declare `one`/`many` relations on a model, then eager-load them with `include` on any `find`/`findOne` call - one-to-one, one-to-many, and many-to-many. For CRUD basics, start with the [Repositories overview](/references/base/repositories/).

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
> An `include` reads the main rows and every related level in one SQL statement, built by IGNIS as a Drizzle Core select; related rows travel as JSON. A read with `fields` and no `include` is one Core select too. `canUseCoreAPI` in `ReadableRelationalRepository` still picks the plain path for a read with neither. See [Performance Optimization](./advanced#performance-optimization).

## `TInclusion` options

Each element of the `include` array accepts:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `relation` | `string` | required | Name of the relation to include, matching an entry in the model's `relations` array |
| `scope` | `TFilter` | none | Nested filter on the related rows - `where`, `order`, `limit`, `fields`, `include` |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skip the related model's default filter for this inclusion only |

`scope` takes the same shape as a top-level filter - see the [Filter System](/references/base/filter-system/) reference for every `where` operator.

## How an include is read

Each level reads its own table with its own `where`, `order`, `limit` and `offset`. The main table's columns are read as in a read without `include`. A related record gives one object, or `null` when there is none; a related list with no rows gives an empty list. Related values are turned back into what the driver gives for the column, with the exceptions below.

The database compares the parent's key columns with the child's, all of them when there are several. A null key matches nothing.

### What is refused before any SQL runs

| Case | Why |
|---|---|
| Key lists that are empty or of different lengths | The relation cannot be matched |
| A key column that belongs to another table object | The relation names a table it does not read |
| A related table object that is not registered in the schema, or a second table object with the same name | The relation cannot be told apart |
| An include through a table that several models share | Hidden columns and the row scope of the related rows are unknown. Give the table one model |
| More than 100 columns and relations on one level below the main table | The statement has a fixed size limit (the main table has no such limit) |
| A name that starts with `__ignis_` | The prefix is reserved for IGNIS |
| A column type that cannot be carried exactly (PostgreSQL, see below) | A wrong value is worse than a refusal |

Register all tables before the first read, and register the exact table object the relation uses. Changing a schema object after its first read is not supported.

### Order

| Order | Guaranteed? |
|---|---|
| Plain columns, ascending or descending, on main rows and related rows at every level | Yes |
| Rows with equal sort values, unless the order includes a column that tells them apart | No; any order |
| An order that is raw SQL, a JSON path, or a node the application built itself | Not guaranteed on a related level |

Order by a column, not by a position (`order by 3`): a position can mean something else than it does in a read without `include`. An application must not change an order node IGNIS built; build a new one.

### Column types on related rows

PostgreSQL carries these exactly: integers, serial types, boolean, text, varchar, char, uuid, inet, cidr, macaddr, macaddr8, bigint, numeric, date, time, timestamp (with or without time zone), interval, real, double precision, json, jsonb, bytea, enums, Drizzle point, line and binary vector columns, and one-dimensional arrays of integer, smallint, boolean, text, varchar or uuid. Any other type is refused with `Column '<table>.<column>' has a type that cannot be included exactly`; do not select that column on related rows, or read it in a separate query.

SQLite stores a type with each value, so no column type is refused: each related value is carried by its stored type (integer, real, text or blob). An integer too large for a safe JavaScript number is an error, as in a plain read. A value that cannot be read back is an error, not a wrong value. A UTF-16 SQLite database is refused for an include.

### Values that can differ from a read without include

| Driver | Column or value | In an include | Plain read |
|---|---|---|---|
| PGlite | `bytea` | `Buffer` | `Uint8Array` |
| PGlite | custom `int8` | text | `bigint` |
| postgres-js | null element of a text array | `null` | the text `"NULL"` |
| SQLite | `-0.0` | `0` | not confirmed |

An application's own driver parsers are not applied to related values. This was checked on local libsql, PGlite, `pg` and postgres-js; other setups were not checked.

### SQLite version

A SQLite connector is asked once whether its parser accepts an order inside `json_group_array(... order by ...)`. If it does, a related list keeps its order inside the aggregate. If it does not, SQLite numbers the rows of a related list with `row_number() over (...)`, a window function, and the reader sorts by that number. The question is one statement that reads no table. The answer is remembered for that connector, and each transaction's connector asks once for itself. Only a syntax error means "no"; any other error reaches the caller. The engine's version number is not used, and a remote libSQL server of the checked version answered "no". Both forms return the same rows. Window functions came with SQLite 3.25.0 (2018-09-15), and the JSON functions an include uses are built in by default from 3.38.0 (2022-02-22) (sqlite.org, "Window Functions" and "JSON Functions"). The remote libSQL server used in the checks ran 3.47.0. The version of other remote or embedded SQLite builds is not confirmed.

## Declaring relations on a model

A model built with `ModelFactory.defineEntity` declares its relations keyed by name, each pointing at a **table**:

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

- **`one(userTable)` needs no `fields`.** `postTable` has exactly one foreign key to `userTable`, so the columns are read off it. The full rules, including two keys to one table, are in [How `one` finds its columns](/references/base/models-reference#how-one-finds-its-columns).
- **A `many` pairs with the `one` its `relationName` names.** A `one` relation's key is also its drizzle `relationName`, so `posts` pairs with `author`.
- **An inverse `one` pairs with the `one` back.** `profile: one(profileTable)` on User, where the key is on `profileTable`, needs Profile to declare `user: one(userTable)` - see [Pairing the inverse side](/references/base/models-reference#pairing-the-inverse-side).
- **Every relation is paired once, when the datasource builds its schema.** A relation that cannot pair fails there, naming the entity and the relation - not on the first query that includes it.
- **The thunk runs on first use, once.** That is what lets the two models live in two files without importing each other.

### The class form

A class-based model declares a static `relations` resolver instead, returning an array of `TRelationConfig`. `MetadataRegistry` resolves the array during schema discovery and passes it to `RelationsFactory.create`. `RelationsFactory.create` builds the actual Drizzle `relations()` definition - application code never calls it directly.

```typescript
// src/models/user.model.ts
import { model, RelationTypes } from '@venizia/ignis';
import { BaseEntity, TRelationConfig } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { Post } from './post.model';

@model()
export class User extends BaseEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
  });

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

| Field | Type | Meaning |
|---|---|---|
| `name` | `string` | Relation name used in `include` |
| `type` | `RelationTypes.ONE` \| `RelationTypes.MANY` | Which Drizzle relation helper to build |
| `schema` | `TTableSchemaWithId` | The related model's Drizzle table schema |
| `metadata` | inferred from Drizzle's `one()`/`many()` params | Optional for `ONE`: `{ fields?, references?, relationName? }`; `{ relationName? }` for `MANY` |

When `fields` and `references` are left out for `ONE`, they are read off the foreign key.

`metadata`'s shape comes straight from Drizzle's own `one()`/`many()` parameter types, not a hand-duplicated one.

### Relation types

| Type | Drizzle function | Description | Example |
|---|---|---|---|
| `RelationTypes.ONE` (`'one'`) | `one()` | One-to-one or many-to-one | Post has one Author, User has one Profile |
| `RelationTypes.MANY` (`'many'`) | `many()` | One-to-many | User has many Posts |

> [!NOTE]
> IGNIS uses Drizzle ORM's relation model, which has only `one` and `many`. A "belongsTo" relationship is `type: RelationTypes.ONE` - its `fields` (the local foreign key) and `references` (the remote primary key) are read off the table, or written in `metadata`.

### A model with both types

This mirrors `examples/vert`'s `SaleChannelProduct` junction model: one `ONE` relation per foreign key, plus a `MANY` relation elsewhere.

```typescript
@model()
export class Post extends BaseEntity<typeof Post.schema> {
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
> Each nested `include` adds SQL complexity. **Maximum 2 levels recommended.** For deeper relationships, run multiple queries instead - see [Performance Tips](#performance-tips).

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

For a model built with `defineEntity`, `TEntityObject<typeof User>` is the row plus every declared relation, each optional:

```typescript
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';

const user = await userRepository.findOne<TEntityObject<typeof User>>({
  filter: { where: { id: '123' }, include: [{ relation: 'posts' }] },
});

user?.posts?.[0].title; // string
```

For a class-based model, write the shape `include` produces as the type argument, so the result is fully typed instead of falling back to the base entity:

```typescript
type UserWithPosts = User & {
  posts: Post[];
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
type ProductWithChannels = Product & {
  saleChannelProducts: (SaleChannelProduct & {
    saleChannel: SaleChannel;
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

product?.saleChannelProducts[0].saleChannel.name; // Fully typed access
```

## Hidden properties in relations

`FilterBuilder.toInclude()` excludes hidden columns from every included relation at the SQL level, the same way the top-level query does. For each inclusion it resolves the related model's `properties.hidden` and default filter, and merges the default filter with your `scope` via `mergeFilter()`. It then drops hidden columns from the nested `columns` selection.

```typescript
// User model has properties: { hidden: ['password'] }
const post = await postRepository.findOne({
  filter: { include: [{ relation: 'author' }] },
});

// post.author will NOT include password - excluded at SQL level
```

See [Hidden Properties](./advanced#hidden-properties) for the top-level equivalent.

## Errors

| Error | Cause | Fix |
|---|---|---|
| `[FilterBuilder][toInclude] Relation NOT FOUND \| relation: 'x'` | `include` names a relation absent from the model's `relations` array | Check the model's `relations` definition and match the name exactly |
| `[FilterBuilder][toInclude] Invalid include format \| include: ...` | An `include` element has no `relation` string | Give every include element a `relation` field |
| `[<Repository>] Schema key mismatch \| Entity name 'X' not found in connector.query` | The model's name (`@model({ name })`, else the class name) doesn't match its schema registration key | See [Query Interface Validation](./advanced#query-interface-validation) |

## Performance tips

1. **Limit nesting depth** - max 2 levels recommended.
2. **Use `fields` in scope** - fetch only the columns you need.
3. **Use `limit` in scope** - don't fetch unbounded related data.
4. **Consider separate queries** - for complex data needs, several simple queries often outperform one deeply nested one.
5. **Use `shouldSkipDefaultFilter` sparingly** - only when you explicitly need filtered-out records.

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

- [Repositories overview](/references/base/repositories/) - CRUD basics, common tasks
- [Advanced Features](./advanced) - transactions, hidden properties, performance
- [Filter System](/references/base/filter-system/) - every `where` operator, ordering, pagination
- [Models - Full Reference](/references/base/models-reference) - `@model`, entity hierarchy, schema enrichers
- [Drizzle ORM Relations](https://orm.drizzle.team/docs/rqb#relations) - relation definition guide

**Files:**

- [`packages/filter/src/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/filter/src/common/types.ts) - `TFilter`, `TInclusion`
- [`packages/kernel/src/base/repositories/common/constants.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/repositories/common/constants.ts) - `RelationTypes`
- [`packages/connectors/src/relational/core/models/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/common/types.ts) - `TRelationConfig`
- [`packages/connectors/src/relational/core/query/filter.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/query/filter.ts) - `FilterBuilder` (`resolveRelations`, `toInclude`)
- [`packages/connectors/src/relational/core/models/relation-factory.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/models/relation-factory.ts) - `RelationsFactory.create` (config -> Drizzle `relations()`)
