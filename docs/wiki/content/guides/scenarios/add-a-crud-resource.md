---
title: Add a CRUD Resource
description: Add a Postgres-backed REST resource under /api/notes to core-api using PGlite, Drizzle, and CRUDControllerFactory.
---

# Add a CRUD Resource

Want a Postgres-backed `/api/notes` API without running a database server? This recipe adds a `note` resource to `core-api` from the [5-Minute Quickstart](../get-started/5-minute-quickstart.md) using [PGlite](../core-concepts/persistent/pglite.md). Decorated classes register automatically; for a Postgres server, see [Postgres Drivers](../core-concepts/persistent/postgres-drivers.md).

Run all commands in `services/core-api`.

## 1. Install packages

```bash
bun add @venizia/ignis-connectors drizzle-orm drizzle-zod @electric-sql/pglite
bun add -d drizzle-kit
```

Add `app_data/` to `.gitignore` to keep local PGlite files out of git.

## 2. Define the model

Create `src/models/note.model.ts`:

```ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

export const noteTable = pgTable('notes', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: varchar('title', { length: 200 }).notNull(),
  body: text('body'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

@model()
export class Note extends ModelFactory.defineEntity({ table: noteTable }) {}
```

## 3. Add the datasource

Create `src/datasources/pglite.datasource.ts`:

```ts
import { PGlite } from '@electric-sql/pglite';
import { datasource, type TAnyDataSourceSchema } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import { AppEnvs } from '@venizia/ignis-helpers';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { mkdirSync } from 'node:fs';

interface ISettings {
  dataDir: string;
}

@datasource({ driver: PGliteDriver })
export class PGliteDataSource extends BasePostgresDataSource<
  ISettings,
  TAnyDataSourceSchema,
  {},
  PGlite
> {
  constructor() {
    super({
      name: PGliteDataSource.name,
      config: {
        dataDir: AppEnvs.get('APP_ENV_PGLITE_DATA_DIR', { defaultValue: './app_data/pgdata' }),
      },
    });
  }

  override async configure(): Promise<void> {
    mkdirSync(this.settings.dataDir, { recursive: true });

    const client = new PGlite(this.settings.dataDir);
    await client.waitReady;
    await migrate(drizzle({ client }), { migrationsFolder: './migration' });

    this.client = client;
  }

  override getConnectionString(): string {
    return this.settings.dataDir;
  }
}
```

On shutdown, IGNIS closes every configured datasource via `PGliteDriver.end()`, draining the slot and closing PGlite.

## 4. Add the repository

Create `src/repositories/note.repository.ts`:

```ts
import { repository } from '@venizia/ignis';
import { PGliteCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { PGliteDataSource } from '../datasources/pglite.datasource';
import { Note, type noteTable } from '../models/note.model';

@repository({ model: Note, dataSource: PGliteDataSource })
export class NoteRepository extends PGliteCRUDRepository<typeof noteTable> {}
```

## 5. Build the controller

Create `src/controllers/note.controller.ts`:

```ts
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';
import { NoteRepository } from '../repositories/note.repository';

const NoteCRUDController = CRUDControllerFactory.build({
  repository: NoteRepository,
  routes: { ...CRUDRoutes.READ, create: true, updateById: true, deleteById: true },
});

@controller({ path: '/notes' })
export class NoteController extends NoteCRUDController {}
```

> [!WARNING] Generated routes are public by default
> Omitting `authenticate` leaves every route open to any caller. Protect routes before exposing them; see [Require Sign-In](./require-sign-in.md).

## 6. Generate the migration

Create `drizzle.config.ts`:

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/models/note.model.ts',
  out: './migration',
});
```

Run `bun --bun drizzle-kit generate`, then add `migration/**` to `.configs/formatters/.ignore` so generated JSON snapshots pass `bun run lint`.

## 7. Run and verify

Restart `make dev` from the project root and create a note:

```bash
curl -X POST http://localhost:3000/api/notes \
  -H 'content-type: application/json' \
  -d '{"title":"First note"}'
```

`POST /api/notes` returns `201` with `{"count":1,"data":{"id":"...","title":"First note","body":null,"createdAt":"..."}}`. Invalid bodies return `422` naming the failing field.

Mounted routes (also at `http://localhost:3000/api/doc/explorer`):

- `GET /api/notes` returns up to `10` notes by default (max `1000` per request).
- `GET /api/notes/{id}` returns `200` with `{"count":0,"data":null}` when missing, not `404`.
- `GET /api/notes/find-one`, `GET /api/notes/count?where={}`, `POST /api/notes`, `PATCH /api/notes/{id}`, and `DELETE /api/notes/{id}`.

## Common errors

| Symptom | Fix |
|---|---|
| `drizzle-kit generate` fails loading a Hono package | Run `bun --bun drizzle-kit generate` so it uses Bun, not Node. |
| `GET /count` without `?where={}` returns `422` | Pass `?where={}` (add `-g` with curl). |
| Errors log `INVALID ENV IDENTIFIER \| env: undefined` and hide details | `NODE_ENV` is unset, so the error middleware sanitizes responses as production. Start with `make dev`. |

## Next

- [REST Controllers](../core-concepts/rest-controllers.md)
- [Repositories](../core-concepts/persistent/repositories.md)
- [Change the Schema](./change-the-schema.md)
