---
title: REST Controllers Reference
description: Technical reference for REST controllers, transports, RESTComponent, and controller hierarchy
difficulty: intermediate
---

# REST Controllers Reference

Technical reference for REST controller classes - the foundation for HTTP/JSON and JSX endpoints in IGNIS. For gRPC controllers using ConnectRPC, see [gRPC Controllers Reference](./grpc-controllers.md).

## Pages in This Section

| Page | Covers |
| --- | --- |
| [REST Controllers Reference](./controllers.md) | This page: transport system, `RESTComponent`, `AbstractRESTController`, and `BaseRESTController` overview |
| [Route Definitions and Responses](./controllers/route-definitions.md) | `@api`/`@get`/`@post`/`@put`/`@patch`/`@del`, `defineRoute`, `bindRoute`, `defineJSXRoute`, `respond`, extras, list headers, and standard schemas |
| [CRUD Controller Factory](./controllers/crud-controller-factory.md) | `CRUDControllerFactory.build`, default request bodies, `getBaseWhere`, customization, auth priority, and bulk operations |
| [Controller Types](./controllers/key-types.md) | `IAuthRouteConfig`, `IControllerOptions`, `TContextOf`, `TRouteContext`, `IController`, and CRUD route types |

## Controller Transport System

`@controller` accepts a `transport` field to distinguish REST, gRPC, and IPC controllers. An IGNIS server mounts REST and gRPC. It ignores IPC controllers, which an IPC component outside the server serves.

### `ControllerTransports`

```typescript
import type { TConstValue } from '@venizia/ignis-helpers/common';
import { ConstClass } from '@venizia/ignis-helpers/common';

export class ControllerTransports extends ConstClass {
  static readonly REST = 'rest';
  static readonly GRPC = 'grpc';
  static readonly IPC = 'ipc';
}

export type TControllerTransport = TConstValue<typeof ControllerTransports>;
```

### `TControllerMetadata`

```typescript
interface IBaseControllerMetadata extends IArtifactRegistrationOptions {
  tags?: string[];
  description?: string;
}

interface IRESTControllerMetadata extends IBaseControllerMetadata {
  path: string;
  transport?: typeof ControllerTransports.REST;
}

interface IGRPCControllerMetadata<ServiceType = unknown> extends IBaseControllerMetadata {
  path: string;
  transport: typeof ControllerTransports.GRPC;
  service: ServiceType;
}

interface IIPCControllerMetadata<ContractType = unknown> extends IBaseControllerMetadata {
  transport: typeof ControllerTransports.IPC;
  contract: ContractType;
}

type TControllerMetadata =
  | IRESTControllerMetadata
  | IGRPCControllerMetadata
  | IIPCControllerMetadata;
```

REST controllers omit `transport` by default. Every variant also takes the registration options of `IArtifactRegistrationOptions` (see `@controller` below). An IPC controller has no `path`.

### `@controller` Decorator

`@controller(metadata)` registers the class as an `ArtifactTypes.CONTROLLER` artifact (default scope `BindingScopes.SINGLETON`), forwards `IArtifactRegistrationOptions` (`binding`, `allowOverride`, `scope`, `order`, `when`, `after`), and records its transport metadata in `MetadataRegistry`.

```typescript
import { BaseRESTController, controller } from '@venizia/ignis';

@controller({ path: '/orders', tags: ['Order'] })
export class OrderController extends BaseRESTController {
  constructor() {
    super({ scope: OrderController.name });
  }

  override binding(): void {}
}
```

### Application Transport Configuration

`transports` is a key on `config` (defaults to `['rest']`):

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import { BaseApplication, ControllerTransports } from '@venizia/ignis';

const applicationConfigs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};

