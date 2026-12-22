# Data Modeling

IGNIS streamlines data modeling with Drizzle ORM by providing powerful helpers and "enrichers" that reduce boilerplate code for common schema patterns.

> [!NOTE] Scope: PostgreSQL connector
> This page covers Drizzle-backed models (`BaseRelationalEntity`; the legacy `BasePostgresEntity` and `BaseEntity` exports are compatibility aliases for the same class) and enrichers, which are specific to relational tables. Search documents (typesense connector) use `SearchCollectionFactory.define` instead - see [Search & Typesense](/guides/core-concepts/persistent/search-typesense). See [Connectors](/references/base/connectors) for how the engine-neutral `AbstractEntity` relates to each connector's concrete entity class.

## 1. Base Entity

All PostgreSQL entity models should extend `BaseRelationalEntity`. This provides integration with the framework's repository layer and automatic schema generation support.

The recommended pattern is to define the schema and relations as **static properties** on the class. This keeps the definition self-contained and enables powerful type inference.

**Example (`src/models/entities/user.model.ts`):**

```typescript
import { AuthModelColumn, BaseRelationalEntity, PostgresIdEnricher, model } from '@venizia/ignis';
import { pgTable } from 'drizzle-orm/pg-core';

@model()
export class User extends BaseRelationalEntity<typeof User.schema> {
  // 1. Define schema as a static property
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...AuthModelColumn.buildUser({ idType: 'string' }),
  });

  // 2. Define relations as a static method (return empty array if none)
  static override relations = () => [];
}
```

## 2. Schema Enrichers

Instead of manually defining common columns like primary keys, timestamps, or audit fields in every table, use IGNIS "enrichers".

**Available Enrichers:**

Each enricher is a class with a static `generateColumnDefs` and `enrich` (SQLite has the same under `Sqlite*` names). The old function names (`generateIdColumnDefs`, `enrichTz`, ...) are removed.

| Enricher | Description | Columns Added |
|----------|-------------|---------------|
| `PostgresIdEnricher.generateColumnDefs` | Adds a Primary Key | `id` (text, number, or big-number) |
| `PostgresPrincipalEnricher.generateColumnDefs` | Adds polymorphic relation fields | `{discriminator}Id`, `{discriminator}Type` |
| `PostgresTzEnricher.generateColumnDefs` | Adds timestamps | `createdAt`, `modifiedAt` (auto-updating); `deletedAt` via `{ deleted: { use: true, ... } }` |
| `PostgresUserAuditEnricher.generateColumnDefs` | Adds audit fields | `createdBy`, `modifiedBy` (supports `allowAnonymous` option) |
| `PostgresDataTypeEnricher.generateColumnDefs` | Adds generic value fields | `dataType`, `nValue` (number), `tValue` (text), `bValue` (bytea), `jValue` (jsonb), `boValue` (boolean) |
| `AuthModelColumn.buildUser` | Auth user fields | `realm`, `status`, `type`, `activatedAt`, `lastLoginAt`, `parentId` |

**Usage Example:**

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
    // 1. Auto-generate text Primary Key with UUID default
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),

    // 2. Auto-generate createdAt / modifiedAt
    ...PostgresTzEnricher.generateColumnDefs(),

    // 3. Auto-generate createdBy / modifiedBy
    ...PostgresUserAuditEnricher.generateColumnDefs({
      created: { dataType: 'string', columnName: 'created_by' },
      modified: { dataType: 'string', columnName: 'modified_by' },
    }),

    // 4. Your custom columns
    code: text('code').notNull(),
    description: text('description'),
    group: text('group').notNull(),
  },
  (table) => [
    // Define indexes/constraints here
    unique('UQ_code').on(table.code),
  ]
);
```

### ID Type Options

The `PostgresIdEnricher` enricher supports multiple ID strategies:

| Data Type | PostgreSQL Type | JavaScript Type | Use Case |
|-----------|-----------------|-----------------|----------|
| `string` | `TEXT` | `string` | UUIDs, custom IDs, distributed systems |
| `number` | `INTEGER GENERATED ALWAYS AS IDENTITY` | `number` | Auto-increment, simple sequences |
| `big-number` (`numberMode: 'number'`, default) | `BIGINT GENERATED ALWAYS AS IDENTITY` | `number` | Large sequences (up to 2^53) |
| `big-number` (`numberMode: 'bigint'`) | `BIGINT GENERATED ALWAYS AS IDENTITY` | `bigint` | Very large sequences (up to 2^64) |

**Examples:**

```typescript
// String ID with the default UUID v7 generator (time-ordered)
...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } })
// Result: id TEXT PRIMARY KEY, filled by UUIDHelper.getInstance().v7()

