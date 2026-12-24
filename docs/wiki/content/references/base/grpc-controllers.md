---
title: gRPC Controllers Reference
description: Technical reference for gRPC controller classes, RPC decorators, ConnectRPC adapter, native listener, and GRPCComponent
difficulty: intermediate
---

# gRPC Controllers Reference

Technical reference for gRPC controller classes built on [ConnectRPC](https://connectrpc.com/). REST and gRPC controllers coexist in the same application and share the same DI container, middleware pipeline, and lifecycle.

## Quick Reference

| Symbol | Role |
| --- | --- |
| `AbstractGRPCController` | Abstract base class with RPC registration, ConnectRPC adapter mounting, and idempotent `configure()`. |
| `BaseGRPCController` | Concrete base class providing `bindRoute()` and `defineRoute()`. |
| `GRPCRequestAdapter` | Internal bridge mounting one Hono route per RPC (`/package.Service/Method`). |
| `GRPCComponent` | Auto-discovers gRPC controllers, mounts them, and runs the optional native port. |
| `GRPCListenerHelper` | Native gRPC HTTP/2 listener (`node:http2`). |
| `@controller` | Class decorator with `transport: ControllerTransports.GRPC` and `service`. |
| `@rpc`, `@unary`, `@serverStream`, `@clientStream`, `@bidiStream` | Method decorators registering RPC handlers. |

## Setup and Imports

Installation, protobuf generation, and a first call are covered in [Build a gRPC service](/guides/core-concepts/grpc/build-a-service). All options are in [Configuration and limits](/guides/core-concepts/grpc/configuration).

| Import | Package |
| --- | --- |
| `BaseGRPCController`, decorators, `ControllerTransports`, `IGRPCNativeOptions` | `@venizia/ignis` |
| `GRPCComponent`, `GRPCBindingKeys`, `IGRPCComponentConfig` | `@venizia/ignis/grpc` |
| `GRPC` constants | `@venizia/ignis-helpers` |

`@connectrpc/connect` and `@connectrpc/connect-node` (native port only) are optional peers of `@venizia/ignis`. Generated protobuf code uses `@bufbuild/protobuf`.

## `BaseGRPCController` and `AbstractGRPCController`

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name (`this.logger.for('methodName')`). |
| `path` | `string` | `undefined` | HTTP mount path fallback when `@controller({ path })` is absent. |

`@controller({ path })` overrides constructor `path`. Throws if neither provides a path.

### Generic Parameters

```typescript
class BaseGRPCController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ServiceType = unknown,
  ConfigurableOptions extends object = {},
>
```

`AbstractGRPCController` defaults `ServiceType` to `Parameters<ConnectRouter['service']>[0]` for stricter checking on `service`.

### `@controller` Metadata for gRPC

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `path` | `string` | required | HTTP base path for the controller's RPC routes. |
| `transport` | `typeof ControllerTransports.GRPC` | required | Marks the controller for `GRPCComponent`. |
| `service` | `ServiceType` | required | ConnectRPC service descriptor from generated protobuf code. |
| `tags` | `string[]` | `undefined` | Optional metadata tags. |
| `description` | `string` | `undefined` | Optional description. |

> [!NOTE]
> If `service` is missing or falsy when `GRPCComponent` runs, the controller is skipped with a warning and no routes are mounted.

### Route Definition Patterns

#### 1. Decorators (Recommended)

```typescript
import { create } from '@bufbuild/protobuf';
import { BaseGRPCController, controller, ControllerTransports, unary } from '@venizia/ignis';
import { GreeterServiceDef, SayHelloResponseSchema } from './gen/greeter_pb';
import type { SayHelloRequest, SayHelloResponse } from './gen/greeter_pb';

@controller({
  path: '/grpc',
  transport: ControllerTransports.GRPC,
  service: GreeterServiceDef,
})
export class GreeterController extends BaseGRPCController {
  constructor() {
    super({ scope: GreeterController.name });
  }

  override binding(): void {}

  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest }): Promise<SayHelloResponse> {
    return create(SayHelloResponseSchema, { message: `Hello, ${opts.request.name}!` });
  }
}
```

#### 2. `defineRoute()`

```typescript
import { create } from '@bufbuild/protobuf';
import { GRPC } from '@venizia/ignis-helpers/common';

override binding(): void {
  this.defineRoute({
    configs: { name: 'sayHello', method: GRPC.Methods.UNARY },
    handler: async () => {
      return create(SayHelloResponseSchema, { message: 'Hello!' });
    },
  });
}
```

#### 3. `bindRoute().to()`

```typescript
import { create } from '@bufbuild/protobuf';
import { GRPC } from '@venizia/ignis-helpers/common';

override binding(): void {
  this.bindRoute({
    configs: { name: 'sayHello', method: GRPC.Methods.UNARY },
  }).to({
    handler: async () => {
      return create(SayHelloResponseSchema, { message: 'Hello!' });
    },
  });
}
```

### Lifecycle and Middleware

`configure()` is idempotent (guarded by `isConfigured`) and runs in three steps:

1. `await this.binding()` (imperative and fluent routes).
2. `this.registerRPCsFromRegistry()` (decorator routes).
3. `GRPCRequestAdapter.build(...)` (builds one Hono route per RPC and mounts on `this.router`).

`this.definitions` holds the registered RPCs (`Record<string, IRPCRegistration>`), keyed by the proto method name; `GRPCRequestAdapter` reads it. Registering two handlers with the same `name` overwrites the earlier entry and logs a warning. `name` must match an RPC of the service in your `.proto`; otherwise `GRPCRequestAdapter.build()` throws.

An RPC with no `authenticate` is public and keeps the server's idle timeout. `buildRPCMiddlewares({ configs })` throws if `configs.authenticate` names no strategy (`strategies` missing or empty), logs unregistered strategy names at error level via `AuthenticationStrategyRegistry.reportUnregistered()`, and appends `authorize` middleware(s) after `authenticate`.

## RPC Decorators

| Decorator | Method Constant | Notes |
| --- | --- | --- |
| `@rpc({ configs })` | explicit `configs.method` | Base decorator accepting full `IRPCMetadata`. |
| `@unary({ configs })` | `GRPC.Methods.UNARY` (`'unary'`) | Single request, single response. |
| `@serverStream({ configs })` | `GRPC.Methods.SERVER_STREAMING` (`'server_streaming'`) | Handler is an async generator or returns an async iterable. |
| `@clientStream({ configs })` | `GRPC.Methods.CLIENT_STREAMING` (`'client_streaming'`) | `request` is an async iterable; handler returns one response. |
| `@bidiStream({ configs })` | `GRPC.Methods.BIDI_STREAMING` (`'bidi_streaming'`) | Native HTTP/2 port only; the HTTP/1.1 application port returns HTTP `505`. |

Shorthand decorators accept `{ configs: Omit<IRPCMetadata, 'method'> }`. See [gRPC call kinds](/guides/core-concepts/grpc/call-kinds).

## Type Definitions

```typescript
interface IRPCMetadata {
  name: string;
  method: TGRPCMethod;
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}

interface IRPCRegistration<RouteEnv extends Env = Env> {
  configs: IRPCMetadata;
  handler: TRPCHandler<unknown, unknown, RouteEnv>;
  middlewares: TRPCMiddleware<RouteEnv>[];
}

type TRPCMiddleware<RouteEnv extends Env = Env> = (
  context: TRouteContext<RouteEnv>,
  next: Next,
) => TValueOrPromise<void | Response>;

type TRPCHandler<
  RequestType = unknown,
  ResponseType = unknown,
  RouteEnv extends Env = Env,
> = (opts: {
  request: RequestType;
  context: TRouteContext<RouteEnv>;
  rpc: HandlerContext;
}) => TValueOrPromise<ResponseType>;
```

The adapter always calls handlers with `{ request, context, rpc }` (declare only the fields you read):

| `rpc` Member | Purpose |
| --- | --- |
| `signal` | Aborted at deadline or client disconnect (see [deadlines](/guides/core-concepts/grpc/deadlines-and-timeouts)). |
| `timeoutMs()` | Milliseconds remaining, or `undefined` when no deadline is set. |
| `requestHeader` | Incoming request headers. |
| `responseHeader`, `responseTrailer` | Outgoing response headers and trailers. |

Additional interfaces:

- `IGRPCControllerOptions`: `{ scope: string; path?: string }`.
- `IGRPCBindRouteOptions`: `{ configs: IRPCMetadata; to: ({ handler }) => IGRPCDefineRouteOptions }`.
- `IGRPCDefineRouteOptions`: `{ configs: IRPCMetadata }`.
- `IGRPCController`: extends `IConfigurable` with `service`, `router`, `definitions`, `getRouter()`, `bindRoute()`, and `defineRoute()`.
- `IConnectAdapterResult`: `{ paths: string[]; router: Hono<RouteEnv> }`.

## `GRPCRequestAdapter`

Internal bridge built by `AbstractGRPCController.configure()`:

```text
RPC route (global middleware has run)
  -> ConnectRPC handler (Hono context in context values)
    -> interceptors
      -> authenticate, then authorize
        -> handler({ request, context, rpc })
  -> application port: context.newResponse(...) keeping earlier headers
  -> native port: written directly to the HTTP/2 stream with trailers
```

`GRPCRequestAdapter.build()` accepts `{ controller, interceptors?, module?, limits?, native?, shutdownTimeoutSignal?, idleTimeout? }`. `shutdownTimeoutSignal` aborts `rpc.signal` on the application port when shutdown timeout expires; `idleTimeout` is the server's idle timeout, restored on the connection when a call ends. It throws when `limits.maxMessageSize` is not a positive size, when an RPC name is absent or has a mismatched call kind on the service descriptor, or when a required peer cannot be loaded.

By default, `Modular.load` resolves `@connectrpc/connect`, `@connectrpc/connect/protocol`, and (for the native port) `@connectrpc/connect-node` from the project root. For compiled binaries, pass `module` in `GRPCComponent` options (see [pass the peers to a compiled binary](/guides/core-concepts/grpc/configuration#pass-the-peers-to-a-compiled-binary)).

## Native gRPC Listener and `GRPCComponent`

When `options.native` is enabled, `GRPCComponent` creates a `GRPCListenerHelper` (`node:http2`) and binds it at `GRPCBindingKeys.GRPC_NATIVE_LISTENER`:

| Method | Behavior |
| --- | --- |
| `start()` | Binds the native port (rejects if already in use); runs in a post-start hook. |
| `stop()` | Drains and closes the port (concurrent calls wait for the first); runs in a post-stop hook. |
| `getAddress()` | Returns `{ host, port }`, or `undefined` when not listening. |

`GRPCNativeCallStore.read({ env })` reads the underlying Node request/response from a native call's `env`; `requestIP()` backs `getConnInfo` from `@hono/bun`. Each `/package.Service/Method` path on the native port has at most one owner; two controllers declaring the same RPC path throw during boot.

`BaseApplication.registerControllers()` instantiates `GRPCComponent` automatically when `configs.transports` includes `ControllerTransports.GRPC` (skips `'rest'` and `'ipc'`, throws on unknown transports). A controller declared with the gRPC transport while `'grpc'` is missing from `transports` is logged at error level and not mounted. See [Components Reference](./components.md#grpccomponent) for the full binding loop, `GRPCBindingKeys`, and `IGRPCComponentConfig`.

## `GRPC` Constants

Exported from `@venizia/ignis-helpers`:

- **`GRPC.Methods`**: `UNARY` (`'unary'`), `SERVER_STREAMING` (`'server_streaming'`), `CLIENT_STREAMING` (`'client_streaming'`), `BIDI_STREAMING` (`'bidi_streaming'`).
- **`GRPC.ResultCodes`**: `OK` (`0`), `CANCELLED` (`1`), `UNKNOWN` (`2`), `INVALID_ARGUMENT` (`3`), `DEADLINE_EXCEEDED` (`4`), `NOT_FOUND` (`5`), `ALREADY_EXISTS` (`6`), `PERMISSION_DENIED` (`7`), `RESOURCE_EXHAUSTED` (`8`), `FAILED_PRECONDITION` (`9`), `ABORTED` (`10`), `OUT_OF_RANGE` (`11`), `UNIMPLEMENTED` (`12`), `INTERNAL` (`13`), `UNAVAILABLE` (`14`), `DATA_LOSS` (`15`), `UNAUTHENTICATED` (`16`).
- **`GRPC.Headers`**: `GRPC_STATUS` (`'grpc-status'`), `GRPC_MESSAGE` (`'grpc-message'`), `GRPC_TIMEOUT` (`'grpc-timeout'`), `GRPC_ENCODING` (`'grpc-encoding'`), and related gRPC protocol headers.
- **`GRPC.HeaderValues`**: `GRPC` (`'application/grpc'`), `GRPC_PROTO` (`'application/grpc+proto'`), `GRPC_JSON` (`'application/grpc+json'`), `GRPC_WEB` (`'application/grpc-web'`), `GRPC_WEB_PROTO` (`'application/grpc-web+proto'`), `GRPC_WEB_JSON` (`'application/grpc-web+json'`), `GRPC_WEB_TEXT` (`'application/grpc-web-text'`).

## Component-Based Registration

Register gRPC controllers inside a component's `binding()` with `this.application.controller(MyGRPCController)`. `GRPCComponent` discovers them via its batched re-fetch loop. See [Components Reference](./components.md).

## Behaviour Guides

| Topic | Page |
| --- | --- |
| Authentication and interceptor order | [gRPC authentication](/guides/core-concepts/grpc/authentication) |
| Error codes | [gRPC errors](/guides/core-concepts/grpc/errors) |
| Deadlines and idle timeout | [gRPC deadlines and timeouts](/guides/core-concepts/grpc/deadlines-and-timeouts) |
| Streaming | [gRPC call kinds](/guides/core-concepts/grpc/call-kinds) |

## See Also

- [REST Controllers Reference](./controllers.md) - REST controllers and transport system
- [Components Reference](./components.md) - `GRPCComponent` and custom components
- [Dependency Injection Reference](./dependency-injection.md) - Container, `@inject`, and binding keys
- [Services Reference](./services.md) - Business logic layer
