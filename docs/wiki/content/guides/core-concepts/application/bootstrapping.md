---
title: Registering artifacts
description: Decorate the class, pass AutoArtifacts in the config - application.ts lists nothing
difficulty: beginner
---

# Registering artifacts

An IGNIS application registers its configurations, datasources, components, repositories, services and controllers from the decorators on the classes. You decorate the class, and `AutoArtifacts` hands every decorated class under `src` to the boot sequence. `application.ts` names none of them.

```typescript
// src/services/product.service.ts
@service()
export class ProductService extends BaseService {}

// src/application.ts
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

It runs on Bun: a Bun plugin scans `src` when the application starts and, in a binary, inlines the list at build time (see [Auto artifacts on Bun](#auto-artifacts-on-bun)). A published package that ships no `src`, an application on another runtime or one bundled with another bundler lists its classes by hand in `artifacts` (see [3. List what the scan does not find](#_3-list-what-the-scan-does-not-find)).

This page is the how-to. The [reference](/references/base/bootstrapping) has every option, and the [changelog](/changelogs/2026-09-02-decorator-artifact-registration) has the migration from `boot()`. To stamp a build with its version and commit, see [Stamping a build](/guides/core-concepts/application/build-info).

## Before you start

- `@venizia/ignis` 0.5.1 or later. Add `@venizia/ignis-boot` as a dependency when the application runs from source, and as a dev dependency when only a build plugin uses it.
- `experimentalDecorators: true` and `useDefineForClassFields: false` in the application's own `tsconfig.json`. Bun ignores an `extends` that names a package, so a flag inherited only through `extends` is not enough - see the [gotcha](#if-bun-runs-your-source-directly).

## 1. Decorate every class the application owns

| Decorator | Marks | Binding key | Scope |
|---|---|---|---|
| `@configuration()` | a configuration | `configurations.<Class>` | `SINGLETON` |
| `@datasource({ ... })` | a datasource | `datasources.<Class>` | `SINGLETON` |
| `@component()` | a component | `components.<Class>` | `SINGLETON` |
| `@repository({ model, dataSource })` | a repository | `repositories.<Class>` | `TRANSIENT` |
| `@service()` | a service | `services.<Class>` | `TRANSIENT` |
| `@controller({ path })` | a controller | `controllers.<Class>` | `SINGLETON` |

`@datasource`, `@repository`, `@controller` and `@model` already exist in your code. The new work is `@service()` on services and `@component()` on components. A `@model` class is referenced by its repository and is never registered on its own.

A `@configuration()` class usually extends `BaseConfiguration`, but any class with `@configuration()` works, and registers before everything else, so it is where setup that every other artifact depends on belongs. Order configurations against each other with `after`, never with `order`.

```typescript
import { component, configuration, service } from '@venizia/ignis';

@service()
export class PricingService extends BaseService {}

@component()
export class MetricsComponent extends BaseComponent {}

@configuration({ after: [TenantConfiguration] })
export class BillingConfiguration extends BaseConfiguration {}
```

The class must be a **named export** (`export class`, not `export default`) and must not be `abstract`. Anything else is skipped with a warning on every start.

## 2. Pass `AutoArtifacts` in the config

```typescript
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

The scan covers every decorated class under the `src` beside the `package.json` of the entry module, and nothing else. A class that is not a named export, or is `abstract`, is skipped with a warning on every start.

## 3. List what the scan does not find

The framework components you turn on, and every class that lives outside `src`, are listed by hand beside `AutoArtifacts`:

```typescript
import { APIReferenceComponent, HealthCheckComponent } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: [
    AutoArtifacts,
    { components: [HealthCheckComponent, APIReferenceComponent] },
  ],
};
```

An application with no `AutoArtifacts` lists every class by hand, one array per kind (`configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`). Order inside the array does not matter for dependencies: the kernel registers configurations first, then datasources, components, repositories, services, controllers, across every index it was given.

Registering means binding a class to its key; nothing is constructed at this step. Configurations are constructed at `registerConfigurations`, datasources at `registerDataSources` and components at `registerComponents`, all after `preConfigure()`, so an option you bind in `preConfigure()` (or provide through `@provide`) is in place when the component starts. What the index cannot do is share a connection a hook already opened: a helper that `preConfigure()` connects and a component that connects again on construction collide, whichever way the component was registered.

