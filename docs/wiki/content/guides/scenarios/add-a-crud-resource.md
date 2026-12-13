# Add a CRUD Resource

Add your first stored resource, a `note`, to the `core-api` app from the [5-Minute Quickstart](../get-started/5-minute-quickstart.md): a REST API under `/api/notes` backed by a Postgres table. It uses [PGlite](../core-concepts/persistent/pglite.md), Postgres running inside the app process, so you need no database server. For a server, see [Postgres drivers](../core-concepts/persistent/postgres-drivers.md).

There is nothing to register: the app finds decorated classes.

## Steps

### 1. Install

Run all commands in `services/core-api`. If you [moved the app to 0.5.0](./#move-a-preset-app-to-0-5-0), add `@venizia/ignis-connectors@next` instead:

```bash
bun add @venizia/ignis-connectors drizzle-orm @electric-sql/pglite
bun add -d drizzle-kit
```

Add `app_data/` to your `.gitignore`. This folder holds the PGlite data files.

### 2. Model

Declare the Drizzle table, then build the model class from it:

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

### 3. Datasource

The datasource connects to PGlite and applies the migration when the app starts:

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
      config: { dataDir: AppEnvs.get('APP_ENV_PGLITE_DATA_DIR', { defaultValue: './app_data/pgdata' }) },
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

### 4. Repository

The repository binds the model to the datasource:

Create `src/repositories/note.repository.ts`:

```ts
import { repository } from '@venizia/ignis';
import { PGliteCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { PGliteDataSource } from '../datasources/pglite.datasource';
import { Note, type noteTable } from '../models/note.model';

@repository({ model: Note, dataSource: PGliteDataSource })
export class NoteRepository extends PGliteCRUDRepository<typeof noteTable> {}
```

### 5. Controller

The controller factory builds the routes from the repository:

Create `src/controllers/note.controller.ts`:

```ts
import { controller, CrudControllerFactory, CrudRoutes } from '@venizia/ignis';
import { NoteRepository } from '../repositories/note.repository';

const NoteCrudController = CrudControllerFactory.build({
  repository: NoteRepository,
  routes: { ...CrudRoutes.READ, create: true, updateById: true, deleteById: true },
});

@controller({ path: '/notes' })
export class NoteController extends NoteCrudController {}
```

### 6. Create the migration

Create `drizzle.config.ts`:

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/models/note.model.ts',
  out: './migration',
});
```

Then generate the migration:

```bash
bun --bun drizzle-kit generate
```

drizzle-kit writes JSON files that are not formatted, so `bun run lint` fails on them. Add this line to `.configs/formatters/.ignore`:

```text
migration/**
```

### 7. Run it

Stop `make dev` if it is running, then start it again from the project root:

```bash
make dev
```

## What you see

Create a note:

```bash
curl -X POST http://localhost:3000/api/notes -H 'content-type: application/json' -d '{"title":"First note"}'
```

```json
{"count":1,"data":{"id":"01a26da4-a412-750d-927c-3faf68d00105","title":"First note","body":null,"createdAt":"2026-12-13T04:23:56.181Z"}}
```

The app now serves these routes, also listed at `http://localhost:3000/api/doc/explorer`:

| Route | Does |
|---|---|
| `GET /api/notes` | list notes, as an array in `data` |
| `GET /api/notes/{id}` | read one note |
| `GET /api/notes/find-one` | read the first note that matches a filter |
| `GET /api/notes/count?where={}` | count notes, for example `{"count":1}` |
| `POST /api/notes` | create a note |
| `PATCH /api/notes/{id}` | change a note |
| `DELETE /api/notes/{id}` | delete a note |

A read of a note that does not exist answers `200` with `{"count":0,"data":null}`, not `404`. A request body that does not fit the table answers `422` and names the field:

```bash
curl -X POST http://localhost:3000/api/notes -H 'content-type: application/json' -d '{}'
# "message":"Invalid input: expected string, received undefined" ... "path":"title"
```

## Common errors

| Symptom | Fix |
|---|---|
| `drizzle-kit generate` fails while loading the model, with an error from a hono package | Run `bun --bun drizzle-kit generate`: without `--bun`, drizzle-kit runs on Node, which cannot load the framework. |
| `GET /count` without `?where={}` answers `422` with "Invalid input" on path "where" | Pass `where={}`. With curl, add `-g`. |
| Every request answers `500` and the log says "INVALID ENV IDENTIFIER \| env: undefined" | `NODE_ENV` is not set. Start the app with `make dev`, which sets it. |

## Next

- [REST Controllers](../core-concepts/rest-controllers.md)
- [Repositories](../core-concepts/persistent/repositories.md)
- [Building a CRUD API](../tutorials/building-a-crud-api.md) builds a whole app from an empty folder.
