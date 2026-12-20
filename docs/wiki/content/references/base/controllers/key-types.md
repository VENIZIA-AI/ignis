---
title: Controller Types
description: Type reference for IAuthRouteConfig, IControllerOptions, TContextOf, TRouteContext, IController, and CRUD route types
difficulty: intermediate
---

# Controller Types

Type definitions shared across REST controllers, route definitions, and `CRUDControllerFactory`.

## `IAuthRouteConfig`

Extends `@hono/zod-openapi`'s `RouteConfig` with `authenticate` and `authorize`, so it takes every member that type has (`operationId`, `deprecated`, `security`, `hide`, `x-*` extensions, and so on). A member neither type names is a type error under `satisfies`. The table lists the common ones.

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `method` | `'get' \| 'post' \| 'put' \| 'patch' \| 'delete' \| 'head' \| 'options' \| 'trace' \| 'query'` | required | HTTP method (set automatically by `@get`, `@post`, etc.). |
| `path` | `string` | required | Path relative to the controller's base path (for example `/{id}`). |
| `responses` | `Record<string \| number, ...>` | required | OpenAPI responses keyed by status code, range (`'4XX'`), or `'default'`. |
| `request` | `{ params?; query?; cookies?; headers?; body? }` | `undefined` | Zod request schemas. |
| `tags` | `string[]` | `[]` | OpenAPI tags; controller `scope` is appended automatically. |
| `summary` | `string` | `undefined` | Short operation summary. |
| `description` | `string` | `undefined` | Detailed operation description. |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | `undefined` | Auth strategies (at least one); omit for a public route. |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | `undefined` | Authorization spec(s), executed after `authenticate`. |
| `middleware` | `MiddlewareHandler \| MiddlewareHandler[]` | `undefined` | Custom middleware(s), appended after auth middleware. |

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis';

const request = {
  params: z.object({ id: z.string() }),
  query: z.object({ format: z.string().optional() }),
  body: OpenAPIResponse.jsonContent({
    description: 'Request body',
    schema: z.object({ name: z.string() }),
  }),
};
```

## `IControllerOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name. |
| `path` | `string` | `undefined` | Base route path (overridden by `@controller({ path })`). |
| `isStrict` | `boolean` | `true` | Sub-router strict flag (once mounted, app `path.isStrict` wins). |

## `TContextOf`

Types `context.req.valid(target)` directly from a route config's request schemas:

| Target | Read From |
| --- | --- |
| `json` | `request.body.content['application/json']` |
| `form` | `multipart/form-data` or `application/x-www-form-urlencoded` body content |
| `query`, `param`, `header`, `cookie` | `request.query`, `request.params`, `request.headers`, `request.cookies` |

```typescript
import type { TContextOf } from '@venizia/ignis';
import { post } from '@venizia/ignis';

@post({ configs: SaleRoutes.CREATE })
create(context: TContextOf<typeof SaleRoutes.CREATE>) {
  const body = context.req.valid('json');

  return context.json(body);
}
```

- Handlers passed to `defineRoute()` or `bindRoute().to()` need no annotation. Decorated methods require `context: TContextOf<typeof CONFIG>`.
- A target resolves to `unknown` when the config omits it, when `request.headers` is an array of schemas, or when the config is typed with a wide annotation (`: IAuthRouteConfig`) instead of `satisfies`. Response bodies are not typed (`context.json()` accepts any value).
- `valid<T>(target)` still compiles for incremental migration. TypeScript does not prevent a context typed for one route from being passed to a method typed for another. The [`@venizia/typed-route-context`](/best-practices/code-style-standards/tooling/lint) lint rule flags these, but it reads syntax only and does not follow a context stored in a variable, passed more than one call deep, or handled in another file.
- **Declaration emit (TS2883):** in packages emitting `.d.ts` files, annotate exported values holding `context.req` or `context.req.valid` as `TContextOf<typeof CONFIG>['req']` or `TContextOf<typeof CONFIG>['req']['valid']`.
- **Codemod (0.5.1 only; removed in 0.5.2):** `bun node_modules/.bin/devz codemod typed-route-context [paths...] --write` first rewrites route configs declared as `IAuthRouteConfig` with `satisfies` (it lists each one it cannot prove safe), then moves decorated methods, and methods that serve one route's handlers, to `TContextOf`. It leaves CRUD overrides alone, keeps `valid<T>()` when inferring `unknown` (and lists it), removes an import or local type its rewrite leaves unused, and rewrites typed `json()` bodies with `satisfies` (`TJSONResponse<X>` becomes `TJSONResponse<unknown>`). See [the codemod](/best-practices/code-style-standards/tooling/codemods).

