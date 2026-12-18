# The Application Class

The Application class is the root of an IGNIS server. It owns the IoC container, runs the boot sequence that registers your classes, serves HTTP on Bun, and stops cleanly. You extend `BaseApplication`, implement five hooks, and describe the rest in one config object.

> **Deep Dive:** See [Application Reference](../../../references/base/application.md) for technical details.

## Creating an Application

Extend `BaseApplication` and implement the hook methods:

```typescript
// src/application.ts
import {
  BaseApplication,
  IApplicationConfigs,
  IApplicationInfo,
  TValueOrPromise,
} from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import packageJSON from './../package.json';

// Application configurations
export const appConfigs: IApplicationConfigs = {
  host: AppEnvs.get('APP_ENV_SERVER_HOST'),
  port: AppEnvs.get('APP_ENV_SERVER_PORT', {
    transform: raw => Parser.toNumber({ input: raw }),
    defaultValue: 3000,
  }),
  path: {
    base: AppEnvs.get('APP_ENV_SERVER_BASE_PATH') ?? '/',
    isStrict: true,
  },
  debug: {
    shouldShowRoutes: process.env.NODE_ENV !== 'production',
  },
  // Registers every decorated datasource, component, repository, service and controller
  artifacts: AutoArtifacts,
};

// Main Application class
export class Application extends BaseApplication {
  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return packageJSON;
  }

  staticConfigure(): void {
    // e.g., this.static({ folderPath: './public' })
  }

  preConfigure(): TValueOrPromise<void> {
    // Setup a decorator cannot express, e.g. bind a value or an option
  }

  postConfigure(): TValueOrPromise<void> {
    // Logic to run after everything is configured
  }

  setupMiddlewares(): TValueOrPromise<void> {
    // Add any custom application-wide middlewares
  }
}
```

## Application Lifecycle

The `IGNIS` application has a well-defined lifecycle, managed primarily by the `init()`, `start()` and `initialize()` methods.

