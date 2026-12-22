---
title: Registering artifacts
description: Decorate classes, pass AutoArtifacts in config, compose shared groups, and run boot checks
difficulty: beginner
---

# Registering artifacts

An IGNIS application registers its configurations, datasources, components, repositories, services, and controllers from class decorators. Pass `AutoArtifacts` in `configs.artifacts` so `application.ts` lists none of them.

```typescript
// src/services/product.service.ts
import { BaseService, service } from '@venizia/ignis';

@service()
export class ProductService extends BaseService {}

// src/application.ts
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

`AutoArtifacts` requires Bun. A published package without `src`, or an application on another runtime or bundler, lists classes by hand in `configs.artifacts` (step 3 below).

For every option and detection rule, see the [Artifact Registration Reference](/references/base/bootstrapping). To migrate from `boot()`, see [Boot API removal migration](/guides/migrations/boot-api-removal-migration). To stamp a build with its commit and version, see [Stamping a build](./build-info).

## Before you start

- `@venizia/ignis` 0.5.1 or newer, plus `@venizia/ignis-boot` (as a dependency when running from source, or a dev dependency when used only by a build plugin).
- `experimentalDecorators: true` and `useDefineForClassFields: false` in the application's own `tsconfig.json`. Bun ignores `extends` pointing to a package, so declare these flags directly.

## 1. Decorate every class the application owns

| Decorator | Binding key | Default scope |
|---|---|---|
| `@configuration()` | `configurations.<Class>` | `SINGLETON` |
| `@datasource({ ... })` | `datasources.<Class>` | `SINGLETON` |
| `@component()` | `components.<Class>` | `SINGLETON` |
| `@repository({ model, dataSource })` | `repositories.<Class>` | `TRANSIENT` |
| `@service()` | `services.<Class>` | `TRANSIENT` |
| `@controller({ path })` | `controllers.<Class>` | `SINGLETON` |

`@model` classes are referenced by their repository and are never registered in an index.

A `@configuration()` class usually extends `BaseConfiguration`, but a plain class decorated with `@configuration()` works too. Configurations register first; order them with `after`, never with `order`.

```typescript
import { BaseComponent, BaseConfiguration, BaseService, component, configuration, service } from '@venizia/ignis';

@service()
export class PricingService extends BaseService {}

@component()
export class MetricsComponent extends BaseComponent {}

@configuration({ after: [TenantConfiguration] })
export class BillingConfiguration extends BaseConfiguration {}
```

Every registered class must be a **named export** (`export class`) and must not be `abstract`. Otherwise the scanner skips it and logs a warning on every start.

## 2. Pass `AutoArtifacts` in the config

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

The scan covers every decorated class under the `src` beside the `package.json` of the entry module.

## 3. List what the scan does not find

List framework components and classes outside `src` beside `AutoArtifacts`:

```typescript
import { APIReferenceComponent, HealthCheckComponent } from '@venizia/ignis';
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: [
    AutoArtifacts,
    { components: [HealthCheckComponent, APIReferenceComponent] },
  ],
};
```

Without `AutoArtifacts`, list every class by hand under its category (`configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`). Array order does not matter for cross-kind dependencies: configurations register first, then datasources, components, repositories, services, custom types, and controllers.

Registering binds a class to its key and constructs nothing. Configurations, datasources and components are constructed after `preConfigure()`, so an option you bind in `preConfigure()` is in place when a component starts. One collision remains: a helper that `preConfigure()` connects and a component that connects again on construction clash, however the component was registered.

Delete manual registration calls from `preConfigure()`. Keep non-binding calls such as registry registrations.

## 4. Provide options for framework components

Use `@provide` on a `@component()` or `@configuration()` class to expose option keys lazily:

```typescript
import { BaseComponent, CoreBindings, HealthCheckBindingKeys, component, inject, provide } from '@venizia/ignis';
import type { BaseApplication, IHealthCheckOptions } from '@venizia/ignis';

@component()
export class PlatformComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({ scope: PlatformComponent.name });
  }

  override binding(): void {
    // Options are provided lazily via @provide below.
  }

  @provide({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
  healthCheckOptions(): IHealthCheckOptions {
    return { restOptions: { path: '/health-check' } };
  }
}
```

The method runs on the first `get()`, so it may read datasources or secrets that do not exist at registration time.

## Auto artifacts on Bun

`bun src/index.ts` and `bun test` need no extra plugin. A compiled binary adds `IgnisArtifactsPlugin.create()` to its build script (see [Compiling to a single binary](./compiled-binary)). Forgetting the plugin fails the build with `Could not resolve: "ignis:artifacts"`.

### Browser bundles built with Vite

Use `IgnisArtifactsVitePlugin` in `vite.config.ts`:

```typescript
// vite.config.ts
import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [IgnisArtifactsVitePlugin.create()],
  // Only when a Worker uses AutoArtifacts:
  worker: {
    plugins: () => [IgnisArtifactsVitePlugin.create()],
  },
});
```

A Worker needs the plugin in both places: Vite's dev server uses `plugins` for a Worker, and `vite build` uses `worker.plugins`. With only one of them, the other mode fails to resolve the import `ignis:artifacts`.

It pins the names of decorated classes so minification does not break binding keys, excludes `@venizia/ignis-boot` from `optimizeDeps`, and inlines every `ArtifactGroup` call. Restart the dev server after adding or removing a decorated class or group.

Keep the module that imports `@venizia/ignis-boot/auto` free of decorated classes. Otherwise an import cycle leaves entries `undefined` when the index loads.

### Hot reload in development

Set `bootChecks.allowHotReload: true` (default `false`) in development setups that re-evaluate modules while `bootChecks.binding.allowOverride` is `false`. See [allowHotReload](/references/base/bootstrapping/boot-checks#allowhotreload).

### Browser subpaths

Browser apps import role-specific subpaths from `@venizia/ignis-kernel` (`/component`, `/provider`, `/service`, `/application`). None pulls in `hono`, `@hono`, or `drizzle-orm` in its bundle or type declarations. `/metadata` has no `hono` in its bundle, though its type declarations still expect server peers.

### Start-up cost and tsc builds

From source, the scanner caches results under `node_modules/.cache/ignis-artifacts/` (version 3), valid while the path, size and modification time of every `.ts` and `.tsx` file under `src`, the `package.json` beside `src` and the nearest lockfile are unchanged. Skip warnings still print on warm starts.

For apps compiled with `tsc`, the scan reads `src` and loads classes from `dist`. Rebuild after adding or moving classes so the compiled `.js` file exists.

### Several applications in one process

`AutoArtifacts` serves one application per process. When a process hosts multiple applications, use `ArtifactGroup.application()` in each application and import `@venizia/ignis-boot/auto` once in the app (not in a shared library). The kernel never imports `@venizia/ignis-boot`, so a group with no inlined content needs that import in the process before artifacts are registered. Put it in the application module: every `Bun.build` that pulls the auto module in needs `IgnisArtifactsPlugin`, so an import in a shared library forces the plugin on applications that do not use it:

```typescript
// services/inventory/src/application.ts
import '@venizia/ignis-boot/auto';
import { ArtifactGroup } from '@venizia/ignis';

