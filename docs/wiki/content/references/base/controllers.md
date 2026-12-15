---
title: REST Controllers Reference
description: Technical reference for REST controller classes and API endpoints
difficulty: beginner
---

# Deep Dive: REST Controllers

Technical reference for REST controller classes - the foundation for creating HTTP/JSON API endpoints in IGNIS.

> [!NOTE]
> This page covers **REST controllers** (HTTP/JSON). For gRPC controllers using ConnectRPC, see the [gRPC Controllers Reference](./grpc-controllers.md).

**Files:**
- `packages/kernel/src/base/controllers/rest/abstract.ts` - Abstract base class
- `packages/kernel/src/base/controllers/rest/base.ts` - Concrete base class
- `packages/kernel/src/base/controllers/common/types/` - Shared types and interfaces
- `packages/kernel/src/base/controllers/common/constants.ts` - Transport constants and headers
- `packages/kernel/src/base/metadata/routes/rest.ts` - Route decorators (`@api`, `@get`, `@post`, etc.)
- `packages/kernel/src/base/metadata/routes/controller.ts` - `@controller` decorator
- `packages/kernel/src/base/controllers/factory/controller.ts` - CRUD controller factory
- `packages/kernel/src/base/controllers/factory/crud/readable.ts` - CRUD read verbs and `getBaseWhere`
- `packages/kernel/src/base/components/controller/rest/rest.component.ts` - RestComponent

## Quick Reference

| Class | Purpose | Key Methods |
|-------|---------|-------------|
| **AbstractRestController** | Base class with Hono router, auth middleware, and OpenAPI integration | `binding()`, `registerRoutesFromRegistry()`, `getRouteConfigs()`, `getJSXRouteConfigs()`, `buildRouteMiddlewares()` |
| **BaseRestController** | Concrete implementation with route registration methods | `defineRoute()`, `bindRoute()`, `defineJSXRoute()`, `toHonoHandler()` |
| **RestComponent** | Configures and mounts all REST controllers onto the application router | `binding()` |
| **CrudControllerFactory** | Generates typed CRUD controllers from a repository class | `crud()` |

## Controller Transport System

IGNIS supports multiple controller transports. The `@controller` decorator accepts a `transport` field to distinguish between REST, gRPC and IPC controllers. A server serves REST and gRPC; an IPC controller is served by ARDOR's `IPCComponent`, and a server ignores it.

### `ControllerTransports`

```typescript
class ControllerTransports {
  static readonly REST = 'rest';
  static readonly GRPC = 'grpc';
  static readonly IPC = 'ipc';
}

type TControllerTransport = TConstValue<typeof ControllerTransports>;
```

### `TControllerMetadata`

The `@controller` decorator metadata is a union type:

```typescript
interface IBaseControllerMetadata {
  tags?: string[];
  description?: string;
}

interface IRestControllerMetadata extends IBaseControllerMetadata {
  path: string;
  transport?: typeof ControllerTransports.REST; // Optional - defaults to REST
}

interface IGrpcControllerMetadata<ServiceType = unknown> extends IBaseControllerMetadata {
  path: string;
  transport: typeof ControllerTransports.GRPC; // Required for gRPC
  service: ServiceType;
}

interface IIPCControllerMetadata<ContractType = unknown> extends IBaseControllerMetadata {
  transport: typeof ControllerTransports.IPC; // Required for IPC; there is no `path`
  contract: ContractType;
}

type TControllerMetadata =
  | IRestControllerMetadata
  | IGrpcControllerMetadata
  | IIPCControllerMetadata;
```

REST controllers do not need to specify `transport` explicitly - it defaults to REST when omitted.

### Application Transport Configuration

The application configures which transports to enable:

`transports` is a config key, not a constructor argument. The constructor takes `{ scope, config }`, both required:

```typescript
const applicationConfigs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  // Defaults to ['rest'] if omitted
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};

class MyApplication extends BaseApplication {
  constructor() {
    super({ scope: MyApplication.name, config: applicationConfigs });
  }
}
```

During `registerControllers()`, the application creates a `RestComponent` for REST transport and a `GrpcComponent` for gRPC transport.

## `RestComponent`

**File:** `packages/kernel/src/base/components/controller/rest/rest.component.ts`

The `RestComponent` is responsible for discovering, configuring, and mounting all REST controllers onto the application's root Hono router. It is automatically instantiated by `RestApplication.registerControllers()` when the REST transport is enabled.

### Behavior

1. Finds all bindings tagged with the `controllers` namespace
2. Skips any controller whose metadata has `transport: 'grpc'` or `'ipc'`
3. Validates that each remaining controller has a `path` in its metadata
4. Resolves each controller instance from the IoC container
5. Calls `configure()` on the controller (which runs `binding()` + `registerRoutesFromRegistry()`)
6. Mounts the controller's router at `metadata.path` on the application's root router
7. Re-fetches controller bindings once the whole batch is mounted, then repeats until a pass finds nothing new

Step 7 re-scans per batch, not per controller. The per-controller form measured 3.5ms at 200 controllers, against 0.04ms for this one.

```typescript
export class RestComponent<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends BaseComponent {
  constructor(private application: RestApplication<AppEnv, AppSchema, BasePath>) {
    super({
      scope: RestComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [RestBindingKeys.REST_COMPONENT_OPTIONS]: Binding.bind<IRestComponentConfig>({
          key: RestBindingKeys.REST_COMPONENT_OPTIONS,
        }).toValue({}),
      },
    });
  }
}
```

## Routing Approaches

