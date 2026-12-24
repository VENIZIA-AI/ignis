---
title: Enrichers
description: Add id, timestamp, user audit, principal, and data-type columns to a Drizzle table for PostgreSQL and SQLite
difficulty: intermediate
---

# Enrichers

Enrichers are classes with static methods that return standard Drizzle column definitions. Five matching classes ship from `@venizia/ignis-connectors/postgres` (`Postgres*`) and `@venizia/ignis-connectors/sqlite` (`Sqlite*`).

| Class | Columns added |
|---|---|
| `*IdEnricher` | Primary key `id` |
| `*TzEnricher` | `createdAt`, `modifiedAt`, optional `deletedAt` |
| `*UserAuditEnricher` | `createdBy`, `modifiedBy` |
| `*PrincipalEnricher` | Polymorphic `{discriminator}Id`, `{discriminator}Type` |
| `*DataTypeEnricher` | `dataType`, `nValue`, `tValue`, `bValue`, `jValue`, `boValue` |

Every enricher provides `generateColumnDefs(opts?)` (spread into a table) and `enrich(...)` (`{ baseColumns, opts }` for `*IdEnricher`, `{ baseSchema, opts }` for the others).

```typescript
// src/models/item.model.ts
import {
  PostgresIdEnricher,
  PostgresTzEnricher,
  PostgresUserAuditEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const itemTable = pgTable('Item', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs({
    deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
  }),
  ...PostgresUserAuditEnricher.generateColumnDefs({
    created: { dataType: 'string', columnName: 'created_by' },
    modified: { dataType: 'string', columnName: 'modified_by' },
  }),
  name: text('name').notNull(),
});
```

## Id enricher

The column is always named `id` (`columnName` is a type error). Default is `{ dataType: 'number' }`.

| Option (`id`) | Default | Notes |
|---|---|---|
| `{ dataType: 'number', sequenceOptions? }` | yes | Postgres: `integer` identity. SQLite: `integer` primary key (`autoIncrement` defaults to `true`) |
| `{ dataType: 'string', generator? }` | no | `text` primary key; defaults to UUID v7 (`UUIDHelper.getInstance().v7()`) |
| `{ dataType: 'big-number', numberMode, sequenceOptions? }` | no | Postgres only (`bigint` identity). `numberMode` is `'number' \| 'bigint'` (runtime fallback: `'number'`). Throws 501 on SQLite |

## Timestamp enricher

| Option | Default | Meaning |
|---|---|---|
| `created` | `{ columnName: 'created_at', withTimezone: true }` | Creation timestamp (always present, `NOT NULL`) |
| `modified` | `{ use: true, columnName: 'modified_at', withTimezone: true }` | Refreshed on update via `$onUpdate(() => new Date().toISOString())` |
| `deleted` | `{ use: false }` | Nullable soft-delete column (off by default) |

`modified` and `deleted` use `TToggle`: pass `{ use: false }` or `{ use: true, columnName, withTimezone }` (`enable` is a type error and ignored). On SQLite, omit `withTimezone`. Any non-toggle object throws when columns are generated.

