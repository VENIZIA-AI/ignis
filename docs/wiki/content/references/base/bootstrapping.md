---
title: Artifact Registration Reference
description: Stereotype decorators, ArtifactTypes.define, IArtifactRegistrationOptions, and @provide
difficulty: advanced
---

# Artifact Registration Reference

Stereotype decorators mark classes as artifacts and store registration defaults. An index (such as `AutoArtifacts`) lists those classes, and `registerArtifacts()` binds them in dependency order during boot.

| Page | Covers |
|---|---|
| [Artifact Index and Groups](./bootstrapping/artifact-index) | `IArtifactIndex`, `ArtifactGroup`, `@venizia/ignis-boot/auto`, `registerArtifacts()`, `discoverArtifacts`, boot order |
| [Scanner, Build Plugins, and Build Stamp](./bootstrapping/generator) | `IgnisArtifactsPlugin`, `IgnisArtifactsVitePlugin`, scanner rules, `ArtifactScanner`, `BuildInfoStamp` |
| [Boot Checks and Resolution Counting](./bootstrapping/boot-checks) | `bootChecks` (`doVerify`, `allowManual`, `allowOverride`, `allowDerivedKeyCollision`, `allowHotReload`), unused-binding counting |

## `ArtifactTypes` and custom types

Built-in `ArtifactTypes` values: `CONFIGURATION` (`'configuration'`), `COMPONENT` (`'component'`), `CONTROLLER` (`'controller'`), `SERVICE` (`'service'`), `REPOSITORY` (`'repository'`), `DATASOURCE` (`'datasource'`), `MODEL` (`'model'`).

Use `ArtifactTypes.define` to create a custom artifact decorator:

```typescript
import { ArtifactTypes, BindingScopes } from '@venizia/ignis';

export const emitter = ArtifactTypes.define({
  type: 'emitter',
  namespace: 'emitters',
  scope: BindingScopes.SINGLETON,
});
```

| Option | Type | Default | Notes |
|---|---|---|---|
| `type` | `string` | required | Name used in `custom` and errors; built-in names refused |
| `namespace` | `string` | required | Single leading key segment (no `.` or whitespace); built-in namespaces refused |
| `scope` | `TBindingScope` | required | Default binding scope when a class specifies none |

- Calling `define()` twice with the same arguments is a no-op; conflicting `namespace` or `scope` throws. Two types cannot share a namespace.
- `ArtifactTypes.definitionOf({ type })` returns the definition. `values()` and `isValid()` exclude custom types.
- Custom types have no `configure`, start, or stop hook; drain them by tag inside a component.
- The module calling `define()` must load before `registerArtifacts()`, or registration throws.
- The scanner records `unreadable-type` when `type` is not a string literal, comes from a namespace import or unresolved barrel, or lives in a built package (only `.d.ts`). List those classes in `configs.artifacts` by hand.

## `IArtifactRegistrationOptions`

Every stereotype decorator accepts these optional fields. Call-site `opts` on manual registration override decorator defaults.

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

| Option | Type | Default | Notes |
|---|---|---|---|
| `binding` | `{ namespace: string; key: string }` | `{ namespace, key: Class.name }` | Overrides derived binding key |
| `allowOverride` | `boolean` | `true` (or `bootChecks.binding.allowOverride`) | When `false`, re-registering the same key throws |
| `scope` | `TBindingScope` | `SINGLETON` (config, datasource, component, controller); `TRANSIENT` (repository, service) | Binding lifetime |
| `order` | `number` | `0` | Lower registers first within the same kind; ties keep index order |
| `when` | `TArtifactCondition` | always register | Runs before `preConfigure()`; may read config/env, not other artifact bindings |
| `after` | `ReadonlyArray<TClass<unknown>>` | `undefined` | Configurations only. Topological sort replaces `order`; ties break by class name. Missing dep or cycle throws |

## Stereotype decorators

- `@injectable({ type, ...IArtifactRegistrationOptions })`: root decorator. Throws at decoration time for unknown `type` or invalid `binding.namespace`.
- `@service(opts?)`, `@component(opts?)`, `@configuration(opts?)`: accept optional `IArtifactRegistrationOptions`. Plain `@configuration()` classes work without typed `opts.options`. Use `after`, not `order`, to sequence configurations.

| Decorator | Own options | Default | Also accepts |
|---|---|---|---|
| `@controller` | `path` | required | `IArtifactRegistrationOptions` |
| `@repository` | `model`, `dataSource` | optional; bare `@repository()` inherits parent metadata | `IArtifactRegistrationOptions` |
| `@datasource` | `driver`, `open`, `autoDiscovery` | optional | `IArtifactRegistrationOptions` |
| `@model` | `type`, `name`, `migration`, `settings` | optional | `IArtifactRegistrationOptions` (never listed in an index) |

## `@provide`

Marks a method on a `@component()` or `@configuration()` class as a lazy provider for one binding key. `registerArtifacts()` binds it with `toProvider` and resolves the owning class on first `get()`.

| Option | Type | Default | Notes |
|---|---|---|---|
| `key` | `TBindingKey` | required | Binding key to expose |
| `scope` | `TBindingScope` | `SINGLETON` | Scope of the provided value |

```typescript
import { BaseComponent, component, HealthCheckBindingKeys, provide } from '@venizia/ignis';
import type { IHealthCheckOptions } from '@venizia/ignis';

@component()
export class PlatformComponent extends BaseComponent {
  constructor() {
    super({ scope: PlatformComponent.name });
  }

  @provide({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
  healthCheckOptions(): IHealthCheckOptions {
    return { restOptions: { path: '/health-check' } };
  }

  override binding(): void {}
}
```

Limits:
- Manual `this.component(Ctor)` does **not** bind `@provide` keys; only `registerArtifacts()` reads them.
- When Bun runs source directly, interface return types must use `import type`.

## See also

- [Registering artifacts](/guides/core-concepts/application/bootstrapping)
- [Artifact Index and Groups](./bootstrapping/artifact-index)
- [Application Reference](/references/base/application)
