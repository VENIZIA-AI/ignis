---
title: Dependency Injection Reference
description: Technical reference for Container, Binding, BindingKey, @inject, MetadataRegistry, and useRequestContext
difficulty: advanced
---

# Dependency Injection Reference

Technical reference for the dependency injection (DI) layer in IGNIS: `BindingKey`, `BindingNamespaces`, `CoreBindings`, `Binding`, `Container`, `@inject`, `MetadataRegistry`, and `useRequestContext`.

> [!IMPORTANT]
> Always import `inject`, `Container`, and `MetadataRegistry` from `@venizia/ignis` (or `@venizia/ignis-kernel`), never directly from `@venizia/ignis-inversion`. The kernel `Container` reads `MetadataRegistry.getInstance()`, while `@venizia/ignis-inversion`'s own `inject` writes to a separate module-level registry that IGNIS never reads.

## `BindingKey` and `BindingNamespaces`

`BindingKey.build<T>({ namespace?, key })` returns a branded string (`TBindingKey<T>`). The type argument `<T>` is required; use `BindingKey.build<unknown>({ ... })` when no single value type applies. An empty `key` throws `[BindingKey][build] Invalid key to build`.

- With `namespace`, the key format is `<namespace>.<key>`. Without `namespace`, the key is `<key>`.
- Binding keys are strings only. At runtime, `BaseContainer` rejects symbols and `{ namespace, key }` objects.
- Any key containing a `.` automatically gets its first segment added as a tag by the `Binding` constructor.

```typescript
import { BindingKey, BindingNamespaces } from '@venizia/ignis';
import type { IConfig } from './types';

export class AppKeys {
  static readonly CONFIG = BindingKey.build<IConfig>({ key: '@app/config/main' });
  static readonly MAILER = BindingKey.build<IMailer>({
    namespace: BindingNamespaces.SERVICE,
    key: 'Mailer',
  });
}
```

### `BindingNamespaces`

`BindingNamespaces` defines the leading key segments for all built-in artifact types and framework bindings:

| Constant | Value |
| --- | --- |
| `BindingNamespaces.COMPONENT` | `'components'` |
| `BindingNamespaces.DATASOURCE` | `'datasources'` |
| `BindingNamespaces.REPOSITORY` | `'repositories'` |
| `BindingNamespaces.MODEL` | `'models'` |
| `BindingNamespaces.SERVICE` | `'services'` |
| `BindingNamespaces.MIDDLEWARE` | `'middlewares'` |
| `BindingNamespaces.PROVIDER` | `'providers'` |
| `BindingNamespaces.CONTROLLER` | `'controllers'` |
| `BindingNamespaces.CONFIGURATION` | `'configurations'` |

Helper methods on `BindingNamespaces`:

- `isValid({ name })`: returns `true` for a non-empty string with no `.` or whitespace.
- `isBuiltIn({ name })`: returns `true` when `name` matches one of the constants above.
- `createNamespace({ name })`: validates and returns `name`, or throws if invalid. `'components'`, `'x-tenants'` and `'@app'` pass; `'acme.services'` (a binding is tagged by its leading segment alone, so only `acme` would become the tag), `''` and `'my services'` throw.
- `assertArtifactNamespace({ namespace, artifact, caller })`: ensures an artifact binding has a valid leading namespace segment so boot steps can drain it by tag.

### `CoreBindings`

| Constant | Key | Type |
| --- | --- | --- |
| `CoreBindings.APPLICATION_INSTANCE` | `'@app/instance'` | `unknown` |
| `CoreBindings.APPLICATION_SERVER` | `'@app/server'` | `unknown` |
| `CoreBindings.APPLICATION_CONFIG` | `'@app/config'` | `unknown` |
| `CoreBindings.APPLICATION_PROJECT_ROOT` | `'@app/project_root'` | `string` |
| `CoreBindings.APPLICATION_ROOT_ROUTER` | `'@app/router/root'` | `unknown` |
| `CoreBindings.APPLICATION_ENVIRONMENTS` | `'@app/environments'` | `unknown` |
| `CoreBindings.APPLICATION_MIDDLEWARE_OPTIONS` | `'@app/middleware_options'` | `unknown` |
| `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` | `'@app/shutdown_signal'` | `AbortSignal` |

`APPLICATION_SHUTDOWN_SIGNAL` is bound on server applications only. It aborts when shutdown begins so a long request can send a last message and end. It aborts no request itself.

## `Binding<T>`