Delete the registration calls from `preConfigure()`. Keep what is not a binding - a registry call such as `AuthenticationStrategyRegistry.getInstance().register(...)` stays where it was.

## 4. Provide the options a framework component reads

A framework component reads its options from a binding key at configure time. Put those values in a component of your own, one `@provide` method per key:

```typescript
import { component, provide, HealthCheckBindingKeys } from '@venizia/ignis';
import type { IHealthCheckOptions } from '@venizia/ignis';

@component()
export class PlatformComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({ scope: PlatformComponent.name });
  }

  override binding(): void {
    // Every option below is a provider; nothing to bind eagerly.
  }

  @provide({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
  healthCheckOptions(): IHealthCheckOptions {
    return { restOptions: { path: '/health-check' } };
  }
}
```

Each `@provide` key is bound to a lazy provider when the component is registered. The component is resolved and the method called on the first `get`, so a provided value may read a datasource or a secret that does not exist yet at registration time. The value is a `SINGLETON` unless `@provide({ scope })` says otherwise.

## Auto artifacts on Bun

`@venizia/ignis-boot/auto` is what step 2 imports: a Bun plugin scans `src` when the application starts, and inlines the list when you build a binary. This section is for the build and the edge cases.

```typescript
// src/application.ts
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

`bun src/index.ts` and `bun test` need nothing else. A binary adds the plugin to its build script:

```typescript
// scripts/build.ts
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';

await Bun.build({
  entrypoints: ['src/index.ts'],
  compile: { outfile: 'dist/app' },
  plugins: [IgnisArtifactsPlugin.create()],
});
```

A build that forgets the plugin fails with `Could not resolve: "ignis:artifacts"` - it never ships a binary with missing classes. The entry must also register its logger - see [rule 3 below](#compiling-with-bun-build-compile).

The scan follows re-exports, so a decorator imported from a framework that re-exports the kernel's (a frontend built on the kernel, a kit of your own) counts with no flag.

### A browser bundle built with Vite

A frontend (an ARDOR application, a Web Worker running IGNIS) built with Vite uses the same `AutoArtifacts` import with the Vite plugin:

```typescript
// vite.config.ts
import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';

