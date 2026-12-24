# API Usage Examples

Every IGNIS HTTP endpoint connects four pieces: a typed route config, a controller, a service for business rules, and a repository for data access. This page collects copy-ready patterns for each piece.

## Route Configs and Controllers

Define route configs in a shared `definitions.ts` file next to the controller using `satisfies Record<string, IAuthRouteConfig>` and `HTTP.Methods.*`. Using `satisfies` validates every key against `IAuthRouteConfig` at definition time while keeping exact literal types for `context.req.valid(...)`.

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  AuthorizationActions,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

export const RouteConfigs = {
  GET_STATUS: {
    method: HTTP.Methods.GET,
    path: '/status',
    responses: OpenAPIResponse.json({
      description: 'Public health status',
      schema: z.object({ ok: z.boolean() }),
    }),
  },
  CREATE_ITEM: {
    method: HTTP.Methods.POST,
    path: '/items',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: { action: AuthorizationActions.CREATE, resource: 'item' },
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Item payload',
        schema: z.object({ name: z.string().min(1), quantity: z.number().int().positive() }),
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Created item',
      schema: z.object({ id: z.string(), name: z.string(), quantity: z.number() }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;
```

> [!WARNING] Public and auth-only routes
> A route without `authenticate` (like `GET_STATUS` above) is public. Adding `authenticate` without `authorize` lets any signed-in user reach the route, so pair it with `authorize` or row access scopes whenever access depends on roles or ownership.

### Binding Routes in `binding()` (Recommended)

Use `bindRoute({ configs }).to({ handler })` inside `binding()`. TypeScript infers the handler's `context` directly from `configs`, so `context.req.valid('json')` needs no type argument.

```typescript
import { BaseRESTController, controller } from '@venizia/ignis';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers';
import { RouteConfigs } from './definitions';

@controller({ path: '/items' })
export class ItemController extends BaseRESTController {
  constructor() {
    super({ scope: ItemController.name });
  }

  override binding(): TValueOrPromise<void> {
    this.bindRoute({ configs: RouteConfigs.GET_STATUS }).to({
      handler: (context) => {
        return context.json({ ok: true }, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({ configs: RouteConfigs.CREATE_ITEM }).to({
      handler: (context) => {
        const body = context.req.valid('json');

        return context.json(
          { id: crypto.randomUUID(), name: body.name, quantity: body.quantity },
          HTTP.ResultCodes.RS_2.Created,
        );
      },
    });
  }
}
```

`this.defineRoute({ configs, handler })` does the same in a single call. If you prefer method decorators (`@get`, `@post`), annotate the parameter with `TContextOf<typeof RouteConfigs.CREATE_ITEM>` so `context.req.valid('json')` stays typed:

```typescript
import { BaseRESTController, controller, post, type TContextOf } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { RouteConfigs } from './definitions';

@controller({ path: '/items' })
export class DecoratedItemController extends BaseRESTController {
  constructor() {
    super({ scope: DecoratedItemController.name });
  }

  override binding(): void {}

  @post({ configs: RouteConfigs.CREATE_ITEM })
  createItem(context: TContextOf<typeof RouteConfigs.CREATE_ITEM>) {
    const body = context.req.valid('json');

    return context.json(
      { id: crypto.randomUUID(), name: body.name, quantity: body.quantity },
      HTTP.ResultCodes.RS_2.Created,
    );
  }
}
```

### Auto-Generated CRUD Controller

For standard entities, `CRUDControllerFactory.build()` generates only the routes you list. Any route omitted from `routes` does not exist.

```typescript
import {
  Authentication,
  AuthorizationActions,
  controller,
  CRUDControllerFactory,
  CRUDRoutes,
} from '@venizia/ignis';
import { Configuration } from '#src/models';
import { ConfigurationRepository } from '#src/repositories';

const ConfigurationCRUDController = CRUDControllerFactory.build({
  repository: ConfigurationRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: {
    ...CRUDRoutes.READ,
    create: {
      authorize: { action: AuthorizationActions.CREATE, resource: Configuration.AUTHORIZATION_SUBJECT },
    },
    updateById: {
      authorize: { action: AuthorizationActions.UPDATE, resource: Configuration.AUTHORIZATION_SUBJECT },
    },
    deleteById: {
      authorize: { action: AuthorizationActions.DELETE, resource: Configuration.AUTHORIZATION_SUBJECT },
    },
  },
});

@controller({ path: '/configurations' })
export class ConfigurationController extends ConfigurationCRUDController {}
```

Omitting `authenticate` leaves every listed CRUD route public. Above, `CRUDRoutes.READ` carries `authenticate` without `authorize`, so any signed-in user can read every configuration record unless row access scopes or `authorize` restrict it. If every controller-level `authorize` spec uses `action: AuthorizationActions.READ`, `CRUDControllerFactory.build()` throws at startup if any listed write route (`create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`) does not declare its own `authorize` (or `authenticate: { skip: true }` / `authorize: { skip: true }`).

## Server-Side Rendering (JSX)

Use `defineJSXRoute` with `OpenAPIResponse.html` to return server-rendered HTML from a REST controller:

```tsx
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/pages' })
export class PageController extends BaseRESTController {
  constructor() {
    super({ scope: PageController.name });
  }

  override binding(): void {
    // Public route: add `authenticate` if this page is restricted.
    this.defineJSXRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/welcome',
        description: 'Welcome page',
        responses: OpenAPIResponse.html({ description: 'HTML welcome page' }),
      },
      handler: (context) => {
        const title = 'Welcome to IGNIS';

        return context.html(
          <html>
            <head>
              <title>{title}</title>
            </head>
            <body>
              <h1>{title}</h1>
            </body>
          </html>,
        );
      },
    });
  }
}
```

## Custom Middleware

Wrap Hono's `defineMiddleware` inside a class static method. Apply it globally on the application server or to one controller via `this.getRouter().use('*', ...)`.

```typescript
import { BaseHelper } from '@venizia/ignis-helpers';
import type { MiddlewareHandler } from 'hono';
import { defineMiddleware } from 'hono/handler';

export class RequestTimingMiddleware {
  static create(): MiddlewareHandler {
    const helper = new BaseHelper({ scope: RequestTimingMiddleware.name });

    return defineMiddleware(async (context, next) => {
      const start = performance.now();
      await next();
      const durationMs = (performance.now() - start).toFixed(2);

      helper.logger
        .for('handle')
        .info('%s %s | status: %d | took: %sms', context.req.method, context.req.path, context.res.status, durationMs);
    });
  }
}
```

Apply controller-scoped middleware inside `binding()` before registering routes:

```typescript
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

const DashboardRoutes = {
  GET_DASHBOARD: {
    method: HTTP.Methods.GET,
    path: '/dashboard',
    responses: OpenAPIResponse.json({ schema: z.object({ ok: z.boolean() }) }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/admin' })
export class AdminController extends BaseRESTController {
  constructor() {
    super({ scope: AdminController.name });
  }

  override binding(): void {
    // Runs before every route in this controller; add `authenticate` and `authorize` on routes too.
    this.getRouter().use('*', RequestTimingMiddleware.create());

    this.bindRoute({ configs: DashboardRoutes.GET_DASHBOARD }).to({
      handler: (context) => {
        return context.json({ ok: true }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

> [!NOTE] In-process middleware state
> Do not store rate-limit counters or session caches in a plain in-memory `Map` in production. Each replica tracks its own `Map`, counts reset on restart, and an unbounded `Map` grows until the process runs out of memory. Back shared limits with Redis.

## Repositories and Batch Writes

PostgreSQL repositories extend `DefaultCRUDRepository`. Inject them by class with `@inject({ target: ConfigurationRepository })`, or resolve them from the application container with `this.get({ target: ConfigurationRepository })`.

```typescript
import { ConfigurationRepository } from '#src/repositories';

// Inside a service or application hook with `configurationRepository`:
const single = await configurationRepository.findOne({
  filter: { where: { code: 'CODE_1' } },
});

// Always set `limit`: without one, `find()` returns at most 10 rows (the model can set another default).
const records = await configurationRepository.find({
  filter: {
    where: { code: 'CODE_2' },
    fields: { id: true, code: true, createdBy: true },
    limit: 100,
    include: [{ relation: 'creator' }],
  },
});

const created = await configurationRepository.create({
  data: { code: 'NEW_CODE', group: 'SYSTEM', dataType: 'TEXT', tValue: 'hello' },
});

if (created.data) {
  await configurationRepository.updateById({
    id: created.data.id,
    data: { tValue: 'updated' },
  });

  await configurationRepository.deleteById({ id: created.data.id });
}
```

Writes return `{ count, data }`, and `shouldReturn` defaults to `true`. Pass `options: { shouldReturn: false }` to skip the `RETURNING` round-trip when you only need `count` (`data` is `null`).

### Bulk Operations

`updateBy` and `deleteBy` refuse an empty `where` by default so a missing condition cannot wipe a table.

```typescript
// Bulk create
await userRepository.createAll({
  data: [
    { name: 'Alice', email: 'alice@example.com' },
    { name: 'Bob', email: 'bob@example.com' },
  ],
});

// Bulk update with a condition
await userRepository.updateBy({
  where: { status: 'INACTIVE', lastLoginAt: { lt: new Date('2024-01-01') } },
  data: { status: 'ARCHIVED' },
});

// Bulk delete without RETURNING
const purged = await sessionRepository.deleteBy({
  where: { expiresAt: { lt: new Date() } },
  options: { shouldReturn: false },
});
```

Passing `options: { force: true }` allows an empty `where: {}`. The model's default filter and row access scope still apply; on a model with neither, `force: true` modifies every row in the table.

## Services and Dependency Injection

Keep business rules and multi-repository orchestration in services. Inject dependencies by class with `@inject({ target })` and pass inputs as an options object `opts`.

```typescript
import { BaseService, inject, service } from '@venizia/ignis';
import { OrderRepository, UserRepository } from '#src/repositories';

@service()
export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private userRepository: UserRepository,

    @inject({ target: OrderRepository })
    private orderRepository: OrderRepository,
  ) {
    super({ scope: UserService.name });
  }

  async getUserWithOrders(opts: { userId: string; limit?: number }) {
    const { userId, limit = 50 } = opts;
    // Filtering by caller-supplied userId does NOT authorize access; pair the route with authorize or row access scopes.
    const user = await this.userRepository.findById({ id: userId });

    if (!user) {
      return null;
    }

    const orders = await this.orderRepository.find({
      filter: { where: { userId }, limit },
    });

    return { ...user, orders };
  }

  async deactivateUser(opts: { userId: string }) {
    const { userId } = opts;

    return this.userRepository.runInTransaction({
      execute: async ({ transaction }) => {
        await this.orderRepository.updateBy({
          where: { userId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
          options: { transaction, shouldReturn: false },
        });

        return this.userRepository.updateById({
          id: userId,
          data: { status: 'INACTIVE' },
          options: { transaction },
        });
      },
    });
  }
}
```

## Catalogued Errors and Transactions

Define domain errors in a shared catalog (`TErrorDefinition`) and throw them with `getError({ error })`. Never type ad-hoc message codes inline at throw sites.

```typescript
import {
  BaseRESTController,
  controller,
  get,
  inject,
  type TContextOf,
} from '@venizia/ignis';
import {
  ErrorScopes,
  getError,
  HTTP,
  type TErrorDefinition,
} from '@venizia/ignis-helpers';
import { UserService } from '#src/services';
import { UserRouteConfigs } from './definitions';

export const UserErrors = {
  NOT_FOUND: {
    statusCode: HTTP.ResultCodes.RS_4.NotFound,
    category: ErrorScopes.BUSINESS,
    message: { text: 'User not found', code: 'server.core.user.find.not_found' },
  },
} satisfies Record<string, TErrorDefinition>;

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService })
    private userService: UserService,
  ) {
    super({ scope: UserController.name });
  }

  override binding(): void {}

  @get({ configs: UserRouteConfigs.GET_USER_WITH_ORDERS })
  async getUserWithOrders(context: TContextOf<typeof UserRouteConfigs.GET_USER_WITH_ORDERS>) {
    // Filtering by caller-supplied id does NOT authorize access; enforce authorize in UserRouteConfigs or row access scopes.
    const { id } = context.req.valid('param');
    const result = await this.userService.getUserWithOrders({ userId: id });

    if (!result) {
      throw getError({
        error: UserErrors.NOT_FOUND,
        message: { args: { id } },
      });
    }

    return context.json(result, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

`getError()` defaults to status `400` and code `core.system_error` when called with a plain string message. Every error response exposes `{ statusCode, message, normalized: { text, code, args }, requestId, details }` - read `normalized.code` on the client. Test caught errors with `ApplicationError.isApplicationError(error)` instead of `instanceof`.

### Multi-Repository Transactions

Wrap multi-step writes in `runInTransaction` and pass `options: { transaction }` to every call inside `execute`:

```typescript
const order = await this.orderRepository.runInTransaction({
  execute: async ({ transaction }) => {
    const { data: created } = await this.orderRepository.create({
      data: { ...orderData, status: 'PENDING' },
      options: { transaction },
    });

    await this.inventoryService.decrementStock({ items, transaction });

    return created;
  },
});
```

When any call inside `execute` throws, `runInTransaction` rolls back and rethrows the original error to the global error handler. No `try`/`catch` is needed.

## See Also

- [Architectural Patterns](./architectural-patterns) - Boot lifecycle, components, and DI wiring
- [Data Modeling](./data-modeling) - Tables, enrichers, relations, and migrations
- [Error Handling](./error-handling) - Error catalogs, formatting, and logging