Each container entry is a `Binding<T>` created via `Binding.bind<T>({ key })` or `container.bind<T>({ key })`.

### Methods

| Method | Signature | Description |
| --- | --- | --- |
| `Binding.bind` | `static bind<T>(opts: { key: TBindingKey<T> }): Binding<T>` | Creates a new unbound `Binding` for `key`. |
| `Binding.isClassProvider` | `static isClassProvider<T>(target: unknown): target is TClass<IProvider<T>>` | Returns `true` when `target` is a function whose prototype has a `value` method. |
| `toClass` | `toClass(value: TClass<T>): this` | Resolves by instantiating `value` through the container. |
| `toValue` | `toValue(value: T): this` | Resolves directly to `value`. |
| `toProvider` | `toProvider(value: TBindingProvider<T>): this` | Resolves via a provider class or `(container) => T` function. |
| `setScope` | `setScope(scope: TBindingScope): this` | Sets `BindingScopes.SINGLETON` or `BindingScopes.TRANSIENT`. |
| `getScope` | `getScope(): TBindingScope` | Returns the binding scope. |
| `setTags` | `setTags(...tags: string[]): this` | Adds one or more tags to the binding. |
| `hasTag` | `hasTag(tag: string): boolean` | Returns `true` if the binding carries `tag`. |
| `getTags` | `getTags(): string[]` | Returns all tags on the binding. |
| `boundClass` | `boundClass(): TClass<T> \| undefined` | Returns the class for a `toClass` binding, or `undefined` otherwise. |
| `isSettled` | `isSettled(): boolean` | Returns `true` for a cached singleton or a `toValue` binding (cannot form a cycle). |
| `getBindingMeta` | `getBindingMeta(opts: { type: TBindingValueType }): TBindingResolverValue<T>` | Returns the resolver target if `opts.type` matches; throws otherwise. |
| `getValue` | `getValue(container?: IContainer): T` | Resolves the value synchronously. `toClass` and `toProvider` bindings need the `container` argument and throw without it. |
| `clearCache` | `clearCache(): void` | Clears the cached singleton value without removing the binding. |

### Scopes and Value Types

- `BindingScopes.TRANSIENT` (`'transient'`): default on `Binding`. Builds a fresh value on every `getValue()` call.
- `BindingScopes.SINGLETON` (`'singleton'`): caches the first resolved value in a boxed `{ value: T }` slot, so `null`, `false`, `0`, `''`, and `undefined` are cached accurately. The cache belongs to the `Binding`, not to the container.
- `BindingValueTypes`: `CLASS` (`'class'`), `VALUE` (`'value'`), `PROVIDER` (`'provider'`).

`ArtifactApplication.getDefaultScope()` defaults `SERVICE` and `REPOSITORY` to `BindingScopes.TRANSIENT`, and every other namespace to `BindingScopes.SINGLETON`:

| Artifact | Binding Key | Default Scope | Registered by |
| --- | --- | --- | --- |
| Configuration | `configurations.<Class>` | `SINGLETON` | `configuration()` / `registerArtifacts` `configurations` |
| DataSource | `datasources.<Class>` | `SINGLETON` | `dataSource()` / `registerArtifacts` `dataSources` |
| Component | `components.<Class>` | `SINGLETON` | `component()` / `registerArtifacts` `components` |
| Repository | `repositories.<Class>` | `TRANSIENT` | `repository()` / `registerArtifacts` `repositories` |
| Service | `services.<Class>` | `TRANSIENT` | `service()` / `registerArtifacts` `services` |
| Controller | `controllers.<Class>` | `SINGLETON` | `controller()` / `registerArtifacts` `controllers` |
| `@provide({ key })` method | any `key` | `SINGLETON` (or `@provide({ scope })`) | `registerArtifacts` `configurations` and `components` only |

A `@provide` key is bound `toProvider`: the provider resolves the owning class and calls the method on the first `get()`, so the value may depend on datasources or secrets created later during boot. See [Bootstrapping Reference](/references/base/bootstrapping) and [Registering artifacts](/guides/core-concepts/application/bootstrapping) for the registration steps.

## `Container` API

Applications extend `ArtifactApplication`, which extends the kernel `Container` (backed by `BaseContainer`). To make a standalone container, use `new Container({ scope })`; `scope` is optional and defaults to `'Container'`.

