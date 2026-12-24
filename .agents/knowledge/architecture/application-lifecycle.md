---
type: Architecture
title: Application lifecycle
description: The four application layers, the real order in which BaseApplication configures itself and starts serving, and why each step sits where it does.
resource: packages/kernel/src/applications
tags: [architecture, lifecycle, application, bootstrap]
---

<!-- okf:generated:contents start -->
**Contents**

- [Why datasources, then components, then controllers](#why-datasources-then-components-then-controllers)
- [Environment seams](#environment-seams)
- [Transports](#transports)
- [Starting and stopping](#starting-and-stopping)
- [Related](#related)
<!-- okf:generated:contents end -->

An IGNIS application is a container that grows a router and then a server, one layer at a time. The
base is a five-class chain split across two packages:

| Class | Lives in | Adds |
|---|---|---|
| `ArtifactApplication extends Container` | `packages/kernel/src/applications/artifact-application.ts` | the registration flow, with no router and no Hono: `component`, `configuration`, `controller`, `service`, `repository`, `dataSource`, the same-key guard, the sweeps (`registerConfigurations`, `registerDataSources`, `registerComponents`, `registerContributedDataSources`, `closeDataSources`), `registerArtifacts`, `registerDiscoveredArtifacts`, `registerConfiguredArtifacts` and `@provide` binding. The protected `getDefaultScope({ namespace })` makes service and repository TRANSIENT and every other kind SINGLETON (a stereotype scope still wins); a host overrides it once. `registerArtifact` is protected. |
| `AbstractApplication extends ArtifactApplication` | `packages/kernel/src/applications/abstract.ts` | config normalisation, project root, post-start/post-stop hooks, `init()` and `registerCoreBindings()`. No router, no server. |
| `RESTApplication` | `packages/kernel/src/applications/rest.ts` | the two routers (plain `Hono`; `OpenAPIHono` once `AbstractRESTController` has registered itself in `RouterFactories`, or always in `ServerApplication`, whose `createRouter()` override builds one - so the application base never imports `@hono/zod-openapi` and a worker with no controller carries no zod), `getServer()`, `getRootRouter()`, `inspectRoutes()`, and the `APPLICATION_SERVER` / `APPLICATION_ROOT_ROUTER` bindings. |
| `ServerApplication` | `packages/core-server/src/applications/server.ts` | the only layer that touches a socket: `getServerHost/Port/Address`, `startBunModule`, `start()`, `stop()`. |
| `BaseApplication` | `packages/core-server/src/applications/base.ts` | the configuration sequence, secrets. |

The cut is deliberate. The first three layers are browser-pure and ship in `@venizia/ignis-kernel`, so
a browser app extends `ArtifactApplication` (import it from `@venizia/ignis-kernel/application`), and a Worker or a gRPC-only host can extend `RESTApplication` without pulling in `Bun.serve`. `packages/core-server/src/applications/index.ts` re-exports the kernel classes, so
`@venizia/ignis` consumers see no change.

The outermost order is `new Application({ scope, config })` -> `init()` -> `start()`. Artifacts come
from `configs.artifacts` inside `start()`. **`init()` is not called for you.** It runs `registerCoreBindings()`, which binds
`APPLICATION_INSTANCE` (on `AbstractApplication`) plus `APPLICATION_SERVER` and
`APPLICATION_ROOT_ROUTER` (on `RESTApplication`). Skip it and every `@inject`ed application reference - including the
one `registerArtifacts` hands to each `when` condition - is unresolvable. `APPLICATION_PROJECT_ROOT` is bound earlier still,
from the constructor.

`start()` (on `ServerApplication`) is the outer driver:

```typescript
async start() {
  await this.initialize();
  await this.setupMiddlewares();
  const server = this.getServer();
  server.route(this.configs.path.base, this.rootRouter);
  // ... startBunModule()
  await this.executePostStartHooks();
}
```

`BaseApplication.getBootSequence()` composes the configuration sequence; `initialize()` hands
whatever it returns to kernel's `runBootSequence()`, which runs the steps in order with one measured
`[initialize] DONE | Boot step n/N <name> | Took` line per step at debug level, an info summary
naming every step, and an error line naming the step that threw before rethrowing its original
error. `BaseApplication` re-declares `initialize()` with the identical one-line body as a version
tripwire only: a core-server paired with a kernel that predates `getBootSequence()` throws at boot
instead of silently running the short kernel sequence.

Step names are published constants, not loose strings: `BootSteps` in kernel
(`packages/kernel/src/applications/boot-sequence.ts`) for the eleven steps the kernel defines
methods for, `ServerBootSteps extends BootSteps` in core-server
(`packages/core-server/src/applications/boot-steps.ts`) adding the five server-only ones. Both are `ConstClass`es (`values()`, `isValid()`), and the server one inherits the kernel's values, so its `values()` contains them. They are what a subclass passes as `target` to
`BootSequence.insertAfter`, which refuses an unknown name and a duplicated one alike - the first
match is never taken silently. The effective sequence for a
server application is:

1. `printStartUpInfo()` - name, env, runtime, run mode, timezone, log path.
2. `validateEnvs()` - SKIPPED by default. Set `ALLOW_EMPTY_ENV_VALUE` to a false word (read by `Parser.toBoolean`) and every
   registered application env key must then be non-empty. The default is permissive because an empty
   value already falls back to `defaultValue` at read time (2026-09-12), so refusing to boot over one
   fights the reader; a host that wants boot to be the gate opts in.
3. `registerDefaultMiddlewares()` - calls the kernel's, which installs `requestId()`, the Hono
   `onError` handler and the not-found handler, then adds the async context storage (when enabled),
   the `RequestTrackerComponent` and the favicon middleware.
4. `staticConfigure()` - pre-DI static setup, e.g. static file roots.
5. `registerArtifacts()` - registers every class in `configs.artifacts`: configurations, datasources,
   components, repositories, services, controllers, in that order, honouring each class's `when` and
   `order`; configurations and components also bind their `@provide` keys, and configurations are
   topologically sorted by their `after` declarations first. Nothing is instantiated; this step only
   binds. See [Artifact registration](/architecture/boot-lifecycle.md).
6. `preConfigure()` - your hook for what the index cannot express: registry calls
   (`AuthenticationStrategyRegistry`, `AuthorizationEnforcerRegistry`), hand-made bindings. Hand
   registration (`this.controller(...)`) still works here and reads the class's decorator defaults.
7. `hydrateSecrets()` - resolves the provider from the overridable `registerSecrets()` (default
   `SecretProviders.SYSTEM_ENVS`), merges each secret bundle into `process.env` and the application
   environment, binds the provider under `CoreBindings.APPLICATION_CONFIG`, and registers a post-stop
   shutdown hook. Outside a development env (an unset `NODE_ENV` is outside), a failed provider - or a hydrate entry that declared
   `keys` or a `prefix` yet resolved to nothing - throws instead of falling back.
8. `registerConfigurations()` - the same `registerDynamicBindings` sweep the datasource and component
   steps use, over the `configuration` namespace. It runs first of the three so a `@configuration`
   class can shape what they read, and after `hydrateSecrets()` so it can read a hydrated secret.
9. `registerDataSources()`
10. `registerComponents()`
11. `registerContributedDataSources()` - a second, flat `registerDataSources()` sweep that catches any
    datasource a component contributed, at any nesting depth.
12. `wireSecretRotatables()` - deliberately after the contributed sweep, not just after
    `registerComponents()`: a lease key may point at a datasource that a component contributed.
13. `registerControllers()`
14. `postConfigure()` - post-registration hook.
15. `verifyBindings()` - SKIPPED unless `configs.bootChecks.binding.doVerify` says otherwise. It
    resolves every service and repository binding once, collects every failure and throws one error
    listing all of them, so a made-up `@inject` key - or a dependency some `when` excluded - fails the
    boot rather than the first request that needs it.
    The work is `BindingVerifier.assertResolve` from `@venizia/ignis-inversion` (namespaces `services` and
    `repositories`); the error carries `extra.missing`, a record of missing key to the bindings that need it.
16. `validateScopeFilterSupport()` - refuses to start when a model declares `settings.access`
    somewhere it cannot take effect. Runs last, so a model registered by a component is covered too.

Note two things that a phase list written as `... -> setupMiddlewares -> start` gets wrong: the
default middlewares are installed **early inside `initialize`**, before any user configuration, and
the user-facing `setupMiddlewares()` runs **after `initialize()` returns**, from `start()`. The error
handler must be attached before anything can throw; user middlewares must be attached after
everything they might wrap exists.

## Why datasources, then components, then controllers

`registerDynamicBindings` drives each of these. It scans bindings by tag, resolves each, calls
`instance.configure()`, then **re-scans excluding what it already configured** - because configuring
one artifact may bind more artifacts of the same kind.

- Configurations come first, so a datasource or a component can read one already configured.
- DataSources come next because repositories auto-resolve their datasource, so it has to exist.
- Components follow. A component may add a datasource of its own, at any nesting depth (a
  component registering a component registering a component...), so kernel's `RESTApplication`
  exposes `registerContributedDataSources()` - a second, flat `registerDataSources()` sweep run right
  after `registerComponents()` in `RESTApplication.getBootSequence()`. `BaseApplication.getBootSequence()`
  composes its own steps around `...super.getBootSequence()` rather than re-implementing `initialize()`,
  so this step reaches a server application too. `registerContributedDataSources()` calls
  `registerDynamicBindings` directly rather than the polymorphic `this.registerDataSources()`, so a
  subclass override of `registerDataSources()` can never run twice.
- Controllers come last, so a controller can inject anything a component bound.

`postConfigure()` runs after all of them, which means **new configurations, datasources, components
or controllers registered in `postConfigure` are never auto-configured**. If you must add one there,
call its `configure()` yourself.

## Environment seams

The kernel layers touch no `process` at all, because a browser Worker has none. `getProjectRoot()`
returns `''` (it still binds `APPLICATION_PROJECT_ROOT`). The execution runner (`node:async_hooks`) is installed by
`ServerApplication` only. Address resolution is not a seam: `host`/`port` are absent from the
kernel entirely, and `ServerApplication`'s constructor resolves them from `HOST` /
`APP_ENV_SERVER_HOST` and `PORT` / `APP_ENV_SERVER_PORT`.

`ServerApplication` overrides it with `process.cwd()`. An application may override
`getProjectRoot()` further. Host falls back to `localhost` and port to `3000`; port `0` survives
resolution because candidates are rejected on validity, not falsiness, and `0` legitimately asks the
OS for an ephemeral port.

All of these seams are called from the `AbstractApplication` **constructor**, before any subclass
field initialiser has run. An override must therefore return a pure literal or read only module-level
state - reading an instance field from one silently yields `undefined`.

## Transports

`registerControllers()` reads `configs.transports` (defaulting to `[ControllerTransports.REST]`) and
configures `RESTComponent` and/or `GRPCComponent` accordingly. It also warns loudly when a gRPC
controller was discovered but the gRPC transport was never enabled - otherwise those endpoints just
silently do not exist. An `ipc` controller or transport is ignored: ARDOR's `IPCComponent` serves it, never a server.

## Starting and stopping

`start()`, `stop()` and `startBunModule()` all live on `ServerApplication`. IGNIS runs on Bun >= 1.5
only: `start()` calls `BunRuntimeGuard.assert()` first and throws `IGNIS requires Bun >= 1.5 (running on
<runtime>)` on any other runtime, before any hook, datasource or socket is touched. `stop()` runs the
server's `beginClosing()` (no new request), the post-stop hooks, then `stopServer()`, then `closeDataSources()` in a `finally`: datasources close even
when the server fails to, and that error still rejects `stop()`. `stopServer()` waits for the requests in flight only
up to the [hard limit](/architecture/grpc-timeouts-and-shutdown.md), then closes their connections.

`closeDataSources()` lives on the kernel's `ArtifactApplication`, so `WorkerApplication.stop()` calls the
same one. It closes the datasources the boot configured (`registeredBindings['datasources']`), logs
each result and never lets one failure stop the rest. A datasource configured by hand in
`postConfigure()` is not in that set. Each `close()` races `configs.dataSourceCloseTimeout`
(an `IDuration`, default 10 seconds, a `value` of `0` waits without limit) through `Execution.withTimeout`, then logs
`Close timed out` and moves on - pg-pool's `end()` never settles while a client stays checked out.

`RESTApplication`'s constructor refuses a config carrying `strictPath`: the index signature on
`IApplicationConfigs` would otherwise accept it and silently ignore it. Use `path.isStrict` instead.

`executePostStartHooks()` and `executePostStopHooks()` stay on `AbstractApplication`. Post-start hooks
run **in isolation**: the server is already listening, so a hook that throws must not cancel the hooks
queued behind it - failures are collected and thrown as one error once every hook has had its turn.

## Related

- [Boot lifecycle](/architecture/boot-lifecycle.md)
- [Component model](/architecture/component-model.md)
- [Controller system](/architecture/controller-system.md)
- [DI container](/architecture/di-container.md)
