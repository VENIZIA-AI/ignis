---
title: Glossary
description: Quick reference for core IGNIS architecture, dependency injection, database, HTTP, and configuration terms.
---

# Glossary

Quick lookup for terms used across IGNIS docs. Follow the links for full option tables and examples.

## Core architecture

| Term | Meaning | Home |
|---|---|---|
| **Application** | Entry point extending `BaseApplication`; acts as the DI container and auto-registers decorated classes with `artifacts: AutoArtifacts`. | [Application](../core-concepts/application/index.md) |
| **Controller** | Maps requests to handlers (`BaseRESTController`, `CRUDControllerFactory.build`, or `BaseGRPCController`). | [REST Controllers](../core-concepts/rest-controllers.md) |
| **Service** | Business logic layer between controllers and repositories (`BaseService`). | [Services](../core-concepts/services.md) |
| **Repository** | Persistence layer for one entity (`find`, `findOne`, `create`, `updateById`, `deleteById`, `count`, `runInTransaction`). | [Repositories](../core-concepts/persistent/repositories.md) |
| **DataSource** | Database connection settings, client lifecycle, and transaction opening (`beginTransaction`). | [DataSources](../core-concepts/persistent/datasources.md) |
| **Model / Entity** | Wraps a Drizzle table via `ModelFactory.defineEntity({ table })` with schemas, hidden/stamped columns, and row access rules. | [Models](../core-concepts/persistent/models.md) |
| **Component** | Plugin (`BaseComponent`) that binds routes, services, or middleware (such as `APIReferenceComponent`, `HealthCheckComponent`, `AuthenticateComponent`). | [Components](../core-concepts/components.md) |

## Dependency injection and TypeScript

| Term | Meaning |
|---|---|
| **DI Container** | Registry that stores and resolves dependencies (`BaseApplication` extends the container). |
| **Binding** | Maps a `BindingKey` to a class or value. Decorated classes bind automatically; resolve classes with `@inject({ target: MyClass })` and custom values with `BindingKey.build`. |
| **Decorators** | `@controller` (`transport`: `'rest'` default, `'grpc'`, or `'ipc'`), `@service`, `@model`, `@repository`, `@datasource`, `@inject`, plus `@api`, `@get`, `@post`, `@put`, `@patch`, `@del`. |

### Generic Types

Generic types (`<T>`) parameterize a class or function so TypeScript checks column names, filters, and return shapes. IGNIS repositories take the Drizzle table type (`typeof todoTable`):

```ts
import { model, repository } from '@venizia/ignis';
import {
  DefaultCRUDRepository,
  ModelFactory,
  PostgresIdEnricher,
} from '@venizia/ignis-connectors/postgres';
import { boolean, pgTable, text } from 'drizzle-orm/pg-core';
import { PostgresDataSource } from '../datasources/postgres.datasource';

export const todoTable = pgTable('todos', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: text('title').notNull(),
  completed: boolean('completed').notNull().default(false),
});

@model()
export class Todo extends ModelFactory.defineEntity({ table: todoTable }) {}

@repository({ model: Todo, dataSource: PostgresDataSource })
export class TodoRepository extends DefaultCRUDRepository<typeof todoTable> {}
```

See [Dependency Injection](../core-concepts/dependency-injection.md).

## Database, HTTP, and configuration

| Term | Meaning |
|---|---|
| **Drizzle ORM / Schema** | Type-safe SQL table definitions (`pgTable` / `sqliteTable`) passed to `ModelFactory.defineEntity`. |
| **Migration** | Versioned SQL generated with `bun --bun drizzle-kit generate`. |
| **Connector / Relations** | Query client from `dataSource.getConnector()`; table links built with `RelationsFactory.create` (`RelationTypes.ONE`, `RelationTypes.MANY`) and loaded via `filter.include`. |
| **Filter Object & Operators** | `where`, `fields`, `order`, `limit`, `skip`, `include` (omitting `limit` returns `settings.query.limit.default ?? 10` rows, max `1000`). Operators include `eq`, `ne`/`neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `in`/`inq`, `nin`, `between`, `and`, `or`, `not`. See [Filter System](../../references/base/filter-system/index.md). |
| **RouteConfig** | OpenAPI route definition checked with `satisfies Record<string, IAuthRouteConfig>` and typed in handlers via `TContextOf`. |
| **APIReferenceComponent** | Serves `/openapi.json` and interactive UI (Scalar by default) at `<path.base>/doc/explorer`. |
| **AppEnvs** | Reads `APP_ENV_*` environment variables via `AppEnvs.get` and `AppEnvs.getRequired`. |

## See also

- [5-Minute Quickstart](../get-started/5-minute-quickstart.md)
- [Building a CRUD API](../tutorials/building-a-crud-api.md)
- [Environment Variables](../../extensions/helpers/env/index.md)
