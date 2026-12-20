---
title: Enrichers
description: Add id, timestamp, user audit, principal and data-type columns to a Drizzle table, with the PostgreSQL and SQLite differences
difficulty: intermediate
---

# Enrichers

An enricher is a class whose static methods return ready-made Drizzle column definitions. You spread the result into a table definition to add standard columns such as an id, timestamps or the user who wrote a row. Each dialect has the same five classes, prefixed `Postgres` or `Sqlite`. For an introduction, see the [Models overview](/references/base/models).

| Enricher class | Adds |
|---|---|
| `PostgresIdEnricher` | A primary key `id`: string, integer or big integer |
| `PostgresTzEnricher` | `createdAt`, `modifiedAt` and an optional `deletedAt` |
| `PostgresUserAuditEnricher` | `createdBy` and `modifiedBy`, filled from the current user |
| `PostgresPrincipalEnricher` | Polymorphic `{discriminator}Id` and `{discriminator}Type` columns |
| `PostgresDataTypeEnricher` | Typed value columns: `dataType`, `nValue`, `tValue`, `bValue`, `jValue`, `boValue` |

## In one example

```typescript
// src/models/my-table.ts
import {
  PostgresIdEnricher,
  PostgresTzEnricher,
  PostgresUserAuditEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const myTable = pgTable('MyTable', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...PostgresUserAuditEnricher.generateColumnDefs({
    created: { dataType: 'string', columnName: 'created_by' },
    modified: { dataType: 'string', columnName: 'modified_by' },
  }),
  name: text('name').notNull(),
});
```

Every class has two static methods:

- **`generateColumnDefs`.** Returns the column definitions to spread into a table.
- **`enrich`.** A wrapper that takes `{ baseColumns, opts }` for the id enricher and `{ baseSchema, opts }` for the others. It returns the base definitions merged with the generated ones.

```typescript
// src/models/enriched-table.ts
import { PostgresTzEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const noteTable = pgTable(
  'Note',
  PostgresTzEnricher.enrich({
    baseSchema: { title: text('title').notNull() },
  }),
);
```

## `PostgresIdEnricher`

Adds a primary key `id` column with full type inference. Without options it is an integer identity column.

```typescript
// Declaration.
PostgresIdEnricher.generateColumnDefs<Opts extends TIdEnricherOptions | undefined>(
  opts?: Opts,
): TIdColumnDef<Opts>;

PostgresIdEnricher.enrich(opts: {
  baseColumns: TColumnDefinitions;
  opts?: TIdEnricherOptions;
}): TColumnDefinitions;
```

`TIdEnricherOptions` is `{ id?: ... }`, where `id` is one of three shapes:

```typescript
// Declaration.
type TIdEnricherOptions = {
  id?: { columnName?: never } & (
    | { dataType: 'string'; generator?: () => string }
    | { dataType: 'number'; sequenceOptions?: PgSequenceOptions }
    | {
        dataType: 'big-number';
        numberMode: 'number' | 'bigint';
        sequenceOptions?: PgSequenceOptions;
      }
  );
};
```

| Data type | Column | Constraints |
|---|---|---|
| `'string'` | `text` | Primary key, default from `generator` |
| `'number'` (default) | `integer` | Primary key, `GENERATED ALWAYS AS IDENTITY` |
| `'big-number'` | `bigint` | Primary key, `GENERATED ALWAYS AS IDENTITY` |

- **The column is always named `id`.** `columnName` is a type error. A value of a wider type can still carry the key, and it changes nothing.
- **`'string'` ids default to a UUID v7.** The default generator is `UUIDHelper.getInstance().v7()`, a time-ordered UUID. Pass `generator` for another scheme such as nanoid or cuid.
- **`'big-number'` needs `numberMode` in the type.** `'number'` is safe up to 2^53-1. `'bigint'` returns a JavaScript `bigint`. At runtime a missing `numberMode` falls back to `'number'`.
- **`sequenceOptions` customizes the identity.** For example `{ startWith: 1000, increment: 1 }`.

```typescript
// src/models/ticket.model.ts
import { PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const ticketTable = pgTable('Ticket', {
  ...PostgresIdEnricher.generateColumnDefs({
    id: { dataType: 'big-number', numberMode: 'bigint', sequenceOptions: { startWith: 1000 } },
  }),
  title: text('title').notNull(),
});
```

## `PostgresTzEnricher`

Adds timestamp columns for creation, modification and soft deletion.

