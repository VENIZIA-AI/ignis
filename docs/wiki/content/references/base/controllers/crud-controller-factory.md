---
title: CRUD Controller Factory
description: Reference for CRUDControllerFactory.build, default request bodies, getBaseWhere, customization, auth priority, and bulk operations
difficulty: intermediate
---

# CRUD Controller Factory

`CRUDControllerFactory.build()` generates a typed `BaseRESTController` subclass from a `@repository` class. The entity, schemas, and ID type come from the repository's `@repository({ model })` decorator.

## `CRUDControllerFactory.build(opts)`

Only the routes listed in `routes` exist; unlisted routes are not registered. There is no `enabled`, `enabledRoutes`, or `readonly` option. Declare the controller name and path on your subclass with `@controller({ path })`.

| Route Name | Method | Path | Description |
| --- | --- | --- | --- |
| `count` | `GET` | `/count` | Count records matching `where`. |
| `find` | `GET` | `/` | Find records with filter, pagination, sorting, and relations. |
| `findById` | `GET` | `/{id}` | Find a single record by ID. |
| `findOne` | `GET` | `/find-one` | Find the first record matching a filter. |
| `create` | `POST` | `/` | Create a new record. |
| `updateById` | `PATCH` | `/{id}` | Partially update a record by ID. |
| `updateBy` | `PATCH` | `/` | Bulk update records matching `where`. |
| `deleteById` | `DELETE` | `/{id}` | Delete a record by ID. |
| `deleteBy` | `DELETE` | `/` | Bulk delete records matching `where`. |
| `restoreById` | `POST` | `/{id}/restore` | Clear `deletedAt` on a soft-deleted record. |
| `restoreBy` | `POST` | `/restore` | Restore soft-deleted records matching `where` in query. |

`CRUDRoutes.READ` lists the four read routes (`count`, `find`, `findById`, `findOne`). Spread it when adding write routes: `routes: { ...CRUDRoutes.READ, create: true }`.

Restore routes require a repository with both `restoreById` and `restoreBy` (such as `SoftDeletableRepository`); otherwise types and `build()` both reject them. Restore routes check the model's `UPDATE` scope. There is no generated route that lists deleted rows.

## Default request bodies

Write routes omit keys declared server-stamped by `@model` `settings.properties.stamped`:

| Route | Default Request Body |
| --- | --- |
| `create` | Entity insert schema without stamped keys. |
| `updateById` | Entity update schema without stamped keys and without `id`. |
| `updateBy` | Same as `updateById`, plus optional `where`. |

- Without `properties.stamped`, the omitted list defaults to `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt`, and `deletedAt`.
- Keys absent from the schema are ignored. A search collection (`BaseSearchEntity`) that keeps a required `createdAt` declares `properties: { stamped: [] }`.
- Refined schemas containing none of the omitted keys are kept intact. Refined schemas containing an omitted key, and any transformed schema, cannot be trimmed; `build()` throws and names `routes.<route>.request.body`. A transformed update schema always hits this because update routes always omit `id`.
- Sent stamped keys are stripped silently on normal Zod objects, or rejected with `422` on `z.strictObject`. Passing a custom `routes.<route>.request.body` replaces the default without automatic stripping (call `.omit()` yourself if needed).
- Server-side repository calls keep every column, except `SoftDeletableRepository` rejects `deletedAt` in update/upsert (use delete and restore methods).
- An update left with nothing to write returns `400` with code `core.request.nothing_to_update` via `assertNonEmptyUpdate({ scope, data })` (covers `{}`, `where`-only `PATCH /`, and payloads containing only stripped keys).

## `getBaseWhere({ context })`

Override `getBaseWhere` to narrow every **read** verb on the controller (for example, by tenant, owner, or status). The default returns `undefined`.

