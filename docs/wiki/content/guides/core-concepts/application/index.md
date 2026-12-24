---
title: Application
description: Extend BaseApplication, configure the server, understand the 16-step lifecycle, and link to graceful shutdown and artifact registration
difficulty: beginner
---

# The Application Class

`BaseApplication` is the root of an IGNIS server. It owns the DI container, runs the 16-step boot sequence, serves HTTP on Bun >= 1.5, and stops cleanly. Extend `BaseApplication`, implement five hook methods, and configure the rest in one config object.

For full layer signatures and every configuration option, see [Application Reference](/references/base/application).

## Creating an Application

```typescript
// src/application.ts
import { BaseApplication } from '@venizia/ignis';
import type { IApplicationInfo, IServerApplicationConfigs, TValueOrPromise } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { AppEnvs, Environment, Parser } from '@venizia/ignis-helpers';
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
    shouldShowRoutes: !Environment.is({ name: Environment.PRODUCTION }),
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
| `constructor(opts)` | Initializes config, builds `OpenAPIHono` routers, resolves host/port, and detects the runtime |
| `init()` | Registers core bindings, including `CoreBindings.APPLICATION_INSTANCE`. Call it before `start()`. |
| `start()` | Checks Bun >= 1.5, runs `initialize()`, `setupMiddlewares()`, mounts the root router, starts `Bun.serve`, and runs post-start hooks |
| `stop()` | Aborts the shutdown signal, stops accepting requests, runs post-stop hooks, drains or cuts in-flight requests, and closes every configured datasource |
| `initialize()` | Selects the default logger and executes the 16-step boot sequence |

> [!WARNING] Call init() before start()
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

## Key Configuration Defaults and Footguns

See [Configuration interfaces](/references/base/application#configuration-interfaces) for every option on `IServerApplicationConfigs`. Watch these defaults:

- **`port`**: defaults to `PORT`, `APP_ENV_SERVER_PORT`, else `3000`. Values outside `0..65535` are skipped. Passing `0` requests an ephemeral OS port; read it with `getServerPort()` after `start()`.
- **`path.isStrict`**: defaults to `true`. With `false`, declare routes without trailing slashes; a route declared as `/users/` is unreachable.
- **`middlewares.bodyLimit`**: defaults to 5 MiB on every route. Pass it in the constructor config; mutating it in `staticConfigure()` or `preConfigure()` throws. Use `enable: false` to disable, or `BodyLimits.route` for per-route limits.
- **`transports`**: defaults to `['rest']`. Add `ControllerTransports.GRPC` to enable gRPC (`BaseApplication` skips `ControllerTransports.IPC`, which belongs to ARDOR's `IPCComponent`).
- **`server.shutdownTimeout`** (default `15 s`) and **`dataSourceCloseTimeout`** (default `10 s`, `0` waits without limit): control request drain and datasource close during `stop()`. See [Graceful shutdown](./shutdown).
- **`projectRoot`**: defaults to `process.cwd()`. Never pass `__dirname` in a compiled binary.
- **`bootChecks`**: see [Boot Checks and Resolution Counting](/references/base/bootstrapping/boot-checks).

## Registering Resources

Decorate classes with `@configuration()`, `@datasource()`, `@component()`, `@repository()`, `@service()`, or `@controller()` and set `artifacts: AutoArtifacts`. See [Registering artifacts](./bootstrapping).

Manual registration (`this.dataSource()`, `this.component()`, `this.repository()`, `this.service()`, `this.controller()`, `this.configuration()`) remains available in `preConfigure()` unless `configs.artifacts` is set with `bootChecks.binding.allowManual: false`.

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

`ServerApplication` supports cooperative shutdown through `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`, `installShutdownSignals()`, post-stop hooks, and bounded datasource closing. With default settings, set your container termination grace period above `26 s`. A stopped application cannot start again: `start()` after `stop()` throws `cannot start again after stop()`. See [Graceful shutdown](./shutdown).

## Static File Serving

```typescript
staticConfigure(): void {
  this.static({ restPath: '/public/*', folderPath: './public' });
}
```

Uses `serveStatic` from `@hono/bun`.

## See Also

- [Graceful shutdown](./shutdown)
- [Registering artifacts](./bootstrapping)
- [Application Reference](/references/base/application)