| Method | Description |
| :--- | :--- |
| **`constructor(opts)`** | Initializes the application, sets up the Hono server (`OpenAPIHono`), and reads the runtime (Bun) |
| **`init()`** | Registers the core bindings, including `CoreBindings.APPLICATION_INSTANCE`. Call it before `start()`. |
| **`start()`** | The main entry point. It calls `initialize()`, sets up middlewares, mounts the root router, and starts the HTTP server. |
| **`stop()`** | Runs the post-stop hooks, stops the server (it takes no new request from the start; requests still running after the [shutdown limit](/guides/core-concepts/grpc/shutdown#the-limit-of-the-application-port), `server.shutdownTimeout` plus 1 s, are cut), then closes every datasource the boot configured |
| **`initialize()`** | Orchestrates the entire setup process, calling the various configuration and registration methods in the correct order. |

The `Application` extends `Container` (the IoC container). `stop()` calls `Bun.serve().stop()`, and closing every datasource means no pool, socket or PGlite instance outlives the application. Each datasource gets `dataSourceCloseTimeout` (default 10 s) to close.

> [!WARNING]
> `start()` does not call `init()` for you, and nothing else does either. `init()` is the only caller of `registerCoreBindings()`, which binds `CoreBindings.APPLICATION_INSTANCE`. Built-in components inject that key (the request tracker is registered first), so an application started without `init()` throws `Binding key: @app/instance is not bounded in context!` on the first component resolution.
>
> ```typescript
> const application = new Application({ scope: 'MyApp', config: appConfigs });
> application.init();
> await application.start();
> ```

`BaseApplication` declares five abstract hook methods, so a subclass implements all of them (an empty body is fine). These are the places you write application-specific setup code.

| Hook Method | Purpose |
| :--- | :--- |
| `getAppInfo()` | Return application metadata, usually from `package.json`. Read by the OpenAPI docs and the health check. |
| `staticConfigure()` | Configure static file serving. Called before `preConfigure()`. |
| `preConfigure()` | Register what the artifact index cannot express: registry calls, hand-made bindings |
| `postConfigure()` | Perform actions *after* all resources have been configured and instantiated |
| `setupMiddlewares()`| Add custom application-level middlewares to the Hono instance. Called after `initialize()` completes. |

Classes come from `configs.artifacts`, see [Registering artifacts](./bootstrapping). Do not bind new datasources, components, or controllers in `postConfigure()`: they will not be auto-configured.

## Lifecycle Diagram

This diagram shows the sequence of operations during application startup. `initialize()` runs a boot sequence of sixteen named steps, always in this order.

```
init()                                   ← You call this. Binds CoreBindings.APPLICATION_INSTANCE
  │
  ▼
start()
  │
  ▼
initialize()
  │
  ├─►  1. printStartUpInfo               (application name, version, environment)
  ├─►  2. validateEnvs
  ├─►  3. registerDefaultMiddlewares     (request frame, CORS, request id, body limit, error handler, 404,
  │                                        request tracker, favicon)
  ├─►  4. staticConfigure                ← Override hook
  ├─►  5. registerArtifacts              (registers the index named by configs.artifacts)
  ├─►  6. preConfigure                   ← Override hook
  ├─►  7. hydrateSecrets                 (builds the provider from registerSecrets(), merges its hydrate bundles into the environment)
  ├─►  8. registerConfigurations
  ├─►  9. registerDataSources
  ├─► 10. registerComponents
  ├─► 11. registerContributedDataSources (datasources a component added)
  ├─► 12. wireSecretRotatables           (subscribes rotatable datasources to rotation)
  ├─► 13. registerControllers            (REST + gRPC transport components)
  ├─► 14. postConfigure                  ← Override hook
  ├─► 15. verifyBindings                 (only when bootChecks.binding.doVerify is on)
  └─► 16. validateScopeFilterSupport
  │
  ▼
setupMiddlewares()                       ← Override hook
  │
  ▼
Mount Root Router (server.route(basePath, rootRouter))
  │
  ▼
Start HTTP Server (Bun.serve)
  │
  ▼
executePostStartHooks()
```

The step names above are the vocabulary you target with `BootSequence.insertAfter`. They live on `ServerBootSteps`, which extends the kernel's `BootSteps`.

## Configuration

Application configuration is passed to the `BaseApplication` constructor via an `IApplicationConfigs` object.

### Configuration Options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `host` | `string` | `'localhost'` | The host address. Falls back to `HOST` or `APP_ENV_SERVER_HOST` env vars. |
| `port` | `number` | `3000` | The port to listen on. Falls back to `PORT` or `APP_ENV_SERVER_PORT` env vars |
| `projectRoot` | `string` | `process.cwd()` | The directory that holds `node_modules` at run time. Never `__dirname` inside a compiled binary. |
| `path.base`| `string` | required | The base path for all application routes (e.g., `/api`) |
| `path.isStrict`| `boolean`| `true` | When `true`, `/users` and `/users/` are different routes. Set `false` to answer both |
| `debug.shouldShowRoutes`| `boolean`| `false`| If `true`, prints all registered routes to the console on startup. |
| `favicon` | `string` | `'🔥'` | An emoji to be used as the application's favicon. |
| `artifacts` | `TArtifactIndexInput` | `undefined` | The generated artifact index (or several), registered before `preConfigure()` |
| `transports` | `TControllerTransport[]` | `['rest']` | Controller transports to enable. Add `'grpc'` for gRPC support. |
| `error.rootKey` | `string` | `undefined` | Optional root key for error response wrapping. |
| `error.environment` | `string` | `process.env.NODE_ENV` | The ambient environment name, for runtimes with no `process.env` |
| `middlewares.cors` | `object` | `undefined` | CORS options. Installed first, so early framework responses such as the body-limit 413 carry the headers. |
| `middlewares.bodyLimit` | `object` | 5 MiB on every route | Request body limit, installed right after the request id |
| `server.idleTimeout` | `IDuration` | Bun's default | How long a connection may sit idle before Bun closes it. Bun reads whole seconds and caps it at 255. Passed to `Bun.serve` in seconds. |
| `server.shutdownTimeout` | `IDuration` | `{ value: 15, unit: DurationUnits.SECOND }` | How long requests in flight get once `stop()` starts; a second later their connections close. Keep it below your deployment's grace period |
| `server.maxRequestBodySize` | `ISize` | Bun's default | Largest request body, as `{ value, unit }`. Passed to `Bun.serve` in bytes. |
| `discoverArtifacts` | `boolean` | `false` | Registers every decorated class the application imports, with no index. With `artifacts` too, the union registers. |
| `bootChecks` | `object` | `undefined` | Boot-time checks (`binding`, `allowDerivedKeyCollision`, `allowHotReload`) |
| `dataSourceCloseTimeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | How long `stop()` waits for one datasource to close. A `value` of `0` waits without limit. |

Notes on the options:

- `port`: a value outside 0-65535 is skipped. `0` asks the OS for a free port, and `getServerPort()` returns the real one.
- `path.base`: an empty string mounts the application at the root; a value that is not a string makes the constructor throw.
- `path.isStrict`: the type requires `path` to carry it, and an omitted value at run time means `true`. Under `false`, declare routes without a trailing slash: a route declared as `/users/` is unreachable.
- `error.environment`: `BaseApplication` ignores it and reads `process.env.NODE_ENV`. Set it where there is no `process.env`, such as a browser Worker.
- `middlewares.bodyLimit`: it runs ahead of every other middleware. Setting it replaces the default, `enable: false` removes it, and a route sets its own with `BodyLimits.route`.
- `bootChecks`: `binding.{ doVerify, allowManual, allowOverride }`, `allowDerivedKeyCollision` and `allowHotReload`. Without `binding`, nothing is verified. See [Registering artifacts](./bootstrapping).

### Example Configuration

```typescript
import { ControllerTransports } from '@venizia/ignis';

export const appConfigs: IApplicationConfigs = {
  host: "0.0.0.0",
  port: 3000,
  path: {
    base: "/api",
    isStrict: true,
  },
  debug: {
    shouldShowRoutes: true,
  },
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};
```

## Registering Resources

Decorate each class and set `artifacts: AutoArtifacts` in the application config. IGNIS registers every decorated class before `preConfigure()` runs. See [Registering artifacts](./bootstrapping).

| Decorator | Marks | Binding Scope |
|-----------|-------|---------------|
| `@configuration()` | A typed configuration class, registered first | **Singleton** |
| `@datasource({ ... })` | A database connection | **Singleton** |
| `@component()` | A reusable module | **Singleton** |
| `@repository({ model, dataSource })` | Data access | Transient |
| `@service()` | Business logic | Transient |
| `@controller({ path })` | API endpoints | **Singleton** |

### Registering by hand

`preConfigure()` is for what a decorator cannot express. The `this.dataSource(...)`, `this.component(...)`, `this.repository(...)`, `this.service(...)` and `this.controller(...)` methods still work as an escape hatch. Inside `preConfigure()` or `postConfigure()` they fail when `configs.artifacts` is set and `bootChecks.binding.allowManual` is `false`.

All of them accept an optional second parameter to customize the binding key:

```typescript
// Default binding (key: 'controllers.UserController')
this.controller(UserController);

// Custom binding key
this.controller(UserController, {
  binding: { namespace: 'controllers', key: 'CustomUserController' }
});
```

**Registration order** for decorated classes:
1. Configurations
2. DataSources (database connections)
3. Components
4. Repositories (depend on DataSources)
5. Services (depend on Repositories)
6. Controllers (depend on Services)

> **Deep Dive:** See [Dependency Injection](../dependency-injection.md) for how registration and injection work together.

## Runtime Support

IGNIS runs on Bun >= 1.4 only. `start()` checks the runtime first and throws `IGNIS requires Bun >= 1.4 (running on <runtime>)` on any other one, before it touches a hook, a datasource or a socket. The server is `Bun.serve`:

```typescript
Bun.serve({ port, hostname, fetch: server.fetch })
```

To commit the artifact index instead of using the Bun plugin of `AutoArtifacts` (`@venizia/ignis-boot/auto`), run `ignis-artifacts generate` and pass the result as `configs.artifacts`. See [Registering artifacts](./bootstrapping).

## Post-Start Hooks

Register hooks that execute after the HTTP server has started:

```typescript
this.registerPostStartHook({
  identifier: 'cache-warmup',
  hook: async () => {
    // Warm up caches, start background jobs, etc.
  },
});
```

## Graceful Shutdown

### The shutdown signal: end long requests before they are cut

A server application binds an `AbortSignal` as `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`. It aborts as `stop()` starts, before anything is cut. Inject it where long work lives: a controller, a service, a WebSocket handler.

```typescript
@service()
export class FeedService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL })
    readonly stopping: AbortSignal,
  ) {
    super({ scope: FeedService.name });
  }
}
```

The order of a stop:

1. The signal aborts.
2. The server stops taking new requests, and the post-stop hooks run.
3. `server.shutdownTimeout` passes; a second later the connections still open are closed.

An event stream sends a last event and ends, so its client reconnects to another instance:

```typescript
import { setTimeout as delay } from 'node:timers/promises';