```typescript
import type { TRouteContext } from '@venizia/ignis';
import { Authentication, controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';
import { OrderRepository } from '../repositories';

@controller({ path: '/orders' })
export class OrderController extends CRUDControllerFactory.build({
  repository: OrderRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: CRUDRoutes.READ,
}) {
  override async getBaseWhere(opts: { context: TRouteContext }) {
    const user = opts.context.get(Authentication.CURRENT_USER);

    // Fail closed: no signed-in user reads nothing, never all rows.
    // `userId` is a string, number, or bigint: convert it to the type of your `ownerId` column.
    return { ownerId: user ? String(user.userId) : null };
  }
}
```

- Combines as `{ and: [baseWhere, requestWhere] }` (or `baseWhere` alone when the request omits `where`): `count` ANDs it into the request `where`; `find` and `findOne` AND it into `filter.where`.
- Never scope by a value the client sends (such as a request header or query parameter); always derive the scope from the authenticated user or server-side execution frame.
- Returning `undefined` reads every row; write a scope that fails closed so a missing scope key narrows to nothing.
- **Read verbs only:** `create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, and `restoreBy` do **not** call `getBaseWhere`. A controller that must refuse a write outside its scope checks that in the verb or in an authorization strategy.
- `findById` routes through `repository.findOne` with `{ and: [baseWhere, { id }] }`; an out-of-scope ID returns `{ count: 0, data: null }`, identical to a missing row.
- Public (not `protected`) to avoid TypeScript error TS4094 on generated controller declarations.

## `ICRUDControllerOptions`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `repository` | `TClass<IRepository>` | required | Repository class (its `@repository({ model })` drives schemas and ID type). |
| `isStrict` | `{ path?: boolean; requestSchema?: boolean }` | `{ path: true, requestSchema: true }` | `isStrict.path` has no effect once mounted (app `path.isStrict` wins); `isStrict.requestSchema` enables strict query validation. |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | `undefined` | Default authentication for listed routes unless overridden per route. |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | `undefined` | Default authorization for listed routes unless overridden per route. |
| `routes` | `TCRUDRoutes<InstanceType<Repository>>` | `undefined` | Routes to generate: `true` for defaults or a customization object. |

- `CRUDControllerFactory.build()` registers constructor parameter `0` automatically via `CRUDControllerFactory.registerRepositoryInjection({ target, factoryName, repositoryName })`, so subclasses need no constructor. A subclass declaring its own `@inject` at index `0` overrides it. A repository class without `@repository({ model })` throws `[CRUDControllerFactory.build] Cannot resolve the entity | repository: <Name> | declare it with @repository({ model })`.
- `this.repository` and generated handler row types come from `$inferData` and `$inferPersist` via `TRepositoryDataObject` and `TRepositoryPersistObject`.
- Generated routes run in `bindDefaultRoutes()` **after** your subclass's `binding()`, so custom static routes (like `GET /featured`) win over generated parameter routes (like `GET /{id}`). Do not call `super.binding()`.
- To write a custom controller factory, call `CRUDControllerFactory.registerRepositoryInjection({ target, factoryName, repositoryName })`. `target` must be a concrete class (`TClass<unknown>`); bare functions and abstract classes are refused, and an empty `repositoryName` throws a message naming `factoryName`. Both `CRUDControllerFactory.build()` and `SearchControllerFactory.build()` use this helper.

```typescript
import { CRUDControllerFactory } from '@venizia/ignis';