// String ID with custom generator (e.g., nanoid, ulid)
import { nanoid } from 'nanoid';
...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string', generator: () => nanoid() } })

// Auto-increment integer
...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'number' } })
// Result: id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY

// Big integer for large datasets (JavaScript number - up to 2^53)
...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'big-number', numberMode: 'number' } })

// Big integer with native BigInt (up to 2^64)
...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'big-number', numberMode: 'bigint' } })

// With sequence options
...PostgresIdEnricher.generateColumnDefs({
  id: {
    dataType: 'number',
    sequenceOptions: { startWith: 1000, increment: 1 },
  },
})
```

### Principal Enricher (Polymorphic Relations)

Use `PostgresPrincipalEnricher.generateColumnDefs` when a record can belong to different entity types (polymorphic relationship).

**Use Case:** A `Comment` can belong to either a `Post` or a `Product`.

```typescript
import { PostgresIdEnricher, PostgresPrincipalEnricher } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const commentTable = pgTable('Comment', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),

  // Polymorphic relation: commentable can be Post or Product
  ...PostgresPrincipalEnricher.generateColumnDefs({
    discriminator: 'commentable',      // Field prefix
    polymorphicIdType: 'string',       // ID type of related entities
    defaultPolymorphic: 'Post',        // Default type
  }),

  content: text('content').notNull(),
});

// Generated columns:
// - commentableId: TEXT NOT NULL
// - commentableType: TEXT DEFAULT 'Post'
```

**Querying polymorphic relations:**
```typescript
// Find all comments on a specific post
const comments = await commentRepository.find({
  filter: {
    where: {
      commentableType: 'Post',
      commentableId: postId,
    },
  },
});

// Find all comments on a product
const productComments = await commentRepository.find({
  filter: {
    where: {
      commentableType: 'Product',
      commentableId: productId,
    },
  },
});
```

## 3. Defining Relations

Relations are defined using the `TRelationConfig` structure within the static `relations` method of your model.

### Relation Types

| Type | Constant | Description | Example |
|------|----------|-------------|---------|
| One-to-One | `RelationTypes.ONE` | Single related record | User → Profile |
| One-to-Many | `RelationTypes.MANY` | Multiple related records | User → Posts |

### Basic Relations

**One-to-One (belongsTo):**
```typescript
import { BaseRelationalEntity, model, RelationTypes, TRelationConfig } from '@venizia/ignis';
import { User } from './user.model';

@model()
export class Configuration extends BaseRelationalEntity<typeof Configuration.schema> {
  static override schema = pgTable('Configuration', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    createdBy: text('created_by'),
    // ...
  });

  // Define relations
  static override relations = (): TRelationConfig[] => [
    {
      name: 'creator',               // Relation name used in include
      type: RelationTypes.ONE,       // One Configuration → One User
      schema: User.schema,           // Related entity's schema
      metadata: {
        fields: [Configuration.schema.createdBy],  // Foreign key
        references: [User.schema.id],              // Primary key
      },
    },
  ];
}
```

**One-to-Many (hasMany):**

The foreign key lives on the **`ONE` side only**. A `MANY` relation carries no `fields`/`references` - Drizzle's `many()` takes just `relationName`, pointing back at the `ONE` relation that owns the key.

```typescript
// Owning side: Post declares the FK
@model()
export class Post extends BaseRelationalEntity<typeof Post.schema> {
  static override schema = pgTable('Post', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    authorId: text('author_id').notNull(),
  });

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
  ];
}