export default defineConfig({
  plugins: [IgnisArtifactsVitePlugin.create()],
  // a Worker bundle has its own list: worker: { plugins: () => [IgnisArtifactsVitePlugin.create()] },
});
```

The plugin scans the `src` beside the `package.json` of Vite's root (pass `root` to choose another), builds the class list into the bundle and inlines every `ArtifactGroup` call, as `IgnisArtifactsPlugin` does for `Bun.build`. It pins the name of each scanned class (a static block setting `name`), because binding keys are built from `Class.name` and a minifier renames classes - the rest of the bundle minifies as usual - and it keeps `@venizia/ignis-boot` out of dependency pre-bundling. The plugin scans once, when the dev server starts (a later start reuses the scan cache). Editing a class keeps hot reload as usual; **adding or removing a decorated class or a group needs a dev server restart** - the same as a backend under `bun --watch`. Classes an application borrows through a group are pinned too, so a shared kit needs nothing extra; a kit built for the browser imports `ArtifactGroup` from `@venizia/ignis-kernel/metadata`, which carries no server code.

Keep the module that imports `@venizia/ignis-boot/auto` free of decorated classes - one class per file under `src`, and `application.ts` holding only the application. The built list imports every class back, so a class defined in that module, or a module it is imported by, is read before it exists; registration then stops with `lists an entry that is not a class ... import cycle`.

### Hot reload in development

A development server that re-evaluates modules declares the same class again, and with `bootChecks.binding.allowOverride: false` that looks like a collision. Set `bootChecks.allowHotReload: true` (default `false`) there. A class declared again with the same name and the same source text, on the same key, then registers again. Two different classes that end on one key still throw when at least one of them pinned the key; a subclass pinning its parent's key passes. With the flag off, nothing changes.

```typescript
configs: {
  bootChecks: {
    binding: {
      doVerify: true,
      allowManual: true,
      allowOverride: false,
    },
    allowHotReload: import.meta.hot !== undefined,
  },
}
```

### Browser subpaths

A browser app imports from the subpaths of `@venizia/ignis-kernel`, one per role: `/component` (`BaseComponent`), `/provider` (`BaseProvider`), `/service` (`BaseService` and the `IService` type) and `/application` (`ArtifactApplication` and `IArtifactApplicationConfigs`). The root exports the same classes. None of the four has `hono`, `@hono` or `drizzle-orm` in its bundle or its type declarations. Extend `ArtifactApplication`, which has no router, instead of `RESTApplication`.

`/metadata` (the decorators, `ArtifactGroup` and the registries) has no `hono` in its bundle, but its type declarations are not clean: type checking needs `hono`, `@hono/zod-openapi`, `drizzle-orm`, `jose` and `casbin` installed.

### Start-up cost from source

The first start scans `src` (the parser reads every file). The answer is cached under the package's `node_modules/.cache/ignis-artifacts/`, keyed on the size and modification time of every `.ts` file under `src`, the package manifest and the lockfile, so the next start skips the scan and never loads the parser; any edit makes the next start scan again. A class the scan skips (abstract, not a named export, a decorator it cannot read, or an `@injectable` type that is not a literal) is warned about on every start, from the cache as well. A binary never scans.

### An application built with tsc

An application that builds with tsc and runs `dist` (`bun .` with `main` in `dist`, tests on `dist/__tests__`, a binary bundled from `dist/index.js`) keeps doing so. The list of classes is read from `src`, and each class is loaded from `dist`, so the application registers the very classes its code runs. Rebuild before starting: a class that has no compiled copy stops the start with an error naming the rebuild. A binary needs only `IgnisArtifactsPlugin.create()` in its `Bun.build` plugins.

### Several applications in one process

`AutoArtifacts` is one module per process, rooted at the entry module's package. A process that loads several applications - a test harness that boots every service, a gateway hosting modules - gives each application its own group, picked by where it is called:

```typescript
// services/inventory/src/application.ts
import '@venizia/ignis-boot/auto'; // installs the resolver groups use from source - once per process is enough
import { ArtifactGroup } from '@venizia/ignis';

artifacts: [ArtifactGroup.application(), InventoryArtifacts],
```

The kernel never imports `@venizia/ignis-boot`, so a group with no inlined content needs that import somewhere in the process before artifacts are registered; without it registration stops with an error naming it. Put it in the application module that uses the group, not in a shared library: every `Bun.build` that pulls the auto module in needs `IgnisArtifactsPlugin` (without it the build fails instead of shipping a binary with no classes), so an import in a shared library forces the plugin on applications that never use it. Importing the module loads no class; the classes load when artifacts are registered. A build with `IgnisArtifactsPlugin` inlines the group, exactly like a borrowed one, and needs no resolver.

An application whose classes are partly registered elsewhere - repositories a component binds itself, controllers mounted by hand - leaves them out with `ignore`, globs relative to the package `src`:

```typescript
artifacts: [
  ArtifactGroup.application({ ignore: ['repositories/clickhouse/**', 'repositories/postgres/**'] }),
],
```

A build reads the patterns from the call, so they must be string literals.

### Borrowing from a shared package

In a monorepo, a shared package declares one group per domain, once, and each application borrows the domains it may use:

```typescript
// packages/core/src/groups.ts
import { ArtifactGroup } from '@venizia/ignis';

export const InventoryArtifacts = ArtifactGroup.define({ folder: 'inventory' });
export const CommerceArtifacts = ArtifactGroup.define({ folder: 'commerce' });
```

```typescript
// services/inventory/src/application.ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { CategoryRepository, InventoryArtifacts } from '@acme/core';

artifacts: [AutoArtifacts, InventoryArtifacts, { repositories: [CategoryRepository] }],
```

A group is every decorated class under a directory named `folder` in the package that defined it (`repositories/inventory/`, `services/inventory/`, ...). Adding a class to that directory adds it to the group. Auto artifacts never scan a dependency wholesale: an application gets only the groups and classes it names, which is the allow-list a shared package needs. The start-up log names each group's classes, and a group that resolves to no class stops the start.

> [!WARNING]
> A function that walks `configs.artifacts` and reads `entry.services` throws on a group or on `AutoArtifacts` - their classes exist only when artifacts are registered. To split artifacts by run mode, slice a group with `ArtifactGroup.pick` instead of reading its kinds:

```typescript
const slice = (entry: TArtifactIndexInput, categories: Array<keyof IArtifactIndex>): TArtifactIndexInput =>
  ArtifactGroup.isGroup(entry) ? ArtifactGroup.pick({ group: entry, categories }) : /* an index: pick its categories */ entry;