CRUDControllerFactory.registerRepositoryInjection({
  target: GeneratedController,
  factoryName: 'defineReportController',
  repositoryName: ReportRepository.name,
});
```

- `SearchControllerFactory.build()` differs in two ways: `routes` entries use `TToggle` (`{ search: { use: true } }`), and `authenticate` is required. See [Search Controller Factory](/guides/core-concepts/persistent/search-typesense#search-controller-factory).

## Route Customization

Each route in `routes` accepts `true` or a `TCustomizableRouteConfig` object:

| Route | Customizable Fields |
| --- | --- |
| `count`, `find`, `findOne` | `query`, `headers`, `response` |
| `findById` | `query`, `headers`, `params`, `response` |
| `create` | `headers`, `body`, `response` |
| `updateById` | `headers`, `params`, `body`, `response` |
| `updateBy` | `query`, `headers`, `body`, `response` |
| `deleteById`, `restoreById` | `headers`, `params`, `response` |
| `deleteBy`, `restoreBy` | `query`, `headers`, `response` (`deleteBy` body: optional `{ where }`) |

## Auth Resolution Priority

Authentication:

1. Route `authenticate: { skip: true }` (public; ignores controller default)
2. Route `authenticate: { strategies, mode? }` (overrides controller default)
3. Controller `authenticate`
4. Neither (public)

An `authenticate` object resolving to no strategies (for example `strategies: []`) stops the boot.

Authorization:

1. Route `authenticate: { skip: true }` (skips authorization too)
2. Route `authorize: { skip: true }`
3. Route `authorize: { ... }` (overrides controller default)
4. Controller `authorize`

> [!WARNING]
> A controller-level `authorize` with action `read` cannot apply to any listed write route (`create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`). `CRUDControllerFactory.build()` throws `[CRUDControllerFactory.build] Write routes would inherit a read-only authorize` unless each listed write route declares its own `authorize` (a spec, an array, or `{ skip: true }`), sets `authenticate: { skip: true }`, or is left out of `routes`.

## Examples

### Auth and Per-Route Overrides

```typescript
import { z } from '@hono/zod-openapi';
import { Authentication, controller, CRUDControllerFactory } from '@venizia/ignis';
import { OrderRepository } from '../repositories';

const CreateOrderSchema = z.object({
  item: z.string().min(1),
  quantity: z.number().int().positive(),
});

const PublicOrderSchema = z.object({
  id: z.string(),
  item: z.string(),
  quantity: z.number(),
});

@controller({ path: '/orders' })
export class OrderController extends CRUDControllerFactory.build({
  repository: OrderRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  authorize: { action: 'read', resource: 'orders' },
  routes: {
    find: {
      authenticate: { skip: true },
      response: { schema: z.array(PublicOrderSchema) },
    },
    create: {
      authorize: { action: 'write', resource: 'orders' },
      request: { body: CreateOrderSchema },
      response: { schema: PublicOrderSchema },
    },
    updateById: { authorize: { action: 'write', resource: 'orders' } },
    deleteById: { authorize: { action: 'write', resource: 'orders' } },
  },
}) {}
```

### Overriding a Generated Method

```typescript
import type { TRouteContext } from '@venizia/ignis';
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';
import { ItemRepository } from '../repositories';

@controller({ path: '/items' })
export class ItemController extends CRUDControllerFactory.build({
  repository: ItemRepository,
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    deleteById: true,
  },
}) {
  override async create(opts: { context: TRouteContext }) {
    this.logger.for('create').info('Creating item');

    return super.create(opts);
  }
}
```

## Bulk Operations and `x-request-count`

- Bulk `updateBy` and `deleteBy` require a non-empty `where` in either the query string or the JSON body (`400 Bad Request` if present in neither or both).
- In a `PATCH /` body, `where` is reserved and never written to rows.
- Overrides read the condition with `this.resolveBulkWhere({ context, where: { fromQuery, fromBody } })`.
- Generated routes use `normalizeCountData()` so `x-request-count: false` omits the `{ count, data }` envelope while keeping `x-response-count`.

## See Also

- [REST Controllers Reference](../controllers.md) - Controller lifecycle and transport system
- [Route Definitions and Responses](./route-definitions.md) - `respond()`, extras, and list headers
- [Controller Types](./key-types.md) - `TRouteAuthConfig`, `TCustomizableRouteConfig`, `TCRUDRoutes`
- [Repositories Reference](../repositories/) - `DefaultCRUDRepository` and `SoftDeletableRepository`