// Inverse side: User just names the relation back
@model()
export class User extends BaseRelationalEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    name: text('name').notNull(),
  });

  static override relations = (): TRelationConfig[] => [
    {
      name: 'posts',                          // User.posts
      type: RelationTypes.MANY,               // One User -> Many Posts
      schema: Post.schema,
      metadata: { relationName: 'author' },   // The ONE relation on Post
    },
  ];
}
```

### Using Relations in Queries

```typescript
// Eager load single relation
const configs = await configurationRepository.find({
  filter: {
    include: [{ relation: 'creator' }],
  },
});
// Result: [{ id, code, ..., creator: { id, name, email } }]

// Eager load multiple relations
const users = await userRepository.find({
  filter: {
    include: [
      { relation: 'posts' },
      { relation: 'comments' },
    ],
  },
});

// Nested relations (up to 2 levels recommended)
const users = await userRepository.find({
  filter: {
    include: [{
      relation: 'posts',
      scope: {
        include: [{ relation: 'comments' }],
      },
    }],
  },
});
```

> [!TIP]
> Avoid deeply nested includes (more than 2 levels). Each level adds query complexity. For complex data fetching, consider separate queries.

## 4. Repositories and Auto-Discovery

IGNIS simplifies the connection between models, repositories, and datasources.

### DataSource Auto-Discovery

DataSources automatically discover their schema from the repositories that bind to them. You **do not** need to manually register schemas in the DataSource constructor.

```typescript
// src/datasources/postgres.datasource.ts
import { datasource, TValueOrPromise } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { Pool } from 'pg';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IDataSourceConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: { /* connection config */ },
      // NO schema property needed - auto-discovered!
    });
  }

  override configure(): TValueOrPromise<void> {
    // getSchema() automatically collects all schemas from bound repositories
    this.logger.debug('[configure] Auto-discovered schema | Keys: %o', Object.keys(this.getSchema()));

    // Keep the pool on this.client - naming NodePostgresDriver above is what wires the driver
    // and Drizzle connector; beginTransaction() resolves its driver from this.client lazily.
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

### Repository Binding

Repositories use the `@repository` decorator to bind a **Model** to a **DataSource**. This binding is what powers the auto-discovery mechanism.

**Pattern 1: Zero Boilerplate (Recommended)**

For most repositories, you don't need a constructor. The DataSource is automatically injected.

```typescript
@repository({ model: Configuration, dataSource: PostgresDataSource })
export class ConfigurationRepository extends DefaultRelationalRepository<typeof Configuration.schema> {
  // No constructor needed!
}
```

**Pattern 2: Explicit Injection (Advanced)**

If you need to perform custom initialization or inject additional dependencies, you can define a constructor. **Important:** The first parameter must be the DataSource.

```typescript
@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends ReadableRepository<typeof User.schema> {
  constructor(
    @inject({ key: BindingKey.build<PostgresDataSource>({ key: 'datasources.PostgresDataSource' }) })
    dataSource: PostgresDataSource,
  ) {
    super(dataSource);
  }

  // Custom methods
  async findByRealm(realm: string) {
    return this.findOne({ filter: { where: { realm } } });
  }
}
```

## 5. Hidden Properties

Protect sensitive data by configuring properties that are excluded at the SQL level. Hidden properties are **never returned** through repository queries.

```typescript
@model({
  settings: {
    properties: { hidden: ['password', 'secret'] },
  },
})
export class User extends BaseRelationalEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    email: text('email').notNull(),
    password: text('password'),  // Never returned via repository
    secret: text('secret'),      // Never returned via repository
  });
}
```

**Key points:**

- Hidden properties are excluded from SELECT, INSERT RETURNING, UPDATE RETURNING, DELETE RETURNING
- **Server code** can still filter and sort by hidden properties. A filter that comes from a client request cannot: a generated controller answers `400`, the error of a column that does not exist, when the request's `where`, `order` or an include scope names one
- Hidden properties are **recursively excluded** from included relations
- Use the connector directly when you need to access hidden data (e.g., password verification)

> **Reference:** See [Hidden Properties](../references/base/models-reference.md#hidden-properties) for complete documentation.

## 6. Authorization Settings

Declare your model's authorization principal in `@model` settings to make the model the single source of truth for permission subjects:

```typescript
@model({
  settings: {
    authorize: { principal: 'user' },
    properties: { hidden: ['password'] },
  },
})
export class User extends BaseRelationalEntity<typeof User.schema> {
  static override schema = pgTable('User', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    email: text('email').notNull(),
    password: text('password'),
  });
}

// User.AUTHORIZATION_SUBJECT === 'user' (a string, set by @model)
```

**Key points:**

- `AUTHORIZATION_SUBJECT` is a `string`: the `@model` decorator sets it from `authorize.principal`, and a model without one answers its class name (give the principal to any model a rule names: a minified build renames classes)
- Use `Model.AUTHORIZATION_SUBJECT` in route configs instead of hardcoded strings; it needs no `!`
- Explicit `static AUTHORIZATION_SUBJECT = '...'` on the class takes precedence
- The `authorize` settings are extensible via index signature for custom metadata

> **Reference:** See [Model-Based Resource References](../extensions/components/authorization/usage#model-based-resource-references) for full authorization integration.

## 7. Database Migrations

Drizzle Kit handles schema migrations. Follow these best practices for safe migrations.

### Generate Migrations

Wire these as scripts in your app's `package.json`, pointing at your Drizzle config:

```json
{
  "scripts": {
    "migrate:generate": "drizzle-kit generate --config=src/migration.ts",
    "migrate:dev": "drizzle-kit migrate --config=src/migration.ts",
    "migrate:push": "drizzle-kit push --config=src/migration.ts"
  }
}
```

```bash
bun run migrate:generate   # Generate migration from schema changes
bun run migrate:dev        # Apply pending migrations
bun run migrate:push       # Push schema directly (development only)
```

> [!NOTE]
> Boot does nothing to your schema. Migrations are an explicit step you run - never a side effect of starting the application.

### Migration Best Practices

| Practice | Description |
|----------|-------------|
| **One change per migration** | Keep migrations focused and reversible |
| **Never edit a generated file** | Change the model and generate the next migration |
| **Test on staging first** | Always test migrations before production |
| **Backup before migrate** | `pg_dump` before running in production |
| **Use transactions** | Drizzle wraps migrations in transactions by default |

### Safe Schema Changes

During a deploy the old and the new version of the app run side by side, so a migration must work for both. Each number below is one release. Ship the next one only when every running app is on the current one.

**Adding a required column:**
```typescript
// With a default: existing rows, and inserts of the old version, get it
newField: text('new_field').default('').notNull(),

// Without a default:
// 1. Add it as nullable, and write it in the app
newField: text('new_field'),
// 2. Fill the rows that are still null, then set notNull. In release 1 the old version still inserts nulls
```

**Renaming a column:** never `RENAME COLUMN` in one step, because the running version still uses the old name.
```typescript
// 1. Add the new column. The app writes both and reads the old one
oldName: text('old_name'),
newName: text('new_name'),
// 2. Copy the old data. The app reads the new one and still writes both
// 3. Drop the old column, as below
```

**Dropping a column:**
```typescript
// 1. Stop reading and writing it in the app. If it is required, make it nullable in this release
// 2. Drop it
```

### Indexes and Checks

Declare an index, also a partial one, and a check in the model file. Then generate the migration. Never edit a generated file: `drizzle-kit` keeps its own record of the schema, and a change it does not know about is repeated or undone by a later migration.

```typescript
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';
import { eq, inArray } from 'drizzle-orm';
import { check, index, pgTable, text } from 'drizzle-orm/pg-core';

export class UserStatuses extends ConstClass {
  static readonly ACTIVE = 'ACTIVE';
  static readonly BLOCKED = 'BLOCKED';
}

export type TUserStatus = TConstValue<typeof UserStatuses>;

export const userTable = pgTable(
  'User',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    status: text('status').$type<TUserStatus>().notNull(),
  },
  (table) => {
    return [
      // A partial index: only the active rows
      index('IDX_User_email_active')
        .on(table.email)
        .where(eq(table.status, UserStatuses.ACTIVE).inlineParams()),

      check('CHK_User_status', inArray(table.status, UserStatuses.values()).inlineParams()),
    ];
  },
);
```

```bash
bun run migrate:generate
```

The generated file holds the check inside `CREATE TABLE`, and the index after it:

```sql
CONSTRAINT "CHK_User_status" CHECK ("User"."status" in ('ACTIVE', 'BLOCKED'))
```

```sql
CREATE INDEX "IDX_User_email_active" ON "User" USING btree ("email") WHERE "User"."status" = 'ACTIVE';
```

> [!WARNING]
> Keep `.inlineParams()` on a condition that holds a value. Without it `drizzle-kit` writes `$1` into the migration, and the database rejects it.

### Custom Migration SQL

Some things Drizzle cannot declare, for example a trigger, a function, or an index with `INCLUDE`. Each one gets a migration file of its own. Let `drizzle-kit` create the empty file, so its record of the migrations stays complete. Write the SQL in it, with a comment on top that names what Drizzle cannot declare:

```bash
bun run migrate:generate --custom --name=configuration-modified-at-trigger
```

```sql
-- Drizzle cannot declare a function or a trigger
CREATE FUNCTION set_modified_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.modified_at = now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "TRG_Configuration_modified_at" BEFORE UPDATE ON "Configuration"
FOR EACH ROW EXECUTE FUNCTION set_modified_at();
```

### Building an Index Without Blocking Writes

A plain `CREATE INDEX` blocks writes to the table while it builds. That is fine for most tables. Use `CONCURRENTLY` only when you measured a build that blocks writes for too long, and the owner of the database agrees.

`drizzle-kit migrate` runs all pending migrations in one transaction, and PostgreSQL rejects `CONCURRENTLY` inside one, also from a file of its own. So this index is built outside the migrator:

- Keep the statement in a `.sql` file of its own, outside the migrations folder. A person runs it with a client that does not open a transaction, such as `psql`.
- Do not declare this index in the model. The next generated migration would create it a second time and fail.
- Keep a one-line comment in the model that names the index and its file, or a reader of the model does not know the index exists: `// IDX_User_email is built outside the migrator: sql/idx-user-email.sql`
- Never add `IF NOT EXISTS`. A failed build leaves an `INVALID` index behind, and `IF NOT EXISTS` would accept it as done.

```sql
CREATE INDEX CONCURRENTLY "IDX_User_email" ON "User" (email);
```

Before a retry, find the `INVALID` index and drop it:

```sql
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;
DROP INDEX CONCURRENTLY "IDX_User_email";
```

### Backfills

A backfill changes rows, never the structure. It is a file of its own, not part of a migration, and it runs in the release after the one that added the column (see [Safe Schema Changes](#safe-schema-changes)). Update in batches, and repeat until no row changes:

```sql
UPDATE "User"
SET normalized_email = lower(email)
WHERE id IN (
  SELECT id FROM "User" WHERE normalized_email IS NULL LIMIT 1000
);
```

Run it with a client that commits each statement. `drizzle-kit migrate` runs all pending migrations in one transaction, so batches inside a migration would all commit, and keep their row locks, at the end.

### Migration Checklist

| Step | Action |
|------|--------|
| 1 | Review generated SQL before applying |
| 2 | Test migration on staging database |
| 3 | Backup production database |
| 4 | Run during low-traffic period |
| 5 | Monitor for errors after migration |
| 6 | Have rollback plan ready |

> [!WARNING]
> Never run migrations directly on production without testing. Use staging environments that mirror production data structure.

## See Also

- [API Usage Examples](./api-usage-examples) - Query patterns
- [Performance Optimization](./performance-optimization) - Index design
- [Common Pitfalls](./common-pitfalls) - Migration mistakes to avoid