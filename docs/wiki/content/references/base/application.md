---
title: Application Reference
description: Technical reference for the application layers - ArtifactApplication, AbstractApplication, RESTApplication, ServerApplication, and BaseApplication
difficulty: beginner
---

# Application Reference

Extend `BaseApplication` for a server application. The four classes above it let browser apps, Web Workers, and test harnesses reuse the same DI container, artifact registration, and controllers without opening a socket.

## Layer overview

The first three classes ship from `@venizia/ignis-kernel` and import no Node builtin. The last two ship from `@venizia/ignis` (which also re-exports every kernel symbol).

| Class | Package | Adds | Key methods |
|---|---|---|---|
| `ArtifactApplication` | `@venizia/ignis-kernel` | Registration flow for the six artifact kinds, no router, no Hono | `configuration()`, `component()`, `controller()`, `service()`, `repository()`, `dataSource()`, `registerArtifacts()`, `closeDataSources()` |
| `AbstractApplication` | `@venizia/ignis-kernel` | Config, lifecycle hooks, core bindings | `init()`, `getProjectConfigs()`, `getProjectRoot()`, `registerPostStartHook()`, `registerPostStopHook()` |
| `RESTApplication` | `@venizia/ignis-kernel` | Two Hono routers and REST mounting | `getServer()`, `getRootRouter()`, `getUnresolvedBindings()`, `verifyBindings()` |
| `ServerApplication` | `@venizia/ignis` | `Bun.serve` socket, Bun runtime guard, graceful shutdown | `start()`, `stop()`, `installShutdownSignals()`, `getServerHost()`, `getServerPort()`, `getServerAddress()`, `getServerInstance()` |
| `BaseApplication` | `@venizia/ignis` | Secrets, static serving, gRPC transport, server boot steps | `static()`, `validateEnvs()`, `registerSecrets()`, `hydrateSecrets()`, `wireSecretRotatables()` |

## `ArtifactApplication`

Extends `Container`. Abstract base holding artifact registration, same-key guards, configure sweeps, datasource closing, `registerArtifacts()`, `registerDiscoveredArtifacts()`, `registerConfiguredArtifacts()`, and `@provide` binding.

```typescript
abstract class ArtifactApplication extends Container
```

Constructor: `constructor(opts: { scope: string; config?: IArtifactApplicationConfigs })`.

`getDefaultScope({ namespace })` sets the default scope when a class declares none: `TRANSIENT` for `services` and `repositories`, `SINGLETON` for all other kinds. A decorator's `scope` overrides it.

Browser apps that need no router import from the browser-safe subpath (no `hono`, `@hono`, or `drizzle-orm` in bundle or `.d.ts`):

```typescript
import { ArtifactApplication } from '@venizia/ignis-kernel/application';
import type { IArtifactApplicationConfigs } from '@venizia/ignis-kernel/application';
```

### Resource registration methods

Every registration method binds a class to the container, reads its decorator defaults (`binding`, `scope`, `allowOverride`), and applies explicit `opts` over them.

| Method | Binding key convention | Default scope |
|---|---|---|
| `configuration(ctor, opts?)` | `configurations.{Name}` | `SINGLETON` |
| `component(ctor, opts?)` | `components.{Name}` | `SINGLETON` |
| `controller(ctor, opts?)` | `controllers.{Name}` | `SINGLETON` |
| `service(ctor, opts?)` | `services.{Name}` | `TRANSIENT` |
| `repository(ctor, opts?)` | `repositories.{Name}` | `TRANSIENT` |
| `dataSource(ctor, opts?)` | `datasources.{Name}` | `SINGLETON` |
| `registerArtifacts(index)` | one call per listed class in dependency order | per class |

```typescript
configuration<Base extends BaseConfiguration<Options>, Options extends object = {}>(
  target: TClass<Base>,
  opts?: TMixinOpts<Options>,
): Binding<Base>;
configuration<Base>(target: TClass<Base>, opts?: TMixinOpts<never>): Binding<Base>;
component<Base extends BaseComponent>(
  target: TClass<Base>,
  opts?: TMixinOpts<TOptionsOf<Base>>,
): Binding<Base>;
component<Base extends BaseComponent<Options>, Options extends object = {}>(
  target: TClass<Base>,
  opts?: TMixinOpts<Options>,
): Binding<Base>;
controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
dataSource<Base extends IDataSource>(
  target: TClass<Base>,
  opts?: TMixinOpts<TOptionsOf<Base>>,
): Binding<Base>;
registerArtifacts(index: TArtifactIndexInput): Promise<void>;
registerDiscoveredArtifacts(): Promise<void>;
protected registerConfiguredArtifacts(): Promise<void>;
```

