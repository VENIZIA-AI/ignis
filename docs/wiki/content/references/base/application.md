---
title: Application Reference
description: Reference for ArtifactApplication, AbstractApplication, RESTApplication, ServerApplication, and BaseApplication
difficulty: beginner
---

# Application Reference

Extend `BaseApplication` for a server application. The classes above it let browser apps, Web Workers, and test harnesses reuse the DI container and artifact registration without opening a socket.

## Class hierarchy

| Class | Package | Adds | Key methods |
|---|---|---|---|
| `ArtifactApplication` | `@venizia/ignis-kernel` | Registration for six artifact kinds, no router | `configuration()`, `component()`, `controller()`, `service()`, `repository()`, `dataSource()`, `registerArtifacts()`, `closeDataSources()` |
| `AbstractApplication` | `@venizia/ignis-kernel` | Config, lifecycle hooks, core bindings | `init()`, `getProjectConfigs()`, `getProjectRoot()`, `registerPostStartHook()`, `registerPostStopHook()` |
| `RESTApplication` | `@venizia/ignis-kernel` | Two Hono routers, default middlewares, REST mounting | `getServer()`, `getRootRouter()`, `getUnresolvedBindings()`, `verifyBindings()` |
| `ServerApplication` | `@venizia/ignis` | `Bun.serve` socket, Bun >= 1.5 guard, graceful shutdown | `start()`, `stop()`, `installShutdownSignals()`, `getServerHost()`, `getServerPort()`, `getServerAddress()`, `getServerInstance()` |
| `BaseApplication` | `@venizia/ignis` | Secrets, static serving, gRPC transport, server boot steps | `static()`, `validateEnvs()`, `registerSecrets()`, `hydrateSecrets()`, `wireSecretRotatables()` |

Browser apps without a router can import from `@venizia/ignis-kernel/application` (excludes `hono`, `@hono`, and `drizzle-orm`):

```typescript
import { ArtifactApplication } from '@venizia/ignis-kernel/application';
import type { IArtifactApplicationConfigs } from '@venizia/ignis-kernel/application';
```

## `ArtifactApplication`

Extends `Container`. Constructor: `constructor(opts: { scope: string; config?: IArtifactApplicationConfigs })`.

`getDefaultScope({ namespace })` returns `TRANSIENT` for `services` and `repositories`, and `SINGLETON` for all other kinds.

### Registration methods

Explicit `opts` override decorator defaults (`binding`, `scope`, `allowOverride`), which override derived keys and kind default scopes.

| Method | Binding key convention | Default scope |
|---|---|---|
| `configuration(ctor, opts?)` | `configurations.{Name}` | `SINGLETON` |
| `component(ctor, opts?)` | `components.{Name}` | `SINGLETON` |
| `controller(ctor, opts?)` | `controllers.{Name}` | `SINGLETON` |
| `service(ctor, opts?)` | `services.{Name}` | `TRANSIENT` |
| `repository(ctor, opts?)` | `repositories.{Name}` | `TRANSIENT` |
| `dataSource(ctor, opts?)` | `datasources.{Name}` | `SINGLETON` |

```typescript
type TMixinOpts<Options extends object = {}> = {
  binding?: { namespace: string; key: string };
  allowOverride?: boolean;
  options?: Options;
};
```