return streamSSE(context, async (stream) => {
  const done = AbortSignal.any([this.feedService.stopping, context.req.raw.signal]);

  while (!done.aborted) {
    // send events
    // Rejects when `done` aborts, and removes its listener either way.
    try {
      await delay(15_000, undefined, { signal: done });
    } catch (error) {
      if (!done.aborted) {
        throw error;
      }
    }
  }

  if (this.feedService.stopping.aborted) {
    await stream.writeSSE({ event: 'reconnect', data: '' });
  }
});
```

```typescript
// browser
const connect = () => {
  const source = new EventSource('/api/feed');
  source.addEventListener('reconnect', () => {
    source.close();
    setTimeout(connect, 1_000); // a load balancer sends the new request to an instance that is up
  });
};
```

- The signal aborts no request. A request that ends in time is unaffected, and a gRPC `rpc.signal` still aborts only at the timeout.
- A WebSocket handler can send a message when the signal aborts; a socket still open at the limit closes with `1001`.
- Remove every listener a request adds, also one on `AbortSignal.any([...])`, when its wait ends, as `setTimeout` of `node:timers/promises` does: a listener left there keeps the request in memory until the application stops.
- A listener must not throw: IGNIS cannot catch it, and Bun raises an `uncaughtException`.
- A stopped application keeps the aborted signal and [cannot start again](#start-after-stop). A worker or browser application does not bind it.

Nothing stops the application on `SIGTERM` or `SIGINT` by itself. Call `installShutdownSignals()` after `start()` to stop it, then exit, when the process is asked to end (a container stop, Ctrl-C):

```typescript
const application = new Application({ scope: 'MyApp', config: appConfigs });
application.init();
await application.start();

