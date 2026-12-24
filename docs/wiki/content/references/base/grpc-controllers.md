---
title: gRPC Controllers Reference
description: Technical reference for gRPC controller classes, RPC decorators, ConnectRPC adapter, native listener, and GRPCComponent
difficulty: intermediate
---

# gRPC Controllers Reference

Technical reference for gRPC controllers built on [ConnectRPC](https://connectrpc.com/). REST and gRPC controllers share the same DI container, middleware pipeline, and lifecycle. For setup and protobuf generation, see [Build a gRPC service](/guides/core-concepts/grpc/build-a-service).

## Imports and Peers

| Import | Package |
| --- | --- |
| `BaseGRPCController`, decorators, `ControllerTransports`, `IGRPCNativeOptions` | `@venizia/ignis` |
| `GRPCComponent`, `GRPCBindingKeys`, `IGRPCComponentConfig` | `@venizia/ignis/grpc` |
| `GRPC` constants (`Methods`, `ResultCodes`, `Headers`, `HeaderValues`) | `@venizia/ignis-helpers` |

`@connectrpc/connect` and `@connectrpc/connect-node` (native port only) are optional peers of `@venizia/ignis`. Generated protobuf code uses `@bufbuild/protobuf`.

## `BaseGRPCController` and `AbstractGRPCController`

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name (`this.logger.for('methodName')`). |
| `path` | `string` | `undefined` | HTTP mount path fallback when `@controller({ path })` is absent. |

`@controller({ path })` overrides constructor `path`. Throws if neither provides a path. `AbstractGRPCController` defaults `ServiceType` to `Parameters<ConnectRouter['service']>[0]`; `BaseGRPCController` defaults it to `unknown`.

### `@controller` Metadata for gRPC

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `path` | `string` | required | HTTP base path for the controller's RPC routes. |
| `transport` | `typeof ControllerTransports.GRPC` | required | Marks the controller for `GRPCComponent`. |
| `service` | `ServiceType` | required | ConnectRPC service descriptor from generated protobuf code. |
| `tags` | `string[]` | `undefined` | Optional metadata tags. |
| `description` | `string` | `undefined` | Optional description. |

If `service` is missing or falsy when `GRPCComponent` runs, the controller is skipped with a warning and no routes are mounted.

### Route Registration

```typescript
import { create } from '@bufbuild/protobuf';
import { BaseGRPCController, controller, ControllerTransports, unary } from '@venizia/ignis';
import type { SayHelloRequest, SayHelloResponse } from './gen/greeter_pb';
import { GreeterServiceDef, SayHelloResponseSchema } from './gen/greeter_pb';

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

  // Public RPC (no authenticate configured).
  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest }): Promise<SayHelloResponse> {
    return create(SayHelloResponseSchema, { message: `Hello, ${opts.request.name}!` });
  }
}
```

Inside `binding()`, you can also register RPCs with `this.defineRoute({ configs, handler })` or `this.bindRoute({ configs }).to({ handler })`.

### Lifecycle and Auth Validation

`configure()` is idempotent (guarded by `isConfigured`) and runs `await this.binding()`, `this.registerRPCsFromRegistry()`, and `GRPCRequestAdapter.build(...)`.

- `this.definitions` holds registered RPCs keyed by proto method name; duplicate names overwrite the earlier entry and log a warning.
- `name` must match an RPC on the `.proto` service descriptor, otherwise `GRPCRequestAdapter.build()` throws.
- An RPC with no `authenticate` is **public** and keeps the server's idle timeout.

> [!WARNING] Boot-time auth validation
> `buildRPCMiddlewares({ configs })` throws at boot if `configs.authenticate` has missing or empty `strategies`, and logs unregistered strategy names at `error` level. It also throws if `configs.authorize` names no spec (`[]`, `{ skip: false }`, or an entry missing `action` or `resource`): `[Controller] RPC "<name>": authorize names no spec`. Remove `authorize` for an open RPC.

## RPC Decorators

| Decorator | Method Constant | Notes |
| --- | --- | --- |
| `@rpc({ configs })` | explicit `configs.method` | Base decorator accepting full `IRPCMetadata`. |
| `@unary({ configs })` | `GRPC.Methods.UNARY` | Single request, single response. |
| `@serverStream({ configs })` | `GRPC.Methods.SERVER_STREAMING` | Async generator or async iterable return value. |
| `@clientStream({ configs })` | `GRPC.Methods.CLIENT_STREAMING` | `request` is an async iterable; returns one response. |
| `@bidiStream({ configs })` | `GRPC.Methods.BIDI_STREAMING` | Native HTTP/2 port only; the HTTP/1.1 app port returns HTTP `505`. |

Shorthand decorators take `{ configs: Omit<IRPCMetadata, 'method'> }`.

## Key Types

```typescript
interface IRPCMetadata {
  name: string;
  method: TGRPCMethod;
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}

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

`rpc` provides `signal` (aborted at deadline or client disconnect), `timeoutMs()`, `requestHeader`, `responseHeader`, and `responseTrailer`. Additional contracts: `IRPCRegistration`, `TRPCMiddleware`, `IGRPCControllerOptions`, `IGRPCBindRouteOptions`, `IGRPCDefineRouteOptions`, `IGRPCController`, and `IConnectAdapterResult`.

## `GRPCRequestAdapter`

Execution order per call: global middleware -> ConnectRPC handler -> interceptors -> `authenticate`, then `authorize` -> `handler({ request, context, rpc })`.

`GRPCRequestAdapter.build()` accepts `{ controller, interceptors?, module?, limits?, native?, shutdownTimeoutSignal?, idleTimeout? }`.

- `limits.maxMessageSize` defaults to **5 MiB** (`BodyLimits.DEFAULT_MAX_SIZE`, overriding ConnectRPC's 4 GiB default). Non-positive or invalid sizes throw at boot.
- `shutdownTimeoutSignal` aborts `rpc.signal` when graceful shutdown times out on the application port.
- `idleTimeout` is restored on the connection when a call ends.
- By default, `Modular.load` resolves `@connectrpc/connect`, `@connectrpc/connect/protocol`, and (for native) `@connectrpc/connect-node`. Pass `module` in `GRPCComponent` options for compiled binaries (see [Configuration](/guides/core-concepts/grpc/configuration#pass-the-peers-to-a-compiled-binary)).

## Native Listener and `GRPCComponent`

When `options.native` is enabled, `GRPCComponent` creates a `GRPCListenerHelper` (`node:http2`) bound at `GRPCBindingKeys.GRPC_NATIVE_LISTENER` with `start()`, `stop()`, and `getAddress()` (`{ host, port } | undefined`).

- `GRPCNativeCallStore.read({ env })` reads the underlying Node request/response; `requestIP()` backs `getConnInfo` from `@hono/bun`.
- Each `/package.Service/Method` path on the native port has one owner; duplicate RPC paths throw at boot.
- `BaseApplication.registerControllers()` installs `GRPCComponent` when `configs.transports` includes `ControllerTransports.GRPC`. A gRPC controller declared without `'grpc'` in `transports` logs an error and is not mounted.

## See also

- [REST Controllers Reference](./controllers.md)
- [Components Reference](./components.md#grpccomponent)
- [gRPC Configuration and Limits](/guides/core-concepts/grpc/configuration)