```typescript
// Declaration.
PostgresTzEnricher.generateColumnDefs<Opts extends TTzEnricherOptions | undefined>(
  opts?: Opts,
): TTzEnricherResult<Opts>;

PostgresTzEnricher.enrich(opts: {
  baseSchema: TColumnDefinitions;
  opts?: TTzEnricherOptions;
}): TColumnDefinitions;
```

```typescript
// Declaration.
type TTzEnricherOptions = {
  created?: { columnName: string; withTimezone: boolean };
  modified?: TToggle<{ columnName: string; withTimezone: boolean }> & { enable?: never };
  deleted?: TToggle<{ columnName: string; withTimezone: boolean }> & { enable?: never };
};
```

| Option | Default | Meaning |
|---|---|---|
| `created` | `{ columnName: 'created_at', withTimezone: true }` | The creation column. Always present |
| `modified` | `{ use: true, columnName: 'modified_at', withTimezone: true }` | The modification column |
| `deleted` | `{ use: false }` | The soft-delete column. Off by default |

`modified` and `deleted` are switches (`TToggle`). `{ use: false }` needs nothing else. `{ use: true, ... }` requires `columnName` and `withTimezone`. Only a plain object with its own boolean `use` switches a column, and anything else throws when the columns are generated. An option that is missing or `undefined` keeps its default. `enable` is a type error and is not read, also beside `use`.

| Column | Type | Constraints | Default |
|---|---|---|---|
| `createdAt` | `timestamp`, or `timestamp with time zone` | `NOT NULL` | `NOW()` |
| `modifiedAt` | same | `NOT NULL` | `NOW()`, refreshed on update |
| `deletedAt` | same | nullable | none |

`modifiedAt` refreshes through `$onUpdate(() => new Date().toISOString())`. The result type has `createdAt` always, `modifiedAt` unless `modified: { use: false }`, and `deletedAt` only with `deleted: { use: true, ... }`.

### Timestamps in requests

A generated CRUD route leaves the keys of `settings.properties.stamped` out of POST and PATCH bodies. The default list is `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt` and `deletedAt`. Over HTTP the clock sets `createdAt` and `modifiedAt`, and a client changes `deletedAt` only through the delete and restore routes.

