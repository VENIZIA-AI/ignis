---
title: Quick Reference Card
description: Single-page cheat sheet for IGNIS core classes, surprising defaults, and safety guards.
---

# Quick Reference Card

Core skeletons and non-obvious defaults on one page. Use your editor for full export lists and constants.

## Application

```typescript
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis';
import { BaseApplication } from '@venizia/ignis';
import type { TValueOrPromise } from '@venizia/ignis-helpers';

export const appConfigs: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 3000,
  // Required. '' mounts at root.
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

- `config.path.base` must be a string; missing or wrong type throws in the constructor.
- `stop()` runs post-stop hooks, stops the server, and closes every datasource even if stopping the server throws.
- `BaseApplication` has no `use`, `onError`, or `notFound` members. Pass `cors` and `bodyLimit` in `config.middlewares`, and register other Hono middleware on `this.getServer()` inside `setupMiddlewares()`.
- `registerDefaultMiddlewares()` installs `RequestFrameMiddleware`, `Cors`, `requestId`, `BodyLimits` (default 5 MiB), `notFoundLogger`, `methodNotAllowed`, `AppErrorMiddleware`, `notFoundHandler`, `RequestSpyMiddleware`, and `EmojiFaviconMiddleware`. Configure `configs.favicon` and `configs.error.rootKey` instead of re-registering them.

## Model, repository, and ID guards

```typescript
import { model, repository } from '@venizia/ignis';
import type { TEntityObject } from '@venizia/ignis-connectors/postgres';
import {
  DefaultCRUDRepository,
  ModelFactory,
  PostgresIdEnricher,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { PostgresDataSource } from '../datasources';

export const userTable = pgTable('users', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {}
```

- Do not add a constructor to a repository decorated with `@repository`; `dataSource` is injected automatically.
- `count({ where })` requires `where`.
- **`find` limits:** omitted `limit` defaults to `10` (`DEFAULT_LIMIT`), capped at `1000` (`DEFAULT_MAX_LIMIT`). A request may send any `include` relation `limit` with **no ceiling**.
- **By-id non-scalar refusal (HTTP `400`):** `findById`, `updateById`, `deleteById`, `restoreById`, each `updateEach` row `id`, search `findById`/`updateById`/`deleteById`, and generated CRUD `findById` reject any non-nullish `id` that is not a `string`, `number`, or `bigint` with code `core.repository.id.validate.not_scalar` (`RepositoryErrors.ID_NOT_SCALAR`). The message never repeats the value. Use `updateBy`, `deleteBy`, or `find` with `{ id: { inq: [...] } }` for batches.
- **`findById({ id: undefined })` returns `null`** on both relational and search repositories instead of dropping the condition and returning an arbitrary row.
- Use `CredentialHash` (argon2id) for passwords, never `Hash`.

## REST controller, service, and DI

This route omits `authenticate`, so it is public to any caller.

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import {
  BaseRESTController,
  BaseService,
  controller,
  get,
  inject,
  OpenAPIResponse,
  OpenAPISchema,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { UserRepository } from '../repositories';

const UserRoutes = {
  GET_BY_ID: {
    path: '/{id}',
    method: HTTP.Methods.GET,
    request: { params: OpenAPISchema.idParams({ idType: 'number' }) },
    responses: OpenAPIResponse.json({
      schema: z.object({ id: z.number() }),
    }),
  } satisfies IAuthRouteConfig,
};

class UserService extends BaseService {
  constructor(@inject({ target: UserRepository }) private userRepository: UserRepository) {
    super({ scope: UserService.name });
  }

  getUser(opts: { id: number }) {
    this.logger.for(this.getUser.name).info('Getting user | id: %s', opts.id);

    return this.userRepository.findById({ id: opts.id });
  }
}

@controller({ path: '/users' })
class UserController extends BaseRESTController {
  constructor(@inject({ target: UserService }) private userService: UserService) {
    super({ scope: UserController.name });
  }

  override binding() {}

  @get({ configs: UserRoutes.GET_BY_ID })
  async getUser(context: TContextOf<typeof UserRoutes.GET_BY_ID>) {
    const { id } = context.req.valid('param');
    const user = await this.userService.getUser({ id });

    if (!user) {
      return context.json({ id: null }, HTTP.ResultCodes.RS_4.NotFound);
    }

    return context.json({ id: user.id }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

- **Path params:** write `/{id}`, never `/:id`. `OpenAPISchema.idParams({ idType: 'number' })` coerces string path params with `z.coerce.number()`.
- **Constructors required:** controllers and services need a constructor calling `super({ scope })` or container resolution throws at runtime.
- **Authorization opt-out:** only `authorize: { skip: true }` turns route authorization off. An empty `authorize: []`, an entry without `action` and `resource`, or `{ skip: false }` fails the boot on REST routes, generated CRUD routes, and gRPC methods.
- **DI rule:** prefer `@inject({ target })` for classes and `@inject({ key })` for non-class bindings.
- **gRPC:** bidirectional streaming requires the [native gRPC port](/guides/core-concepts/grpc/call-kinds).

> [!WARNING] Import Container from @venizia/ignis
> Always import `Container` from `@venizia/ignis` (or `@venizia/ignis-kernel`), not `@venizia/ignis-inversion`, so it binds the shared `MetadataRegistry.getInstance()`.

## Filters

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

See [Filter Operators](/references/base/filter-system/operators) for every operator, PostgreSQL vs SQLite differences, `undefined`-dropped caveats, empty groups, and nesting limits.

## See also

- [Base Abstractions](./base/) - Full API reference
- [Filter Operators](/references/base/filter-system/operators) - Operator behavior and edge cases
- [Middlewares Reference](/references/base/middlewares) - Exact 10-step middleware order
