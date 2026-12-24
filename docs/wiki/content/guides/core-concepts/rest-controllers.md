---
title: REST Controllers
description: Define validated, OpenAPI-documented HTTP routes using bindRoute, defineRoute, decorators, CRUDControllerFactory, and JSX routes.
difficulty: beginner
---

# REST Controllers

Every HTTP endpoint needs request validation, handler routing, and OpenAPI docs. A REST controller keeps all three together in one class.

Picture a controller as the front counter of your API: it checks incoming requests against Zod schemas, hands clean data to a service or repository, and returns the HTTP response. Without controllers, Hono routes, validators, auth middleware, and docs drift apart.

## Your first controller

Extend `BaseRESTController`, decorate the class with `@controller({ path })`, declare route configs with `satisfies Record<string, IAuthRouteConfig>` (using `HTTP.Methods.*`), and bind them in `binding()`:

```ts
// src/controllers/item.controller.ts
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const RouteConfigs = {
  GET_BY_ID: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: OpenAPIResponse.json({
      description: 'Single item',
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/items' })
export class ItemController extends BaseRESTController {
  constructor() {
    super({ scope: ItemController.name });
  }

  override binding() {
    this.bindRoute({ configs: RouteConfigs.GET_BY_ID }).to({
      handler: (context) => {
        const { id } = context.req.valid('param');
        return context.json({ id, name: 'Notebook' }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

Use `satisfies`, never a plain type annotation (erases literal schema types) and never `as const` (skips key checking). Call `context.req.valid(...)` with no type argument.

## Route order

Because Hono matches in registration order, `configure()` runs four phases so static paths are never shadowed by `/{id}`:

1. Static decorator routes (no path parameters).
2. Manual routes declared inside `binding()`.
3. Generated default routes from `bindDefaultRoutes()` (such as `CRUDControllerFactory`).
4. Parameterized decorator routes (`/{param}` or `/:param`).

## Three ways to define routes

| Aspect | `bindRoute` (preferred) | `defineRoute` | Decorators (`@get`, `@post`, `@put`, `@patch`, `@del`, `@api`) |
|---|---|---|---|
| Context type | Inferred | Inferred | Annotate with `TContextOf<typeof RouteConfigs.KEY>` |
| Dynamic routes | Yes | Yes | No |
| `binding()` | Holds route bindings | Holds route bindings | Leave empty (`override binding() {}`) |

`defineRoute({ configs, handler, hook? })` registers the same config and handler in one call. For method decorators, omit `method` from `RouteConfigs` and leave `override binding() {}` empty:

```ts
// src/controllers/product.controller.ts
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
  put,
  type TContextOf,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UpdateProductBodySchema = z.object({
  name: z.string(),
  price: z.number().positive(),
});

const RouteConfigs = {
  UPDATE: {
    path: '/{id}',
    request: {
      params: z.object({ id: z.string() }),
      body: OpenAPIResponse.jsonContent({
        description: 'Fields to update',
        schema: UpdateProductBodySchema,
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Updated product',
      schema: UpdateProductBodySchema.extend({ id: z.string() }),
    }),
  },
} satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>;

@controller({ path: '/products' })
export class ProductController extends BaseRESTController {
  constructor() {
    super({ scope: ProductController.name });
  }

  override binding() {}

  @put({ configs: RouteConfigs.UPDATE })
  updateProduct(context: TContextOf<typeof RouteConfigs.UPDATE>) {
    const { id } = context.req.valid('param');
    const body = context.req.valid('json');
    return context.json({ id, ...body }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

## `CRUDControllerFactory` for CRUD operations

For standard database resources, `CRUDControllerFactory.build` generates a typed controller from your repository and its model schemas (no constructor needed; only listed `routes` exist):

```ts
// src/controllers/configuration.controller.ts
import { Authentication, controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';
import { ConfigurationRepository } from '#src/repositories';

const ConfigurationCRUDController = CRUDControllerFactory.build({
  repository: ConfigurationRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  isStrict: { path: true, requestSchema: true },
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    updateById: true,
    updateBy: true,
    deleteById: true,
    deleteBy: true,
  },
});

@controller({ path: '/configurations' })
export class ConfigurationController extends ConfigurationCRUDController {}
```

> [!WARNING]
> Without `authenticate`, every generated route is public, writes and deletes included.

`CRUDRoutes.READ` enables `count`, `find`, `findById`, and `findOne`. See [CRUD Controller Factory](/references/base/controllers/crud-controller-factory) for all 11 routes, options, default body stripping, and `getBaseWhere`.

## Server-side HTML with `defineJSXRoute`

`defineJSXRoute` renders Hono JSX pages and adds a default `200 text/html` OpenAPI response (plus JSON `4XX`/`5XX` errors):

```tsx
// src/controllers/home.controller.tsx
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const RouteConfigs = {
  HOME: {
    method: HTTP.Methods.GET,
    path: '/',
    responses: OpenAPIResponse.html({ description: 'Home page' }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/' })
export class HomeController extends BaseRESTController {
  constructor() {
    super({ scope: HomeController.name });
  }

  override binding() {
    this.defineJSXRoute({
      configs: RouteConfigs.HOME,
      handler: (context) => {
        return context.html(<h1>Welcome to IGNIS</h1>);
      },
    });
  }
}
```

The handler must return `context.html()` with JSX. Add `"jsx": "react-jsx"` and `"jsxImportSource": "hono/jsx"` to your app's `tsconfig.json` (the base IGNIS tsconfig does not enable JSX by default).

## Limits and errors

- **Response schemas are not enforced**: `configs.responses` documents OpenAPI only; IGNIS does not validate or type-check `context.json(...)` against them.
- **Missing `@controller({ path })`**: `RESTComponent` requires `@controller({ path })` metadata or boot throws.
- **Empty `authenticate.strategies`**: `authenticate: { strategies: [] }` throws at boot; remove `authenticate` for public routes.
- **Read-only `authorize` on CRUD writes**: `CRUDControllerFactory.build` throws if a listed write route inherits a read-only `authorize` permission; also, `restoreById` and `restoreBy` throw if the repository lacks either method.

## See also

- [REST Controllers Reference](/references/base/controllers)
- [CRUD Controller Factory](/references/base/controllers/crud-controller-factory)
- [Services](./services)
