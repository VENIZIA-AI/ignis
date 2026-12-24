---
title: REST Controllers Reference
description: Technical reference for REST controllers, transports, RESTComponent, and controller hierarchy
difficulty: intermediate
---

# REST Controllers Reference

Technical reference for HTTP/JSON and JSX REST controllers. For gRPC controllers, see [gRPC Controllers Reference](./grpc-controllers.md).

| Page | Covers |
| --- | --- |
| [Route Definitions and Responses](./controllers/route-definitions.md) | Decorators, `defineRoute`, `bindRoute`, `defineJSXRoute`, `respond`, extras, headers |
| [CRUD Controller Factory](./controllers/crud-controller-factory.md) | `CRUDControllerFactory.build`, default request bodies, `getBaseWhere`, auth priority |
| [Controller Types](./controllers/key-types.md) | `IAuthRouteConfig`, `IControllerOptions`, `TContextOf`, `TRouteContext`, CRUD types |

## Controller Transport System

`@controller` uses `transport` to separate REST (`'rest'`), gRPC (`'grpc'`), and IPC (`'ipc'`) controllers. An IGNIS server mounts REST and gRPC controllers and ignores IPC controllers.

### `ControllerTransports`

Exported from `@venizia/ignis-helpers/common` (extends `ConstClass`): `REST` (`'rest'`), `GRPC` (`'grpc'`), `IPC` (`'ipc'`). Type alias: `TControllerTransport`.

### `TControllerMetadata`

Union of `IRESTControllerMetadata`, `IGRPCControllerMetadata`, and `IIPCControllerMetadata`, all extending `IArtifactRegistrationOptions` with optional `tags?: string[]` and `description?: string`.

| Variant | Required Fields | Optional Fields |
| --- | --- | --- |
| `IRESTControllerMetadata` | `path: string` | `transport?: 'rest'` (default) |
| `IGRPCControllerMetadata<ServiceType>` | `path: string`, `transport: 'grpc'`, `service: ServiceType` | - |
| `IIPCControllerMetadata<ContractType>` | `transport: 'ipc'`, `contract: ContractType` | - |

### `@controller` Decorator

Registers the class as an `ArtifactTypes.CONTROLLER` artifact (default scope `BindingScopes.SINGLETON`), forwards `IArtifactRegistrationOptions`, and stores transport metadata in `MetadataRegistry`.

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

Enable transports through `config.transports` (defaults to `['rest']`), for example `transports: [ControllerTransports.REST, ControllerTransports.GRPC]`.

## `RESTComponent`

`RESTApplication.registerControllers()` instantiates `RESTComponent` when `transports` includes `'rest'`. It drains bindings tagged `BindingNamespaces.CONTROLLER` in batches, skips `'grpc'` and `'ipc'`, requires a non-empty `metadata.path`, configures each controller, and mounts its router. See [Components Reference](./components.md#restcomponent).

## `AbstractRESTController`

Base class integrating Hono's `OpenAPIHono` router with DI, auth middleware, form-body parsing, and OpenAPI schema generation.

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name, typically `MyController.name`. |
| `path` | `string` | `undefined` | Base route path used only when `@controller({ path })` is absent. |
| `isStrict` | `boolean` | `true` | Sub-router strict trailing-slash flag. Once mounted, the application's `path.isStrict` wins. |

`@controller({ path })` overrides constructor `path`. Throws if neither provides a path.

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `isConfigured` | `boolean` | Prevents `configure()` from running more than once. |
| `router` | `OpenAPIHono` | Controller's Hono router instance. |
| `path` | `string` | Resolved base path. |
| `definitions` | `Definitions` | Route configs (used by factory-generated controllers). |

### Methods

- **`getRouter()`**: returns `this.router`.
- **`configure(opts?)`**: idempotent setup that registers routes by path shape so param routes never shadow static paths like `/count`:
  1. `registerRoutesFromRegistry({ paths: RoutePathScopes.STATIC })`
  2. `await this.binding()`
  3. `await this.bindDefaultRoutes()`
  4. `registerRoutesFromRegistry({ paths: RoutePathScopes.PARAM })`
  5. Sets `this.isConfigured = true`.
- **`registerRoutesFromRegistry({ paths? })`**: binds decorator routes matching `STATIC`, `PARAM`, or `ALL` (default `ALL`), and reports dropped legacy decorators.
- **`buildRouteMiddlewares({ configs })`**: strips `authenticate` and `authorize`, builds OpenAPI `security` specs, and orders middleware:
  1. `authenticate` (throws at boot if `strategies` is missing or empty; logs unregistered strategy names at `error` level; omit `authenticate` for a public route).
  2. `authorize` (runs after `authenticate`; throws at boot if `[]`, `{ skip: false }`, or any entry lacks `action` or `resource`).
  3. Custom `middleware` (single handler or array).
  4. `FormBodyMiddleware.read` (last, when `request.body.content` declares a form content type).
- **`getRouteConfigs({ configs })`**: calls `buildRouteMiddlewares()`, appends `this.scope` to `tags`, sets `security` and `middleware`, and returns Hono's `createRoute(...)` result.
- **`getJSXRouteConfigs({ configs })`**: merges `OpenAPIResponse.html({ description: 'HTML page' })` beneath `configs.responses` and delegates to `getRouteConfigs()`.
- **`binding()`**: abstract hook for manual route registrations.
- **`bindDefaultRoutes()`**: optional hook for generated controllers; runs after `binding()`.

## `BaseRESTController`

Concrete base class adding `defineRoute()`, `bindRoute()`, `defineJSXRoute()`, `toHonoHandler()`, `respond()`, `setListHeaders()`, `normalizeCountData()`, `getRequestedExtras()`, and `measure()`. See [Route Definitions and Responses](./controllers/route-definitions.md).

### Extras beside the rows

List or write routes can offer optional computed figures (`extra`) requested via `x-request-extra`. See [Extras beside the rows](./controllers/route-definitions.md#extras-beside-the-rows).

## `CRUDControllerFactory`

`CRUDControllerFactory.build()` generates a typed `BaseRESTController` subclass from a `@repository` class with only the routes you list. See [CRUD Controller Factory](./controllers/crud-controller-factory.md).

### Default request bodies

Generated write routes omit server-stamped keys from `@model` `settings.properties.stamped` (and `id` on updates). See [Default request bodies](./controllers/crud-controller-factory.md#default-request-bodies).

## See also

- [gRPC Controllers Reference](./grpc-controllers.md)
- [Middlewares Reference](./middlewares.md)
- [REST Controllers Guide](/guides/core-concepts/rest-controllers)
