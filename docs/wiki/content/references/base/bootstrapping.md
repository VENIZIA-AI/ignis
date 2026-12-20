---
title: Artifact Registration Reference
description: Stereotype decorators, custom artifact types, @provide, and links to index composition, scanning, and boot checks
difficulty: advanced
---

# Artifact Registration Reference

Decorators mark classes as artifacts and store registration defaults. `AutoArtifacts` (or a hand-written index) lists those classes, and `registerArtifacts()` binds them in dependency order during boot. For the step-by-step guide, see [Registering artifacts](/guides/core-concepts/application/bootstrapping).

## Pages in this reference

| Page | Covers |
|---|---|
| [Artifact Index and Groups](./bootstrapping/artifact-index) | `IArtifactIndex`, `ArtifactGroup`, `@venizia/ignis-boot/auto`, `registerArtifacts()`, `discoverArtifacts`, boot order |
| [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator) | `IgnisArtifactsPlugin`, `IgnisArtifactsVitePlugin`, scanner rules, `ArtifactScanner`, `BuildInfoStamp` |
| [Boot Checks and Resolution Counting](./bootstrapping/boot-checks) | `bootChecks` (`doVerify`, `allowManual`, `allowOverride`, `allowDerivedKeyCollision`, `allowHotReload`) and unused-binding counting |

Related pages: [Registering artifacts](/guides/core-concepts/application/bootstrapping), [Stamping a build](/guides/core-concepts/application/build-info), and [Application reference](/references/base/application).

## Quick reference

| Symbol | Package | Role |
|---|---|---|
| `@injectable`, `@service`, `@component`, `@configuration`, `@provide` | `@venizia/ignis-kernel` (re-exported by `@venizia/ignis`) | Stereotype decorators and lazy provider method decorator |
| `ArtifactTypes`, `IArtifactRegistrationOptions`, `IArtifactMetadata`, `IProvideMetadata` | `@venizia/ignis-kernel` | Built-in artifact type vocabulary and metadata shapes |
| `IArtifactIndex`, `IConditionalArtifactIndex`, `IArtifactGroup`, `TArtifactIndexInput` | `@venizia/ignis-kernel` | Artifact index and group shapes accepted by `configs.artifacts` |
| `ArtifactGroup` | `@venizia/ignis-kernel` | Shared-package and per-application artifact slices |
| `registerArtifacts()`, `registerConfiguredArtifacts()` | `ArtifactApplication` | Binds an index in dependency order; runs the boot step |
| `ArtifactScanner`, `ArtifactIndexEmitter` | `@venizia/ignis-boot/generator` | Programmatic scanner and index emitter |
| `IgnisArtifactsPlugin` | `@venizia/ignis-boot/bun` | Bun runtime and `Bun.build` plugin for `AutoArtifacts` and groups |
| `IgnisArtifactsVitePlugin` | `@venizia/ignis-boot/vite` | Vite plugin for browser and worker bundles |
| `BuildInfoStamp`, `BuildInfoResolver` | `@venizia/ignis-boot/build-info` | Build stamp baked at compile time or resolved from git at start |
| `BuildInfoRegistry`, `IBuildInfo`, `TBuildInfoRecord` | `@venizia/ignis-helpers/core` | Process-wide registry read by health reporting |

## `ArtifactTypes`

`ArtifactTypes` lists the seven built-in artifact types.

```typescript
class ArtifactTypes extends ConstClass {
  static readonly CONFIGURATION = 'configuration';
  static readonly COMPONENT = 'component';
  static readonly CONTROLLER = 'controller';
  static readonly SERVICE = 'service';
  static readonly REPOSITORY = 'repository';
  static readonly DATASOURCE = 'datasource';
  static readonly MODEL = 'model';
}

type TArtifactType = TConstValue<typeof ArtifactTypes>;
```

## Your own artifact types

Use `ArtifactTypes.define` when your application has its own kind of injectable class, such as an event emitter or job handler. It returns a decorator that registers classes like the built-in stereotypes and tags every binding with its `namespace`.

```typescript
// src/emitters/define.ts
import { ArtifactTypes, BindingScopes } from '@venizia/ignis';

export const emitter = ArtifactTypes.define({
  type: 'emitter',
  namespace: 'emitters',
  scope: BindingScopes.SINGLETON,
});

// src/emitters/order.emitter.ts
import { emitter } from './define';

@emitter()
export class OrderEmitter {
  emit(event: string): void {
    // ...
  }
}
```

Inject a custom artifact by class, or resolve it from the application:

```typescript
import { BaseService, inject, service } from '@venizia/ignis';
import { OrderEmitter } from './emitters/order.emitter';

@service()
export class OrderService extends BaseService {
  constructor(@inject({ target: OrderEmitter }) private readonly emitter: OrderEmitter) {
    super({ scope: OrderService.name });
  }
}
```

| Option | Default | Meaning |
|---|---|---|
| `type` | required | Name used in `custom` and error messages. Built-in names are refused. |
| `namespace` | required | Leading segment of every binding key (for example `emitters.OrderEmitter`). Must be one segment and not a built-in namespace. |
| `scope` | required | Default binding scope when a class specifies none. |