export class MyApplication extends BaseApplication {
  constructor() {
    super({ scope: MyApplication.name, config: applicationConfigs });
  }
}
```

## `RESTComponent`

`RESTApplication.registerControllers()` instantiates `RESTComponent` automatically when `transports` includes `'rest'`. It drains all bindings tagged `BindingNamespaces.CONTROLLER` in batches, skips `'grpc'` and `'ipc'`, requires a non-empty `metadata.path`, resolves and configures each controller, and mounts its router on the root router. See [Components Reference](./components.md#restcomponent) for the full loop details.

## `AbstractRESTController`

Base class integrating Hono's `OpenAPIHono` router with IGNIS DI, authentication/authorization middleware, form-body reading, and OpenAPI schema generation.

```typescript
abstract class AbstractRESTController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  Definitions extends Record<string, IAuthRouteConfig> = Record<string, IAuthRouteConfig>,
> extends BaseHelper implements IController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions>
```

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name, typically `MyController.name`. |
| `path` | `string` | `undefined` | Base route path. Used only when `@controller({ path })` is absent. |
| `isStrict` | `boolean` | `true` | Hono strict trailing-slash flag on the sub-router. Once mounted, the application's `path.isStrict` decides trailing-slash matching. |

Path resolution priority: `@controller` decorator metadata overrides the constructor `path`. Throws if neither provides a path.

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `isConfigured` | `boolean` | Guard that prevents `configure()` from running more than once. |
| `router` | `OpenAPIHono` | Controller's Hono router instance. |
| `path` | `string` | Resolved base path. |
| `definitions` | `Definitions` | Route definition configs (used by factory-generated controllers). |

### Methods

- **`getRouter()`**: returns `this.router`.
- **`configure(opts?)`**: idempotent async setup. Because Hono matches routes in registration order, `configure()` registers by path shape rather than declaration order:
  1. `registerRoutesFromRegistry({ paths: RoutePathScopes.STATIC })` (decorator routes without path parameters)
  2. `await this.binding()` (manual routes defined in your override)
  3. `await this.bindDefaultRoutes()` (generated default routes, such as CRUD routes)
  4. `registerRoutesFromRegistry({ paths: RoutePathScopes.PARAM })` (decorator routes with `/{id}` or `/:id`, so they never shadow static paths like `/count`)
  5. Sets `this.isConfigured = true`.
- **`registerRoutesFromRegistry({ paths? })`**: reads decorator route metadata (`STATIC`, `PARAM`, or `ALL`, defaulting to `ALL`) and binds each handler via `bindRoute().to()`. Also reports dropped legacy route decorators via `DroppedRouteDecorators.report()`.
- **`buildRouteMiddlewares({ configs })`**: strips `authenticate` and `authorize`, builds `security` specs and middleware in order:
  1. `authenticate` (throws if `strategies` is missing or empty; logs unregistered strategy names at error level via `AuthenticationStrategyRegistry.reportUnregistered`).
  2. `authorize` (single spec or array, after `authenticate`).
  3. Custom `middleware` (single handler or array).
  4. `FormBodyMiddleware.read` (last, when `request.body.content` declares a form content type).
- **`getRouteConfigs({ configs })`**: runs `buildRouteMiddlewares()`, appends `this.scope` to `tags`, sets `security` and `middleware`, and returns Hono's `createRoute(...)` result.
- **`getJSXRouteConfigs({ configs })`**: merges `OpenAPIResponse.html({ description: 'HTML page' })` beneath `configs.responses` and delegates to `getRouteConfigs()`.
- **`binding()`**: abstract method for manual `defineRoute`, `bindRoute`, or `defineJSXRoute` registrations.
- **`bindDefaultRoutes()`**: optional hook for generated controllers; runs after `binding()` so custom routes override matching default paths.

## `BaseRESTController`

Concrete base class extending `AbstractRESTController` with route registration and response helpers. See [Route Definitions and Responses](./controllers/route-definitions.md) for full signatures and examples:

- Route registration: `defineRoute()`, `bindRoute()`, `defineJSXRoute()`, `toHonoHandler()`.
- Responses and list headers: `respond()`, `setListHeaders()`, `DataRange.toContentRange()`, `normalizeCountData()`, `getRequestedExtras()`.
- Timing: `measure({ scope, args, task })` wraps `Timing.measure` at `debug` level.

### Extras beside the rows

A list or write route can offer optional computed figures (`extra`) requested by clients via `x-request-extra`. See [Extras beside the rows](./controllers/route-definitions.md#extras-beside-the-rows).

### `TContextOf`

`TContextOf<RouteConfig, RouteEnv>` types `context.req.valid()` directly from a route config's schemas. See [`TContextOf`](./controllers/key-types.md#tcontextof).

## `CRUDControllerFactory`

`CRUDControllerFactory.build()` generates a typed `BaseRESTController` subclass from a `@repository` class with only the routes you list. See [CRUD Controller Factory](./controllers/crud-controller-factory.md).

### Default request bodies

Generated write routes strip server-stamped keys declared by `@model` `settings.properties.stamped` (and `id` on updates). See [Default request bodies](./controllers/crud-controller-factory.md#default-request-bodies).

## See Also

- [gRPC Controllers Reference](./grpc-controllers.md) - ConnectRPC controllers and RPC decorators
- [Middlewares Reference](./middlewares.md) - Global middlewares, CORS, body limit, error handling
- [Components Reference](./components.md) - `RESTComponent` and custom components
- [Services Reference](./services.md) - Business logic layer
- [Repositories Reference](./repositories/) - Data access layer
- [REST Controllers Guide](/guides/core-concepts/rest-controllers) - Practical walkthrough
- [Route Definitions Style](/best-practices/code-style-standards/route-definitions) - Choosing a route style and list contract