`configuration()` checks that `target` is decorated with `@configuration()` or has a `configure()` method on its prototype. Otherwise it throws `[configuration] '<Name>' is not a configuration | Decorate it with @configuration(), give it a configure(), or remove it from the list`.

```typescript
type TMixinOpts<Options extends object = {}> = {
  binding?: { namespace: string; key: string };
  allowOverride?: boolean;
  options?: Options;
};
```

`allowOverride` defaults to `true` (overwriting an existing binding). Set `allowOverride: false` on a registration, or `bootChecks.binding.allowOverride: false` on the app, to throw on collisions. See [Boot checks](/references/base/bootstrapping/boot-checks#bootchecks).

```typescript
this.controller(UserController, {
  binding: { namespace: 'controllers', key: 'CustomUserController' },
  allowOverride: false,
});
```

### Passing options to `configure()`

`opts.options` is stored by binding key and passed to `instance.configure(options)` during the namespace configure sweep (or `undefined` when omitted).

```typescript
this.component(MailerComponent, { options: { transport: 'smtp' } });
```

| Base class | How it handles `options` |
|---|---|
| `BaseConfiguration` | Forwards them to `setup(opts?)` |
| `BaseComponent` | Stores them (read with `getOptions()`), logs them at debug and calls `binding()` with no arguments |
| `AbstractDataSource` | Declares `configure()` abstract |

> [!WARNING]
> A class that ignores the `configure()` parameter receives no error or warning. Type it as `BaseComponent<MyOptions>` or `BaseConfiguration<MyOptions>` so call sites are type-checked.

### `registerDynamicBindings` and `drainByTag`

```typescript
protected async drainByTag<T>(opts: {
  tag: string;
  configured: Set<string>;
  onEach: (opts: { binding: Binding<T> }) => Promise<void>;
}): Promise<void>;

protected async registerDynamicBindings<T extends IConfigurable = IConfigurable>(opts: {
  namespace: TBindingNamespace;
  onBeforeConfigure?: (opts: { binding: Binding<T> }) => Promise<void>;
  onAfterConfigure?: (opts: { binding: Binding<T>; instance: T }) => Promise<void>;
}): Promise<void>;
```

`registerDynamicBindings()` resolves each binding in `namespace`, calls `configure()` (or `deferOpen()` for deferred datasources), records the key so a second sweep skips it, and repeats until no new bindings appear in that namespace.

### `registerArtifacts`

See [Artifact Index and Groups](/references/base/bootstrapping/artifact-index#registerartifacts) for `TArtifactIndexInput`, `IArtifactIndex`, `ArtifactGroup`, ordering, `when`, and `discoverArtifacts`.

## `AbstractApplication`

Extends `ArtifactApplication` with lifecycle hooks, `projectRoot`, post-start and post-stop hook lists, and `init()`.

```typescript
abstract class AbstractApplication extends ArtifactApplication
constructor(opts: { scope: string; config: IApplicationConfigs })
```

The constructor merges `opts.config` and calls `getProjectRoot()`, which binds `CoreBindings.APPLICATION_PROJECT_ROOT`. Call `init()` before `start()` to bind `APPLICATION_INSTANCE` (`AbstractApplication`) and, from `RESTApplication`, `APPLICATION_SERVER` and `APPLICATION_ROOT_ROUTER`.

`getProjectRoot()` returns `''` on `AbstractApplication`. `ServerApplication` overrides it to return `configs.projectRoot ?? process.cwd()` and registers the root with `Modular`.

> [!WARNING]
> `getProjectRoot()` runs inside the constructor before subclass fields are assigned. Return a literal or module-level value only; reading `this.<field>` yields `undefined`.

## `RESTApplication`

Extends `AbstractApplication` with two routers (`server.hono` and `rootRouter`).

```typescript
abstract class RESTApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends AbstractApplication
```

The constructor throws if `configs.path.base` is not a string, or if the removed `configs.strictPath` key is present (use `configs.path.isStrict`).

`createRouter({ strict })` builds plain `Hono` unless the REST controller layer is loaded, in which case it builds `OpenAPIHono`. `ServerApplication` always creates `OpenAPIHono`.

`registerDefaultMiddlewares()` installs these handlers in order:

1. CORS (`Cors.register`, only when `configs.middlewares.cors` is set and not `enable: false`; it throws when `origin` is missing).
2. Request id (`hono/request-id` using `RequestIdGenerator`).
3. Body limit (`BodyLimits.limiter`, default 5 MiB; changing `configs.middlewares.bodyLimit` after this step throws in `staticConfigure` or `preConfigure`).
4. `notFoundLogger`.
5. `methodNotAllowed` (returns 405 with `Allow` header).
6. `onError` (`BaseAppErrorMiddleware`, overridden by `BaseApplication` to `AppErrorMiddleware`).
7. `notFound` (`notFoundHandler`).

## `ServerApplication`

Extends `RESTApplication` with `Bun.serve`, the Bun >= 1.5 guard, socket options, and graceful shutdown.

```typescript
abstract class ServerApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends RESTApplication<AppEnv, AppSchema, BasePath>
  implements IServerApplication<AppEnv, AppSchema, BasePath>
```

Address resolution in the constructor:
- `host`: first truthy of `config.host`, `process.env.HOST`, `process.env.APP_ENV_SERVER_HOST`, else `'localhost'`.
- `port`: first valid integer in `0..65535` from `config.port`, `process.env.PORT`, `process.env.APP_ENV_SERVER_PORT`, else `3000`. Port `0` requests an ephemeral port.

`serverInstance` and `runtime` live on `ServerApplication` separately from `this.server` (which holds `{ hono }` only).

### Public methods

| Method | Return type | Meaning |
|---|---|---|
| `getProjectConfigs()` | `IServerApplicationConfigs` | Returns the merged config |
| `getProjectRoot()` | `string` | Returns `configs.projectRoot ?? process.cwd()`, binds `APPLICATION_PROJECT_ROOT`, calls `Modular.setRoot()` |
| `getRootRouter()` | `OpenAPIHono` | Returns the root router |
| `getServer()` | `OpenAPIHono` | Returns the main server router |
| `getServerHost()` | `string` | Returns the resolved host |
| `getServerPort()` | `number` | Returns the resolved port (updated after `Bun.serve` for port `0`) |
| `getServerAddress()` | `string` | Returns `host:port` |
| `getServerInstance()` | `TBunServerInstance \| undefined` | Returns the `Bun.serve` instance |
| `registerPostStartHook(opts)` | `void` | Adds a hook run after `Bun.serve` starts |
| `registerPostStopHook(opts)` | `void` | Adds a one-shot hook run during `stop()` |
| `init()` | `void` | Binds core container keys |
| `start()` | `Promise<void>` | Checks Bun >= 1.5, runs `initialize()`, `setupMiddlewares()`, mounts `rootRouter`, starts `Bun.serve`, runs post-start hooks. [Throws after `stop()`](/guides/core-concepts/application/shutdown#start-after-stop) |
| `stop()` | `Promise<void>` | Aborts shutdown signal, stops accepting requests, runs post-stop hooks, drains or cuts in-flight requests, closes every configured datasource. See [Graceful shutdown](/guides/core-concepts/application/shutdown) |
| `installShutdownSignals(opts?)` | `() => void` | Installs opt-in signal handlers (`SIGTERM`, `SIGINT` by default) and returns an uninstall function |

`stop()` closes every datasource configured by boot even when stopping the server fails. Each `close()` gets `dataSourceCloseTimeout` (default `{ value: 10, unit: DurationUnits.SECOND }`; `0` waits without limit). Failures and timeouts are logged and do not block remaining datasources.

`start()` checks the runtime before any hook, datasource, or socket, throwing `IGNIS requires Bun >= 1.5 (running on <runtime>)` on older Bun or non-Bun runtimes.

## `BaseApplication`

Extends `ServerApplication` with secrets hydration, `validateEnvs()`, `printStartUpInfo()`, `RequestFrameMiddleware`, `RequestTrackerComponent`, `EmojiFaviconMiddleware`, `static()`, gRPC controller registration, and `validateScopeFilterSupport()`.

### Abstract lifecycle methods

| Method | Signature | Purpose |
|---|---|---|
| `getAppInfo()` | `() => TValueOrPromise<IApplicationInfo>` | App metadata (`name`, `version`, `description`) |
| `staticConfigure()` | `() => void` | Pre-DI synchronous setup (static files) |
| `preConfigure()` | `() => TValueOrPromise<void>` | Hand-made bindings and registry calls before configure sweeps |
| `postConfigure()` | `() => TValueOrPromise<void>` | Work after all resources are configured. Binds nothing new (see below) |
| `setupMiddlewares(opts?)` | `(opts?: { middlewares?: Record<string \| symbol, unknown> }) => TValueOrPromise<void>` | Custom Hono middlewares run after `initialize()` |

### `initialize()` boot sequence

`BaseApplication.initialize()` calls `ServerLoggerStartup.selectDefault()` (loading Winston if installed, otherwise leaving `ConsoleLogger`), then executes the 16 steps of `ServerBootSteps`:

```mermaid
graph TD
    A(start) --> B(printStartUpInfo);
    B --> C(validateEnvs);
    C --> D(registerDefaultMiddlewares);
    D --> E(staticConfigure);
    E --> E2(registerArtifacts);
    E2 --> F(preConfigure);
    F --> G(hydrateSecrets);
    G --> G2(registerConfigurations);
    G2 --> H(registerDataSources);
    H --> I(registerComponents);
    I --> J(registerContributedDataSources);
    J --> K(wireSecretRotatables);
    K --> L(registerControllers);
    L --> M(postConfigure);
    M --> N(verifyBindings);
    N --> O(validateScopeFilterSupport);
```

`validateEnvs()` is off by default. `ALLOW_EMPTY_ENV_VALUE` is read from `process.env` without the `APP_ENV` prefix. Unset, blank or a true word (`true`, `1`, `yes`, `on`, `y`, `enabled`) skips the check and logs `SKIPPED`. A false word (`false`, `0`, `no`, `off`, `n`, `disabled`) turns it on: boot then throws `[validateEnvs] Invalid Application Environment! Key: <key> | Value: <value>` for the first environment key with an empty value. Any other word stops the boot.

Do not bind new datasources, components or controllers in `postConfigure()`: they are configured by the steps before it, so a resource bound now is never configured.

`registerContributedDataSources` is one flat sweep after every component has finished. A component that uses a datasource contributed by another component sees it unconfigured until that sweep runs.

Subclasses insert custom steps with `BootSequence.insertAfter({ steps, target, step })`. Tests can run the sequence without opening databases or ports using `ApplicationBootAssertion.assert({ application })` from `@venizia/ignis/testing` ([Prove the Application Boots](/guides/tutorials/testing#prove-the-application-boots)).

### Server default middlewares

`BaseApplication.registerDefaultMiddlewares()` adds:

- `RequestFrameMiddleware` on both `server` and `rootRouter`, before `super.registerDefaultMiddlewares()`.
- The seven handlers of `RESTApplication.registerDefaultMiddlewares()` above.
- `RequestTrackerComponent`, which is only registered here. It mounts its request spy (body parsing and access log, reading the request id) on `server` when `registerComponents` runs, so the spy comes after the favicon middleware.
- `EmojiFaviconMiddleware` on `server` (default `'🔥'`, configured via `configs.favicon`).

### Transports (`registerControllers`)

```typescript
{
  transports: ['rest'],         // Default
  transports: ['rest', 'grpc'], // REST and gRPC
  transports: ['grpc'],         // gRPC only
}
```

`RESTApplication` configures `RESTComponent` when `transports` includes `'rest'`. `BaseApplication` configures `GRPCComponent` for `'grpc'` and skips `'ipc'` (reserved for ARDOR's `IPCComponent`). Any other value throws `500 [registerControllers] Unsupported transport: '<transport>'`. Discovered gRPC controllers without `'grpc'` enabled are logged as errors and left unmounted.

### Static file serving

```typescript
static(opts: { restPath?: string; folderPath: string }): this
```

Uses `@hono/bun` `serveStatic`. `restPath` defaults to `'*'`.

```typescript
this.static({ restPath: '/public/*', folderPath: './public' });
```

## Configuration interfaces

### `IApplicationConfigs`

```typescript
interface IApplicationConfigs {
  path: { base: string; isStrict: boolean };
  favicon?: string;
  error?: { rootKey?: string; environment?: string };
  middlewares?: IMiddlewareConfigs;
  artifacts?: TArtifactIndexInput;
  discoverArtifacts?: boolean;
  bootChecks?: {
    binding?: { doVerify: boolean; allowManual: boolean; allowOverride: boolean };
    allowDerivedKeyCollision?: boolean;
    allowHotReload?: boolean;
  };
  debug?: { shouldShowRoutes?: boolean };
  transports?: TControllerTransport[];
  dataSourceCloseTimeout?: IDuration;
  [key: string]: unknown;
}
```

> [!WARNING]
> Under `middlewares` the framework reads only `cors` and `bodyLimit`. The type has an index signature, so `csrf`, `compress`, `ipRestriction` or any other key type-checks and is silently ignored. Install those in `setupMiddlewares()`.

`error.environment` is ignored by `BaseApplication` (which reads `process.env.NODE_ENV`) and passed to `BaseAppErrorMiddleware` by kernel hosts without `process.env`.

### `IServerApplicationConfigs`

```typescript
interface IServerApplicationConfigs extends IApplicationConfigs {
  host?: string;
  port?: number;
  projectRoot?: string;
  server?: {
    idleTimeout?: IDuration;
    maxRequestBodySize?: ISize;
    shutdownTimeout?: IDuration;
  };
}
```

`server.idleTimeout` is passed to `Bun.serve` in whole seconds (Bun caps it at 255). `server.maxRequestBodySize` is passed in bytes. `server.shutdownTimeout` defaults to `{ value: 15, unit: DurationUnits.SECOND }` and must be a positive duration of at most `2147482647` milliseconds.

### `TControllerTransport`

```typescript
class ControllerTransports extends ConstClass {
  static readonly REST = 'rest';
  static readonly GRPC = 'grpc';
  static readonly IPC = 'ipc';
}

type TControllerTransport = TConstValue<typeof ControllerTransports>;
```

### `IApplicationInfo`

```typescript
interface IApplicationInfo {
  name: string;
  version: string;
  description: string;
  author?: { name: string; email: string; url?: string };
  [extra: string | symbol]: unknown;
}
```

### `IMiddlewareConfigs`

Only `cors` and `bodyLimit` are read by the framework before `staticConfigure()`. Install other Hono middlewares in `setupMiddlewares()`. See [Middlewares](/references/base/middlewares).

```typescript
interface IMiddlewareConfigs {
  cors?: ICORSOptions;
  bodyLimit?: IBodyLimitOptions;
  [extra: string | symbol]: unknown;
}
```

## `CoreBindings`

| Key | Value | Description |
|---|---|---|
| `APPLICATION_INSTANCE` | `'@app/instance'` | The application instance |
| `APPLICATION_SERVER` | `'@app/server'` | `{ hono }` router wrapper |
| `APPLICATION_CONFIG` | `'@app/config'` | Secrets provider instance (`ISecretHelper`) bound by `hydrateSecrets()` |
| `APPLICATION_PROJECT_ROOT` | `'@app/project_root'` | Project root directory |
| `APPLICATION_ROOT_ROUTER` | `'@app/router/root'` | Root router |
| `APPLICATION_ENVIRONMENTS` | `'@app/environments'` | Application environment variables |
| `APPLICATION_MIDDLEWARE_OPTIONS` | `'@app/middleware_options'` | Middleware options |
| `APPLICATION_SHUTDOWN_SIGNAL` | `'@app/shutdown_signal'` | `AbortSignal` aborted when `stop()` begins (server applications only) |

## `BindingNamespaces`

| Namespace | Value | Used by |
|---|---|---|
| `CONFIGURATION` | `'configurations'` | `configuration()` |
| `COMPONENT` | `'components'` | `component()` |
| `DATASOURCE` | `'datasources'` | `dataSource()` |
| `REPOSITORY` | `'repositories'` | `repository()` |
| `MODEL` | `'models'` | Model bindings |
| `SERVICE` | `'services'` | `service()` |
| `MIDDLEWARE` | `'middlewares'` | Middleware bindings |
| `PROVIDER` | `'providers'` | Provider bindings |
| `CONTROLLER` | `'controllers'` | `controller()` |

## See also

- [Application guide](/guides/core-concepts/application/)
- [Graceful shutdown](/guides/core-concepts/application/shutdown)
- [Registering artifacts](/guides/core-concepts/application/bootstrapping)
- [Components API](/references/base/components) - the component system
- [gRPC Controllers](/references/base/grpc-controllers) - the gRPC transport reference
- [Artifact Registration Reference](/references/base/bootstrapping)
- [Middlewares](/references/base/middlewares)
- [Environment Variables](/references/configuration/environment-variables)
