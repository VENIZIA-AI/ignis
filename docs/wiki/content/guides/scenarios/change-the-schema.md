# Change the Schema and Ship a Migration

This page starts from [Add a CRUD Resource](./add-a-crud-resource.md). You add a column `isPinned` to notes and ship it as a migration. All commands run in `services/core-api`.

## Steps

### 1. Add the column to the model

Edit `src/models/note.model.ts`. Add `boolean` to the `drizzle-orm/pg-core` import. Then add this line in the table:

```ts
  isPinned: boolean('is_pinned').notNull().default(false),
```

### 2. Generate the migration

Run the generate command:

```bash
bun --bun drizzle-kit generate
```

It writes a new file under `migration/` containing:

```sql
ALTER TABLE "notes" ADD COLUMN "is_pinned" boolean DEFAULT false NOT NULL;
```

### 3. Restart the dev server

Stop `make dev` and start it again. The datasource from the CRUD page applies new migrations when the app starts.

### 4. Commit

Commit the migration folder together with the model change. A database that already ran a migration does not run it again. So make a new migration instead of editing an old file.

## What you see

A create request with `isPinned`:

```bash
curl -X POST http://localhost:3000/api/notes -H 'content-type: application/json' -d '{"title":"Pinned one","isPinned":true}'
```

answers `201`, and the row contains `"isPinned":true`.

## Common errors

| Symptom | Fix |
| --- | --- |
| The app fails at start with `column "owner" of relation "notes" contains null values` (code 23502). A new NOT NULL column has no default and the table has rows. | Give the column a `.default(...)` or leave it nullable. Remove the migration you have not shipped with `bun --bun drizzle-kit drop`, then generate again. |
| `bun run lint` fails on files under `migration/`. | Add `migration/**` to `.configs/formatters/.ignore`. |

## Next

- [Models](../core-concepts/persistent/models.md)
- [Require Sign-In](./require-sign-in.md)