`deletedAt` stays in the body only when the model declares `stamped` without it, or as `[]`. A key the table lacks is ignored, and a route with its own `request.body` is not stripped. See [`@model` options](/references/base/models-reference/decorators-and-entities#options) and [`CRUDControllerFactory`](/references/base/controllers#crudcontrollerfactory).

<details>
<summary>Soft delete pattern</summary>

The `deletedAt` column enables soft delete: a record is marked deleted instead of physically removed. The column accepts a `Date` or an ISO string at runtime, but Drizzle types it as a string, so raw queries pass `toISOString()`. Raw Drizzle bypasses the repository's soft delete. See [SoftDeletableRepository](/references/base/repositories/soft-deletable).

```typescript
// src/models/my-table.ts
import { PostgresIdEnricher, PostgresTzEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const myTable = pgTable('MyTable', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs({
    deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
  }),
  name: text('name').notNull(),
});
```

```typescript
// src/services/soft-delete.ts
import { eq, isNotNull, isNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { myTable } from '../models/my-table';

export const softDelete = async (opts: { db: NodePgDatabase; id: string }) => {
  const { db, id } = opts;
  await db.update(myTable).set({ deletedAt: new Date().toISOString() }).where(eq(myTable.id, id));
};

export const findActive = (opts: { db: NodePgDatabase }) => {
  return opts.db.select().from(myTable).where(isNull(myTable.deletedAt));
};

export const findDeleted = (opts: { db: NodePgDatabase }) => {
  return opts.db.select().from(myTable).where(isNotNull(myTable.deletedAt));
};

export const restore = async (opts: { db: NodePgDatabase; id: string }) => {
  const { db, id } = opts;
  await db.update(myTable).set({ deletedAt: null }).where(eq(myTable.id, id));
};
```

</details>

## `PostgresUserAuditEnricher`

Adds `createdBy` and `modifiedBy` columns that record which user created or changed a row.

```typescript
// Declaration.
PostgresUserAuditEnricher.generateColumnDefs(opts?: TUserAuditEnricherOptions): {
  createdBy: PgIntegerBuilderInitial | PgTextBuilderInitial;
  modifiedBy: PgIntegerBuilderInitial | PgTextBuilderInitial;
};

PostgresUserAuditEnricher.enrich<ColumnDefinitions extends TColumnDefinitions>(opts: {
  baseSchema: ColumnDefinitions;
  opts?: TUserAuditEnricherOptions;
}): TUserAuditEnricherResult<ColumnDefinitions>;
```

```typescript
// Declaration.
type TUserAuditColumnOpts = {
  dataType: 'string' | 'number';
  columnName: string;
  allowAnonymous?: boolean;
};

type TUserAuditEnricherOptions = {
  created?: TUserAuditColumnOpts;
  modified?: TUserAuditColumnOpts;
};
```

| Option | Default | Meaning |
|---|---|---|
| `created` | `{ dataType: 'number', columnName: 'created_by', allowAnonymous: true }` | The creator column |
| `modified` | `{ dataType: 'number', columnName: 'modified_by', allowAnonymous: true }` | The modifier column |
| `dataType` | required | `'number'` makes an `integer` column, `'string'` a `text` column |
| `columnName` | required | The database column name |
| `allowAnonymous` | `true` | Whether a missing user is stored as `null` instead of throwing |

### How it works

- **Retrieval.** At insert or update time the enricher takes the `userId` of the current [execution frame](/references/utilities/promise#frames), else the `Authentication.AUDIT_USER_ID` of its request, read through `RequestContextRegistry`. A job or a system run names its user in `Execution.run`.
- **`createdBy`.** Set through `$default()`, on creation only.
- **`modifiedBy`.** Set through `$default()` and `$onUpdate()`, on creation and every modification.
- **A value in the data wins.** `$default()` and `$onUpdate()` fill only a key the data leaves out, so server code can still set these columns.
- **HTTP requests do not set them.** A generated CRUD route never takes `createdBy` or `modifiedBy` from the body, so the request context always decides them. See [`CRUDControllerFactory`](/references/base/controllers#crudcontrollerfactory).

> [!WARNING]
> A promise still running after its request or run keeps that frame. Work handed to a queue does not carry the request: name the user in the frame where it is handled.

### Anonymous writes and user values

| Situation | `allowAnonymous: true` | `allowAnonymous: false` |
|---|---|---|
| No request context and no frame user | Stores `null` | Throws |
| A context, but no user | Stores `null` | Throws |
| A user id | Stores the id | Stores the id |

- **No user means `undefined`, `null` or `''`.** An empty string in the frame also counts as no user.
- **`0` is a valid user.** It is stored, not treated as missing.
- **Accepted types.** `string`, `number` and `bigint`. Any other type throws.
- **A `'number'` column needs a whole number.** A number must be a safe integer. A string must be plain decimal text: `'0x1A'`, `'1e3'` and `' 42 '` throw.
- **A `'string'` column stores `String(userId)`.** A number must still be a safe integer.
- **An invalid `dataType` throws when the columns are generated.** Only `'number'` and `'string'` are valid.

Use `allowAnonymous: false` for sensitive audit trails and compliance rules that require a user. Keep `true` for background jobs, migrations, seed scripts and system-generated records.

The decision is shared by both dialects through `AuditUserResolver`, exported from `@venizia/ignis-connectors/relational` with `resolveAuditUserId`, `resolveAuditUserText` and `resolveAuditUserNumber`. Each takes `{ allowAnonymous, columnField }`.

## `PostgresPrincipalEnricher`

Adds polymorphic principal columns that tie a record to rows of different tables, such as a comment that belongs to a post, a user or a product.

```typescript
// Declaration.
PostgresPrincipalEnricher.generateColumnDefs<
  Discriminator extends string = 'principal',
  IdType extends 'number' | 'string' = 'number',
  Nullable extends boolean = false,
  NullableDiscriminator extends boolean = true,
>(
  opts: TPrincipalEnricherOptions<Discriminator, IdType, Nullable, NullableDiscriminator>,
): TPrincipalColumnDef<Discriminator, IdType, Nullable, NullableDiscriminator>;

PostgresPrincipalEnricher.enrich<ColumnDefinitions extends TColumnDefinitions>(opts: {
  baseSchema: ColumnDefinitions;
  opts: TPrincipalEnricherOptions;
}): ColumnDefinitions & TPrincipalColumnDef;
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `discriminator` | `string` | `'principal'` | Prefix of the generated column names |
| `defaultPolymorphic` | `string` | none | Default value of the type column |
| `polymorphicIdType` | `'number' \| 'string'` | required | Data type of the id column |
| `isNullableId` | `boolean` | `false` | When `true`, the id column omits `NOT NULL` |
| `isNullableDiscriminator` | `boolean` | `true` | When `false`, the type column is `NOT NULL` |

With `discriminator = 'principal'` the columns are:

| Column | Database name | Type | Constraints |
|---|---|---|---|
| `principalId` | `principal_id` | `integer` or `text` | `NOT NULL`, unless `isNullableId` |
| `principalType` | `principal_type` | `text` | Depends on `isNullableDiscriminator`, see below |

A discriminator such as `'owner'` gives `ownerId` / `owner_id` and `ownerType` / `owner_type`.

The type column depends on `isNullableDiscriminator`:

| `isNullableDiscriminator` | `defaultPolymorphic` | Type column |
|---|---|---|
| `true` (default) | not set | Nullable, `DEFAULT ''` |
| `true` (default) | set | Nullable, `DEFAULT` that value |
| `false` | not set | `NOT NULL`, no default |
| `false` | set | `NOT NULL`, `DEFAULT` that value |

With `isNullableDiscriminator: false` the insert type requires the type field even when `defaultPolymorphic` supplies a runtime default.

```typescript
// src/models/comment.model.ts
import { PostgresIdEnricher, PostgresPrincipalEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const commentTable = pgTable('Comment', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresPrincipalEnricher.generateColumnDefs({ polymorphicIdType: 'number' }),
  content: text('content').notNull(),
});
// principalId: integer('principal_id').notNull()
// principalType: text('principal_type').default('')
```

A table that must always name its target type sets `isNullableDiscriminator: false`:

```typescript
// src/models/attachment.model.ts
import { PostgresIdEnricher, PostgresPrincipalEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const attachmentTable = pgTable('Attachment', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresPrincipalEnricher.generateColumnDefs({
    discriminator: 'owner',
    polymorphicIdType: 'string',
    isNullableDiscriminator: false,
  }),
  url: text('url').notNull(),
});
// ownerId: text('owner_id').notNull()
// ownerType: text('owner_type').notNull(), no default: every insert names it
```

## `PostgresDataTypeEnricher`

Adds columns for entities that store values of different types in one table, such as key-value stores and settings tables.

```typescript
// Declaration.
PostgresDataTypeEnricher.generateColumnDefs(opts?: TDataTypeEnricherOptions): {
  dataType: PgTextBuilder;
  nValue: PgDoublePrecisionBuilder;
  tValue: PgTextBuilder;
  bValue: PgCustomColumnBuilder;
  jValue: PgJsonbBuilder;
  boValue: PgBooleanBuilder;
};

PostgresDataTypeEnricher.enrich(opts: {
  baseSchema: TColumnDefinitions;
  opts?: TDataTypeEnricherOptions;
}): TColumnDefinitions;
```

The return type is inferred from the Drizzle builders, so the names above stand for those builders.

```typescript
// Declaration.
type TDataTypeEnricherOptions = {
  defaultValue: Partial<{
    dataType: string;
    nValue: number;
    tValue: string;
    bValue: Buffer;
    jValue: TJSONValue[] | { [key: string]: TJSONValue };
    boValue: boolean;
  }>;
};
```

`opts` is optional, but `defaultValue` is required when you pass it. A key attaches a SQL default only when its value is not `undefined`, so `0`, `''` and `false` are real defaults.

| Column | Database name | Postgres type | TypeScript type |
|---|---|---|---|
| `dataType` | `data_type` | `text` | `string` |
| `nValue` | `n_value` | `double precision` | `number` |
| `tValue` | `t_value` | `text` | `string` |
| `bValue` | `b_value` | `bytea` | `Buffer` |
| `jValue` | `j_value` | `jsonb` | `TJSONValue` |
| `boValue` | `bo_value` | `boolean` | `boolean` |

All columns are nullable, because usually only one value column is set per row, chosen by the `dataType` value (for example `'number'`, `'text'` or `'json'`).

```typescript
// src/models/app-config.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresDataTypeEnricher,
  PostgresIdEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const appConfigTable = pgTable('AppConfig', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresDataTypeEnricher.generateColumnDefs({
    defaultValue: { dataType: 'number', nValue: 0 },
  }),
  key: text('key').notNull().unique(),
});

@model()
export class AppConfig extends ModelFactory.defineEntity({ table: appConfigTable }) {}
// { key: 'max_retries', dataType: 'number', nValue: 3 }
// { key: 'feature_flags', dataType: 'json', jValue: { darkMode: true } }
```

## PostgreSQL and SQLite

The `Sqlite*` classes live in `@venizia/ignis-connectors/sqlite`. They have the same five names, the same `generateColumnDefs` and `enrich` methods, and the same parameter names. Only some options differ.

```typescript
// src/models/note.model.ts
import { SqliteIdEnricher, SqliteTzEnricher } from '@venizia/ignis-connectors/sqlite';
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const noteTable = sqliteTable('Note', {
  ...SqliteIdEnricher.generateColumnDefs({ id: { dataType: 'number', autoIncrement: false } }),
  ...SqliteTzEnricher.generateColumnDefs({ modified: { use: false } }),
  body: text('body').notNull(),
});
```

### Id

| Aspect | Postgres | SQLite |
|---|---|---|
| `id.dataType` values | `'string'`, `'number'`, `'big-number'` | `'string'`, `'number'` |
| `'number'` column | `integer`, `GENERATED ALWAYS AS IDENTITY` | `integer` primary key |
| Number option | `sequenceOptions` | `autoIncrement` (default `true`) |
| `'big-number'` | `bigint` identity | Throws 501 `NOT_SUPPORTED` |
| Unknown `dataType` | Throws, default status 400 | Throws 501 `NOT_SUPPORTED` |
| `sequenceOptions` | Applied | Type error, ignored at runtime |

`'string'` ids behave the same: a `text` primary key with the UUID v7 default generator. On SQLite an integer primary key is already a 64-bit rowid, so there is no `'big-number'`. `autoIncrement: true` adds `AUTOINCREMENT`, which forbids reusing the id of a deleted row. `sequenceOptions` on SQLite does not throw.

### Timestamps

| Aspect | Postgres | SQLite |
|---|---|---|
| `withTimezone` option | Per column, default `true` | None. A type error, ignored at runtime |
| Column type | `timestamp` or `timestamp with time zone` | `text` holding ISO 8601 UTC |
| `createdAt` and `modifiedAt` default | `NOW()` | `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` |
| Reading a zoneless value | Parsed as is | `YYYY-MM-DD HH:MM[:SS]` is read as UTC |

Both dialects write a `Date` as an ISO string, return ISO strings, and throw a 500 `Invalid date string` for a value they cannot parse. Defaults, toggles and `$onUpdate` are the same.

### User audit

Options, defaults, columns and errors are identical. Only the column builders come from `drizzle-orm/sqlite-core` instead of `drizzle-orm/pg-core`.

### Principal

Options, defaults and columns are identical. The one difference is an unsupported `polymorphicIdType`. Postgres throws with default status 400, and SQLite throws 501 `NOT_SUPPORTED`.

### Data type

Options and defaults are identical. Storage differs:

| Column | Postgres | SQLite |
|---|---|---|
| `dataType`, `tValue` | `text` | `text` |
| `nValue` | `double precision` | `real` |
| `bValue` | `bytea` | `blob` in buffer mode |
| `jValue` | `jsonb` | `text` in JSON mode |
| `boValue` | `boolean` | `integer` in boolean mode, stored as 0 or 1 |

## Errors

| Message starts with | Thrown when | Status |
|---|---|---|
| `[enrichId] Invalid id dataType` | Postgres id with an unknown `dataType` | 400 (default) |
| `[enrichId] Id dataType '<x>' is not supported on SQLite` | SQLite id other than `'string'` or `'number'` | 501 |
| `[enrichUserAudit] Invalid dataType for '<field>'` | `dataType` is not `'number'` or `'string'` | 400 (default) |
| `[generatePrincipalColumnDefs] Invalid polymorphicIdType` | `polymorphicIdType` is not `'number'` or `'string'` | 400 (Postgres), 501 (SQLite) |
| `[getCurrentUserId] Invalid request context` | No context or frame user, `allowAnonymous: false` | 400 (default) |
| `[getCurrentUserId] No AUDIT_USER_ID found` | A context without a user, `allowAnonymous: false` | 400 (default) |
| `[getCurrentUserId] The audit user is not a whole number` | A number column gets an unsafe or non-decimal value | 400 (default) |
| `[getCurrentUserId] The audit user is not a text or a number` | The user is not a string, number or bigint | 400 (default) |
| `Invalid date string: <value>` | A timestamp column reads an unparsable value | 500 |

## See also

- [Models overview](/references/base/models): introduction and common tasks
- [Models Full Reference](/references/base/models-reference): the other model reference pages
- [SoftDeletableRepository](/references/base/repositories/soft-deletable): soft delete through a repository