- `configuration()` requires `@configuration()` or a prototype `configure()` method, or throws `[configuration] '<Name>' is not a configuration | ...`.
- `component()` keeps callback parameter types in options literals even when another property carries a value built elsewhere (`opts?: TMixinOpts<Options & TOptionsOf<Base>>` on the generic overload).
- `allowOverride` defaults to `true`. Set `allowOverride: false` or `bootChecks.binding.allowOverride: false` to throw on key collisions. See [Boot checks](/references/base/bootstrapping/boot-checks#bootchecks).
- `opts.options` is stored by binding key and passed to `instance.configure(options)`.

| Base class | How `options` is handled |
|---|---|
| `BaseConfiguration` | Forwarded to `setup(opts?)` |
| `BaseComponent` | Stored for `getOptions()`; `binding()` runs with no arguments |
| `AbstractDataSource` | `configure()` is abstract |

> [!WARNING]
> A class that ignores its `configure()` parameter produces no error or warning. Type it as `BaseComponent<MyOptions>` or `BaseConfiguration<MyOptions>` so call sites are checked.

### Dynamic sweeps and artifact index

- `drainByTag({ tag, configured, onEach })`: drains bindings by tag in batches and re-scans until no new bindings appear.
- `registerDynamicBindings({ namespace, onBeforeConfigure?, onAfterConfigure? })`: resolves each binding in `namespace`, calls `configure()` (or `deferOpen()` for `first-use` datasources), and records configured keys.
- `registerArtifacts(index)`: see [Artifact Index and Groups](/references/base/bootstrapping/artifact-index#registerartifacts).

## `AbstractApplication`

Constructor: `constructor(opts: { scope: string; config: IApplicationConfigs })`.

- `init()` binds `APPLICATION_INSTANCE` (and in `RESTApplication`, `APPLICATION_SERVER` and `APPLICATION_ROOT_ROUTER`). Call `init()` before `start()`.
- `getProjectRoot()` returns `''` here. `ServerApplication` overrides it to return `configs.projectRoot ?? process.cwd()`, binds `APPLICATION_PROJECT_ROOT`, and calls `Modular.setRoot()`.
- `executePostStartHooks()` runs every post-start hook even if one throws, then reports all failures in one error.
- `executePostStopHooks()` logs failures and continues.

> [!WARNING]
> `getProjectRoot()` runs inside the constructor before subclass fields are assigned. Return a literal or module-level value; reading `this.<field>` yields `undefined`.

## `RESTApplication`

Generic over `<AppEnv extends Env = Env, AppSchema extends Schema = {}, BasePath extends string = '/'>`.

- Throws in the constructor if `configs.path.base` is not a string, or if the removed `configs.strictPath` key is set (use `configs.path.isStrict`).
- `createRouter({ strict })` builds plain `Hono` unless the REST controller layer is loaded, in which case it builds `OpenAPIHono`. `ServerApplication` always creates `OpenAPIHono`.
- `registerDefaultMiddlewares()` installs in order:
  1. CORS (`Cors.register`, only when `configs.middlewares.cors` is set and not `enable: false`; throws if `origin` is missing).
  2. Request id (`hono/request-id` with `RequestIdGenerator`).
  3. Body limit (`BodyLimits.limiter`, default 5 MiB; mutating `configs.middlewares.bodyLimit` after this step throws in `staticConfigure` or `preConfigure`).
  4. `notFoundLogger`.
  5. `methodNotAllowed` (405 with `Allow` header).
  6. `onError` (`BaseAppErrorMiddleware`; overridden to `AppErrorMiddleware` in `BaseApplication`).
  7. `notFound` (`notFoundHandler`).

## `ServerApplication`

Implements `IServerApplication`. Resolves address in the constructor:

- `host`: first truthy of `config.host`, `process.env.HOST`, `process.env.APP_ENV_SERVER_HOST`, else `'localhost'`.
- `port`: first valid integer in `0..65535` from `config.port`, `process.env.PORT`, `process.env.APP_ENV_SERVER_PORT`, else `3000`. Port `0` requests an ephemeral port.

| Method | Return type | Behavior |
|---|---|---|
| `getProjectConfigs()` | `IServerApplicationConfigs` | Returns merged config |
| `getProjectRoot()` | `string` | Returns `configs.projectRoot ?? process.cwd()` |
| `getRootRouter()` | `OpenAPIHono` | Returns the root router |
| `getServer()` | `OpenAPIHono` | Returns the main server router |
| `getServerHost()` | `string` | Returns resolved host |
| `getServerPort()` | `number` | Returns resolved port (updated after `Bun.serve` for port `0`) |
| `getServerAddress()` | `string` | Returns `host:port` |
| `getServerInstance()` | `TBunServerInstance \| undefined` | Returns the `Bun.serve` instance |
| `start()` | `Promise<void>` | Requires Bun >= 1.5 before hooks or sockets; runs `initialize()`, `setupMiddlewares()`, mounts `rootRouter`, starts `Bun.serve`, runs post-start hooks |
| `stop()` | `Promise<void>` | Aborts shutdown signal, stops accepting requests, runs post-stop hooks, drains or cuts requests, closes configured datasources |
| `installShutdownSignals(opts?)` | `() => void` | Installs opt-in handlers (`SIGTERM`, `SIGINT` default); returns uninstall function |

`stop()` closes every boot-configured datasource even if stopping the server fails. Each `close()` waits up to `dataSourceCloseTimeout` (default `10s`; `0` waits without limit). Failures and timeouts are logged and do not block the rest.

## `BaseApplication`

### Abstract lifecycle methods

| Method | Signature | Purpose |
|---|---|---|
| `getAppInfo()` | `() => TValueOrPromise<IApplicationInfo>` | Returns `name`, `version`, `description` |
| `staticConfigure()` | `() => void` | Pre-DI synchronous setup (static files) |
| `preConfigure()` | `() => TValueOrPromise<void>` | Manual bindings and registry calls before sweeps |
| `postConfigure()` | `() => TValueOrPromise<void>` | Work after resources are configured; bind nothing new |
| `setupMiddlewares(opts?)` | `(opts?: { middlewares?: Record<string \| symbol, unknown> }) => TValueOrPromise<void>` | Custom Hono middlewares run after `initialize()` |

### `initialize()` boot sequence

`BaseApplication.initialize()` selects the logger (`ServerLoggerStartup.selectDefault()`), then runs the 16 steps of `ServerBootSteps`:

1. `printStartUpInfo`
2. `validateEnvs`
3. `registerDefaultMiddlewares`
4. `staticConfigure`
5. `registerArtifacts`
6. `preConfigure`
7. `hydrateSecrets`
8. `registerConfigurations`
9. `registerDataSources`
10. `registerComponents`
11. `registerContributedDataSources`
12. `wireSecretRotatables`
13. `registerControllers`
14. `postConfigure`
15. `verifyBindings`
16. `validateScopeFilterSupport`

Surprising boot behaviors:

- `validateEnvs()` is **off by default**. Unset/blank `ALLOW_EMPTY_ENV_VALUE` (no `APP_ENV` prefix) or a truthy word skips the check; a falsy word (`false`, `0`, `no`, `off`, `n`, `disabled`) rejects empty env values; any other value stops boot.
- `hydrateSecrets()` treats an **unset `NODE_ENV` as non-development**: if the secret provider fails or a `keys`/`prefix` entry resolves empty, it shuts the provider down and stops boot.
- Binding a datasource, component, or controller in `postConfigure()` silently skips configuration because sweeps already finished.
- `registerContributedDataSources` runs once after all components finish; a component cannot read another component's contributed datasource during `binding()`.
- Insert custom steps with `BootSequence.insertAfter({ steps, target, step })`.

### Server default middlewares

`BaseApplication.registerDefaultMiddlewares()` adds:

- `RequestFrameMiddleware` on both `server` and `rootRouter` before `super.registerDefaultMiddlewares()`.
- The seven `RESTApplication` handlers.
- `RequestTrackerComponent` (registered here; mounts its spy during `registerComponents`).
- `EmojiFaviconMiddleware` on `server` (default `'🔥'`, set via `configs.favicon`).

### Transports and static files

- `configs.transports` defaults to `['rest']`. `BaseApplication` configures `GRPCComponent` for `'grpc'`, skips `'ipc'` (reserved for ARDOR), and throws `500 [registerControllers] Unsupported transport: '<transport>'` on unknown values. Discovered gRPC controllers without `'grpc'` enabled are logged as errors and left unmounted.
- `static(opts: { restPath?: string; folderPath: string }): this` uses `@hono/bun` `serveStatic`. `restPath` defaults to `'*'`.

## Configuration interfaces

### `IApplicationConfigs`

| Option | Type | Default | Notes |
|---|---|---|---|
| `path.base` | `string` | required | Base mount path (`''` mounts at root) |
| `path.isStrict` | `boolean` | `true` | Type requires it; omitting at runtime defaults to `true` |
| `favicon` | `string` | `'🔥'` | Emoji favicon |
| `error.rootKey` | `string` | `undefined` | Error envelope root key |
| `error.environment` | `string` | `undefined` | Ignored by `BaseApplication` (reads `process.env.NODE_ENV`); used by kernel hosts without `process.env` |
| `middlewares` | `IMiddlewareConfigs` | `{}` | Only `cors` and `bodyLimit` are read; see warning below |
| `artifacts` | `TArtifactIndexInput` | `undefined` | Artifact indexes, groups, or conditional entries |
| `discoverArtifacts` | `boolean` | `false` | Registers all decorated classes imported in the process |
| `bootChecks` | `object` | `undefined` | See [Boot checks](/references/base/bootstrapping/boot-checks#bootchecks) |
| `debug.shouldShowRoutes` | `boolean` | `false` | Prints routes on boot |
| `transports` | `TControllerTransport[]` | `['rest']` | Values: `'rest'`, `'grpc'`, `'ipc'` (`ControllerTransports`) |
| `dataSourceCloseTimeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | `0` waits without limit |

> [!WARNING]
> `IMiddlewareConfigs` has an index signature. Only `cors` and `bodyLimit` are read before `staticConfigure()`. Any other key (`csrf`, `compress`, `ipRestriction`) type-checks and is silently ignored; install it in `setupMiddlewares()`.

### `IServerApplicationConfigs`

Extends `IApplicationConfigs`:

| Option | Type | Default | Notes |
|---|---|---|---|
| `host` | `string` | `'localhost'` | Fallback order: `config.host`, `HOST`, `APP_ENV_SERVER_HOST` |
| `port` | `number` | `3000` | Fallback order: `config.port`, `PORT`, `APP_ENV_SERVER_PORT` |
| `projectRoot` | `string` | `process.cwd()` | Must hold `node_modules` at runtime (never `__dirname` in a compiled binary) |
| `server.idleTimeout` | `IDuration` | Bun default | Whole seconds; Bun caps it at 255 |
| `server.maxRequestBodySize` | `ISize` | Bun default | Passed to `Bun.serve` in bytes |
| `server.shutdownTimeout` | `IDuration` | `{ value: 15, unit: DurationUnits.SECOND }` | Positive duration, at most `2147482647` ms (`MAX_TIMER - GRACE`) |

### `IApplicationInfo` and `ControllerTransports`

- `IApplicationInfo`: `{ name: string; version: string; description: string; author?: { name: string; email: string; url?: string }; [extra: string | symbol]: unknown }`.
- `ControllerTransports`: `REST = 'rest'`, `GRPC = 'grpc'`, `IPC = 'ipc'`.

## `CoreBindings` and `BindingNamespaces`

See [Dependency Injection Reference](./dependency-injection.md#corebindings) for the canonical `CoreBindings` and `BindingNamespaces` tables.

## See also

- [Application guide](/guides/core-concepts/application/)
- [Artifact Registration Reference](/references/base/bootstrapping)
- [Dependency Injection Reference](/references/base/dependency-injection)