const artifacts = [
  ArtifactGroup.application({ ignore: ['repositories/legacy/**'] }),
  InventoryArtifacts,
];
```

`ignore` globs are read by the build plugin and must be string literals.

### Borrowing from a shared package

Declare one group per domain in a shared package and borrow it in each app. A group is every decorated class under a directory named `folder` in the package that defined it (`repositories/inventory/`, `services/inventory/`, and so on), so a class added to that directory joins the group:

```typescript
// packages/core/src/groups.ts
import { ArtifactGroup } from '@venizia/ignis';

export const InventoryArtifacts = ArtifactGroup.define({ folder: 'inventory' });
```

```typescript
// services/inventory/src/application.ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { CategoryRepository, InventoryArtifacts } from '@acme/core';

const artifacts = [AutoArtifacts, InventoryArtifacts, { repositories: [CategoryRepository] }];
```

`AutoArtifacts` never scans a dependency wholesale: an application gets only the groups and classes it names.

> [!WARNING]
> Do not read category fields (such as `entry.services`) directly from an `ArtifactGroup` or `AutoArtifacts`: they resolve only during registration and reading them throws. Use `ArtifactGroup.pick()` to slice categories by run mode.

```typescript
import { ArtifactGroup } from '@venizia/ignis';
import type { IArtifactIndex, TArtifactIndexInput } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

const slice = (
  entry: TArtifactIndexInput,
  categories: Array<keyof IArtifactIndex>,
): TArtifactIndexInput => {
  return ArtifactGroup.isGroup(entry) ? ArtifactGroup.pick({ group: entry, categories }) : entry;
};

const runMode = process.env.RUN_MODE ?? 'server';
const artifacts = [
  slice(AutoArtifacts, ['configurations', 'dataSources', 'repositories']),
  { when: () => runMode !== 'migrate', index: slice(AutoArtifacts, ['components', 'services']) },
  { when: () => runMode === 'server', index: slice(AutoArtifacts, ['controllers']) },
];
```

## Conditional and ordered registration

All six stereotype options (`when`, `order`, `after`, `scope`, `binding`, `allowOverride`) live on the decorator. See [IArtifactRegistrationOptions](/references/base/bootstrapping#iartifactregistrationoptions).

```typescript
import { BaseComponent, BaseRESTController, Environment, component, controller } from '@venizia/ignis';

@component({ when: () => process.env.KAFKA_BROKERS !== undefined, order: -10 })
export class KafkaComponent extends BaseComponent {}

@controller({ path: '/test', when: () => process.env.NODE_ENV !== Environment.PRODUCTION })
export class TestController extends BaseRESTController {}
```

`when` runs during `registerArtifacts` before `preConfigure()`, so it may read config and environment variables, not container bindings.

## Verify

Turn on `bootChecks.binding` to verify resolution, block manual registrations inside `preConfigure()`/`postConfigure()`, and reject duplicate keys:

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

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

See [Boot Checks and Resolution Counting](/references/base/bootstrapping/boot-checks) for every check and error message.

## If Bun runs your source directly

`bun src/index.ts` transpiles without type information. A decorated member whose type comes from a value import (such as `@provide` returning `IHealthCheckOptions`) keeps that import alive for `design:*` metadata and fails to link. Import interfaces and type aliases with `import type`.

## Compiling with `bun build --compile`

`BunCompiler.compile()` with `IgnisArtifactsPlugin.create()` builds a single executable. See [Compiling to a single binary](./compiled-binary).

## Migrating from `boot()`

The runtime boot API (`Bootstrapper`, `*Booter`, `BootMixin`, `bootOptions`, `boot()`) is removed. Follow [Boot API removal migration](/guides/migrations/boot-api-removal-migration) for the full upgrade steps.

## See also

- [Artifact Registration Reference](/references/base/bootstrapping) - decorators, index, scanner, and boot checks
- [Compiling to a single binary](./compiled-binary) - `BunCompiler`, `NODE_ENV`, peers, and Docker
- [Components](/references/base/components) - writing a component
- [Application Reference](/references/base/application) - the 16-step boot sequence
- [Boot API removal migration](/guides/migrations/boot-api-removal-migration) - moving off `boot()`
