---
title: Building a CRUD API
description: Build a PostgreSQL-backed Todo REST API in IGNIS with models, datasources, repositories, CRUDControllerFactory, and services.
difficulty: beginner
---

# Building a CRUD API

How do you turn a PostgreSQL table into validated REST endpoints with OpenAPI docs without writing repetitive handler boilerplate? Think of the four IGNIS layers like a restaurant counter: the **model** is the order slip format, the **datasource** connects to the kitchen, the **repository** fetches and stores tickets, and the **controller** serves HTTP requests.

Before starting, finish [Complete Installation](./complete-installation) (or the [5-Minute Quickstart](../get-started/5-minute-quickstart)) and have a running PostgreSQL database (for example, `todo_db`).

## 1. Install database packages

```bash
bun add drizzle-orm drizzle-zod pg
bun add -d drizzle-kit @types/pg
```

## 2. Define the model

Export a plain Drizzle table first, then wrap it with `ModelFactory.defineEntity`. `drizzle-kit` reads the table directly for migrations, and IGNIS reads the model class for schemas and relations.

Create `src/models/todo.model.ts`:

```typescript
// src/models/todo.model.ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

export const todoTable = pgTable('Todo', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  title: text('title').notNull(),
  description: text('description'),
  isCompleted: boolean('is_completed').default(false),
});

@model()
export class Todo extends ModelFactory.defineEntity({ table: todoTable }) {}

export type TTodo = TEntityObject<typeof Todo>;
```

`PostgresIdEnricher` defaults to an integer identity column (`dataType: 'number'`). Passing `{ id: { dataType: 'string' } }` creates a `text` primary key filled with an application-generated UUID v7. `PostgresTzEnricher` adds `createdAt` and `modifiedAt` timestamps.

## 3. Configure the datasource

Add your database credentials to `.env` (and keep `.env` in `.gitignore`):

```bash
# .env
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=your_password_here
APP_ENV_POSTGRES_DATABASE=todo_db
```

IGNIS reads variables prefixed with `APP_ENV_` through `AppEnvs`. Create `src/datasources/postgres.datasource.ts`:

```typescript
// src/datasources/postgres.datasource.ts
import {
  BasePostgresDataSource,
  datasource,
  type TValueOrPromise,
} from '@venizia/ignis';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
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
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST', { defaultValue: 'localhost' }),
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 5432,
        }),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    // Default Pool leaves TLS (ssl) off and uses driver pool/timeout defaults; configure them for remote Postgres.
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
  }
}
```

- `configure()` only assigns `this.client` - the base class wires `NodePostgresDriver` and the Drizzle connector lazily and auto-discovers every model bound via `@repository`.
- `getConnectionString()` is abstract on `BasePostgresDataSource`, so every Postgres datasource implements it. Always percent-encode `user` and `password` so special characters do not corrupt the URL.
- `application.stop()` closes every configured datasource automatically (default timeout `10 s`).

## 4. Create the repository

Create `src/repositories/todo.repository.ts`:

```typescript
// src/repositories/todo.repository.ts
import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Todo, type todoTable } from '#src/models/todo.model';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Todo, dataSource: PostgresDataSource })
export class TodoRepository extends DefaultCRUDRepository<typeof todoTable> {}
```

Keep repositories constructor-free whenever they only need their datasource - `@repository` injects `PostgresDataSource` automatically. Repository reads return rows directly (`find()` returns at most `10` rows by default when `limit` is omitted, capped at `1000`; `findOne()` and `findById()` return a row or `null`). Write methods (`create`, `updateById`, `deleteById`) return `{ count, data }`.

## 5. Create the CRUD controller

`CRUDControllerFactory.build` generates routes, Zod validation, and OpenAPI docs from the repository's `@repository({ model })` metadata.

Create `src/controllers/todo/definitions.ts`:

```typescript
// src/controllers/todo/definitions.ts
import { TodoRepository } from '#src/repositories/todo.repository';
import { CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';

export const BASE_PATH = '/todos';

export const _Controller = CRUDControllerFactory.build({
  repository: TodoRepository,
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    updateById: true,
    deleteById: true,
  },
});
```

Create `src/controllers/todo/todo.controller.ts`:

```typescript
// src/controllers/todo/todo.controller.ts
import { controller } from '@venizia/ignis';
import { _Controller, BASE_PATH } from './definitions';

@controller({ path: BASE_PATH })
export class TodoController extends _Controller {}
```

> [!WARNING] Generated routes are public by default
> Omitting `authenticate` and `authorize` in `CRUDControllerFactory.build` leaves every listed endpoint open to anonymous callers, including `POST`, `PATCH`, and `DELETE`. Add `authenticate` and `authorize` before exposing any non-public resource.

Only the routes you list are mounted (`CRUDRoutes.READ` expands to `count`, `find`, `findById`, and `findOne`):

