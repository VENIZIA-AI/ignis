---
title: Controller Types
description: Type reference for IAuthRouteConfig, IControllerOptions, TContextOf, TRouteContext, IController, and CRUD route types
difficulty: intermediate
---

# Controller Types

Type definitions shared across REST controllers, route definitions, and `CRUDControllerFactory`.

## `IAuthRouteConfig`

Extends `@hono/zod-openapi`'s `RouteConfig` with `authenticate` and `authorize`. Unknown properties fail type checking under `satisfies`.

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `method` | `'get' \| 'post' \| 'put' \| 'patch' \| 'delete' \| 'head' \| 'options' \| 'trace' \| 'query'` | required | HTTP method (omitted on `@get`, `@post`, etc.). |
| `path` | `string` | required | Path relative to controller base path (for example `/{id}`). |
| `responses` | `Record<string \| number, ...>` | required | OpenAPI responses keyed by status code, range (`'4XX'`), or `'default'`. |
| `request` | `{ params?; query?; cookies?; headers?; body? }` | `undefined` | Zod request schemas. |
| `tags` | `string[]` | `[]` | OpenAPI tags; controller `scope` is appended automatically. |
| `summary` | `string` | `undefined` | Short operation summary. |
| `description` | `string` | `undefined` | Operation description. |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | `undefined` | Auth strategies (non-empty); omit for a public route. |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | `undefined` | Authorization spec(s), executed after `authenticate`. Empty arrays or specs missing `action`/`resource` fail boot. |
| `middleware` | `MiddlewareHandler \| MiddlewareHandler[]` | `undefined` | Custom middleware(s), appended after auth middleware. |

## `IControllerOptions`

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name. |
| `path` | `string` | `undefined` | Base path (overridden by `@controller({ path })`). |
| `isStrict` | `boolean` | `true` | Sub-router strict flag (app `path.isStrict` wins once mounted). |

## `TContextOf`

Types `context.req.valid(target)` from a route config's request schemas:

| Target | Read From |
| --- | --- |
| `json` | `request.body.content['application/json']` |
| `form` | `multipart/form-data` or `application/x-www-form-urlencoded` body content |
| `query`, `param`, `header`, `cookie` | `request.query`, `request.params`, `request.headers`, `request.cookies` |

```typescript
import type { TContextOf } from '@venizia/ignis';
import { BaseRESTController, controller, post } from '@venizia/ignis';
import { SaleRoutes } from './common/route-configs';

@controller({ path: '/sales' })
export class SaleController extends BaseRESTController {
  constructor() {
    super({ scope: SaleController.name });
  }

  override binding(): void {}

  @post({ configs: SaleRoutes.CREATE })
  create(context: TContextOf<typeof SaleRoutes.CREATE>) {
    const body = context.req.valid('json');

    return context.json(body);
  }
}
```

- `defineRoute()` and `bindRoute().to()` infer `context` automatically. Decorated methods require `context: TContextOf<typeof CONFIG>`.
- A target resolves to `unknown` when omitted, when `request.headers` is an array of schemas, or when the config uses a wide annotation (`: IAuthRouteConfig`) instead of `satisfies`. Response bodies are untyped (`context.json()` accepts any value).
- The [`@venizia/typed-route-context`](/best-practices/code-style-standards/tooling/lint) lint rule flags hand-typed `TRouteContext` on decorated methods (syntax-only; it does not trace variables or cross-file calls).
- **Declaration emit (TS2883):** annotate exported values holding `context.req` or `context.req.valid` as `TContextOf<typeof CONFIG>['req']` or `TContextOf<typeof CONFIG>['req']['valid']`.
- **Codemod (0.5.1 only; removed in 0.5.2):** run `bun node_modules/.bin/devz codemod typed-route-context [paths...] --write` on `@venizia/dev-configs` 0.5.1 before upgrading. See [codemods](/best-practices/code-style-standards/tooling/codemods).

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
  // Typed as passed; at runtime `authenticate` and `authorize` are stripped and
  // `middleware`, `tags`, and `security` hold the values built by `getRouteConfigs()`.
  configs: RouteConfig;
  route: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
}
```

Use `TRouteContext` only for handlers not tied to one config (such as CRUD overrides). `IController` extends `IConfigurable` with `router`, `bindRoute()`, and `defineRoute()`.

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

type TCRUDRoutes<Repository extends object = { restoreById: unknown; restoreBy: unknown }> = {
  [Key in keyof ICustomizableRoutes]?: Key extends 'restoreById' | 'restoreBy'
    ? Repository extends { [Name in Key]: unknown }
      ? true | TCustomizableRouteConfig
      : never
    : true | TCustomizableRouteConfig;
};
```

At runtime, `{ skip: false }` and `authorize: []` are rejected at boot; only `{ skip: true }` disables authorization.

## See also

- [REST Controllers Reference](../controllers.md)
- [Route Definitions and Responses](./route-definitions.md)
- [CRUD Controller Factory](./crud-controller-factory.md)
