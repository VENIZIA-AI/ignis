---
title: CRUD Controller Factory
description: Reference for CRUDControllerFactory.build, default request bodies, getBaseWhere, customization, auth priority, and bulk operations
difficulty: intermediate
---

# CRUD Controller Factory

`CRUDControllerFactory.build()` generates a typed `BaseRESTController` subclass from a `@repository` class. Entity, schemas, and ID type come from `@repository({ model })`.

## `CRUDControllerFactory.build(opts)`

Only routes listed in `routes` are registered. There is no `enabled`, `enabledRoutes`, or `readonly` option. Set the controller path with `@controller({ path })`.

| Route Name | Method | Path | Behavior |
| --- | --- | --- | --- |
| `count` | `GET` | `/count` | Count records matching `where`. |
| `find` | `GET` | `/` | List records (omitted `limit` defaults to 10; max 1000; relation `limit` has no ceiling). |
| `findById` | `GET` | `/{id}` | Find one record by ID. |
| `findOne` | `GET` | `/find-one` | Find the first record matching a filter. |
| `create` | `POST` | `/` | Create a record. |
| `updateById` | `PATCH` | `/{id}` | Partially update one record by ID. |
| `updateBy` | `PATCH` | `/` | Bulk update records matching `where`. |
| `deleteById` | `DELETE` | `/{id}` | Delete one record by ID. |
| `deleteBy` | `DELETE` | `/` | Bulk delete records matching `where`. |
| `restoreById` | `POST` | `/{id}/restore` | Clear `deletedAt` on a soft-deleted record. |
| `restoreBy` | `POST` | `/restore` | Restore soft-deleted records matching `where` in query. |

`CRUDRoutes.READ` lists `count`, `find`, `findById`, and `findOne`. Restore routes require a repository with both `restoreById` and `restoreBy` (otherwise types and `build()` reject them) and check the model's `UPDATE` scope. There is no generated route that lists deleted rows.

> [!WARNING] By-id validation and path parameter coercion
> `findById` refuses any non-scalar `id` (anything other than `string`, `number`, `bigint`, `null`, or `undefined`, such as objects, arrays, or booleans) with HTTP `400` and code `core.repository.id.validate.not_scalar` (`RepositoryErrors.ID_NOT_SCALAR`) before any query; the message never repeats the value. An `id` of `undefined` runs no query and returns HTTP `200` with `{ count: 0, data: null }` (or `null` when `x-request-count: false`), even when `getBaseWhere` is overridden. `OpenAPISchema.idParams({ idType: 'number' })` coerces string path parameters (`ZodCoercedNumber<unknown>`), where `''` and `' '` coerce to `0`, `'0x10'` to `16`, and `'1.5'` to `1.5`.

## Default request bodies

Write routes omit keys marked server-stamped by `@model` `settings.properties.stamped` (defaulting to `AuditFields.values()`: `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt`, `deletedAt`):

| Route | Default Request Body |
| --- | --- |
| `create` | Insert schema without stamped keys. |
| `updateById` | Update schema without stamped keys and without `id`. |
| `updateBy` | Same as `updateById`, plus optional `where`. |

- Absent keys are ignored. A search collection keeping a required `createdAt` declares `properties: { stamped: [] }`.
- Refined schemas with none of the omitted keys stay intact. Refined schemas containing an omitted key, and any transformed schema, throw in `build()` naming `routes.<route>.request.body`.
- Sent stamped keys are stripped silently on normal Zod objects, or rejected with `422` on `z.strictObject`. A custom `routes.<route>.request.body` replaces the default without automatic stripping.
- An update left with no writable fields returns `400` (`core.request.nothing_to_update`).

## `getBaseWhere({ context })`

Override `getBaseWhere` to narrow every **read** route (tenant, owner, or status). Default returns `undefined`. Public (not `protected`) to avoid TypeScript error TS4094 on generated controller declarations.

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

    // Fail closed: no user reads nothing, never all rows.
    return { ownerId: user ? String(user.userId) : null };
  }
}
```

- Combines as `{ and: [baseWhere, requestWhere] }` (or `baseWhere` alone when `where` is omitted).
- Never scope by client-supplied headers or query parameters.
- Returning `undefined` reads every row; fail closed when a scope key is missing.
- **Read verbs only:** `create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, and `restoreBy` do **not** call `getBaseWhere`. Enforce write scoping in the verb override or an authorization strategy.
- `findById` delegates scoped reads to `repository.findOne` with `{ and: [baseWhere, { id }] }`; out-of-scope IDs return `{ count: 0, data: null }`.

## `ICRUDControllerOptions`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `repository` | `TClass<IRepository>` | required | Repository class decorated with `@repository({ model })`. |
| `isStrict` | `{ path?: boolean; requestSchema?: boolean }` | `{ path: true, requestSchema: true }` | `isStrict.path` is overridden by app `path.isStrict` once mounted; `requestSchema` toggles strict query validation. |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | `undefined` | Default authentication for listed routes. Omit for public routes. |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | `undefined` | Default authorization for listed routes. |
| `routes` | `TCRUDRoutes<InstanceType<Repository>>` | `undefined` | Routes to generate (`true` or a `TCustomizableRouteConfig`). |

- Parameter `0` is injected automatically via `CRUDControllerFactory.registerRepositoryInjection({ target, factoryName, repositoryName })`, so subclasses need no constructor. Missing `@repository({ model })` throws at `build()`.
- Generated routes bind in `bindDefaultRoutes()` after your `binding()`, so custom static routes (like `GET /featured`) win over generated `/{id}` routes. Do not call `super.binding()`.
- Custom controller factories can reuse `CRUDControllerFactory.registerRepositoryInjection({ target, factoryName, repositoryName })`; `target` must be a concrete class and `repositoryName` must be non-empty.

## Route Customization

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
2. Route `authenticate: { strategies, mode? }`
3. Controller `authenticate`
4. Neither (**public** - any caller reaches the route)

Authorization:
1. Route `authenticate: { skip: true }` (skips authorization too)
2. Route `authorize: { skip: true }`
3. Route `authorize: { ... }`
4. Controller `authorize`

> [!WARNING] Boot-time auth validation
> Only `{ skip: true }` turns authorization off. `authorize: []`, `{ skip: false }`, or an entry missing `action` or `resource` fails boot (`authorize names no spec`). Empty `authenticate.strategies` also fails boot. A controller-level `authorize` with action `read` (or an array where every spec has action `read`) cannot apply to any listed write route; `build()` throws `[CRUDControllerFactory.build] Write routes would inherit a read-only authorize` unless each write route sets its own `authorize`, `{ skip: true }`, or `authenticate: { skip: true }`.

A route that sets only `authenticate` (without `authorize` or `getBaseWhere`) allows any signed-in user to reach every record.

## Bulk Operations and `x-request-count`

- `updateBy` and `deleteBy` require a non-empty `where` in either query or JSON body (`400` if in neither or both). In `PATCH /`, `where` is reserved and never written to rows.
- Overrides read the condition with `this.resolveBulkWhere({ context, where: { fromQuery, fromBody } })`.
- `normalizeCountData()` omits `{ count, data }` when `x-request-count: false` while keeping `x-response-count`.

## Example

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
      // Public route: ignores controller authenticate and authorize.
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

## See also

- [REST Controllers Reference](../controllers.md)
- [Route Definitions and Responses](./route-definitions.md)
- [Controller Types](./key-types.md)
