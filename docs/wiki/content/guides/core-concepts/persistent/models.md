---
title: Models
description: Declare Drizzle table schemas, entity relations, enrichers, unique keys, authorization subjects, and migration markers in IGNIS.
difficulty: beginner
---

# Models

**What connects a Drizzle database table to repositories, OpenAPI validation, and access rules?** A model class built with `ModelFactory.defineEntity` and decorated with `@model()`.

Think of a model as the spec sheet clipped to a database table: Drizzle and `drizzle-kit` read the plain table for SQL and migrations, while IGNIS reads the model class for relations, Zod schemas, hidden columns, and access rules. Without models, every repository and route would repeat column lists, relation joins, and validation schemas.

For `@model({ settings })` rules such as hidden columns, default filters, row access scopes, and page limits, see [Model Settings](./model-settings).

## Your first model

Export a plain Drizzle table first, then wrap it in a model class and derive the row type with `TEntityObject`:

```ts
// src/models/entities/user.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  name: text('name').notNull(),
  email: text('email').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
```

- `userTable` is an ordinary exported Drizzle table, so `drizzle-kit` reads it directly.
- The SQL table name and schema come from the Drizzle table. `@model({ name })` changes the IGNIS model name (default: the class name), not the SQL table name.
- `TEntityObject<typeof User>` infers the row type plus any declared relations.

## Relations

Pass a `relations` thunk to `ModelFactory.defineEntity` using `one` and `many`. Each relation points at a **table**, never at another model class, so mutually related models avoid circular imports:

```ts
// src/models/entities/configuration.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  one,
  PostgresIdEnricher,
  PostgresUserAuditEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { userTable } from './user.model';

export const configurationTable = pgTable('Configuration', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresUserAuditEnricher.generateColumnDefs({
    created: { dataType: 'string', columnName: 'created_by' },
    modified: { dataType: 'string', columnName: 'modified_by' },
  }),
  code: text('code').notNull(),
  group: text('group').notNull(),
  description: text('description'),
});

@model()
export class Configuration extends ModelFactory.defineEntity({
  table: configurationTable,
  relations: () => {
    return {
      creator: one(userTable, {
        fields: [configurationTable.createdBy],
        references: [userTable.id],
      }),
      modifier: one(userTable, {
        fields: [configurationTable.modifiedBy],
        references: [userTable.id],
      }),
    };
  },
}) {}
```

The keys (`creator`, `modifier`) are the names passed to `include` in repository queries. When a table has only one foreign key to a target table, `one(targetTable)` reads `fields` and `references` from that foreign key automatically; specify both when two columns point to the same table. See [Model Factory Reference](/references/base/models-reference/model-factory) for `many`, inverse one-to-one pairing, and `one` column resolution.

## Enrichers

Enrichers generate standard Drizzle column definitions (`PostgresIdEnricher`, `PostgresTzEnricher`, `PostgresUserAuditEnricher`, `PostgresPrincipalEnricher`, `PostgresDataTypeEnricher`, plus `Sqlite*` twins) to spread into a table.

Watch two surprising defaults:

- **`PostgresIdEnricher`** defaults to an integer identity column (`dataType: 'number'`). Pass `{ id: { dataType: 'string' } }` for a text primary key with a time-ordered UUID v7 default.
- **`PostgresUserAuditEnricher`** defaults `createdBy` and `modifiedBy` to `dataType: 'number'` and `allowAnonymous: true` (stores `null` when no user context exists). Pass `dataType: 'string'` for text user ids, and `allowAnonymous: false` when writes without an authenticated user or frame user must throw.

See [Enrichers Reference](/references/base/models-reference/enrichers) for all five enrichers, options, and SQLite differences.

## Unique Keys

`repository.upsert({ on })` identifies an existing row by a unique key. Declare each key once with `UniqueKey.of` and keep it on the model class as `static readonly keys`:

```ts
// src/models/entities/self-order-cache.model.ts
import { model, ScopeWriteGuards } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { UniqueKey } from '@venizia/ignis-connectors/relational';
import { sql } from 'drizzle-orm';
import { jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { currentMerchantId } from '#src/utilities/merchant';

export const selfOrderCacheTable = pgTable(
  'SelfOrderCache',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    merchantId: text('merchant_id').notNull(),
    cacheKey: text('cache_key').notNull(),
    value: jsonb('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => {
    return [
      uniqueIndex('self_order_cache_merchant_key')
        .on(table.merchantId, table.cacheKey)
        .where(sql`${table.deletedAt} is null`),
    ];
  },
);

@model({
  settings: {
    access: {
      resolve: () => {
        const merchantId = currentMerchantId();
        return merchantId ? { merchantId } : null;
      },
      write: { mode: ScopeWriteGuards.ASSIGN },
    },
  },
})
export class SelfOrderCache extends ModelFactory.defineEntity({ table: selfOrderCacheTable }) {
  static readonly keys = {
    merchantCacheKey: UniqueKey.of({
      table: selfOrderCacheTable,
      index: 'self_order_cache_merchant_key',
    }),
  };
}
```

`UniqueKey.of` reads the Drizzle declaration at module load and throws at boot if:

- no named index, unique constraint, or named `.unique()` column matches `index`;
- the index is not unique;
- any entry is an expression (such as `lower(email)`) instead of a column;
- the table is neither a PostgreSQL nor a SQLite table.

A handle from another table fails to compile where this table's key is expected. Write partial-index predicates with SQL literals (for example ``sql`${table.deletedAt} is null` ``), not bound parameters: SQLite cannot match a partial index from a bound parameter and refuses the upsert. Omit `on` in `upsert` to conflict on the primary key. `static readonly keys` is a convention, not read by IGNIS; see [Upsert](./repositories#upsert).

## Authorization settings

Set `settings.authorize.principal` to name the model as an authorization resource, then pass `Article.AUTHORIZATION_SUBJECT` in route configs instead of repeating strings:

```ts
// src/models/entities/article.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const articleTable = pgTable('Article', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: text('title').notNull(),
});

@model({
  settings: {
    authorize: { principal: 'article' },
  },
})
export class Article extends ModelFactory.defineEntity({ table: articleTable }) {}
```

Without `authorize.principal`, `AUTHORIZATION_SUBJECT` falls back to the parent class's value or the class name. Always declare a principal on any model named in authorization rules, because minified builds rename classes. See [Authorization Usage](/extensions/components/authorization/usage#model-based-resource-references).

## Migrations

IGNIS does not generate SQL migrations. `drizzle-kit` generates SQL from your schema file, and IGNIS only applies migration files at startup.

Setting `@model({ migration: { use: false } })` stores a marker in `MetadataRegistry` for your own migration scripts; IGNIS ignores it at runtime. Omitting `migration` leaves `entry.metadata.migration` `undefined`, passing `migration: {}` fills `use: true`, and a non-object `migration` (such as `false` or `null`) or non-boolean `use` throws at decoration time:

```ts
// scripts/migrated-tables.ts
import { MetadataRegistry } from '@venizia/ignis';
import '#src/models/entities';

const migrated = [...MetadataRegistry.getInstance().models.list()]
  .filter(([, entry]) => {
    return entry.metadata?.migration?.use !== false;
  })
  .map(([modelName]) => {
    return modelName;
  });

console.log(migrated.join('\n'));
```

For all `@model` options, virtual columns, stamped fields, and the hand-written `BaseEntity` compatibility form, see [Decorators and Entities](/references/base/models-reference/decorators-and-entities).

## See also

- [Model Settings](./model-settings)
- [Repositories](./repositories)
- [Models Reference](/references/base/models-reference)