const uninstall = application.installShutdownSignals();
// later, if you need to take the handlers off again: uninstall();
```

| Option | Default | Meaning |
|---|---|---|
| `signals` | `['SIGTERM', 'SIGINT']` | The signals that start a shutdown |
| `timeout` | `{ value: 26, unit: DurationUnits.SECOND }`: the longer of `server.shutdownTimeout` and `native.shutdownTimeout`, + 1 s, + `dataSourceCloseTimeout`, read when the signal arrives | A shutdown that takes longer is force-exited with code `1` |
| `exit` | `process.exit` | What ends the process; replace it in a test or a host that exits differently |

It calls `stop()` once: a second signal while it runs is ignored. The process exits `0` when `stop()` finishes, and `1` when it throws or hits the timeout. Calling `installShutdownSignals()` again returns the same uninstall function and adds no listener. It is not installed unless you call it, and it exists on `ServerApplication` only, so a browser Worker host never gets process signal handlers.

### The grace period of a container

Give the container a grace period longer than the forced exit:

- more than `server.shutdownTimeout` (or `native.shutdownTimeout` of the [native gRPC port](/guides/core-concepts/grpc/shutdown), when that is longer), plus 1 s, plus `dataSourceCloseTimeout`: 26 s unless you set them, more than 71 s with a 60 s timeout
- plus the time of your post-stop hooks when they outlast the cut

With a 20 s grace and the defaults, a request that does not end is cut at 16 s. The datasources then have 4 s to close before the process is killed: the rest of the close, the last log lines and your exit code are lost (the container reports 137).

### Start after stop

A server application starts once. After `stop()` was called, `start()` throws `[<App>] cannot start again after stop() | create a new application` and does nothing else: no boot, no datasource, no port, no hook. This also holds while `stop()` runs, after it failed, and when the application was never started. A new application in the same process works as usual.

### Stop during start

When `stop()` is called before `start()` has resolved, `start()` rejects with `[<App>] stopped before start() completed`: no boot step or start hook that had not begun runs (`setupMiddlewares()` included), the post-stop hooks registered meanwhile run, no server port stays open, and the datasources close. When a stop failed, its error is the `cause`.

A start hook that is running when `stop()` arrives goes on. If it awaits before it opens something, a closer registered earlier has already run: register the closer after you open, or check the [shutdown signal](#the-shutdown-signal-end-long-requests-before-they-are-cut) after the await and close what you just opened. The gRPC, WebSocket and Socket.IO components do. What a component opens in the step running when `stop()` arrives can be closed after the datasources are; what registered a closer is closed before `start()` rejects.

- The boot step that is running finishes: `registerDataSources` still opens the rest of its datasources, which then close. The stop logs one line, `Stopped during start()`; the step lines logged after it are for skipped steps.
- `initialize()` called after `stop()` runs no step. An application that overrides `initialize()` or `runBootSequence()` without calling `super` is not covered.
- Register the closer of what you open as a post-stop hook. Each post-stop hook runs once; one registered after a `stop()` runs at the next one.
- A post-stop hook must not await `stop()`: that call waits for the stop the hook is part of. With `installShutdownSignals()` the forced exit ends the process with code `1`; without it the process stays up while anything keeps it alive.
- On a signal, the process exits when the interrupted `start()` has settled, with code `0`: it waits for the boot step or start hook that is running, so a hook that takes 3 s delays the exit by 3 s. A `start()` that never settles is ended by the forced exit, with code `1`. A caller that catches the rejection and calls `process.exit(1)` makes it exit `1`.
- A `start()` that failed on its own can be called again only while `stop()` has not been called: after `stop()`, create a new application.
- The check is in `ServerApplication.start()`: what your override does before `super.start()` still runs.

A post-stop hook runs before the server stops. Register one with `registerPostStopHook({ identifier, hook })`, the same shape as `registerPostStartHook`.

### Stop during `initialize()`

An application that calls `initialize()` and never `start()`, such as a queue consumer, has to make its stop wait for the boot. `stop()` does not: the boot step that is running goes on after the datasources are closed, so a datasource that is still opening stays open, and with `installShutdownSignals()` the process can exit in the middle of it. The steps that have not begun are skipped, and `initialize()` resolves.

Register a post-stop hook that waits for the boot, before any other hook:

```typescript
import { CoreBindings } from '@venizia/ignis';