## Handler and Registration Types

```typescript
type TRouteContext<RouteEnv extends Env = Env> = TContextOf<IAuthRouteConfig, RouteEnv>;

type TRouteHandler<RouteEnv extends Env = Env> = (
  context: TRouteContext<RouteEnv>,
) => TValueOrPromise<Response | TypedResponse<unknown>>;

interface IBindRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
  configs: RouteConfig;
  to: (opts: {
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
  }) => IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>;
}

interface IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
  /** Typed as the config you passed; at runtime `authenticate` and `authorize` are stripped and `middleware`, `tags`, and `security` hold the values built by `getRouteConfigs()`. */
  configs: RouteConfig;
  route: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
}
```

- `TRouteContext` is for handlers not bound to a single route config (such as CRUD overrides or shared helpers). Its `valid()` answers `unknown`, or the type you give it.
- `IController` extends `IConfigurable<ConfigurableOptions, OpenAPIHono<RouteEnv, RouteSchema, BasePath>>` with `router`, `bindRoute()`, and `defineRoute()`.
- `TypedContext.as<E>({ context })` is an internal helper that types a middleware context as `TContext<E, string>`.

## CRUD Route Types

```typescript
type TRouteAuthenticateConfig =
  | { skip: true }
  | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };

type TRouteAuthorizeConfig = { skip: true } | IAuthorizationSpec | IAuthorizationSpec[];

type TRouteAuthConfig = {
  authenticate?: TRouteAuthenticateConfig;
  authorize?: TRouteAuthorizeConfig;
};

type TCustomizableRouteConfig = TRouteAuthConfig & {
  request?: {
    params?: TAnyObjectSchema;
    query?: TAnyObjectSchema;
    body?: TAnyObjectSchema;
    headers?: TAnyObjectSchema;
  };
  response?: {
    schema?: z.ZodType;
    headers?: TResponseHeaders;
  };
};

interface ICustomizableRoutes<
  RouteConfig extends TCustomizableRouteConfig = TCustomizableRouteConfig,
> {
  count?: RouteConfig;
  find?: RouteConfig;
  findById?: RouteConfig;
  findOne?: RouteConfig;
  create?: RouteConfig;
  updateById?: RouteConfig;
  updateBy?: RouteConfig;
  deleteById?: RouteConfig;
  deleteBy?: RouteConfig;
  restoreById?: RouteConfig;
  restoreBy?: RouteConfig;
}

/** What `routes` of `CRUDControllerFactory.build` takes: a listed route is `true` or a config; the restore keys only for a repository that has those methods. */
type TCRUDRoutes<Repository extends object = { restoreById: unknown; restoreBy: unknown }> = {
  [Key in keyof ICustomizableRoutes]?: Key extends 'restoreById' | 'restoreBy'
    ? Repository extends { [Name in Key]: unknown }
      ? true | TCustomizableRouteConfig
      : never
    : true | TCustomizableRouteConfig;
};
```

## See Also

- [REST Controllers Reference](../controllers.md) - Controller classes and lifecycle
- [Route Definitions and Responses](./route-definitions.md) - Decorators, `defineRoute`, `respond`, and headers
- [CRUD Controller Factory](./crud-controller-factory.md) - Generated CRUD endpoints