Calling `ArtifactTypes.define` twice with the same arguments is a no-op. Calling it with the same `type` and a different `namespace` or `scope` throws. Two types cannot share a namespace.

`ArtifactTypes.definitionOf({ type })` returns the definition. The built-in constants, `values()`, and `isValid()` exclude custom types.

Custom types have no configure, start, or stop hook. To run boot work for them, drain their bindings by tag inside a component:

```typescript
import { BaseComponent, CoreBindings, component, inject } from '@venizia/ignis';
import type { BaseApplication } from '@venizia/ignis';

@component()
export class EmitterComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({ scope: EmitterComponent.name });
  }

  override binding(): void {
    for (const binding of this.application.findByTag({ tag: 'emitters' })) {
      // Resolve binding.key and wire it up
    }
  }
}
```

The index lists custom artifacts under `custom.<type>`, and `registerArtifacts()` registers them after `services` and before `controllers`. The module that calls `ArtifactTypes.define` must load before `registerArtifacts()`, or registration throws and names the class.

The scanner follows imports and re-exports to `const x = ArtifactTypes.define({ type: '<string literal>', ... })`. It skips the class with reason `unreadable-type` when `type` is not a string literal, when `ArtifactTypes` comes through a namespace import (`import * as kernel`) or barrel the scanner cannot resolve, or when `define` lives in a built package (only `.d.ts` files exist). For a built package, list those classes in `configs.artifacts` by hand.

## `IArtifactRegistrationOptions`

Every stereotype accepts these six optional fields. Explicit options passed to a manual registration call override decorator defaults.

```typescript
interface IArtifactRegistrationOptions<ApplicationType = unknown> {
  binding?: { namespace: string; key: string };
  allowOverride?: boolean;
  scope?: TBindingScope;
  order?: number;
  when?: TArtifactCondition<ApplicationType>;
  after?: ReadonlyArray<TClass<unknown>>;
}

type TArtifactCondition<ApplicationType = unknown> = (opts: {
  application: ApplicationType;
}) => TValueOrPromise<boolean>;
```

| Option | Default | Meaning |
|---|---|---|
| `binding` | `{ namespace, key: Class.name }` | Overrides the derived binding key |
| `allowOverride` | `true` (or `bootChecks.binding.allowOverride`) | When `false`, re-registering the same key throws |
| `scope` | `SINGLETON` (configuration, datasource, component, controller); `TRANSIENT` (repository, service) | Binding scope in the container |
| `order` | `0` | Lower numbers register first within the same kind; ties keep index order |
| `when` | always register | Sync or async predicate run before `preConfigure()` |
| `after` | none | Configurations only. Registers this class after the listed configurations |

`when` runs during `registerArtifacts`. It may read config and environment variables, but not another artifact's binding.

`after` runs Kahn's topological sort over configurations after the `order` sort and replaces `order` for configurations. Ties break by class name. An unregistered dependency or a cycle throws.

## `@injectable`

The root stereotype decorator. Every other stereotype calls it.

```typescript
const injectable: <ApplicationType = unknown>(
  opts: IArtifactMetadata<ApplicationType>,
) => ClassDecorator;

interface IArtifactMetadata<ApplicationType = unknown>
  extends IArtifactRegistrationOptions<ApplicationType> {
  type: string;
}
```

| Option | Default | Meaning |
|---|---|---|
| `type` | required | A built-in `TArtifactType` or a type registered with `ArtifactTypes.define` |
| `...IArtifactRegistrationOptions` | see above | Registration defaults |

An unknown `type` throws at decoration time: `[injectable][<Class>] Invalid artifact type: '<type>' | Expected one of: configuration, component, controller, service, repository, datasource, model | or a type defined with ArtifactTypes.define`.

```typescript
import { ArtifactTypes, BaseService, BindingScopes, injectable } from '@venizia/ignis';

@injectable({ type: ArtifactTypes.SERVICE, scope: BindingScopes.SINGLETON })
export class ClockService extends BaseService {}
```

## `@service`, `@component`, `@configuration`

Each accepts an optional `IArtifactRegistrationOptions` object.

```typescript
import { BaseComponent, BaseConfiguration, BaseService, component, configuration, service } from '@venizia/ignis';

@service()
export class PricingService extends BaseService {}

@component({ when: () => process.env.KAFKA_BROKERS !== undefined, order: -10 })
export class KafkaComponent extends BaseComponent {}

@configuration({ after: [TenantConfiguration] })
export class BillingConfiguration extends BaseConfiguration {}
```

A `@configuration()` class binds into `configurations` as a `SINGLETON` and registers before datasources. It usually extends `BaseConfiguration`, but a plain class decorated with `@configuration()` works too (without typed `opts.options`). Use `after`, not `order`, to sequence configurations.

## `@controller`, `@repository`, `@datasource`, `@model`

These four decorators accept `IArtifactRegistrationOptions` alongside their own options and record their built-in type through `@injectable`.