const main = async () => {
  const application = new Application({ scope: 'MyApp', config: appConfigs });
  application.init();

  let boot: Promise<void> | undefined;

  // Post-stop hooks run in the order they were registered: what the boot registers runs after this one.
  application.registerPostStopHook({
    identifier: 'boot.settle',
    hook: async () => {
      await Promise.allSettled([boot]);
    },
  });
  application.installShutdownSignals();

  boot = application.initialize();
  await boot;

  if (application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted) {
    return; // the application is stopping: start nothing
  }

  // start your consumers here
};
```

- Do not add this hook to an application that calls `start()`: `start()` waits for the stop and the hook waits for `start()`, so neither ends. See [Stop during start](#stop-during-start).
- `await boot` can resolve before the post-stop hooks and the datasource closes have run. When the signal is aborted, return: `process.exit()` there ends the process before they run.
- A boot step that fails during the stop makes `initialize()` reject with its error. On a signal the process still exits `0`; a catch that calls `process.exit(1)` makes it exit `1` and skips the remaining hooks and closes.
- The boot step that is running counts in the shutdown time. One that outlasts the forced exit (`timeout`, 26 s by default) ends with code `1`: raise `timeout` and the grace period of the container. Without `installShutdownSignals()`, a boot that never ends leaves `stop()` unresolved.
- Nothing in the boot may await `stop()`: the stop waits for the boot, and the boot for the stop.
- `WorkerApplication` is different: it binds no shutdown signal, and its `stop()` neither skips a boot step nor waits for the boot.

## Static File Serving

Serve static files:

```typescript
staticConfigure(): void {
  this.static({ restPath: '/public/*', folderPath: './public' });
}
```

Uses `hono/bun` `serveStatic`.

## See Also

- **Related Concepts:**
  - [Registering artifacts](./bootstrapping) - Decorators, the generated index, `configs.artifacts`
  - [REST Controllers](/guides/core-concepts/rest-controllers) | [gRPC Controllers](/guides/core-concepts/grpc-controllers) - Creating HTTP/gRPC endpoints
  - [Services](/guides/core-concepts/services) - Business logic layer
  - [Dependency Injection](/guides/core-concepts/dependency-injection) - How DI works in IGNIS

- **References:**
  - [BaseApplication API](/references/base/application) - Complete API reference
  - [Environment Variables](/references/configuration/environment-variables) - Configuration management

- **Tutorials:**
  - [5-Minute Quickstart](/guides/get-started/5-minute-quickstart) - Create your first app
  - [Building a CRUD API](/guides/tutorials/building-a-crud-api) - Complete application example