| Method | Path | Action |
|---|---|---|
| `GET` | `/api/todos` | List todos (`find`) |
| `GET` | `/api/todos/{id}` | Get one todo (`findById`) |
| `GET` | `/api/todos/find-one` | Find first matching todo (`findOne`) |
| `GET` | `/api/todos/count` | Count matching todos (`count`) |
| `POST` | `/api/todos` | Create a todo (`create`, returns `201`) |
| `PATCH` | `/api/todos/{id}` | Update a todo (`updateById`) |
| `DELETE` | `/api/todos/{id}` | Delete a todo (`deleteById`) |

You do not need to edit `src/application.ts`: `artifacts: AutoArtifacts` discovers `@datasource`, `@repository`, and `@controller` automatically and boots datasources before controllers.

## 6. Push the schema to PostgreSQL

Create `src/migration.ts`:

```typescript
// src/migration.ts
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/models/todo.model.ts',
  out: './migration',
  dialect: 'postgresql',
  dbCredentials: {
    host: AppEnvs.get('APP_ENV_POSTGRES_HOST', { defaultValue: 'localhost' }),
    port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
      transform: (raw) => {
        return Parser.toNumber({ input: raw });
      },
      defaultValue: 5432,
    }),
    user: AppEnvs.getRequired('APP_ENV_POSTGRES_USERNAME'),
    password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
    database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
  },
});
```

Add migration scripts to `package.json`:

```json
"scripts": {
  "db:push": "NODE_ENV=development bun --bun drizzle-kit push --config=src/migration.ts",
  "db:generate": "NODE_ENV=development bun --bun drizzle-kit generate --config=src/migration.ts",
  "db:migrate": "NODE_ENV=development bun --bun drizzle-kit migrate --config=src/migration.ts"
}
```

`bun --bun` matters: without it `drizzle-kit` runs on Node and fails while loading the model.

Push the table in development (use `db:generate` and `db:migrate` for versioned production migrations):

```bash
bun run db:push
```

## 7. Run and verify

```bash
bun run server:dev
```

```bash
# Create a todo (copy the returned data.id for the next commands)
curl -X POST http://localhost:3000/api/todos \
  -H "Content-Type: application/json" \
  -d '{"title":"Learn IGNIS","description":"Complete CRUD tutorial"}'

# List todos (CRUD routes return { count, data } unless x-request-count: false)
curl http://localhost:3000/api/todos

# Update and delete
curl -X PATCH http://localhost:3000/api/todos/{id} \
  -H "Content-Type: application/json" \
  -d '{"isCompleted":true}'

curl -X DELETE http://localhost:3000/api/todos/{id}
```

Open `http://localhost:3000/api/doc/explorer` to inspect and test the generated OpenAPI routes.

## 8. Adding business rules with a service

When writes need domain rules beyond schema validation, add a `@service()` class and inject the repository by class with `@inject({ target })`:

```typescript
// src/services/todo.service.ts
import { TodoRepository } from '#src/repositories/todo.repository';
import { BaseService, inject, service } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';

@service()
export class TodoService extends BaseService {
  constructor(
    @inject({ target: TodoRepository })
    private todoRepository: TodoRepository,
  ) {
    super({ scope: TodoService.name });
  }

  async createTodo(opts: { title: string; description?: string }) {
    const title = opts.title.trim();

    if (title.length < 3) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: 'Title must be at least 3 characters',
      });
    }

    // Check-then-write races under concurrent requests: two calls with the same title
    // can both see null and both insert unless PostgreSQL enforces a unique index on title.
    const existing = await this.todoRepository.findOne({
      filter: { where: { title } },
    });

    if (existing) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        message: 'Todo already exists',
      });
    }

    return this.todoRepository.create({ data: { title, description: opts.description } });
  }
}
```

`AutoArtifacts` discovers `@service()` classes automatically. Always back uniqueness checks with a database unique index (`unique()` in the Drizzle table) so concurrent requests cannot race past `findOne()`.

## Common errors

- **`Binding key: datasources.PostgresDataSource is not bounded in context!`** - `@datasource` is missing, the file is outside `src`, or `artifacts: AutoArtifacts` is missing from `Application` config.
- **`relation "Todo" does not exist`** - run `bun run db:push` against the database configured in `.env`.
- **`404 Not Found` on `/api/todos`** - check `@controller({ path: BASE_PATH })` and `path.base` in `src/application.ts`. Set `debug: { shouldShowRoutes: true }` in `config` to print every mounted route at startup.

## Next steps

- [Testing](./testing) - write boot and route tests for your API
- [Models](../core-concepts/persistent/models) - add relations, hidden fields, and row access scopes
- [Authentication](/extensions/components/authentication/) - protect routes with JWT or Basic auth