| Method | Description |
| --- | --- |
| `bind({ key })` | Creates, stores, and returns a new `Binding<T>` for `key` (overwriting any existing entry). |
| `set({ binding })` | Stores a pre-built `Binding<T>` under `binding.key`. |
| `isBound({ key })` | Returns `true` if `key` is registered. |
| `getBinding({ key })` | Returns the `Binding<T>` for `key`, or `undefined`. |
| `unbind({ key })` | Removes `key` from the container and returns whether it existed. |
| `get({ key, isOptional? })` | Resolves a binding by key. Throws when missing unless `isOptional: true`. |
| `get({ target, isOptional? })` | Resolves a registered class using the same lookup and checks as `@inject({ target })`. |
| `gets({ bindings })` | Resolves an array of `{ key, isOptional? }` entries. Each entry is resolved as optional, returning `(T \| undefined)[]`. |
| `resolve(cls)` | Alias for `instantiate(cls)`. |
| `instantiate(cls)` | Constructs `cls` using two-phase injection without requiring it to be bound. |
| `findByTag({ tag, exclude? })` | Returns all bindings carrying `tag`, excluding keys in `exclude` (`string[]` or `Set<string>`). |
| `startResolutionCounting()` | Clears counters and enables `get()` resolution counting. Call after `initialize()`. |
| `stopResolutionCounting()` | Stops counting while keeping collected counts. |
| `getResolutionCounts()` | Returns a copy (`ReadonlyMap<string, number>`) of hit counts per resolved key. |
| `clear()` | Calls `clearCache()` on every binding while keeping all registrations. |
| `reset()` | Deletes all bindings from the container. |

```typescript
import { BindingKey, BindingScopes, Container } from '@venizia/ignis';

const container = new Container({ scope: 'AppContainer' });
const TIMEOUT_MS = BindingKey.build<number>({ key: '@app/timeout-ms' });

container.bind({ key: TIMEOUT_MS }).toValue(5000);
const timeout = container.get({ key: TIMEOUT_MS });
const maybeService = container.get({ target: OptionalService, isOptional: true });

container.bind({ key: BindingKey.build<Cache>({ key: 'services.Cache' }) })
  .toClass(Cache)
  .setScope(BindingScopes.SINGLETON);
```

### Cycle Detection and Same-Name Class Checks

- **Circular dependency detection.** `BaseContainer.get()` skips tracking for settled bindings (`isSettled()`). For unsettled resolutions nested deeper than `64` (`CYCLE_CHECK_DEPTH`), it tracks active keys and throws `Circular dependency | a -> b -> a`. Only synchronous cycles are detected; a cycle across `await` is not tracked.
- **Same-name class collision check.** When resolving by `target`, the container checks that the bound class matches `target` or inherits from it (`bound === target || bound.prototype instanceof target`). If two unrelated classes share the same name and derived key, it throws so the wrong class is never returned silently.

## `@inject` Decorator

`@inject` marks a constructor parameter or class property for injection. It accepts **either** `key` **or** `target` - never both.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `target` | `TInjectTarget` (class or `() => TClass`) | mutually exclusive with `key` | Resolves the binding key recorded for that registered class. Use a thunk `() => ClassName` to break circular imports. |
| `key` | `TBindingKey` | mutually exclusive with `target` | Resolves a binding by its explicit string key. |
| `isOptional` | `boolean` | `false` | When `true`, resolves to `undefined` instead of throwing if unbound or unregistered. |

TypeScript does not check a constructor parameter type against the type parameter of `key`. Annotate key-injected parameters with `TBindingKeyValue<typeof MyKey>` if you want the parameter type tied to the key.

```typescript
import { inject } from '@venizia/ignis';
import type { TBindingKeyValue } from '@venizia/ignis';
import { UserRepository } from '../repositories';
import { AppKeys } from './keys';

export class UserService {
  @inject({ target: () => AuditService, isOptional: true })
  private auditService?: AuditService;

  constructor(
    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,

    @inject({ key: AppKeys.CONFIG })
    private readonly config: TBindingKeyValue<typeof AppKeys.CONFIG>,
  ) {}
}
```

`target` reads the binding key recorded for the class: a stereotype decorator records the key it would get, and registration replaces it with the key actually bound. A class with no recorded key (no stereotype, never registered) throws ``[Owner] Constructor parameter N names 'X', which is not registered as an artifact``, or resolves to `undefined` when `isOptional` is `true`. A `key` that nothing bound throws `Binding key: <key> is not bounded in context!`.

At decoration time, `@inject` throws immediately if applied to anything other than a constructor parameter or class property, or if `key` is absent and `target` is not a function (which catches an `undefined` class caused by a circular import).

