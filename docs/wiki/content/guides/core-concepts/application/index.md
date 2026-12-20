---
title: Application
description: Extend BaseApplication, configure the server, understand the 16-step lifecycle, and link to graceful shutdown and artifact registration
difficulty: beginner
---

# The Application Class

`BaseApplication` is the root of an IGNIS server. It owns the DI container, runs the 16-step boot sequence, serves HTTP on Bun >= 1.5, and stops cleanly. Extend `BaseApplication`, implement five hook methods, and configure the rest in one config object.

For full layer signatures and options, see [Application Reference](/references/base/application).

## Creating an Application

```typescript
// src/application.ts
import { BaseApplication } from '@venizia/ignis';
import type { IApplicationInfo, IServerApplicationConfigs, TValueOrPromise } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import packageJSON from '../package.json';

export const appConfigs: IServerApplicationConfigs = {
  host: AppEnvs.get('APP_ENV_SERVER_HOST'),
  port: AppEnvs.get('APP_ENV_SERVER_PORT', {
    transform: (raw) => {
      return Parser.toNumber({ input: raw });
    },
    defaultValue: 3000,
  }),
  path: {
    base: AppEnvs.get('APP_ENV_SERVER_BASE_PATH') ?? '/',
    isStrict: true,
  },
  debug: {
    shouldShowRoutes: process.env.NODE_ENV !== 'production',
  },
  artifacts: AutoArtifacts,
};

export class Application extends BaseApplication {
  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return packageJSON;
  }

  staticConfigure(): void {
    // e.g. this.static({ folderPath: './public' })
  }

  preConfigure(): TValueOrPromise<void> {
    // Setup a decorator cannot express, such as binding a value or registry entry
  }

  postConfigure(): TValueOrPromise<void> {
    // Work that runs after all resources are configured
  }

  setupMiddlewares(): TValueOrPromise<void> {
    // Custom application-wide Hono middlewares
  }
}
```

## Application Lifecycle

| Method | Description |
|---|---|
| `constructor(opts)` | Initializes the config, builds the `OpenAPIHono` routers, resolves host/port, and detects the runtime |
| `init()` | Registers core bindings, including `CoreBindings.APPLICATION_INSTANCE`. Call it before `start()`. |
| `start()` | Checks Bun >= 1.5, runs `initialize()`, `setupMiddlewares()`, mounts the root router, starts `Bun.serve`, and runs post-start hooks |
| `stop()` | Aborts the shutdown signal, stops accepting requests, runs post-stop hooks, drains or cuts in-flight requests, and closes every configured datasource |
| `initialize()` | Selects the default logger and executes the 16-step boot sequence |

> [!WARNING]
> `start()` does not call `init()` for you. Built-in components inject `CoreBindings.APPLICATION_INSTANCE`, so starting without `init()` throws `Binding key: @app/instance is not bounded in context!` on the first component resolution.

```typescript
const application = new Application({ scope: 'MyApp', config: appConfigs });
application.init();
await application.start();
```

Implement all five abstract hooks on your subclass (empty bodies are valid):

| Hook method | Purpose |
|---|---|
| `getAppInfo()` | Return app metadata (usually `package.json`) read by OpenAPI docs and health check |
| `staticConfigure()` | Configure static file serving before `registerArtifacts` |
| `preConfigure()` | Register what decorators cannot express: registry calls and manual bindings |
| `postConfigure()` | Run logic after all resources are configured (do not register new datasources, components, or controllers here) |
| `setupMiddlewares()` | Add custom Hono middlewares after `initialize()` finishes |

Classes are registered via `configs.artifacts` (see [Registering artifacts](./bootstrapping)).

## Lifecycle Diagram

```text
init()                                   <- Call first. Binds CoreBindings.APPLICATION_INSTANCE
  |
  v
start()
  |
  v
initialize()
  |
  +--  1. printStartUpInfo               (app name, version, environment)
  +--  2. validateEnvs
  +--  3. registerDefaultMiddlewares     (request frame, CORS, request id, body limit, 404 logger, 405,
  |                                       error handler, 404 handler, request tracker, favicon)
  +--  4. staticConfigure                <- Override hook
  +--  5. registerArtifacts              (registers configs.artifacts)
  +--  6. preConfigure                   <- Override hook
  +--  7. hydrateSecrets                 (builds provider from registerSecrets(), merges into env)
  +--  8. registerConfigurations
  +--  9. registerDataSources
  +-- 10. registerComponents
  +-- 11. registerContributedDataSources (datasources added by components)
  +-- 12. wireSecretRotatables           (subscribes rotatable datasources)
  +-- 13. registerControllers            (REST + gRPC components)
  +-- 14. postConfigure                  <- Override hook
  +-- 15. verifyBindings                 (only when bootChecks.binding.doVerify is true)
  +-- 16. validateScopeFilterSupport
  |
  v
setupMiddlewares()                       <- Override hook
  |
  v
Mount Root Router (server.route(basePath, rootRouter))
  |
  v
Start HTTP Server (Bun.serve)
  |
  v
executePostStartHooks()
```

Step names live on `ServerBootSteps` (extending kernel `BootSteps`) and can be targeted with `BootSequence.insertAfter`.

## Configuration Options

Pass `IServerApplicationConfigs` to the `BaseApplication` constructor:

| Option | Default | Description |
|---|---|---|
| `host` | `HOST`, `APP_ENV_SERVER_HOST`, else `'localhost'` | Server bind address |
| `port` | `PORT`, `APP_ENV_SERVER_PORT`, else `3000` | Listen port (`0` requests an ephemeral OS port) |
| `projectRoot` | `process.cwd()` | Directory holding `node_modules` at runtime (never `__dirname` in a binary) |
| `path.base` | required | Base mount path (empty string mounts at root) |
| `path.isStrict` | `true` | Trailing-slash strictness for routes |
| `debug.shouldShowRoutes` | `false` | Prints registered routes on startup |
| `favicon` | `'🔥'` | Emoji favicon |
| `artifacts` | `undefined` | Artifact index, group, or array registered before `preConfigure()` |
| `discoverArtifacts` | `false` | Registers every decorated class imported in the process |
| `transports` | `['rest']` | Enabled controller transports (`'rest'`, `'grpc'`, `'ipc'`) |
| `error.rootKey` | `undefined` | Optional root key wrapping error responses |
| `error.environment` | `process.env.NODE_ENV` | Ambient environment name (ignored by `BaseApplication`; used by kernel hosts) |
| `middlewares.cors` | `undefined` | CORS middleware options (installed first) |
| `middlewares.bodyLimit` | 5 MiB on every route | Request body limit (installed right after request id) |
| `server.idleTimeout` | Bun's default | Idle connection timeout (`IDuration`, read as whole seconds, max 255) |
| `server.shutdownTimeout` | `{ value: 15, unit: DurationUnits.SECOND }` | Wait time for in-flight requests after `stop()` starts |
| `server.maxRequestBodySize` | Bun's default | Largest request body (`ISize`, passed to `Bun.serve` in bytes) |
| `bootChecks` | `undefined` | Boot checks (`binding`, `allowDerivedKeyCollision`, `allowHotReload`) |
| `dataSourceCloseTimeout` | `{ value: 10, unit: DurationUnits.SECOND }` | Per-datasource close timeout in `stop()` (`0` waits without limit) |

Notes:
- `port`: values outside `0..65535` are skipped. With `0`, `getServerPort()` returns the OS-assigned port after `start()`.
- `path.isStrict: false`: declare routes without trailing slashes; a route declared as `/users/` is unreachable.
- `middlewares.bodyLimit`: pass it in the constructor config. Changing it in `staticConfigure()` or `preConfigure()` throws. Use `enable: false` to disable, or `BodyLimits.route` for per-route limits.
- `bootChecks`: see [Boot Checks and Resolution Counting](/references/base/bootstrapping/boot-checks).

### Example Configuration

```typescript
import { ControllerTransports } from '@venizia/ignis';
import type { IServerApplicationConfigs } from '@venizia/ignis';

export const appConfigs: IServerApplicationConfigs = {
  host: '0.0.0.0',
  port: 3000,
  path: {
    base: '/api',
    isStrict: true,
  },
  debug: {
    shouldShowRoutes: true,
  },
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};
```

## Registering Resources

Decorate classes and set `artifacts: AutoArtifacts`. See [Registering artifacts](./bootstrapping).

| Decorator | Marks | Default scope |
|---|---|---|
| `@configuration()` | Configuration class (registered first) | `SINGLETON` |
| `@datasource({ ... })` | Database connection | `SINGLETON` |
| `@component()` | Reusable module | `SINGLETON` |
| `@repository({ model, dataSource })` | Data access | `TRANSIENT` |
| `@service()` | Business logic | `TRANSIENT` |
| `@controller({ path })` | API endpoint controller | `SINGLETON` |

Manual registration (`this.dataSource()`, `this.component()`, `this.repository()`, `this.service()`, `this.controller()`, `this.configuration()`) remains available in `preConfigure()` unless `configs.artifacts` is set with `bootChecks.binding.allowManual: false`. See [Dependency Injection](../dependency-injection).

## Runtime Support

IGNIS requires Bun >= 1.5. `start()` runs `BunRuntimeGuard.assert()` before any hook, datasource, or socket and throws `IGNIS requires Bun >= 1.5 (running on <runtime>)` otherwise.

`AutoArtifacts` (`@venizia/ignis-boot/auto`) also requires Bun. To run on another runtime, list classes by hand in `configs.artifacts`.

## Post-Start Hooks

Register hooks that execute after `Bun.serve` starts listening:

```typescript
this.registerPostStartHook({
  identifier: 'cache-warmup',
  hook: async () => {
    // Warm caches or start background work
  },
});
```

## Graceful Shutdown

`ServerApplication` supports cooperative shutdown through `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`, `installShutdownSignals()`, post-stop hooks, and bounded datasource closing. See [Graceful shutdown](./shutdown).

### The shutdown signal: end long requests before they are cut

`ServerApplication` binds an `AbortSignal` under `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` that aborts as soon as `stop()` begins. See [The shutdown signal](./shutdown#the-shutdown-signal-end-long-requests-before-they-are-cut).

### The grace period of a container

Set the container termination grace period above the forced exit time: more than `26 s` with default settings. See [The grace period of a container](./shutdown#the-grace-period-of-a-container).

### Start after stop

A `ServerApplication` starts once: `start()` after `stop()` throws `cannot start again after stop()`. See [Start after stop](./shutdown#start-after-stop).

## Static File Serving

```typescript
staticConfigure(): void {
  this.static({ restPath: '/public/*', folderPath: './public' });
}
```

Uses `hono/bun` `serveStatic`.

## See Also

- [Graceful shutdown](./shutdown)
- [Registering artifacts](./bootstrapping)
- [Compiling to a single binary](./compiled-binary)
- [Application Reference](/references/base/application)
- [REST Controllers](/guides/core-concepts/rest-controllers) and [gRPC Controllers](/guides/core-concepts/grpc-controllers)
- [Services](/guides/core-concepts/services)
- [Dependency Injection](/guides/core-concepts/dependency-injection)
- [Environment Variables](/references/configuration/environment-variables)