| Approach | When to Use | Example |
|----------|-------------|---------|
| **Decorator-Based** (Recommended) | Clean, declarative routes | `@get({ configs: {...} })` |
| **Imperative (`defineRoute`)** | Complex routing logic, feature flags | `this.defineRoute({ configs, handler })` |
| **Fluent (`bindRoute`)** | Two-step route registration | `this.bindRoute({ configs }).to({ handler })` |
| **JSX (`defineJSXRoute`)** | Server-rendered HTML pages | `this.defineJSXRoute({ configs, handler })` |

## `AbstractRestController`

Base class integrating Hono routing with IGNIS DI, authentication/authorization middleware, and OpenAPI generation.

**Generic Parameters:**

```typescript
abstract class AbstractRestController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  Definitions extends Record<string, IAuthRouteConfig> = Record<string, IAuthRouteConfig>,
> extends BaseHelper implements IController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions>
```

### Constructor

```typescript
constructor(opts: IControllerOptions)
```

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `scope` | `string` | Required | Logger scope name |
| `path` | `string` | - | Route base path. Falls back to `@controller` decorator path if not provided |
| `isStrict` | `boolean` | `true` | No effect once the controller is mounted: trailing-slash matching follows the application's `path.isStrict` |

Path resolution priority: `@controller` decorator metadata > constructor `path` option. Throws if neither provides a path.

### Key Properties

| Property | Type | Description |
| :--- | :--- | :--- |
| `isConfigured` | `boolean` | Guards against double configuration |
| `router` | `OpenAPIHono` | The controller's Hono router instance |
| `path` | `string` | Resolved base path |
| `definitions` | `Definitions` | Route definition configs (used by factory-generated controllers) |

### Methods

#### `configure(opts?): Promise<OpenAPIHono>`

Configures the controller. Idempotent - returns the router immediately if already configured.

1. Calls `binding()` (your manual route definitions)
2. Calls `registerRoutesFromRegistry()` (decorator-based routes)
3. Sets `isConfigured = true`

#### `registerRoutesFromRegistry(): void`

Reads route metadata registered by `@get`, `@post`, `@api`, etc. decorators and binds them to the router using `bindRoute().to()`.

#### `getRouteConfigs<RouteConfig>(opts: { configs: RouteConfig })`

Processes a route config, injecting authentication/authorization middleware and OpenAPI security specs. Returns a Hono `createRoute` result. Automatically appends the controller's `scope` as a tag.

#### `getJSXRouteConfigs<RouteConfig>(opts: { configs: RouteConfig })`

Like `getRouteConfigs` but additionally merges an HTML response schema for JSX/server-rendered routes.

#### `buildRouteMiddlewares<RouteConfig>(opts: { configs: RouteConfig })`

Internal method that extracts `authenticate`, `authorize`, and `middleware` from a route config and builds the middleware chain:

1. If `authenticate.strategies` is non-empty, adds `authenticateFn` middleware
2. If `authorize` is present (single spec or array), adds `authorizeFn` middleware(s)
3. If `middleware` is present (single or array), appends custom middleware(s)

Returns `{ restConfig, security, mws }`.

#### `binding(): TValueOrPromise<void>` (abstract)

Override to register routes manually using `bindRoute` or `defineRoute`.

## `BaseRestController`

Extends `AbstractRestController` with concrete implementations for `bindRoute`, `defineRoute`, and `defineJSXRoute`, plus the response helpers every controller shares.

### `respond<R>(opts: { context, format, payload, range?, extra? })`

The one response call. Sets `X-Response-Format` (`ResponseFormats.ARRAY` or `ResponseFormats.OBJECT`), and with `range` also `Content-Range: records <start>-<end>/<total>` (`records */<total>` for an empty page); then returns `payload` (`{ count, data }`) through `normalizeCountData`, which writes `X-Response-Count` from `payload.count` and returns the bare `data` when the client sent `x-request-count: false`. `payload.count` is the rows of this response, never the total.

```typescript
const { data, range } = await this.repository.find({ filter, options: { shouldQueryRange: true } });
return context.json(
  this.respond({ context, format: ResponseFormats.ARRAY, payload: { count: data.length, data }, range }),
  HTTP.ResultCodes.RS_2.Ok,
);
```

`range` is the repository's `TDataRange` (`{ start, end, total }`, `end` inclusive); `DataRangeUtility.buildDataRange({ skip, offset, dataLength, total })` builds one when the rows come from somewhere else. The CRUD verbs `findById`, `findOne`, `create`, `updateById` and `deleteById` answer with `format: ResponseFormats.OBJECT` and no range.

#### Extras beside the rows

A list can offer figures beside its rows - facet counts, chip totals. Declare them in `extra`; the client names the ones it wants in `x-request-extra`, and only those are computed:

```typescript
const body = await this.respond({
  context,
  format: ResponseFormats.ARRAY,
  payload: { count: data.length, data },
  range,
  extra: {
    summary: () => this.productService.summary({ where }),                         // when named
    counts: { isDefault: true, compute: () => this.productService.counts({ where }) }, // always, unless switched off
    facets: { keys: ['status', 'category', 'tag'], compute: ({ keys }) => this.productService.facets({ where, keys }) },
  },
});
return context.json(body, HTTP.ResultCodes.RS_2.Ok);
```

| `x-request-extra` entry | Meaning |
|---|---|
| `summary` | A plain extra |
| `facets(status,tag)` | A group with the keys wanted; `compute` receives exactly those, for one aggregate pass |
| `-counts` / `-*` | One default / every default switched off |

When anything was computed, the body is `{ data, extra }` (plus `count` unless `x-request-count: false`) and the response carries `x-response-extra` naming it. Otherwise the body is unchanged. An unknown name or key, a group named without keys, or a malformed entry is a 400 naming what the route offers.