### Instantiation Algorithm (Two-Phase)

Always decorate every constructor parameter of a container-instantiated class with `@inject`. When `container.instantiate(cls)` runs:

1. **Phase 1: Constructor injection.** Reads `registry.getInjectMetadata({ target: cls })`, which is indexed by decorated parameter position. For every index from `0` to `injectMetadata.length - 1`, it requires metadata to be present; a missing slot throws `[ClassName] Constructor parameter N has no @inject | Every parameter of a container-instantiated class must be decorated - the container cannot supply an undecorated one`. Each slot's key is resolved via `resolveBindingKey()`, fetched via `this.get({ key, isOptional })`, and passed into `Reflect.construct(cls, args)`.
2. **Phase 2: Property injection.** If the constructed instance is an object or function, reads `registry.getPropertiesMetadata({ target: instance })`. Each decorated property is resolved and assigned with `Reflect.set`. If assignment returns `false`, `instantiate()` throws `` `[${cls.name}] Property '${propertyKey}' cannot be injected | It is read-only` ``.

What `instantiate()` actually catches at runtime:

- **No `@inject` on any parameter:** no error; every constructor parameter receives `undefined`.
- **Undecorated parameter after the last `@inject`:** no error; the trailing parameter receives `undefined`.
- **Undecorated parameter before a decorated one:** throws `[ClassName] Constructor parameter N has no @inject`.

Exceptions where the framework writes constructor metadata programmatically (so no literal `@inject` appears in source):

- **`@repository` classes:** `@repository` writes inject metadata for constructor parameter `0` (the datasource) unless the class declares its own `@inject` at index `0` (which must target a datasource class or a `datasources.*` key).
- **Generated CRUD controllers:** `CRUDControllerFactory.registerRepositoryInjection()` writes inject metadata for constructor parameter `0` (`repositories.<repositoryName>`); a subclass's own `@inject` at index `0` overrides it. Factory `inject` maps record additional parameters through `Injection.register()`.

Metadata inheritance uses copy-on-write: decorating a subclass copies the parent's constructor array or property map before mutating, so sibling subclasses never affect each other.

## `MetadataRegistry`

The kernel `MetadataRegistry` extends the base registry from `@venizia/ignis-inversion` and exposes a process-wide singleton via `MetadataRegistry.getInstance()` (stored in `SingletonRealm`).

- **Namespaces:** `artifacts`, `models`, `datasources`, `repositories`, `controllers`.
- **Version guard:** `getInstance()` verifies that all five namespaces exist on the shared instance. If two incompatible versions of `@venizia/ignis-kernel` are loaded in the same process, it throws immediately.
- **Core methods:** `define`, `get`, `has`, `delete`, `getKeys`, `getMethodNames`, `clearMetadata`, `setBindingKey`, `getBindingKey` (reads own metadata only so subclasses never inherit a parent's binding key).
- **Inject and property metadata methods:** See [Inversion Helper Reference](/extensions/helpers/inversion/reference) for `setInjectMetadata`, `getInjectMetadata`, `setPropertyMetadata`, `getPropertiesMetadata`, and `getPropertyMetadata`.
- **`clearAll()`:** resets `models`, `repositories`, and `datasources`.

## Request Context (`useRequestContext`)

`useRequestContext<AppEnv>()` returns the Hono `Context<AppEnv>` of the request attached to the current execution frame, or `undefined` when called outside a request frame. It never throws.

```typescript
import { useRequestContext } from '@venizia/ignis';

const context = useRequestContext();
const requestId = context?.get('requestId');
```

Server applications install `ExecutionRunner` (backed by `AsyncLocalStorage`) and mount `RequestFrameMiddleware` automatically. See [Execution frames](/guides/core-concepts/execution) for nested frames, hand-offs, and test harnesses.

## See Also

- [Providers Reference](./providers.md) - Factory pattern and `BaseProvider`
- [Services Reference](./services.md) - `BaseService`, `@service`, and service registration
- [Components Reference](./components.md) - `BaseComponent`, `@component`, and `@provide`
- [Dependency Injection Guide](/guides/core-concepts/dependency-injection) - Concepts and practical patterns
- [Execution frames](/guides/core-concepts/execution) - `Execution.run`, `ExecutionRunner`, and `useRequestContext`
- [Inversion Helper Reference](/extensions/helpers/inversion/reference) - Low-level `@venizia/ignis-inversion` API
