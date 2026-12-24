---
title: Change the Schema and Ship a Migration
description: Add a column to an existing Drizzle model, generate the SQL migration, and apply it cleanly.
---

# Change the Schema and Ship a Migration

Ready to evolve a table without breaking existing rows? Starting from [Add a CRUD Resource](./add-a-crud-resource.md), this recipe adds `isPinned` to `notes`. Run all commands in `services/core-api`.

## 1. Add the column

In `src/models/note.model.ts`, import `boolean` from `drizzle-orm/pg-core` and add the column to `noteTable`:

```ts
  isPinned: boolean('is_pinned').notNull().default(false),
```

## 2. Generate the migration

```bash
bun --bun drizzle-kit generate
```

This writes a SQL file under `migration/`:

```sql
ALTER TABLE "notes" ADD COLUMN "is_pinned" boolean DEFAULT false NOT NULL;
```

## 3. Apply and commit

Restart `make dev` so the local PGlite datasource applies the migration. Commit `migration/` alongside the model change, and never edit a migration that already ran; always generate a new one.

In production, run migrations once as a release step rather than inside `configure()` so replicas do not race on DDL; see [Get Ready for Production](./get-ready-for-production.md).

## 4. Verify

```bash
curl -X POST http://localhost:3000/api/notes \
  -H 'content-type: application/json' \
  -d '{"title":"Pinned one","isPinned":true}'
```

The route returns `201` with `"isPinned":true` in `data`.

## Common errors

| Symptom | Fix |
|---|---|
| Startup fails with Postgres error `23502` (`contains null values`) | Give a new `NOT NULL` column `.default(...)` or leave it nullable. Drop the unshipped migration with `bun --bun drizzle-kit drop` and regenerate. |
| `bun run lint` fails on `migration/` | Add `migration/**` to `.configs/formatters/.ignore`. |

## Next

- [Models](../core-concepts/persistent/models.md)
- [Require Sign-In](./require-sign-in.md)
- [Get Ready for Production](./get-ready-for-production.md)
