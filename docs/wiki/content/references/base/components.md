---
title: Components Reference
description: Technical reference for BaseComponent, @component, @provide, transport components, and built-in components
difficulty: advanced
---

# Components Reference

Technical reference for `BaseComponent` - the foundation for packaging reusable services, controllers, bindings, and providers into pluggable modules in IGNIS.

## `BaseComponent<ConfigurableOptions>` API

`BaseComponent` extends `BaseHelper` (providing `this.logger`) and implements `IConfigurable<ConfigurableOptions>`.

```typescript
import type { IConfigurable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BaseHelper } from '@venizia/ignis-helpers/core';
import type { Binding, Container } from '@venizia/ignis-kernel';

type TInitDefault = { enable: false } | { enable: true; container: Container };

export abstract class BaseComponent<ConfigurableOptions extends object = {}>
  extends BaseHelper
  implements IConfigurable<ConfigurableOptions>
{
  protected bindings: Record<string, Binding>;
  protected initDefault: TInitDefault;
  protected isConfigured = false;
  options?: ConfigurableOptions;

  constructor(opts: {
    scope: string;
    initDefault?: TInitDefault;
    bindings?: Record<string, Binding>;
  }) { /* ... */ }

  abstract binding(): TValueOrPromise<void>;
  getOptions(): ConfigurableOptions | undefined { /* ... */ }
  protected initDefaultBindings(opts: { container: Container }): void { /* ... */ }
  async configure(opts?: ConfigurableOptions): Promise<void> { /* ... */ }
}
```

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name, typically `MyComponent.name`. |
| `initDefault` | `{ enable: false } \| { enable: true; container: Container }` | `{ enable: false }` | Auto-registers `bindings` into `container` during `configure()`. |
| `bindings` | `Record<string, Binding>` | `{}` | Default bindings exposed by the component. |

### Properties

| Property | Type | Access | Description |
| --- | --- | --- | --- |
| `bindings` | `Record<string, Binding>` | `protected` | Map of binding keys to default `Binding` instances. |
| `initDefault` | `TInitDefault` | `protected` | Controls automatic registration of `bindings`. |
| `isConfigured` | `boolean` | `protected` | Idempotency guard that prevents `configure()` from running twice. |
| `options` | `ConfigurableOptions \| undefined` | `public` | Options passed via `application.component(Ctor, { options })`. Left `undefined` (not defaulted to `{}`) so components can fall back with `??`. |

### Methods

| Method | Signature | Description |
| --- | --- | --- |
| `binding` | `abstract binding(): TValueOrPromise<void>` | Implement to register controllers, services, providers, and routes. |
| `configure` | `async configure(opts?: ConfigurableOptions): Promise<void>` | Idempotent entry point. Stores `this.options = opts`, calls `initDefaultBindings()` if enabled, awaits `binding()`, and sets `isConfigured = true`. |
| `getOptions` | `getOptions(): ConfigurableOptions \| undefined` | Returns `this.options`. Override (not the field) to resolve options lazily. |
| `initDefaultBindings` | `protected initDefaultBindings(opts: { container: Container }): void` | Registers each entry in `this.bindings` into `container` only if `!container.isBound({ key })`. |

### Lifecycle Flow

1. The application registers the component via `this.component(MyComponent, { options })` (or `@component()` with artifact registration).
2. During `registerComponents`, the container instantiates the component and runs its constructor (`super(...)`).
3. The application calls `configure(options)` on the component instance.
4. `configure()` exits immediately if `isConfigured` is `true`; otherwise it stores `this.options`, runs `initDefaultBindings()` when `initDefault.enable` is `true`, awaits `binding()`, and sets `isConfigured = true`.
5. `binding()` reads resolved options, registers controllers and services, and completes setup.

## Decorators: `@component` and `@provide`

### `@component(opts?)`

Marks a class as a `COMPONENT` artifact for registration through `configs.artifacts` or `discoverArtifacts: true`. Accepts `IArtifactRegistrationOptions<ApplicationType>` (`binding`, `allowOverride`, `scope`, `order`, `when`). The default scope for components is `BindingScopes.SINGLETON`.

### `@provide({ key, scope? })`

Decorates a method on a component or configuration class as the provider for `key`. During `registerArtifacts`, IGNIS binds `key` to a lazy provider that resolves the owning class and calls the method. Unlike `Binding.toProvider()`, `@provide` defaults to `BindingScopes.SINGLETON`.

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

## Directory Layout and Conventions

Organize a custom component with a `common/` folder for shared contracts and barrel exports at each level:

```text
src/components/health-check/
├── index.ts
├── component.ts
├── controller.ts
└── common/
    ├── index.ts
    ├── keys.ts
    ├── types.ts
    ├── constants.ts
    └── rest-paths.ts
```

