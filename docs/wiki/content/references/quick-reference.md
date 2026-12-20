---
title: Quick Reference Card
description: Single-page cheat sheet for IGNIS classes, decorators, imports, and common patterns
---

# Quick Reference Card

A single-page cheat sheet for the most used classes, decorators, imports, and patterns in IGNIS.

## Core Classes

### `BaseApplication`

```typescript
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis';
import { BaseApplication } from '@venizia/ignis';
import type { TValueOrPromise } from '@venizia/ignis-helpers';

export const appConfigs: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 3000,
  // Required. An empty string mounts the application at the root.
  path: { base: '/', isStrict: false },
};

class MyApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'my-app', version: '0.0.0', description: 'My IGNIS application' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

const application = new MyApplication({ scope: 'MyApplication', config: appConfigs });
application.init();
await application.start();
```

The constructor takes `{ scope, config }`. `config.path.base` must be a string; the constructor throws immediately when it is missing or another type.

- `init()` - Registers core bindings; call once before `start()`.
- `initialize()` - Runs the boot sequence (`start()` calls it automatically).
- `start()` - Initializes, sets up middlewares, and binds the socket.
- `stop()` - Runs post-stop hooks, stops the server, and closes every datasource (even if stopping the server throws).

### `BaseRESTController`

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import { BaseRESTController, controller, get, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UserRoutes = {
  GET_BY_ID: {
    path: '/{id}',
    method: 'get',
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  } satisfies IAuthRouteConfig,
};

@controller({ path: '/users' })
class UserController extends BaseRESTController {
  constructor() {
    super({ scope: UserController.name });
  }

  override binding() {}

  @get({ configs: UserRoutes.GET_BY_ID })
  getUser(context: TContextOf<typeof UserRoutes.GET_BY_ID>) {
    const { id } = context.req.valid('param');

    return context.json({ id, name: 'John' }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Key properties: `this.router` (`OpenAPIHono`), `this.path` (controller base path), `this.logger` (scoped logger).

### `BaseGRPCController`

```typescript
import { create } from '@bufbuild/protobuf';
import { BaseGRPCController, controller, ControllerTransports, unary } from '@venizia/ignis';
import type { SayHelloRequest } from '../generated/greeter/v1/greeter_pb';
import { GreeterService, SayHelloResponseSchema } from '../generated/greeter/v1/greeter_pb';

@controller({ path: '/grpc', transport: ControllerTransports.GRPC, service: GreeterService })
class GreeterController extends BaseGRPCController {
  constructor() {
    super({ scope: GreeterController.name, path: '/grpc' });
  }

  override binding() {}

  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest }) {
    return create(SayHelloResponseSchema, { message: `Hello, ${opts.request.name}!` });
  }
}
```

### `BaseService`

```typescript
import { BaseService, inject } from '@venizia/ignis';
import { UserRepository } from '../repositories';

class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository }) private userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  async getUser(id: string) {
    this.logger.info('Getting user | id: %s', id);

    return this.userRepository.findById({ id });
  }
}
```

### `DefaultCRUDRepository`

```typescript
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { PostgresDataSource } from '../datasources';
import type { userTable } from '../models';
import { User } from '../models';

@repository({ model: User, dataSource: PostgresDataSource })
class UserRepository extends DefaultCRUDRepository<typeof userTable> {
  // No constructor needed: dataSource is auto-injected from @repository
}
```

- `find({ filter })` - Returns matching rows as `T[]`.
- `findById({ id })` - Finds one row by ID.
- `findOne({ filter })` - Finds the first matching row.
- `count({ where })` - Counts rows (`where` is required).
- `create({ data })` - Creates one row, returns `{ count, data }`.
- `createAll({ data })` - Creates multiple rows, returns `{ count, data[] }`.
- `updateById({ id, data })` - Updates one row by ID.
- `deleteById({ id })` - Deletes one row by ID.

### Model

```typescript
import { model } from '@venizia/ignis';
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('users', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
```

Key static properties:

- `getTableConfig()` - Drizzle's table config (SQL name, and the schema on PostgreSQL), read off the table.
- `schema` - The Drizzle table.
- `relations` - Relations resolver, built from the `relations` option (`one` and `many`).
- `AUTHORIZATION_SUBJECT` - The `string` an authorization rule names the model by (`@model` setting `authorize.principal`, else the class name).

`BaseEntity` (an alias of `BaseRelationalEntity`) is the base class for hand-written models. New code uses `ModelFactory.defineEntity`.

## Route Decorators

### HTTP Methods

| Decorator | HTTP Method | Example |
| --- | --- | --- |
| `@get()` | GET | `@get({ configs: UserRoutes.GET_BY_ID })` |
| `@post()` | POST | `@post({ configs: UserRoutes.CREATE })` |
| `@put()` | PUT | `@put({ configs: UserRoutes.REPLACE })` |
| `@patch()` | PATCH | `@patch({ configs: UserRoutes.UPDATE })` |
| `@del()` | DELETE | `@del({ configs: UserRoutes.DELETE })` |

### RPC Method Decorators (gRPC)

| Decorator | RPC Type | Example |
| --- | --- | --- |
| `@rpc()` | Generic | `@rpc({ configs: { name: 'myMethod', method: 'unary' } })` |
| `@unary()` | Unary | `@unary({ configs: { name: 'sayHello' } })` |
| `@serverStream()` | Server streaming | `@serverStream({ configs: { name: 'listItems' } })` |
| `@clientStream()` | Client streaming | `@clientStream({ configs: { name: 'uploadData' } })` |
| `@bidiStream()` | Bidirectional | `@bidiStream({ configs: { name: 'chat' } })` |

Bidirectional streaming requires the [native gRPC port](/guides/core-concepts/grpc/call-kinds).

## Filters

Every query takes a `filter` object with `where`, `fields`, `order`, `limit`, `offset`, and `include`:

```typescript
const posts = await postRepository.find({
  filter: {
    where: {
      and: [{ published: true }, { status: { in: ['active', 'pending'] } }],
    },
    fields: ['id', 'title', 'authorId'],
    order: ['createdAt DESC'],
    limit: 10,
    offset: 0,
    include: [
      { relation: 'author' },
      { relation: 'comments', scope: { where: { approved: true }, limit: 5 } },
    ],
  },
});
```

For the full list of comparison, null, list, range, pattern-matching, logical, array, and JSON path operators, see [Filter Operators Quick Reference](/references/base/filter-system/quick-reference).

## Dependency Injection

Prefer `@inject({ target })` for class bindings. Use `@inject({ key })` for non-class bindings (configs, providers, custom keys).

```typescript
import { BaseRESTController, inject } from '@venizia/ignis';
import { UserService } from '../services';

class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService }) private userService: UserService,
  ) {
    super({ scope: UserController.name, path: '/users' });
  }

  override binding() {}
}
```

> [!WARNING] Import `Container` from `@venizia/ignis`
> Always import `Container` from `@venizia/ignis` (or `@venizia/ignis-kernel`), not `@venizia/ignis-inversion`, so it binds the shared `MetadataRegistry.getInstance()`.

## Common Imports

```typescript
// Core framework
import {
  BaseApplication,
  BaseRESTController,
  BaseGRPCController,
  BaseService,
  BindingNamespaces,
  Container,
  ControllerTransports,
  OpenAPIResponse,
  OpenAPISchema,
  Statuses,
  api,
  controller,
  del,
  get,
  inject,
  model,
  patch,
  post,
  put,
  repository,
  bidiStream,
  clientStream,
  rpc,
  serverStream,
  unary,
} from '@venizia/ignis';
import { DefaultCRUDRepository, ModelFactory } from '@venizia/ignis-connectors/postgres';

// Helpers
import {
  CredentialHash,
  Hash,
  HashAlgorithms,
  HTTP,
  LoggerFactory,
  RedisSingleHelper,
  SequentialQueueHelper,
} from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import { CronHelper } from '@venizia/ignis-helpers/cron';
```

`BunS3Helper` reaches MinIO over the S3 API (`endpoint` plus path-style addressing) and supports presigned URLs, tagging, and byte ranges.

`Hash` handles synchronous message digests and HMACs (never passwords; use `CredentialHash` for passwords):

```typescript
import { Hash, HashAlgorithms } from '@venizia/ignis-helpers';

const digest = Hash.withAlgorithm(HashAlgorithms.SHA256).digest({ message: 'payload' });
const signature = Hash.withAlgorithm(HashAlgorithms.SHA256).hmac({
  message: 'payload',
  secret: 'my-secret',
});
```

## OpenAPI Responses

### JSON Response

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import { get, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const Routes = {
  GET_USER: {
    path: '/users/{id}',
    method: 'get',
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({
      description: 'User data',
      schema: z.object({
        id: z.string(),
        name: z.string(),
        email: z.string().email(),
      }),
    }),
  } satisfies IAuthRouteConfig,
};

@get({ configs: Routes.GET_USER })
getUser(context: TContextOf<typeof Routes.GET_USER>) {
  const { id } = context.req.valid('param');

  return context.json(
    { id, name: 'John', email: 'john@example.com' },
    HTTP.ResultCodes.RS_2.Ok,
  );
}
```

### HTML Response

```typescript
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import { get, OpenAPIResponse } from '@venizia/ignis';

const DashboardRoutes = {
  HOME: {
    path: '/dashboard',
    method: 'get',
    responses: OpenAPIResponse.html({ description: 'Dashboard page' }),
  } satisfies IAuthRouteConfig,
};

@get({ configs: DashboardRoutes.HOME })
getDashboard(context: TContextOf<typeof DashboardRoutes.HOME>) {
  return context.html(<DashboardPage />);
}
```

## Status Codes

```typescript
import { Statuses } from '@venizia/ignis';

const { data: order } = await orderRepository.create({
  data: { items: [], status: Statuses.PENDING },
});

await orderRepository.updateById({
  id: order.id,
  data: { status: Statuses.COMPLETED },
});

if (Statuses.isActive(order.status) || Statuses.isCompleted(order.status)) {
  // handle phase
}
```

| Status | Value | Category |
| --- | --- | --- |
| `UNKNOWN` / `DRAFT` | `'000_UNKNOWN'` / `'001_DRAFT'` | Initial |
| `PENDING` | `'103_PENDING'` | Pending |
| `ACTIVATED` / `RUNNING` | `'201_ACTIVATED'` / `'202_RUNNING'` | Active |
| `SUCCESS` / `COMPLETED` / `CONFIRMED` | `'302_SUCCESS'` / `'303_COMPLETED'` / `'305_CONFIRMED'` | Completed |
| `SUSPENDED` / `ARCHIVED` / `REFUNDED` | `'402_SUSPENDED'` / `'405_ARCHIVED'` / `'408_REFUNDED'` | Inactive |
| `FAIL` / `CANCELLED` / `DELETED` | `'500_FAIL'` / `'505_CANCELLED'` / `'506_DELETED'` | Failed |

See [Statuses - Full Reference](/references/utilities/statuses-reference) for all 43 codes.

## Built-in Middlewares

`BaseApplication.registerDefaultMiddlewares()` installs these automatically during `initialize()` (see [Middlewares Reference](/references/base/middlewares) for the exact 10-step order):

| Middleware / Helper | Exported from `@venizia/ignis` | Purpose |
| --- | --- | --- |
| `RequestFrameMiddleware` | Yes | Opens a scoped execution frame for every request. |
| `Cors` | No (via `configs.middlewares.cors`) | Installs Hono `cors()` before early exits. |
| `requestId` | No (Hono built-in) | Assigns a request ID via `generateRequestId()`. |
| `BodyLimits` | Yes | Default 5 MiB limit and per-route overrides (`BodyLimits.route`, `BodyLimits.stream`). |
| `notFoundLogger` | Yes | Logs final unrouted `404` responses at `warn` level. |
| `methodNotAllowed` | No (Hono built-in) | Returns `405` with `Allow` header. |
| `AppErrorMiddleware` | No (`BaseAppErrorMiddleware` exported) | Global `onError` handler. |
| `notFoundHandler` | Yes | JSON `404` response for unmatched routes. |
| `RequestSpyMiddleware` | No (`REQUEST_ID_KEY` exported) | Request and response logging with timing. |
| `EmojiFaviconMiddleware` | Yes | Serves an emoji SVG on `/favicon.ico`. |

You do not wire these. Change the favicon with `configs.favicon` and the error wrapper with `configs.error.rootKey` instead of registering them again.

The application has no `use`, `onError` or `notFound` members. Pass `cors` and `bodyLimit` in the constructor `config.middlewares`, and register any other Hono middleware on `this.getServer()` inside `setupMiddlewares()`:

```typescript
import { BaseApplication } from '@venizia/ignis';
import { compress } from 'hono/compress';

class MyApplication extends BaseApplication {
  // ...getAppInfo and the other lifecycle hooks

  setupMiddlewares() {
    this.getServer().use(compress());
  }
}

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: { cors: { enable: true, origin: ['https://app.example.com'] } },
  },
});
```

## Controller to Service to Repository Pattern

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import {
  BaseRESTController,
  BaseService,
  controller,
  inject,
  OpenAPIResponse,
  post,
  repository,
} from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { CredentialHash, HTTP } from '@venizia/ignis-helpers';
import { PostgresDataSource } from '../datasources';
import type { userTable } from '../models';
import { User } from '../models';

type CreateUserDto = { name: string; email: string; password: string };

const UserRoutes = {
  CREATE: {
    path: '/',
    method: 'post',
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'User data',
        schema: z.object({
          name: z.string(),
          email: z.string().email(),
          password: z.string(),
        }),
      }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Created]: { description: 'Created' },
    },
  } satisfies IAuthRouteConfig,
};

@repository({ model: User, dataSource: PostgresDataSource })
class UserRepository extends DefaultCRUDRepository<typeof userTable> {}

class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository }) private userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  async create(data: CreateUserDto) {
    // Use CredentialHash (argon2id) for passwords, never Hash.
    const hashedPassword = await CredentialHash.create({ password: data.password });

    return this.userRepository.create({
      data: {
        ...data,
        password: hashedPassword,
      },
    });
  }
}

@controller({ path: '/users' })
class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService }) private userService: UserService,
  ) {
    super({ scope: UserController.name });
  }

  override binding() {}

  @post({ configs: UserRoutes.CREATE })
  async createUser(context: TContextOf<typeof UserRoutes.CREATE>) {
    const data = context.req.valid('json');

    return context.json(
      await this.userService.create(data),
      HTTP.ResultCodes.RS_2.Created,
    );
  }
}
```

## See Also

- [Base Abstractions](./base/) - Complete API reference.
- [Filter Operators Quick Reference](/references/base/filter-system/quick-reference) - Full operator catalog.
- [Components](/extensions/components/) - Pre-built components.
- [Helpers](/extensions/helpers/) - Infrastructure helpers.
- [Utilities](./utilities/) - Static utility classes.
- [Getting Started](/guides/) - Tutorials and walkthroughs.
- [Architectural Patterns](/best-practices/architectural-patterns) - Production architecture.
- [Security Guidelines](/best-practices/security-guidelines) - Security practices.
