# Data Modeling

Define each PostgreSQL table once as a plain Drizzle `pgTable` constant, then build its IGNIS entity class with `ModelFactory.defineEntity`. This keeps row types, relations, enrichers, and migrations aligned without duplicating column definitions.

> [!NOTE] Scope of this guide
> This page covers relational Drizzle models (`ModelFactory.defineEntity` / `BaseRelationalEntity`) and PostgreSQL enrichers. Search documents use `SearchCollectionFactory.define` - see [Search and Typesense](/guides/core-concepts/persistent/search-typesense).

## 1. Tables and Entities

Declare the table as a `const`, spread any IGNIS enrichers you need, and wrap it in a `@model()` class via `ModelFactory.defineEntity`:

```typescript
import {
  AuthModelColumn,
  model,
  ModelFactory,
  PostgresIdEnricher,
  type TEntityObject,
} from '@venizia/ignis';
import { pgTable } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...AuthModelColumn.buildUser({ idType: 'string' }),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
```

Derive row types from `TEntityObject<typeof User>` rather than raw `$inferSelect`.

## 2. Schema Enrichers

Each PostgreSQL enricher is a class with static `generateColumnDefs` and `enrich` methods (SQLite provides matching `Sqlite*` enrichers):

| Enricher | Columns added | Default |
|----------|---------------|---------|
| `PostgresIdEnricher.generateColumnDefs` | `id` primary key | `{ id: { dataType: 'number' } }` |
| `PostgresTzEnricher.generateColumnDefs` | `createdAt`, `modifiedAt`, optional `deletedAt` | `createdAt` + `modifiedAt` (`withTimezone: true`); `deleted: { use: false }` |
| `PostgresUserAuditEnricher.generateColumnDefs` | `createdBy`, `modifiedBy` | `{ dataType: 'number', allowAnonymous: true }` for both |
| `PostgresPrincipalEnricher.generateColumnDefs` | `{discriminator}Type`, `{discriminator}Id` | `discriminator: 'principal'`, `isNullableId: false`, `isNullableDiscriminator: true`, `polymorphicIdType`: required |
| `PostgresDataTypeEnricher.generateColumnDefs` | `dataType`, `nValue`, `tValue`, `bValue`, `jValue`, `boValue` | No column defaults unless passed in `defaultValue` |
| `AuthModelColumn.buildUser` | `realm`, `status`, `type`, `activatedAt`, `lastLoginAt`, `parentId` | `idType`: required |

```typescript
import {
  PostgresIdEnricher,
  PostgresTzEnricher,
  PostgresUserAuditEnricher,
} from '@venizia/ignis';
import { pgTable, text, unique } from 'drizzle-orm/pg-core';

export const configurationTable = pgTable(
  'Configuration',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    ...PostgresUserAuditEnricher.generateColumnDefs({
      created: { dataType: 'string', columnName: 'created_by' },
      modified: { dataType: 'string', columnName: 'modified_by' },
    }),
    code: text('code').notNull(),
    description: text('description'),
    group: text('group').notNull(),
  },
  (table) => {
    return [unique('UQ_code').on(table.code)];
  },
);
```

### Primary Key Options (`PostgresIdEnricher`)

| `dataType` | PostgreSQL column | JS type | Default / requirement |
|------------|-------------------|---------|-----------------------|
| `'string'` | `TEXT PRIMARY KEY` | `string` | Default generator is time-ordered UUID v7 (`UUIDHelper.getInstance().v7()`); override with `generator: () => { return ...; }` |
| `'number'` | `INTEGER GENERATED ALWAYS AS IDENTITY` | `number` | Default when `opts` is omitted; supports `sequenceOptions` |
| `'big-number'` | `BIGINT GENERATED ALWAYS AS IDENTITY` | `number` or `bigint` | `numberMode` (`'number'` or `'bigint'`) is required in TypeScript; supports `sequenceOptions` |

### Polymorphic Columns (`PostgresPrincipalEnricher`)

Use `PostgresPrincipalEnricher.generateColumnDefs` when a record can reference different entity types (for example a `Comment` belonging to a `Post` or `Product`):

```typescript
import { Post, Product } from '#src/models';
import { PostgresIdEnricher, PostgresPrincipalEnricher } from '@venizia/ignis';
import { inArray } from 'drizzle-orm';
import { check, index, pgTable, type PgTableExtraConfigValue, text } from 'drizzle-orm/pg-core';

export const commentTable = pgTable(
  'Comment',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresPrincipalEnricher.generateColumnDefs({
      polymorphicIdType: 'string',
      isNullableDiscriminator: false,
    }),
    content: text('content').notNull(),
  },
  (table): PgTableExtraConfigValue[] => {
    return [
      check(
        'CHK_Comment_principalType',
        inArray(table.principalType, [
          Post.AUTHORIZATION_SUBJECT,
          Product.AUTHORIZATION_SUBJECT,
        ]).inlineParams(),
      ),
      index('IDX_Comment_principal').on(table.principalType, table.principalId),
    ];
  },
);
```