- **Binding keys (`keys.ts`).** Build every key with `BindingKey.build<T>({ key: '@app/<component>/<feature>' })` so `get()` and `bind()` stay type-checked.
- **Types (`types.ts`).** Use `I` prefix for interfaces and `T` prefix for type aliases.
- **Constants (`constants.ts`).** Extend `ConstClass` instead of using TypeScript enums, and derive unions with `TConstValue<typeof MyConstants>`.

## Implementing and Configuring a Component

```typescript
import {
  BaseApplication,
  BaseComponent,
  Binding,
  BindingKey,
  CoreBindings,
  controller,
  inject,
} from '@venizia/ignis';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { MyController } from './controller';

export interface IMyComponentOptions {
  restOptions: { path: string };
}

export class MyComponentBindingKeys {
  static readonly OPTIONS = BindingKey.build<IMyComponentOptions>({
    key: '@app/my-component/options',
  });
}

const DEFAULT_OPTIONS: IMyComponentOptions = {
  restOptions: { path: '/my-feature' },
};

export class MyComponent extends BaseComponent<IMyComponentOptions> {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private readonly application: BaseApplication,
  ) {
    super({
      scope: MyComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [MyComponentBindingKeys.OPTIONS]: Binding.bind<IMyComponentOptions>({
          key: MyComponentBindingKeys.OPTIONS,
        }).toValue(DEFAULT_OPTIONS),
      },
    });
  }

  override binding(): TValueOrPromise<void> {
    const options =
      this.getOptions() ??
      this.application.get({ key: MyComponentBindingKeys.OPTIONS, isOptional: true }) ??
      DEFAULT_OPTIONS;

    Reflect.decorate([controller({ path: options.restOptions.path })], MyController);
    this.application.controller(MyController);
  }
}
```

### Configuration Patterns

- **Override before registration.** Bind the component's options key before calling `this.component(MyComponent)` inside `preConfigure()`. `initDefaultBindings()` leaves an existing binding untouched.
- **Call-site options.** Pass `{ options }` to `this.component(MyComponent, { options })`. `BaseComponent.configure()` stores them on `this.options` before `binding()` runs.
- **Partial merges.** When supporting partial overrides, merge top-level and nested objects against `DEFAULT_OPTIONS` inside `binding()`.
- **Manual binding control.** Omit `initDefault` (defaults to `{ enable: false }`) and assign `this.bindings` in the constructor if your component manages registration itself.
- **Dynamic factory controllers.** Loop over configuration entries inside `binding()` and register each generated class via `this.application.controller(Factory.build({ key, entry }))`.

## Controller Transport Components

Transport components are instantiated directly by `registerControllers()` rather than through `this.component()`. Configure enabled transports with `configs.transports` (defaults to `['rest']`).

```typescript
export class ControllerTransports extends ConstClass {
  static readonly REST = 'rest';
  static readonly GRPC = 'grpc';
  static readonly IPC = 'ipc';
}
```

`RESTApplication.registerControllers()` runs `RESTComponent` when `transports` includes `'rest'`. `BaseApplication.registerControllers()` calls `super.registerControllers()`, skips `'rest'` and `'ipc'` (an IPC component outside this package serves IPC controllers), runs `GRPCComponent` for `'grpc'`, and throws `[registerControllers] Unsupported transport: '<transport>'` for any other value.

When gRPC controllers are registered but `'grpc'` is not in `transports`, the application logs an error for each one (`gRPC controller "<key>" discovered but gRPC transport is not enabled. Add "grpc" to transports config.`) and leaves it unmounted.

### `RESTComponent`

Exported from `@venizia/ignis-kernel` (and re-exported by `@venizia/ignis`). Generic over `<AppEnv, AppSchema, BasePath>` to match `RESTApplication`.

During `binding()`:

1. Drains all bindings tagged `BindingNamespaces.CONTROLLER` in batches via `application.drainByTag()`.
2. Skips controllers whose metadata has `transport === ControllerTransports.GRPC` or `ControllerTransports.IPC`.
3. Validates that `metadata.path` is non-empty (throws otherwise).
4. Resolves the controller instance, awaits `instance.configure()`, and mounts it with `router.route(metadata.path, instance.getRouter())`.
5. Re-scans after each batch so controllers registered dynamically by earlier `configure()` calls are picked up.

### `GRPCComponent`

Import `GRPCComponent`, `GRPCBindingKeys`, and `IGRPCComponentConfig` from `@venizia/ignis/grpc` (not re-exported from the main barrel). Application code does not create `GRPCComponent`: `BaseApplication.registerControllers()` does when `transports` includes `'grpc'`.

During `binding()`:

1. Drains all bindings tagged `BindingNamespaces.CONTROLLER`, keeping only those with `transport === ControllerTransports.GRPC`.
2. Validates `metadata.path` is present, resolves the controller, and skips controllers without a `service` definition (logging a warning).
3. Assigns `connectRPCModule`, `interceptors`, `limits`, `native`, `shutdownTimeoutSignal`, and `idleTimeout` (from `projectConfigs.server?.idleTimeout`), awaits `instance.configure()`, and mounts the router at `metadata.path`.
4. Listens to `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` and aborts in-flight application-port RPCs after `server.shutdownTimeout` (defaulting to `ServerShutdown.DEFAULT_TIMEOUT`).
5. When `options.native` is enabled, creates a `GRPCListenerHelper`, binds it at `GRPCBindingKeys.GRPC_NATIVE_LISTENER`, and registers post-start and post-stop hooks to start and stop the native gRPC port.

| Binding Key | Key String | Type |
| --- | --- | --- |
| `GRPCBindingKeys.GRPC_COMPONENT_OPTIONS` | `'@app/grpc/options'` | `IGRPCComponentConfig` |
| `GRPCBindingKeys.GRPC_NATIVE_LISTENER` | `'@app/grpc/native-listener'` | `GRPCListenerHelper` |

| `IGRPCComponentConfig` Option | Type | Default | Description |
| --- | --- | --- | --- |
| `interceptors` | `Interceptor[]` | `undefined` | ConnectRPC interceptors executed before `authenticate` and `authorize`. |
| `limits` | `IGRPCLimits` | `undefined` | Request/message limits for both ports. |
| `module` | `IConnectRPCModule` | `undefined` | ConnectRPC peer module for compiled binaries without `node_modules`. |
| `native` | `TToggle<IGRPCNativeOptions>` | `undefined` | Enables the native gRPC port; when absent or `{ use: false }`, `node:http2` is not loaded. |

## Built-in Components

### Main Barrel (`@venizia/ignis`)

| Component | Key Features |
| --- | --- |
| `HealthCheckComponent` | Mounts `GET /health` (configurable), `POST /health/ping`, and gated `GET /health/stats`. |
| `ServerInfoComponent` | Mounts public `GET /server/info/time` (configurable) with no authentication and no sensitive runtime data. |
| `APIReferenceComponent` | Serves OpenAPI JSON at `/doc/openapi.json` and UI at `/doc/explorer` (Scalar default, Swagger supported); registers JWT, Basic, and Service security schemes. |
| `AuthenticateComponent` | JWT (JWS/JWKS), Basic, and service-assertion authentication strategies plus optional auth controller. |
| `AuthorizeComponent` | Casbin-based RBAC, permission mapping, and `authorize()` middleware. |
| `RequestTrackerComponent` | Registers `RequestSpyMiddleware` for request/response logging. Request IDs are installed earlier by `RESTApplication.registerDefaultMiddlewares()`. |

### Subpath Imports (Excluded from Barrel)

| Component | Import Path | Key Features |
| --- | --- | --- |
| `StaticAssetComponent` | `@venizia/ignis/static-asset` | File upload/download CRUD with S3-compatible or local disk storage. |
| `MailComponent` | `@venizia/ignis/mail` | Nodemailer, Mailgun, Amazon SES, or custom transports; Direct, InternalQueue, or BullMQ executors. |
| `SocketIOComponent` | `@venizia/ignis/socket-io` | Socket.IO server with a Redis adapter for scaling across instances; a Redis helper binding is required. |
| `WebSocketComponent` | `@venizia/ignis/websocket` | Native Bun WebSocket server with Redis pub/sub and heartbeat. |

### Transport Components in the Built-in List

| Component | Import Path | When Created |
| --- | --- | --- |
| `RESTComponent` | `@venizia/ignis` | `registerControllers()` when `transports` includes `'rest'` (default). |
| `GRPCComponent` | `@venizia/ignis/grpc` | `registerControllers()` when `transports` includes `'grpc'`. |

## See Also

- [Components Overview](/guides/core-concepts/components) - Concepts and usage
- [Creating Components](/guides/core-concepts/components-guide) - Step-by-step guide
- [Dependency Injection Reference](./dependency-injection.md) - `Container`, `Binding`, `BindingKey`, and `@inject`
- [gRPC Controllers](/references/base/grpc-controllers) - gRPC controller reference
- [Authentication Component](/extensions/components/authentication/) - Authentication setup
- [Health Check Component](/extensions/components/health-check) - Health endpoints and `/stats`
- [API Reference Component](/extensions/components/api-reference) - OpenAPI document and UI
- [Socket.IO Component](/extensions/components/socket-io/) - Real-time rooms and adapter