Both dialects accept a `Date` or ISO string on write, return ISO strings on read, and throw 500 (`Invalid date string`) for unparsable values. Generated CRUD routes strip `createdAt`, `modifiedAt`, and `deletedAt` via `settings.properties.stamped`; see [`@model` options](/references/base/models-reference/decorators-and-entities#options).

## User audit enricher

| Option | Default | Meaning |
|---|---|---|
| `created` | `{ dataType: 'number', columnName: 'created_by', allowAnonymous: true }` | Set via `$default()` on insert only |
| `modified` | `{ dataType: 'number', columnName: 'modified_by', allowAnonymous: true }` | Set via `$default()` and `$onUpdate()` |

Each column takes `{ dataType: 'number' | 'string', columnName: string, allowAnonymous?: boolean }` (default `allowAnonymous: true`). Values passed explicitly in server data override `$default()`/`$onUpdate()`. Generated CRUD bodies drop `createdBy` and `modifiedBy` by default.

User resolution runs through `AuditUserResolver` (`@venizia/ignis-connectors/relational`):

- Checks `Execution.current()?.userId` first, then `Authentication.AUDIT_USER_ID` from `RequestContextRegistry`.
- `undefined`, `null`, and `''` count as no user (`0` is valid).
- Accepted types: `string`, `number`, and `bigint` (any other type throws).
- `'number'` columns require a safe integer or plain decimal string (`'0x1A'`, `'1e3'`, and `' 42 '` throw). `'string'` columns store `String(userId)` (numbers must still be safe integers).
- `allowAnonymous: true` stores `null` when no user exists; `false` throws.

> [!WARNING] Async work and execution frames
> A promise continuing after a request finishes keeps that frame. Queued jobs do not carry the request context, so wrap job handlers in `Execution.run` with the intended user.

## Principal enricher

Adds polymorphic `{discriminator}Id` and `{discriminator}Type` columns.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `polymorphicIdType` | `'number' \| 'string'` | required | Column type of `{discriminator}Id` |
| `discriminator` | `string` | `'principal'` | Prefix for `{discriminator}Id` / `{discriminator}_id` and `{discriminator}Type` / `{discriminator}_type` |
| `defaultPolymorphic` | `string` | none | SQL default for the type column |
| `isNullableId` | `boolean` | `false` | `true` omits `NOT NULL` on the id column |
| `isNullableDiscriminator` | `boolean` | `true` | `true`: nullable, default `defaultPolymorphic ?? ''`. `false`: `NOT NULL`, no default unless `defaultPolymorphic` is set |

When `isNullableDiscriminator: false`, Drizzle's insert type requires `{discriminator}Type` even when `defaultPolymorphic` sets a runtime default.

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
```

## Data-type enricher

Adds six nullable columns for typed key-value models: `dataType` (`data_type`), `nValue` (`n_value`), `tValue` (`t_value`), `bValue` (`b_value`), `jValue` (`j_value`), and `boValue` (`bo_value`).

`opts` is optional; when passed, `defaultValue` is required (`Partial<{ dataType, nValue, tValue, bValue, jValue, boValue }>`). SQL defaults attach whenever a key is not `undefined`, so `0`, `''`, and `false` apply.

## PostgreSQL vs SQLite differences

| Enricher / Column | PostgreSQL | SQLite |
|---|---|---|
| Id (`'number'`) | `integer` `GENERATED ALWAYS AS IDENTITY` (`sequenceOptions`) | `integer` primary key (`autoIncrement`, default `true`; `sequenceOptions` ignored) |
| Id (`'big-number'`) | `bigint` identity | Throws 501 `NOT_SUPPORTED` |
| Timestamps | `timestamp [with time zone]`, default `NOW()` | `text` ISO 8601 UTC, default `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` |
| Timestamps (zoneless read) | Parsed as-is | `YYYY-MM-DD HH:MM[:SS]` treated as UTC |
| Invalid `id` / `polymorphicIdType` | Throws (400 default) | Throws 501 `NOT_SUPPORTED` |
| `nValue` / `bValue` / `jValue` / `boValue` | `double precision` / `bytea` / `jsonb` / `boolean` | `real` / `blob` (buffer) / `text` (JSON) / `integer` (0 or 1) |

User audit options, defaults, and errors are identical across dialects.

## Errors

| Message prefix | Cause | Status |
|---|---|---|
| `[enrichId] Invalid id dataType` | Unknown Postgres `id.dataType` | 400 |
| `[enrichId] Id dataType '<x>' is not supported on SQLite` | SQLite `id.dataType` not `'string'` or `'number'` | 501 |
| `[enrichUserAudit] Invalid dataType for '<field>'` | `dataType` not `'number'` or `'string'` | 400 |
| `[generatePrincipalColumnDefs] Invalid polymorphicIdType` | `polymorphicIdType` not `'number'` or `'string'` | 400 (PG), 501 (SQLite) |
| `[getCurrentUserId] Invalid request context` | No context or frame user with `allowAnonymous: false` | 400 |
| `[getCurrentUserId] No AUDIT_USER_ID found` | Context has no user with `allowAnonymous: false` | 400 |
| `[getCurrentUserId] The audit user is not a whole number` | Unsafe or non-decimal number value | 400 |
| `[getCurrentUserId] The audit user is not a text or a number` | User id is not string, number, or bigint | 400 |
| `Invalid date string: <value>` | Unparsable value read from a timestamp column | 500 |

## See also

- [Models](/references/base/models)
- [Decorators and Entities](/references/base/models-reference/decorators-and-entities)
- [SoftDeletableRepository](/references/base/repositories/soft-deletable)