By default, `isNullableDiscriminator` is `true` (leaving `{discriminator}Type` nullable with default `''`). Set `isNullableDiscriminator: false` to enforce `NOT NULL`. Store each target model's `AUTHORIZATION_SUBJECT` (declared via `settings.authorize.principal`, never a hand-typed string), and annotate the table callback with `PgTableExtraConfigValue[]` so mutual model imports compile. Query polymorphic rows with an explicit `limit`:

```typescript
const comments = await commentRepository.find({
  filter: {
    where: { principalType: Post.AUTHORIZATION_SUBJECT, principalId: postId },
    limit: 50,
  },
});
```

## 3. Relations

Declare relations inside `ModelFactory.defineEntity({ table, relations })` using `one()` and `many()` pointing at Drizzle tables. Because relations reference table constants inside a thunk, reciprocal models avoid circular class initialization errors.

The foreign key lives on the `one()` side only. The inverse `many()` side carries only `{ relationName }`:

```typescript
import { many, model, ModelFactory, one, PostgresIdEnricher } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const authorTable = pgTable('Author', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  authorId: text('author_id').notNull(),
  title: text('title').notNull(),
});

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => {
    return {
      author: one(authorTable, {
        fields: [postTable.authorId],
        references: [authorTable.id],
      }),
    };
  },
}) {}

@model()
export class Author extends ModelFactory.defineEntity({
  table: authorTable,
  relations: () => {
    return {
      posts: many(postTable, { relationName: 'author' }),
    };
  },
}) {}
```

Eager-load relations with `include` and keep nesting to at most 2 levels (and always pass `limit`):

```typescript
const authors = await authorRepository.find({
  filter: {
    limit: 25,
    include: [
      {
        relation: 'posts',
        scope: { limit: 10 },
      },
    ],
  },
});
```

## 4. DataSources and Constructor-Free Repositories

DataSources discover their Drizzle schema automatically from every `@repository` bound to them. Always load database credentials through `AppEnvs.getRequired('APP_ENV_...')` and URL-encode `user` and `password` inside `getConnectionString()`:

```typescript
import { BasePostgresDataSource, datasource } from '@venizia/ignis';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser, type TValueOrPromise } from '@venizia/ignis-helpers';
import { Pool } from 'pg';

interface IPostgresConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IPostgresConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.getRequired('APP_ENV_POSTGRES_HOST'),
        port: AppEnvs.getRequired('APP_ENV_POSTGRES_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
        }),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
        password: AppEnvs.getRequired('APP_ENV_POSTGRES_PASSWORD'),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    this.logger
      .for(this.configure.name)
      .debug('Auto-discovered schema | keys: %o', Object.keys(this.getSchema()));

    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;

    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
  }
}
```

Bind a model and datasource with `@repository({ model, dataSource })`. Repositories need no constructor - the container injects the datasource automatically:

```typescript
import {
  DefaultCRUDRepository,
  ReadableRepository,
  repository,
  UserStatuses,
} from '@venizia/ignis';
import { PostgresDataSource } from '#src/datasources';
import { Configuration, configurationTable, User, userTable } from '#src/models';

@repository({ model: Configuration, dataSource: PostgresDataSource })
export class ConfigurationRepository extends DefaultCRUDRepository<typeof configurationTable> {}

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends ReadableRepository<typeof userTable> {
  async findActiveByRealm(opts: { realm: string; limit?: number }) {
    const { realm, limit = 50 } = opts;

    return this.find({
      filter: { where: { realm, status: UserStatuses.ACTIVATED }, limit },
    });
  }
}
```

## 5. Hidden Properties and Authorization Settings

Use `@model({ settings })` to hide sensitive columns at the SQL level and declare the model's authorization subject in one place:

```typescript
import { model, ModelFactory, PostgresIdEnricher } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const accountTable = pgTable('Account', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
  password: text('password'),
  secret: text('secret'),
});

@model({
  settings: {
    authorize: { principal: 'account' },
    properties: { hidden: ['password', 'secret'] },
  },
})
export class Account extends ModelFactory.defineEntity({ table: accountTable }) {}
```