| Decorator | Own options | Default | Also accepts |
|---|---|---|---|
| `@controller` | `path` | required | `IArtifactRegistrationOptions` |
| `@repository` | `model`, `dataSource` | the argument is optional; a bare `@repository()` inherits its parent's metadata | `IArtifactRegistrationOptions` |
| `@datasource` | `driver`, `open`, `autoDiscovery` | the argument is optional | `IArtifactRegistrationOptions` |
| `@model` | `type`, `name`, `migration`, `settings` | the argument is optional | `IArtifactRegistrationOptions` (metadata only; models are never listed in an index) |

```typescript
import { BaseRESTController, Environment, controller } from '@venizia/ignis';

@controller({ path: '/test', when: () => process.env.NODE_ENV !== Environment.PRODUCTION })
export class TestController extends BaseRESTController {}
```

## `@provide`

Marks a method on a `@component()` or `@configuration()` class as a lazy provider for one binding key.

```typescript
const provide: (opts: { key: string; scope?: TBindingScope }) => MethodDecorator;

interface IProvideMetadata {
  methodName: string | symbol;
  key: string;
  scope?: TBindingScope;
}
```

| Option | Default | Meaning |
|---|---|---|
| `key` | required | Binding key to expose |
| `scope` | `SINGLETON` | Scope of the provided value |

```typescript
import { BaseComponent, HealthCheckBindingKeys, component, provide } from '@venizia/ignis';
import type { IHealthCheckOptions } from '@venizia/ignis';

@component()
export class PlatformComponent extends BaseComponent {
  @provide({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
  healthCheckOptions(): IHealthCheckOptions {
    return { restOptions: { path: '/health-check' } };
  }
}
```

When `registerArtifacts()` registers the class, it binds each `@provide` key with `toProvider`. The container resolves the component and calls the method on the first `get()`.

Limits:
- Manual `this.component(Ctor)` does not bind `@provide` keys. Only registration through `registerArtifacts()` reads them.
- When Bun runs source directly, return types that are interfaces must use `import type`. See [If Bun runs your source directly](/guides/core-concepts/application/bootstrapping#if-bun-runs-your-source-directly).

## `registerArtifacts`

Moved to [Artifact Index and Groups](./bootstrapping/artifact-index#registerartifacts).

## `bootChecks`

Moved to [Boot Checks and Resolution Counting](./bootstrapping/boot-checks#bootchecks).

## Build stamp

Moved to [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator#build-stamp).

## `IArtifactIndex`, `TArtifactIndexInput`

Moved to [Artifact Index and Groups](./bootstrapping/artifact-index#iartifactindex-and-tartifactindexinput).

## `ArtifactGroup`

Moved to [Artifact Index and Groups](./bootstrapping/artifact-index#artifactgroup).

## `@venizia/ignis-boot/auto`

Moved to [Artifact Index and Groups](./bootstrapping/artifact-index#venizia-ignis-boot-auto).

## `IgnisArtifactsPlugin` (`@venizia/ignis-boot/bun`)

Moved to [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator#ignisartifactsplugin-venizia-ignis-boot-bun).

## `registerConfiguredArtifacts`

Moved to [Artifact Index and Groups](./bootstrapping/artifact-index#registerconfiguredartifacts-and-discoverartifacts).

## What the scan registers

Moved to [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator#what-the-scan-registers). The detection rules and the output format are under it.

## Programmatic API

Moved to [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator#programmatic-api-venizia-ignis-boot-generator).

## Removed

The deprecated runtime boot API is fully removed - see the
[changelog](/changelogs/2026-09-03-deprecated-boot-api-removed) for migration.

| Symbol | Status |
|---|---|
| `BaseApplication.booter()`, `registerBooters()` | Removed |
| `Bootstrapper`, `BaseArtifactBooter`, `BootMixin` | Removed from `@venizia/ignis-boot` |
| `ControllerBooter`, `ServiceBooter`, `RepositoryBooter`, `DatasourceBooter` | Removed from `@venizia/ignis-boot` |
| `discoverFiles()`, `loadClasses()`, `isClass()` | Removed from `@venizia/ignis-boot` |
| `TMixinOpts.args` | Removed; `TMixinOpts` is `{ binding?, allowOverride?, options? }` |
| The `ignis-artifacts` command, `ArtifactIndexGenerator`, `IGenerateOptions` | Removed from `@venizia/ignis-boot` in 0.5.1; use `AutoArtifacts` |
| `ArtifactIndexEmitter.renderCommand`, `renderHeader` and the `command` option of `render` | Removed |

## See Also

- [Registering artifacts](/guides/core-concepts/application/bootstrapping) - the how-to
- [Stamping a build](/guides/core-concepts/application/build-info) - the build stamp how-to, with the CI wiring
- [Application reference](/references/base/application) - registration methods and the boot sequence
- [Changelog 2026-09-02](/changelogs/2026-09-02-decorator-artifact-registration)
- [Changelog 2026-09-03](/changelogs/2026-09-03-deprecated-boot-api-removed) - the deprecated boot API removed