artifacts: [
  slice(AutoArtifacts, ['configurations', 'dataSources', 'repositories']),
  { when: () => runMode !== 'migrate', index: slice(AutoArtifacts, ['components', 'services']) },
  { when: () => runMode === 'server', index: slice(AutoArtifacts, ['controllers']) },
],
```

## Conditional and ordered registration

Every stereotype accepts the same six options. Use them on the class, never at a call site.

| Option | Use it when | Example |
|---|---|---|
| `when` | the class registers only in some deployments | `@component({ when: () => process.env.KAFKA_BROKERS !== undefined })` |
| `order` | two classes of one kind must register in a fixed order | `@component({ order: -10 })` registers before the default `0` |
| `after` | one configuration must run after another | `@configuration({ after: [TenantConfiguration] })` |
| `scope` | the default scope is wrong for this class | `@service({ scope: BindingScopes.SINGLETON })` |
| `binding` | the key must differ from `<namespace>.<Class>` | `@controller({ path: '/v2/users', binding: { namespace: 'controllers', key: 'UsersV2' } })` |
| `allowOverride` | a same-key re-registration must throw, or this one class must win | `@repository({ model, dataSource, allowOverride: false })` |

`allowOverride: false` makes a same-key re-registration throw instead of silently winning. Under `bootChecks.binding.allowOverride: false`, `allowOverride: true` lets this one class win.

`after` applies to configurations only, and it replaces the `order` sort for that kind. Name an unregistered class and the boot throws; make a cycle and it throws too, naming every class in it.

`when` runs at the `registerArtifacts` boot step, before `preConfigure`, so it may read config and environment and nothing from the container. It may be `async`. A skipped class is logged at debug: `Skipped by condition | field: components | class: KafkaComponent`.

```typescript
@component({ when: () => process.env.KAFKA_BROKERS !== undefined })
export class KafkaComponent extends BaseComponent {}

@controller({ path: '/test', when: () => process.env.NODE_ENV !== Environment.PRODUCTION })
export class TestController extends BaseRESTController {}
```

## Composing indexes across packages

A library ships its own index, written by hand as one array per kind, and the application lists it beside `AutoArtifacts`:

```typescript
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { InventoryArtifacts } from '@acme/inventory';