- **Hidden properties (`properties.hidden`):** Excluded from `SELECT`, `INSERT RETURNING`, `UPDATE RETURNING`, `DELETE RETURNING`, and recursively from included relations. Server code can still filter or sort by them, while client request filters targeting a hidden column receive HTTP `400` (identical to a nonexistent column). Read hidden values for credential verification through the connector directly inside the owning repository.
- **Authorization subject (`authorize.principal`):** Sets `Account.AUTHORIZATION_SUBJECT` (falling back to the class name when omitted - always declare `principal` explicitly so minification cannot change it). An explicit `static AUTHORIZATION_SUBJECT` on the class takes precedence.

## 6. Safe Drizzle Migrations

Application boot never modifies your database schema. Generate and apply migrations explicitly through `drizzle-kit`. Keep `bun --bun`: without it, drizzle-kit fails with `ReferenceError: Bun is not defined` while loading a model that imports `@venizia/ignis`.

```json
{
  "scripts": {
    "migrate:generate": "bun --bun drizzle-kit generate --config=src/migration.ts",
    "migrate:dev": "bun --bun drizzle-kit migrate --config=src/migration.ts",
    "migrate:push": "bun --bun drizzle-kit push --config=src/migration.ts"
  }
}
```

Never edit a generated migration file: `drizzle-kit` tracks its own schema snapshot, so manual edits drift and get reverted or duplicated later.

### Zero-Downtime Expand-and-Contract Changes

During rolling deploys, old and new versions run concurrently. Split breaking changes across separate releases:

1. **Add a required column:** Either give it a `.default(...)` so old inserts succeed, or add it nullable in release 1, backfill in batches, and add `.notNull()` in release 2.
2. **Rename a column:** Never `RENAME COLUMN` in one release. Release 1 adds the new column and dual-writes; release 2 backfills and switches reads; release 3 stops writing the old column and drops it.
3. **Drop a column:** Release 1 stops reading and writing it (and drops `NOT NULL` if present); release 2 drops the column.

### Partial Indexes and `CHECK` Constraints

Declare partial indexes and checks in the table callback with `.inlineParams()` so `drizzle-kit` emits literal SQL instead of `$1` placeholders:

```typescript
import { Statuses } from '@venizia/ignis';
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';
import { eq, inArray } from 'drizzle-orm';
import { check, index, pgTable, text } from 'drizzle-orm/pg-core';

export class MemberStatuses extends ConstClass {
  static readonly ACTIVATED = Statuses.ACTIVATED;
  static readonly BLOCKED = Statuses.BLOCKED;
}

export type TMemberStatus = TConstValue<typeof MemberStatuses>;

export const memberTable = pgTable(
  'Member',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    status: text('status').$type<TMemberStatus>().notNull(),
  },
  (table) => {
    return [
      index('IDX_Member_email_active')
        .on(table.email)
        .where(eq(table.status, MemberStatuses.ACTIVATED).inlineParams()),
      check('CHK_Member_status', inArray(table.status, MemberStatuses.values()).inlineParams()),
    ];
  },
);
```

> [!WARNING] Always call inlineParams in index and check expressions
> Without `.inlineParams()`, `drizzle-kit` writes `$1` into the generated DDL and PostgreSQL rejects the migration.

### Custom SQL, Concurrent Indexes, and Backfills

- **Custom SQL (triggers, functions, `INCLUDE` indexes):** Generate a tracked empty file with `bun run migrate:generate --custom --name=<slug>`, add a top comment explaining what Drizzle cannot declare, and separate statements with `--> statement-breakpoint`.
- **`CREATE INDEX CONCURRENTLY`:** `drizzle-kit migrate` runs pending migrations inside a single transaction, and PostgreSQL rejects `CONCURRENTLY` inside a transaction. Keep concurrent index statements in a separate `.sql` file outside the migrations folder, run them with `psql` outside a transaction, do not declare that index in the table definition (add a comment noting the SQL file instead), and never use `IF NOT EXISTS` (it hides an `INVALID` index from an interrupted build - inspect `pg_index WHERE NOT indisvalid` and `DROP INDEX CONCURRENTLY` before retrying).
- **Backfills:** Keep row backfills outside migrations and run them in small batches (`LIMIT 1000`) with autocommit so locks are released after each batch instead of held for an entire migration transaction.

> [!WARNING] Test migrations on staging first
> Always inspect generated SQL, back up production (`pg_dump`), and verify migrations on a staging database before applying them to production.

## See Also

- [API Usage Examples](./api-usage-examples) - Repository CRUD and transaction usage
- [Models Reference](/references/base/models-reference) - Full `@model` settings and hidden properties reference
- [Common Pitfalls](./common-pitfalls) - Schema key mismatch, relations, and partial updates
