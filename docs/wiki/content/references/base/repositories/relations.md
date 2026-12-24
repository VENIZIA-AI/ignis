---
title: Relations & Includes
description: Declaring model relations and eager-loading them with include
difficulty: intermediate
---

# Relations & Includes

Declare `one` and `many` relations on a model, then eager-load them with `include` on `find`, `findOne`, or `findById`. An `include` runs one SQL statement using nested JSON aggregation.

## `TInclusion` options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `relation` | `string` | required | Relation name declared on the model |
| `scope` | `TFilter` | none | Nested filter: `where`, `order`, `limit`, `offset`/`skip`, `fields`, `include` |
| `shouldSkipDefaultFilter` | `boolean` | `false` | Skips related model's default filter (never skips `settings.access` row scope) |

For `MANY` relations, omitted `scope.limit` defaults to the related model's `settings.query.limit.default ?? 10`. For `ONE` relations, a missing match returns `null`; an empty `MANY` returns `[]`.

> [!WARNING] Relation limit has no ceiling
> `scope.limit` is checked only as a non-negative integer, not against `settings.query.limit.max`. A request can pass any relation limit unless your route validates it.

## Declaring relations

Use `ModelFactory.defineEntity` with a thunk so models in separate files avoid circular imports:

```typescript
import { model } from '@venizia/ignis';
import { many, ModelFactory, one, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { type AnyPgColumn, pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  authorId: text('author_id')
    .notNull()
    .references((): AnyPgColumn => {
      return userTable.id;
    }),
  title: text('title').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({
  table: userTable,
  relations: () => {
    return { posts: many(postTable, { relationName: 'author' }) };
  },
}) {}

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => {
    return { author: one(userTable) };
  },
}) {}
```

- `one(userTable)` infers `fields` and `references` when one foreign key points to `userTable`.
- `many(postTable, { relationName: 'author' })` pairs with the `one` named `author` on `Post`.
- An inverse `one()` without a matching `one()` back throws at schema build; other unpaired relations warn at schema build and fail on first `include` query.

Class-based models declare `static override relations = (): TRelationConfig[] => { return [...]; }` using `RelationTypes.ONE` or `RelationTypes.MANY`:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | `string` | required | Relation name used in `include` |
| `type` | `RelationTypes.ONE` \| `RelationTypes.MANY` | required | Drizzle helper to build |
| `schema` | `TTableSchemaWithId` | required | Related table object |
| `metadata` | Drizzle `one()`/`many()` params | `ONE`: optional; `MANY`: required key (`undefined` allowed) | Relation options (`fields`, `references`, `relationName`) |

## Query recipes

```typescript
// Filter, order, limit, and nest (keep nesting at 2 levels or fewer)
const user = await userRepository.findOne({
  filter: {
    where: { id: '123' },
    include: [
      {
        relation: 'posts',
        scope: {
          where: { status: 'published' },
          order: ['createdAt DESC'],
          limit: 5,
          fields: ['id', 'title'],
          include: [{ relation: 'comments', scope: { limit: 10 } }],
        },
      },
    ],
  },
});

// Many-to-many: include the junction relation, then nest the target
const product = await productRepository.findOne({
  filter: {
    where: { id: 'prod1' },
    include: [
      {
        relation: 'saleChannelProducts',
        scope: { include: [{ relation: 'saleChannel' }], limit: 20 },
      },
    ],
  },
});
```

### Typing included results

For `ModelFactory.defineEntity` models, pass `TEntityObject<typeof User>` (relations are optional on the type; an empty `one` relation is `null` at runtime). For class-based models, compose `TTableObject<typeof X.schema>`:

```typescript
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';

const typedUser = await userRepository.findOne<TEntityObject<typeof User>>({
  filter: { where: { id: '123' }, include: [{ relation: 'posts', scope: { limit: 10 } }] },
});
```

Hidden columns (`settings.properties.hidden`) and default filters are applied at SQL level for every included relation.

## Constraints and refusals

Register all tables before the first read, using the exact table objects referenced by relations. Refusals run before any SQL:

| Case | Why |
|---|---|
| Empty or mismatched key lists | Relation cannot match parent and child |
| Key column from a different table object | Relation references a table it does not read |
| Unregistered table or duplicate table name | Relation cannot be identified |
| Table shared by multiple models | Hidden columns and row scope are ambiguous |
| More than `100` columns and relations on one nested level | Argument limit per function call (main table has no limit) |
| Name starting with `__ignis_` (case-insensitive) | Reserved prefix |
| Aliased table or circular include config | Invalid `from` clause or cycle |
| Zero selected fields on a level | At least one column, virtual column, or relation required |
| Non-virtual `extras` entry | Only marked virtual columns allowed |
| Unsupported column type (PostgreSQL) | Value cannot round-trip exactly |

### Ordering

Plain column `order` (ascending or descending) is guaranteed on main and nested levels. Ties without a tie-breaker column have unspecified order. Raw SQL, JSON paths, or app-built order nodes are not guaranteed on related levels.

### PostgreSQL and SQLite differences

- **PostgreSQL supported types:** integers, serial, boolean, text, varchar, char, uuid, inet, cidr, macaddr, macaddr8, bigint, numeric, date, time, timestamp (with/without tz), interval, real, double precision, json, jsonb, bytea, enums, point, line, binary vector, and 1D arrays of integer, smallint, boolean, text, varchar, or uuid. Other types throw: `Column '<table>.<column>' has a type that cannot be included exactly: <columnType> (<sqlType>)`.
- **SQLite:** no column type is refused. Requires SQLite `3.38.0+` (ordered aggregates probed for `3.44.0+`, falling back to window functions on `3.25.0+`). A UTF-16 SQLite database is refused.
- **Known driver differences vs plain read:** PGlite returns `bytea` as `Buffer` (not `Uint8Array`) and custom `int8` as text (not `bigint`); `postgres-js` returns null text-array elements as `null` (not `"NULL"`); SQLite normalizes `-0.0` to `0`.

## Errors

| Error | Cause | Fix |
|---|---|---|
| `[FilterBuilder][toInclude] Relation NOT FOUND \| relation: 'x'` | Relation missing from model definition | Match the exact relation name |
| `[FilterBuilder][toInclude] Invalid include format \| include: ...` | Include element missing `relation` string | Provide `{ relation: '...' }` |
| `[<Repository>] Schema key mismatch \| Entity name 'X' not found in connector.query` | Model name does not match schema key | See [Query interface validation](./advanced/return-types-and-debugging#query-interface-validation) |

## See also

- [Repositories](./)
- [Return types and debugging](./advanced/return-types-and-debugging)
- [Filter System](/references/base/filter-system/)