artifacts: [InventoryArtifacts, AutoArtifacts, { components: [HealthCheckComponent] }],
```

Arrays nest to any depth. A class listed twice registers once at its first position; a class registered by hand before the step keeps its earlier position. Both are same-key re-registrations, which `bootChecks.binding.allowOverride: false` refuses.

## Verify

Start with debug logging and read the boot log:

```
Boot step 5/16 registerArtifacts
Skipped by condition | field: controllers | class: TestController
```

Or ask the container from a script, before `start()`:

```typescript
application.init();
await application.registerArtifacts(configs.artifacts!);
application.isBound({ key: BindingKey.build<unknown>({ key: 'services.PricingService' }) }); // true
```

A bound key is not yet a resolvable one: a dependency a `when` excluded, or an `@inject` key nobody binds, only fails at the first `get`. Turn on the boot checks while you migrate, and the boot itself proves all three:

```typescript
export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
  bootChecks: {
    binding: {
      doVerify: process.env.NODE_ENV !== 'production',
      allowManual: false,
      allowOverride: false,
    },
  },
};
```

`doVerify` resolves every service and repository once at the end of the sequence and fails with the whole list of broken keys. `allowManual: false` fails on any registration call left in `preConfigure()` or `postConfigure()` - the hand call would otherwise run after the index step and override it silently. `allowOverride: false` fails on any two registrations behind one key, such as two run-mode datasources that share a `binding` and whose `when` conditions overlap; the class that must win says `allowOverride: true` on its decorator. The three are one group of required booleans: without the group nothing is checked. See [`bootChecks`](/references/base/bootstrapping#bootchecks).

## If bun runs your source directly

`bun src/index.ts` transpiles each file without type information. A decorated member whose type comes from a value import - `@provide` returning `IHealthCheckOptions`, a constructor taking `IControllerOptions` - keeps that import alive for `design:*` metadata, and the import then fails to link because the name is a type. Import such names with `import type`. An application that runs `tsc` first and then `bun dist/index.js` is not affected, because `tsc` elides type imports.

## Compiling with `bun build --compile`

Five rules, each backed by a measurement:

1. Keep `process.env.NODE_ENV` a runtime read. The CLI needs `--env=disable` or `--define process.env.NODE_ENV=process.env.NODE_ENV` (either keeps it; measured on Bun 1.5.0 for `bun build` and `--compile`); `Bun.build` needs `define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' }` - its `env: 'disable'` alone still bakes `"production"` in (measured on Bun 1.5.0, where a build always writes `production`; before 1.5 it wrote the build machine's value). `BunCompiler` passes that define for you; a `define` of your own wins. The define has a price: the bundler cannot drop the `NODE_ENV !== 'production'` branches of dependencies (the preset app binary grows by 73,728 bytes of 165 MB). To get them dropped, pass `define: { 'process.env.NODE_ENV': '"production"' }` to `BunCompiler.compile`. Read the environment through `Environment.ambient` or `Environment.current`, never the dot form: a destructured read stays a runtime read either way.
2. Do not pass `--minify`. It minifies identifiers and every class name becomes two letters. Use `--minify-whitespace --minify-syntax`.
3. Leave the logger alone. The console is the default provider, and `@venizia/ignis` selects Winston at `initialize()` through an import the bundler sees, so a binary needs no `LoggerFactory.use`. Name a class at the top of the entrypoint only to choose Pino:

   ```typescript
   // src/index.ts
   import { LoggerFactory } from '@venizia/ignis-helpers';
   import { PinoLogger } from '@venizia/ignis-helpers/pino';

   LoggerFactory.use({ provider: PinoLogger });
   ```
4. Build every binding key from `Class.name`. bun renames a bundled decorated class (`UserService` -> `UserService2`), so a literal `'services.UserService'` matches nothing.
5. Use a Postgres datasource. [SQLite](/guides/core-concepts/persistent/sqlite#not-in-a-compiled-binary) and [PGlite](/guides/core-concepts/persistent/pglite#not-in-a-compiled-binary) load native or WebAssembly files a binary does not embed; run them from source.

`BunCompiler` compiles with the minify choice of rule 2. The preset app runs it from `.configs/builders/compile.ts` through the `compile` script, which also registers the artifacts plugin and bakes in the [build stamp](/guides/core-concepts/application/build-info):

```json
"compile": "bun .configs/builders/compile.ts"
```

To prove a binary, run it against refused ports: `APP_ENV_POSTGRES_HOST=127.0.0.1 APP_ENV_POSTGRES_PORT=1 ./dist/bin`. It must reach `postConfigure` and fail with `ECONNREFUSED`, never at import.

## Migrating from `boot()`

The runtime boot system - `Bootstrapper`, the four booters, `BootMixin`, `bootOptions`, `boot()` - is fully removed. A compiled binary (`bun build --compile`) cannot glob files at runtime; an index built from the decorators is plain imports it can see.

1. Decorate services and components and pass `artifacts: AutoArtifacts` (steps 1-3 above).
2. In `index.ts`, replace the boot chain with one awaited `start()`:

```typescript
// Before
application.boot().then(() => application.start());

// After
await application.start();
```

3. Delete `bootOptions` from the config and any `override boot()` - both are removed, so the code will not compile until they're gone.

One production application went from 286 lines and 99 `this.controller(...)`-style calls in `application.ts` to a config entry and two lifecycle methods.

## See also

- [Artifact registration reference](/references/base/bootstrapping) - every option, the CLI, detection rules
- [Application reference](/references/base/application) - the 16-step boot sequence
- [Components](/references/base/components) - writing a component
- [Changelog 2026-09-02](/changelogs/2026-09-02-decorator-artifact-registration) - what changed and who is affected
- [Changelog 2026-09-03](/changelogs/2026-09-03-deprecated-boot-api-removed) - the deprecated boot API removed