With `extra`, `respond` returns a promise: await it. A write route offers extras the same way. Only routes that pass `extra` read the header; the others ignore it. `getRequestedExtras({ context })` returns the parsed entries for a route that builds its body by hand. Cross-origin, spread `HTTP.CorsHeaders.ALLOW` and `HTTP.CorsHeaders.EXPOSE` into a CORS configuration that lists headers by hand.

### `setListHeaders(opts: { context, count } & ({ range } | { offset, total }))`

The list headers without the body, for a response whose body is not a `{ count, data }` envelope. `POST /search` uses it and keeps its `{ found, isFoundExact, hits }` body. Pass the repository's `range`, or `offset` + `total` when the engine reports those; the range is derived with `DataRangeUtility.buildDataRange` (inclusive `end`, empty page collapses onto `start`).

### `DataRangeUtility.toContentRange(opts: { range, count })`

The one `Content-Range` formatter, exported from `@venizia/ignis-kernel`: `records <start>-<end>/<total>`, or `records */<total>` when `count` is 0. Use it only where the header is written without `respond` or `setListHeaders`.

### `normalizeCountData(opts: { context, payload })`

Sets `X-Response-Count` from `payload.count` and returns the whole envelope, or only `payload.data` when the request carried `x-request-count: false`.

### `defineRoute<RouteConfig>(opts)`

Defines and registers a route with its handler in a single call.

<!-- docs-code: off -->
```typescript
defineRoute<RouteConfig extends IAuthRouteConfig>(opts: {
  configs: RouteConfig;
  handler: (context: TContextOf<RouteConfig, RouteEnv>) => TValueOrPromise<Response | TypedResponse<unknown>>;
  hook?: Hook<any, RouteEnv, string, TValueOrPromise<any>>;
}): IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>
```
<!-- docs-code: on -->

- **`configs`**: Route configuration including path, method, request/response schemas, and optional auth
- **`handler`**: The route handler. Leave its parameter unannotated: `context.req.valid()` is typed from `configs`
- **`hook`**: Optional Hono hook for validation error handling

Returns `{ configs, route }`.

### `bindRoute<RouteConfig>(opts)`

Creates a fluent binding for two-step route registration.

```typescript
bindRoute<RouteConfig extends IAuthRouteConfig>(opts: {
  configs: RouteConfig;
}): IBindRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>
```

Returns `{ configs, to }` where `to({ handler })` completes the registration and returns `{ configs, route }`.

### `defineJSXRoute<RouteConfig>(opts)`

Defines a route that renders server-side HTML via `context.html()`. Same signature as `defineRoute` but uses `getJSXRouteConfigs` instead of `getRouteConfigs`, which automatically adds an HTML response schema.

<!-- docs-code: off -->
```typescript
defineJSXRoute<RouteConfig extends IAuthRouteConfig>(opts: {
  configs: RouteConfig;
  handler: (context: TContextOf<RouteConfig, RouteEnv>) => TValueOrPromise<Response | TypedResponse<unknown>>;
  hook?: Hook<any, RouteEnv, string, TValueOrPromise<any>>;
}): IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>
```
<!-- docs-code: on -->

### `toHonoHandler<RouteConfig>(opts: { handler })`

Casts a route handler to Hono's OpenAPI handler type.

## Key Types

### `IAuthRouteConfig`

A route of a controller: the OpenAPI operation, its request and responses, and the framework's `authenticate` and `authorize`. It is IGNIS's own type and does not extend Hono's `RouteConfig`, so that type checking a config never compares zod types structurally; the framework converts it where it registers the route. A member it does not name is a type error under `satisfies`.

<!-- docs-code: off -->
```typescript
/** Abbreviated: see the API reference for every member. */
interface IAuthRouteConfig {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head' | 'options' | 'trace';
  path: string;
  request?: { params?; query?; cookies?; headers?; body? };
  responses: Record<string | number, ...>; // by status, range ('4XX') or 'default'
  // summary, description, tags, operationId, deprecated, security, hide, externalDocs,
  // servers, parameters, callbacks, middleware, and `x-*` extensions
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}
```
<!-- docs-code: on -->

### `IControllerOptions`

```typescript
interface IControllerOptions {
  scope: string;
  path?: string;     // Falls back to @controller decorator path
  isStrict?: boolean; // No effect once mounted - see the application's path.isStrict
}
```

### `TContextOf`

The context of a handler of one route. `context.req.valid(target)` is typed from the config's request schemas:

| Target | Read from |
|---|---|
| `json` | `request.body.content['application/json']` |
| `form` | the `multipart/form-data` or `application/x-www-form-urlencoded` content |
| `query`, `param`, `header`, `cookie` | `request.query`, `.params`, `.headers`, `.cookies` |

<!-- docs-code: off -->
```typescript
type TContextOf<RouteConfig extends object, RouteEnv extends Env = Env>;

@post({ configs: SaleRoutes.CREATE })
create(context: TContextOf<typeof SaleRoutes.CREATE>) {
  const body = context.req.valid('json'); // the output type of the body schema
}
```
<!-- docs-code: on -->

A handler of `defineRoute` or `bindRoute().to` needs no annotation. A decorated method does, because TypeScript cannot read a method's parameter type from its decorator.

A part answers `unknown` when the config does not declare it, when `request.headers` is an array of schemas, and when the config's type no longer carries its schemas. That last case is what a `: IAuthRouteConfig` or `Record<string, IAuthRouteConfig>` annotation does: write `satisfies` instead. `response` bodies are not typed: `context.json()` takes any value.

`valid<T>(target)` still compiles and answers `T`, so code can move one route at a time. TypeScript does not stop a context typed for one route from being passed to a method typed for another. The lint rule [`@venizia/typed-route-context`](/best-practices/code-style-standards/tooling) reports these; it reads syntax only, so it does not follow a context stored, passed further than one method, or handled in another file.

