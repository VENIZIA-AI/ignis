---
title: Components Reference
description: Reference for BaseComponent, @component, @provide, transport components, and built-in components
difficulty: advanced
---

# Components Reference

`BaseComponent` packages reusable services, controllers, bindings, and providers into pluggable modules. It extends `BaseHelper` (providing `this.logger`) and implements `IConfigurable<ConfigurableOptions>`.

## `BaseComponent<ConfigurableOptions>`

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope name (typically `MyComponent.name`) |
| `initDefault` | `{ enable: false } \| { enable: true; container: Container }` | `{ enable: false }` | Auto-registers `bindings` into `container` during `configure()` |
| `bindings` | `Record<string, Binding>` | `{}` | Default bindings exposed by the component |

### Properties and methods

| Member | Access / Signature | Behavior |
|---|---|---|
| `bindings` | `protected Record<string, Binding>` | Default `Binding` map |
| `initDefault` | `protected TInitDefault` | Controls automatic registration of `bindings` |
| `isConfigured` | `protected boolean` | Idempotency guard; makes a second `configure()` call a no-op |
| `options` | `public ConfigurableOptions \| undefined` | Options passed via `application.component(Ctor, { options })`. Left `undefined` (not `{}`) so `??` fallbacks work |
| `binding()` | `abstract binding(): TValueOrPromise<void>` | Registers controllers, services, providers, and routes |
| `configure(opts?)` | `async configure(opts?: ConfigurableOptions): Promise<void>` | Stores `this.options = opts`, runs `initDefaultBindings()` if enabled, awaits `binding()`, sets `isConfigured = true` |
| `getOptions()` | `getOptions(): ConfigurableOptions \| undefined` | Returns `this.options`; override to resolve lazily |
| `initDefaultBindings(opts)` | `protected initDefaultBindings(opts: { container: Container }): void` | Registers each entry in `this.bindings` only if `!container.isBound({ key })` |

## Decorators: `@component` and `@provide`

- `@component(opts?)`: marks a class as a `COMPONENT` artifact for `configs.artifacts` or `discoverArtifacts: true`. Accepts `IArtifactRegistrationOptions`. Default scope: `BindingScopes.SINGLETON`.
- `@provide({ key, scope? })`: marks a method on a component or configuration as a lazy provider for `key`. Default scope: `BindingScopes.SINGLETON` (unlike `Binding.toProvider()`, which defaults to `TRANSIENT`). Ignored by manual `this.component(Ctor)`; only `registerArtifacts()` reads it.

```typescript
import { BaseComponent, BindingKey, component, provide } from '@venizia/ignis';

export const GREETER_KEY = BindingKey.build<{ greet(): string }>({
  key: '@app/demo/greeter',
});

@component()
export class DemoComponent extends BaseComponent {
  constructor() {
    super({ scope: DemoComponent.name });
  }

  @provide({ key: GREETER_KEY })
  createGreeter() {
    return {
      greet: () => {
        return 'hello';
      },
    };
  }

  override binding(): void {}
}
```

## Configuration patterns

- Bind a component's options key before `this.component(MyComponent)` in `preConfigure()`; `initDefaultBindings()` leaves existing bindings untouched.
- Pass `{ options }` to `this.component(MyComponent, { options })`. Callback parameter types stay inferred even when another property carries a value built elsewhere.
- When supporting partial overrides, merge top-level and nested objects against `DEFAULT_OPTIONS` inside `binding()`.

## Transport components

Instantiated by `registerControllers()` based on `configs.transports` (default `['rest']`). Values in `ControllerTransports`: `REST = 'rest'`, `GRPC = 'grpc'`, `IPC = 'ipc'`.

Unknown transports throw `[registerControllers] Unsupported transport: '<transport>'`. Discovered gRPC controllers without `'grpc'` in `transports` are logged as errors and left unmounted.

### `RESTComponent`

Exported from `@venizia/ignis-kernel` (re-exported by `@venizia/ignis`). Generic over `<AppEnv, AppSchema, BasePath>`.

During `binding()`:

1. Drains bindings tagged `BindingNamespaces.CONTROLLER` via `application.drainByTag()`.
2. Skips controllers with `transport === 'grpc'` or `'ipc'`.
3. Requires non-empty `metadata.path` (throws otherwise).
4. Resolves the controller, awaits `instance.configure()`, and mounts it with `router.route(metadata.path, instance.getRouter())`.
5. Re-scans after each batch to pick up dynamically registered controllers.

### `GRPCComponent`

Import `GRPCComponent`, `GRPCBindingKeys`, and `IGRPCComponentConfig` from `@venizia/ignis/grpc`. Created by `BaseApplication.registerControllers()` when `transports` includes `'grpc'`.

During `binding()`:

1. Drains `BindingNamespaces.CONTROLLER` bindings with `transport === 'grpc'`.
2. Requires `metadata.path`; skips controllers without a `service` definition (logs a warning).
3. Assigns `connectRPCModule`, `interceptors`, `limits`, `native`, `shutdownTimeoutSignal`, and `idleTimeout`, awaits `instance.configure()`, and mounts the router at `metadata.path`.
4. Listens to `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` and aborts in-flight application-port RPCs after `server.shutdownTimeout` (default `15s`).
5. When `options.native` is enabled, creates `GRPCListenerHelper`, binds `GRPCBindingKeys.GRPC_NATIVE_LISTENER`, and registers post-start and post-stop hooks.

| Binding key | Value | Type |
|---|---|---|
| `GRPCBindingKeys.GRPC_COMPONENT_OPTIONS` | `'@app/grpc/options'` | `IGRPCComponentConfig` |
| `GRPCBindingKeys.GRPC_NATIVE_LISTENER` | `'@app/grpc/native-listener'` | `GRPCListenerHelper` |

| `IGRPCComponentConfig` option | Type | Default | Description |
|---|---|---|---|
| `interceptors` | `Interceptor[]` | `undefined` | ConnectRPC interceptors executed before `authenticate` and `authorize` |
| `limits` | `IGRPCLimits` | `undefined` | Request/message limits for both ports |
| `module` | `IConnectRPCModule` | `undefined` | ConnectRPC peer module for compiled binaries without `node_modules` |
| `native` | `TToggle<IGRPCNativeOptions>` | `undefined` | Enables native gRPC port; when absent or `{ use: false }`, `node:http2` is not loaded |

## Built-in components

| Component | Import path | Role |
|---|---|---|
| `HealthCheckComponent` | `@venizia/ignis` | `GET /health`, `POST /health/ping`, gated `GET /health/stats` |
| `ServerInfoComponent` | `@venizia/ignis` | Public `GET /server/info/time` (no auth) |
| `APIReferenceComponent` | `@venizia/ignis` | OpenAPI JSON (`/doc/openapi.json`) and UI (`/doc/explorer`) |
| `AuthenticateComponent` | `@venizia/ignis` | JWT (JWS/JWKS), Basic, and service-assertion authentication |
| `AuthorizeComponent` | `@venizia/ignis` | Casbin RBAC and `authorize()` middleware |
| `RequestTrackerComponent` | `@venizia/ignis` | Registers `RequestSpyMiddleware` for access/body logging |
| `StaticAssetComponent` | `@venizia/ignis/static-asset` | File upload/download CRUD (S3-compatible or local disk) |
| `MailComponent` | `@venizia/ignis/mail` | Nodemailer, Mailgun, SES, or custom transports |
| `SocketIOComponent` | `@venizia/ignis/socket-io` | Socket.IO server with Redis adapter (Redis binding required) |
| `WebSocketComponent` | `@venizia/ignis/websocket` | Native Bun WebSocket server with Redis pub/sub and heartbeat |
| `RESTComponent` | `@venizia/ignis` | Created by `registerControllers()` when `'rest'` enabled |
| `GRPCComponent` | `@venizia/ignis/grpc` | Created by `registerControllers()` when `'grpc'` enabled |

## See also

- [Creating Components](/guides/core-concepts/components-guide)
- [Dependency Injection Reference](./dependency-injection.md)
- [gRPC Controllers](/references/base/grpc-controllers)