**Declaration files.** In a package that emits `.d.ts` files, an exported value whose type TypeScript infers and that holds `context.req` or `context.req.valid` fails with TS2883. Write the type: `TContextOf<typeof CONFIG>['req']`, or `TContextOf<typeof CONFIG>['req']['valid']`.

`bun node_modules/.bin/devz codemod typed-route-context [paths...] --write` first writes a config declared as `IAuthRouteConfig` with `satisfies`, and lists each one it cannot prove safe (see [the codemod](/best-practices/code-style-standards/tooling#the-devz-codemod-commands)). Then it moves decorated methods, and methods that serve one route's handlers, to `TContextOf`. It leaves CRUD overrides alone. It reads your project's types: a `valid<T>()` that would answer `unknown` without its argument keeps it, and is listed. An import or a local type its rewrite leaves unused is removed. Where a context named a body type, its `json()` calls take `body satisfies Body`, so the body stays checked, and a `TJsonResponse<X>` return type becomes `TJsonResponse<unknown>`.

### `TRouteContext`

The context of a handler written for no route in particular, such as a CRUD override or a helper shared by routes: `valid()` answers `unknown`, or the type you give it.

<!-- docs-code: off -->
```typescript
type TRouteContext<RouteEnv extends Env = Env> = TContextOf<IAuthRouteConfig, RouteEnv>;
```
<!-- docs-code: on -->

### `TRouteHandler`

<!-- docs-code: off -->
```typescript
type TRouteHandler<RouteEnv extends Env = Env> = (
  context: TRouteContext<RouteEnv>,
) => TValueOrPromise<Response | TypedResponse<unknown>>;
```
<!-- docs-code: on -->

### `IBindRouteOptions`

<!-- docs-code: off -->
```typescript
interface IBindRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
  configs: RouteConfig;
  to: (opts: {
    handler: (context: TContextOf<RouteConfig, RouteEnv>) => TValueOrPromise<Response | TypedResponse<unknown>>;
  }) => IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>;
}
```
<!-- docs-code: on -->

### `IDefineRouteOptions`

<!-- docs-code: off -->
```typescript
interface IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
  /** Typed as the config you gave; at run time without `authenticate`/`authorize`, with the added middleware, tags and security. */
  configs: RouteConfig;
  route: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
}
```
<!-- docs-code: on -->

### `IController`

Base controller interface:

```typescript
interface IController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions>
  extends IConfigurable<ConfigurableOptions, OpenAPIHono<RouteEnv, RouteSchema, BasePath>> {
  router: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
  bindRoute<RouteConfig>(opts: { configs: RouteConfig }): IBindRouteOptions<...>;
  defineRoute<RouteConfig>(opts: { configs; handler; hook? }): IDefineRouteOptions<...>;
}
```

### `ContextUtility.asTypedContext`

Utility that types a middleware context as `TContext`. The cast is internal to the framework, because `TContext` is structurally identical to Hono's `Context`; your code never writes one.

```typescript
class ContextUtility {
  static asTypedContext<E extends Env>(opts: { context: unknown }): TContext<E, string>;
}
```

### Route Auth Types (for CRUD Controllers)

```typescript
// Per-route authentication config
type TRouteAuthenticateConfig =
  | { skip: true }
  | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };

// Per-route authorization config
type TRouteAuthorizeConfig = { skip: true } | IAuthorizationSpec | IAuthorizationSpec[];

// Combined per-route auth config
type TRouteAuthConfig = {
  authenticate?: TRouteAuthenticateConfig;
  authorize?: TRouteAuthorizeConfig;
};
```

### `TCustomizableRouteConfig`

Per-route customization for CRUD controller endpoints:

```typescript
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
```

### `ICustomizableRoutes`

<!-- docs-code: off -->
```typescript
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

/** What `routes` of `CrudControllerFactory.build` takes: a listed route is `true` or a config; the restore keys only for a repository that has those methods. */
type TCrudRoutes<Repository extends object = { restoreById: unknown; restoreBy: unknown }> = {
  [Key in keyof ICustomizableRoutes]?: Key extends 'restoreById' | 'restoreBy'
    ? Repository extends { [Name in Key]: unknown }
      ? true | TCustomizableRouteConfig
      : never
    : true | TCustomizableRouteConfig;
};
```
<!-- docs-code: on -->

## Route Decorators

**File:** `packages/kernel/src/base/metadata/routes/rest.ts`

### `@controller` Decorator

Registers controller metadata (path, transport, tags, description) via the `MetadataRegistry`.

```typescript
import { controller } from '@venizia/ignis';

@controller({ path: '/users' })
export class UserController extends BaseRestController { ... }

// With additional metadata
@controller({ path: '/users', tags: ['Users'], description: 'User management' })
export class UserController extends BaseRestController { ... }
```

### `@api` Decorator

Generic route decorator. Registers route config in the metadata registry.

```typescript
import { z } from '@hono/zod-openapi';
import { api, BaseRestController, controller, OpenApiResponses, TRouteContext } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const MyRouteConfig = {
  method: 'get',
  path: '/data',
  responses: OpenApiResponses.jsonResponse({ schema: z.object({ success: z.boolean() }) }),
} as const;

@controller({ path: '/my-feature' })
export class MyFeatureController extends BaseRestController {

  @api({ configs: MyRouteConfig })
  getData(context: TRouteContext) {
    return context.json({ success: true }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

### HTTP Method Decorators (`@get`, `@post`, `@put`, `@patch`, `@del`)

Shorthand decorators that auto-set the HTTP method. Accept the same `configs` object as `@api` but without the `method` property.

```typescript
import { get, post, put, patch, del } from '@venizia/ignis';
```

Each decorator calls `@api` internally with the appropriate `HTTP.Methods.*` value.

**Example using `@get` and `@post`:**

```typescript
import { z } from '@hono/zod-openapi';
import { get, post, OpenApiResponses, Authentication, TRouteContext } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UserRoutes = {
  LIST_USERS: {
    path: '/',
    responses: OpenApiResponses.jsonResponse({
      description: 'A list of users',
      schema: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  },
  GET_USER: {
    path: '/{id}',
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: OpenApiResponses.jsonResponse({
      description: 'A single user',
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  },
  CREATE_USER: {
    path: '/',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    request: {
      body: OpenApiResponses.jsonContent({
        schema: z.object({ name: z.string() }),
      }),
    },
    responses: OpenApiResponses.jsonResponse({
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  },
} as const;

// ... inside a controller class

  @get({ configs: UserRoutes.LIST_USERS })
  getAllUsers(context: TRouteContext) {
    return context.json([{ id: '1', name: 'John Doe' }], HTTP.ResultCodes.RS_2.Ok);
  }

  @get({ configs: UserRoutes.GET_USER })
  getUserById(context: TRouteContext) {
    const { id } = context.req.valid<{ id: string }>('param');
    return context.json({ id, name: 'John Doe' }, HTTP.ResultCodes.RS_2.Ok);
  }

  @post({ configs: UserRoutes.CREATE_USER })
  createUser(context: TRouteContext) {
    const { name } = context.req.valid<{ name: string }>('json');
    const newUser = { id: '2', name };
    return context.json(newUser, HTTP.ResultCodes.RS_2.Created);
  }
```

### Decorator-Based Routing Notes

- The `binding()` method is not required if you use only decorator-based routing
- Routes are discovered and registered during `configure()` via `registerRoutesFromRegistry()`
- TypeScript automatically infers and validates return types against the OpenAPI response schema - no need for explicit `TRouteResponse` annotations
- Use `as const` on route config objects for strict type inference

## Manual Route Definition

For advanced use cases - dynamic routes, feature flags, programmatic control - define routes inside `binding()`.

### `defineRoute` Example

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';

this.defineRoute({
  configs: {
    method: 'get',
    path: '/status',
    responses: OpenApiResponses.jsonResponse({ schema: z.object({ ok: z.boolean() }) }),
    authenticate: { strategies: ['jwt'] },
    authorize: { action: 'read', resource: 'status' },
  },
  handler: async (context) => {
    return context.json({ ok: true }, HTTP.ResultCodes.RS_2.Ok);
  },
  hook: (result, context) => {
    // Optional hook for post-processing
  },
});
```

### `bindRoute` Example

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';

const { configs } = this.bindRoute({
  configs: {
    method: 'post',
    path: '/action',
    request: {
      body: OpenApiResponses.jsonContent({ schema: z.object({ name: z.string() }) }),
    },
    responses: OpenApiResponses.jsonResponse({ schema: z.object({ id: z.string() }) }),
  },
}).to({
  handler: async (context) => {
    const data = context.req.valid('json');
    return context.json({ id: '123' }, HTTP.ResultCodes.RS_2.Created);
  },
});
```

### `defineJSXRoute` Example

```typescript
this.defineJSXRoute({
  configs: {
    path: '/dashboard',
    method: 'get',
    responses: {}, // HTML response schema is auto-merged
  },
  handler: async (context) => {
    const data = await this.dashboardService.getData();
    return context.html(<DashboardPage data={data} />);
  },
  hook: (result, c) => {
    // Optional hook for post-processing
  },
});
```

## `IAuthRouteConfig` Options

The `configs` object is an `IAuthRouteConfig`, which follows an OpenAPI operation as `@hono/zod-openapi` takes it, without `requestBody` (write `request.body`) and without the `query` method.

| Property | Type | Description |
| :--- | :--- | :--- |
| `path` | `string` | Route path relative to the controller's base path (e.g., `/{id}`) |
| `method` | `'get' \| 'post' \| 'put' \| 'patch' \| 'delete' \| 'head' \| 'options' \| 'trace'` | HTTP method (auto-set by `@get`, `@post`, etc.) |
| `request` | `object` | Request definition: `params`, `query`, `body`, `headers` (Zod schemas) |
| `responses` | `object` | HTTP status code to response description/schema mapping |
| `tags` | `string[]` | OpenAPI tags. The controller's `scope` is automatically appended |
| `summary` | `string` | Short summary of the operation |
| `description` | `string` | Detailed description of the operation |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | Auth strategies, at least one. If provided, framework injects auth middleware automatically; leave it out for a public route |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | Authorization spec(s). If provided, framework injects authorize middleware after authenticate |
| `middleware` | `MiddlewareHandler \| MiddlewareHandler[]` | Custom middleware(s) appended after auth middleware |

### Example of `request` Configuration

```typescript
import { z } from '@hono/zod-openapi';
import { OpenApiResponses } from '@venizia/ignis';

// ...
request: {
  params: z.object({ id: z.string() }),
  query: z.object({ format: z.string().optional() }),
  body: OpenApiResponses.jsonContent({
    schema: z.object({ name: z.string() })
  })
}
// ...
```

## Standard Headers and Constants

**File:** `packages/kernel/src/base/controllers/common/constants.ts`

### `RestPaths`

```typescript
class RestPaths {
  static readonly ROOT = '/';
  static readonly COUNT = '/count';
  static readonly FIND_ONE = '/find-one';
}
```

### Built-in Header Schemas

| Constant | Headers Included |
| :--- | :--- |
| `TrackableHeadersSchema` | `x-request-id`, `x-request-channel`, `x-device-info` (all optional) |
| `CountableHeadersSchema` | `x-request-count` - controls `{count, data}` vs data-only response format |
| `DefaultRequestHeadersSchema` | `TrackableHeadersSchema` + `CountableHeadersSchema` combined |
| `commonResponseHeaders` | `x-request-id` (echo), `x-response-count`, `x-response-format` |
| `findResponseHeaders` | `commonResponseHeaders` + `content-range` for pagination |

## `CrudControllerFactory`

`CrudControllerFactory.build` generates a CRUD controller from a repository class. The entity comes from the class's `@repository({ model })` decorator, so you name the repository once and nothing else.

**File:** `packages/kernel/src/base/controllers/factory/controller.ts`

### `static crud<Repository extends TClass<IRepository>>(opts: ICrudControllerOptions<Repository>)`

Returns a `BaseRestController` subclass with the routes you list. It is named after the subclass you declare on top of it, and its path comes only from that subclass's `@controller({ path })`. A route that is listed exists; a route that is not listed does not. There is no `enabled`, `enabledRoutes` or `readonly`.

| Route Name | Method | Path | Description |
| :--- | :--- | :--- | :--- |
| `count` | `GET` | `/count` | Count records matching a where condition |
| `find` | `GET` | `/` | Find records with filter, pagination, sorting, and relations |
| `findById` | `GET` | `/{id}` | Find a single record by its ID |
| `findOne` | `GET` | `/find-one` | Find the first record matching a filter |
| `create` | `POST` | `/` | Create a new record |
| `updateById` | `PATCH` | `/{id}` | Partial update a record by its ID |
| `updateBy` | `PATCH` | `/` | Bulk update records matching a `where` filter |
| `deleteById` | `DELETE` | `/{id}` | Delete a record by its ID |
| `deleteBy` | `DELETE` | `/` | Bulk delete records matching a `where` filter |
| `restoreById` | `POST` | `/{id}/restore` | Clear `deletedAt` on a soft-deleted record |
| `restoreBy` | `POST` | `/restore` | Restore the soft-deleted records matching a `where` in the query |

`CrudRoutes.READ` lists the four read routes (`count`, `find`, `findById`, `findOne`): `routes: CrudRoutes.READ`, or `routes: { ...CrudRoutes.READ, create: true }`.

The restore routes check the UPDATE scope of the model, the same one an update uses. There is no route that lists deleted rows. The repository class must have both `restoreById` and `restoreBy` (a `SoftDeletableRepository` has them): the types refuse the two routes for a class that lacks either, and `CrudControllerFactory.build` throws when it builds, for a caller the types do not reach.

### Default request bodies

The write routes leave out the keys the model says the server fills, `@model` `settings.properties.stamped`:

| Route | Default body |
| :--- | :--- |
| `create` | The entity's insert schema without the stamped keys |
| `updateById` | The entity's update schema without those keys and without `id` |
| `updateBy` | The same as `updateById`, plus an optional `where` |

Without `properties.stamped` the list is `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt` and `deletedAt`, whatever the engine, so a client cannot soft-delete or restore a row through a generated route. A key the schema does not hold is ignored. A model that fills other keys, or none, declares the list: `properties: { stamped: ['createdAt', 'modifiedAt'] }`. A search collection (`BaseSearchEntity`) that keeps a required `createdAt` in its `POST` body declares `properties: { stamped: [] }`, because nothing stamps a document. An update never rewrites `id`: the path or the `where` names the rows.

A refined entity schema that holds none of the keys to leave out is used as it is - the refinement and an OpenAPI name survive. A refined schema that holds one, and any transformed schema, cannot be trimmed: defining the controller throws and names `routes.<route>.request.body` - pass your own body there. A transformed update schema always hits this, because the update routes always leave out `id`.

A client that still sends one of these keys is not refused: validation strips it, and the request goes on without it. On a `z.strictObject` entity schema, that key is refused instead - the client gets `422`. To accept one from a client, pass your own `routes.<route>.request.body`, which replaces the default and is not filtered by this rule - built from an insert or update schema, it still carries the keys, so `.omit()` them yourself. Server code keeps every column: `repository.create()` and `repository.updateById()` still take them, except that a `SoftDeletableRepository` refuses `deletedAt` in an update or upsert; use its delete and restore methods.

An update left with nothing to write answers `400` with code `core.request.nothing_to_update`, before the repository runs. That covers `{}`, a `where` alone on `PATCH /`, and a body holding only keys the schema strips. `updateById` and `updateBy` call `assertNonEmptyUpdate({ scope, data })` for this, so an override can call it too.

### `getBaseWhere(opts: { context }): Promise<TWhere<TDataObject> | undefined>`

Narrows every read of one controller. Override it to scope rows to a tenant, an owner or a status. The default returns `undefined`, and then every read verb passes the request filter through untouched.

```typescript
class OrderController extends CrudControllerFactory.build({ ... }) {
  override async getBaseWhere(opts: { context: TRouteContext }) {
    const tenantId = opts.context.req.header('x-tenant-id');
    // Fail closed: a request with no tenant reads nothing, never every tenant.
    return { tenantId: tenantId ?? null };
  }
}
```

Each read verb combines the two sides as `{ and: [baseWhere, requestWhere] }`. A request without its own `where` gets the base where alone. Nothing is wrapped that does not need to be.

Returning `undefined` reads every row. Write a scope that fails closed: a request missing the value your scope keys on must narrow to nothing, not widen to everything.

**Only the read verbs are scoped.** `create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById` and `restoreBy` do not call `getBaseWhere`. A controller that must reject a write outside its scope checks that in the verb or in an authorization strategy.

| Verb | How the base where is applied |
| :--- | :--- |
| `count` | ANDed into the request `where` |
| `find` | ANDed into `filter.where` |
| `findOne` | ANDed into `filter.where` |
| `findById` | ANDed with `{ id }`, and the read goes through `repository.findOne` |

`findById` takes the detour because `repository.findById` accepts no `where`. An id outside the scope answers the same body as an id that does not exist: `{ count: 0, data: null }`.

The method is public, not protected: a generated controller's declaration file cannot carry a protected member (TypeScript error TS4094).

### `ICrudControllerOptions<Routes>`

| Option | Type | Description |
| :--- | :--- | :--- |
| `repository` | `TClass<IRepository>` | The repository class, not its name |
| `isStrict` | `{ path?: boolean; requestSchema?: boolean }` | Strictness flags (see below) |
| `authenticate` | `{ strategies?: TAuthStrategy[]; mode?: TAuthMode }` | Authentication default for the listed routes; a route's own `authenticate` replaces it |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | Authorization default for the listed routes; a route's own `authorize` replaces it |
| `routes` | `TCrudRoutes<InstanceType<Repository>>` | The routes to generate: `true` for the defaults, or a config |

`repository`: its class name is the binding the container injects into constructor parameter 0, so a subclass needs no constructor (a subclass that declares its own `@inject` at parameter 0 overrides it). Its `@repository({ model })` supplies the entity, the schemas and the id type; a class without `model` throws when the controller is built.

`isStrict.path` has no effect once mounted: the application's `path.isStrict` decides trailing-slash matching. `isStrict.requestSchema` (default `true`) turns on strict query parameter validation.

`routes` as a config can carry its own `authenticate`, `authorize` and `request`/`response` schemas.

The row types of `this.repository` and of the generated handlers come from the repository class: `AbstractRepository` carries `$inferData` and `$inferPersist` phantom markers (as an entity does), and `TRepositoryDataObject` and `TRepositoryPersistObject` read them. A relational repository gives the table row, a search repository gives its document type.

The path and the name are not options. Declare them on the subclass:

```typescript
@controller({ path: '/configurations' })
export class ConfigurationController extends CrudControllerFactory.build({
  repository: ConfigurationRepository,
  routes: CrudRoutes.READ,
}) {}
```

The generated routes are registered after the subclass's `binding()`, so a route you declare there wins a path the defaults also match (a custom `GET /featured` is not taken by `GET /{id}`). `binding()` of a generated controller is empty: do not call `super.binding()`.

To write a controller factory of your own, record the same injection on the class it generates:

```typescript
import { CrudControllerFactory } from '@venizia/ignis';

CrudControllerFactory.registerRepositoryInjection({
  target: GeneratedController,
  factoryName: 'defineReportController',
  repositoryName: ReportRepository.name,
});
```

`target` is the generated class itself, typed `TClass<unknown>` - a bare function or an abstract class is refused. `CrudControllerFactory.build` and `SearchControllerFactory.build` call it too. An empty `repositoryName` throws a message that names `factoryName`.

`SearchControllerFactory.build` differs from the CRUD factory in two options: `routes` entries are toggles (`routes: { search: { use: true } }`, the `TToggle` shape from `@venizia/ignis-helpers/core`), and `authenticate` is required. See [Search Controller Factory](../../guides/core-concepts/persistent/search-typesense#search-controller-factory).

### Routes Configuration

The `routes` option provides per-route customization of request/response schemas and auth:

```typescript
type TRouteAuthConfig = {
  authenticate?: { skip: true } | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };
  authorize?: { skip: true } | IAuthorizationSpec | IAuthorizationSpec[];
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
```

| Route | Customizable Components | Description |
| :--- | :--- | :--- |
| `count` | query, headers, response | Config for count endpoint |
| `find` | query, headers, response | Config for find endpoint |
| `findOne` | query, headers, response | Config for findOne endpoint |
| `findById` | query, headers, params, response | Config for findById endpoint |
| `create` | headers, body, response | Config for create endpoint |
| `updateById` | headers, params, body, response | Config for updateById endpoint |
| `updateBy` | query, headers, body, response | Config for updateBy endpoint |
| `deleteById` | headers, params, response | Config for deleteById endpoint |
| `deleteBy` | query, headers, response | Config for deleteBy endpoint (body: optional `{ where }`) |
| `restoreById` | headers, params, response | Config for restoreById endpoint |
| `restoreBy` | query, headers, response | Config for restoreBy endpoint |

### Auth Resolution Priority

When resolving authentication for a route:

1. **Endpoint `authenticate: { skip: true }`** - No auth (ignores controller `authenticate`)
2. **Endpoint `authenticate: { strategies }`** - Override controller
3. **Controller `authenticate`** - Default fallback
4. **Neither** - The route is public

An `authenticate` that ends up with no strategy, such as `strategies: []`, stops the boot.

When resolving authorization for a route:

1. **Endpoint `authenticate: { skip: true }`** - No authorize (auth skipped entirely)
2. **Endpoint `authorize: { skip: true }`** - No authorize (explicitly skipped)
3. **Endpoint `authorize: { ... }`** - Override controller authorize
4. **Controller `authorize`** - Default fallback. A write route (`create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`) cannot take a controller-level spec whose action is `read`: `CrudControllerFactory.build` throws at boot unless the route declares its own `authorize` or is not listed in `routes`.

### Authentication Examples

```typescript
import { Authentication, CrudControllerFactory, CrudRoutes } from '@venizia/ignis';

// 1. JWT auth on ALL listed routes
const UserController = CrudControllerFactory.build({
  repository: UserRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: CrudRoutes.READ,
});

// 2. JWT auth on all, but skip for public read endpoints
const ProductController = CrudControllerFactory.build({
  repository: ProductRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: {
    find: { authenticate: { skip: true } },
    findById: { authenticate: { skip: true } },
    count: { authenticate: { skip: true } },
    create: true,
  },
});

// 3. No controller auth, require JWT only for write operations
const ArticleController = CrudControllerFactory.build({
  repository: ArticleRepository,
  routes: {
    ...CrudRoutes.READ,
    create: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
    updateById: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
    deleteById: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
  },
});

// 4. Custom request/response schemas with auth and authorization
const OrderController = CrudControllerFactory.build({
  repository: OrderRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  authorize: { action: 'read', resource: 'orders' },
  routes: {
    find: {
      authenticate: { skip: true },
      response: { schema: CustomOrderListSchema },
    },
    create: {
      authorize: { action: 'write', resource: 'orders' },
      request: { body: CustomOrderCreateSchema },
      response: { schema: CustomOrderResponseSchema },
    },
    // A listed write route needs its own authorize too: a controller-level `read` is refused on it
    updateById: { authorize: { action: 'write', resource: 'orders' } },
    updateBy: { authorize: { action: 'write', resource: 'orders' } },
    deleteById: { authorize: { action: 'write', resource: 'orders' } },
    deleteBy: { authorize: { action: 'write', resource: 'orders' } },
  },
});
```

### Route Customization Examples

```typescript
import { Authentication, CrudControllerFactory } from '@venizia/ignis';
import { z } from '@hono/zod-openapi';

const CreateUserSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  role: z.enum(['admin', 'user']).default('user'),
});

const PublicUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  createdAt: z.string(),
});

const UserController = CrudControllerFactory.build({
  repository: UserRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: {
    find: {
      authenticate: { skip: true },
      response: { schema: z.array(PublicUserSchema) },
    },
    findById: {
      authenticate: { skip: true },
      response: { schema: PublicUserSchema },
    },
    create: {
      request: { body: CreateUserSchema },
      response: { schema: PublicUserSchema },
    },
    deleteById: {
      authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    },
  },
});
```

### Full Example

```typescript
// src/controllers/configuration.controller.ts
import { ConfigurationRepository } from '@/repositories';
import { controller, CrudControllerFactory, CrudRoutes } from '@venizia/ignis';

const BASE_PATH = '/configurations';

const _ConfigurationController = CrudControllerFactory.build({
  repository: ConfigurationRepository,
  isStrict: { path: true, requestSchema: true },
  routes: {
    ...CrudRoutes.READ,
    create: true,
    updateById: true,
    deleteById: true,
  },
});

@controller({ path: BASE_PATH })
export class ConfigurationController extends _ConfigurationController {}
```

### Overriding CRUD Methods with Strong Typing

When extending a generated CRUD controller, you can override methods using `TRouteContext` and explicit type arguments for validation.

```typescript
import { ConfigurationRepository } from '@/repositories';
import { Authentication, controller, CrudControllerFactory, TRouteContext } from '@venizia/ignis';
import { z } from '@hono/zod-openapi';

const BASE_PATH = '/configurations';

const CreateConfigurationSchema = z.object({
  code: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  group: z.string().min(1).max(50),
});

type TCreateConfiguration = z.infer<typeof CreateConfigurationSchema>;

const CreateResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  message: z.string(),
});

const _Controller = CrudControllerFactory.build({
  repository: ConfigurationRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: {
    count: { authenticate: { skip: true } },
    create: {
      request: { body: CreateConfigurationSchema },
      response: { schema: CreateResponseSchema },
    },
    updateById: true,
    deleteById: true,
  },
});

@controller({ path: BASE_PATH })
export class ConfigurationController extends _Controller {
  override async create(opts: { context: TRouteContext }) {
    const { context } = opts;
    const data = context.req.valid<TCreateConfiguration>('json');

    this.logger.info('[create] code: %s, group: %s', data.code, data.group);

    // Custom business logic here...
    return super.create(opts);
  }

  override async updateById(opts: { context: TRouteContext }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: string }>('param');

    this.logger.info('[updateById] id: %s', id);

    return super.updateById(opts);
  }

  override async deleteById(opts: { context: TRouteContext }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: string }>('param');

    this.logger.warn('[deleteById] Deleting id: %s', id);

    return super.deleteById(opts);
  }
}
```

### Generated Controller Internal Methods

The factory-generated controller includes a `normalizeCountData` method that checks the `x-request-count` header to determine response format:

- When `x-request-count` is `"true"` or omitted: returns `{ count, data }`
- When `x-request-count` is `"false"`: returns data only

Bulk operations (`updateBy`, `deleteBy`) require a non-empty `where`, in the query or the JSON body - `400 Bad Request` if it is in neither or both. In a `PATCH /` body, `where` is reserved and never written. An override reads both with `resolveBulkWhere({ context, where: { fromQuery, fromBody } })`.

## See Also

- **Related References:**
  - [gRPC Controllers](./grpc-controllers.md) - gRPC controller reference with ConnectRPC integration
  - [Services](./services.md) - Business logic layer called by controllers
  - [Repositories](./repositories/) - Data access layer for CRUD operations
  - [Middlewares](./middlewares.md) - Request/response middleware
  - [Application](./application.md) - Application setup and controller mounting
  - [Dependency Injection](./dependency-injection.md) - DI patterns and injection

- **Guides:**
  - [Controllers Guide](/guides/core-concepts/rest-controllers)
  - [Building a CRUD API](/guides/tutorials/building-a-crud-api)

- **Best Practices:**
  - [API Usage Examples](/best-practices/api-usage-examples)
  - [Troubleshooting Tips](/best-practices/troubleshooting-tips)
  - [Security Guidelines](/best-practices/security-guidelines)

- **External Resources:**
  - [OpenAPI Specification](https://swagger.io/specification/)
  - [HTTP Methods](https://developer.mozilla.org/en-US/docs/Web/HTTP/Methods)
