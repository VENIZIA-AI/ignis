---
title: Dependency Injection Reference
description: Reference for BindingKey, BindingNamespaces, CoreBindings, Binding, Container, @inject, MetadataRegistry, and useRequestContext
difficulty: advanced
---

# Dependency Injection Reference

> [!IMPORTANT]
> Always import `inject`, `Container`, and `MetadataRegistry` from `@venizia/ignis` or `@venizia/ignis-kernel`, never directly from `@venizia/ignis-inversion`. The kernel `Container` reads `MetadataRegistry.getInstance()`, while `@venizia/ignis-inversion`'s own `inject` writes to a separate registry that IGNIS never reads.

## `BindingKey` and `BindingNamespaces`

`BindingKey.build<T>({ namespace?, key })` returns a branded string (`TBindingKey<T>`). The type argument `<T>` is required; use `<unknown>` when no single type applies. An empty `key` throws `[BindingKey][build] Invalid key to build`.

- With `namespace`, format is `<namespace>.<key>`; otherwise `<key>`.
- Keys are strings only; `BaseContainer` rejects symbols and `{ namespace, key }` objects at runtime.
- Any key containing `.` is automatically tagged with its first segment by `Binding`.

`BindingNamespaces` holds the built-in namespaces: `COMPONENT`, `DATASOURCE`, `REPOSITORY`, `MODEL`, `SERVICE`, `MIDDLEWARE`, `PROVIDER`, `CONTROLLER`, and `CONFIGURATION`. Each value is the lowercase plural (`'components'`, `'repositories'`).

Helpers on `BindingNamespaces`: `isValid({ name })` (non-empty, no `.` or whitespace), `isBuiltIn({ name })`, `createNamespace({ name })` (throws if invalid), `assertArtifactNamespace({ namespace, artifact, caller })`.

## `CoreBindings`

| Constant | Key | Type |
|---|---|---|
| `CoreBindings.APPLICATION_INSTANCE` | `'@app/instance'` | `unknown` |
| `CoreBindings.APPLICATION_SERVER` | `'@app/server'` | `unknown` |
| `CoreBindings.APPLICATION_CONFIG` | `'@app/config'` | `unknown` |
| `CoreBindings.APPLICATION_PROJECT_ROOT` | `'@app/project_root'` | `string` |
| `CoreBindings.APPLICATION_ROOT_ROUTER` | `'@app/router/root'` | `unknown` |
| `CoreBindings.APPLICATION_ENVIRONMENTS` | `'@app/environments'` | `unknown` |
| `CoreBindings.APPLICATION_MIDDLEWARE_OPTIONS` | `'@app/middleware_options'` | `unknown` |
| `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` | `'@app/shutdown_signal'` | `AbortSignal` |

`APPLICATION_SHUTDOWN_SIGNAL` is bound on server applications only. It aborts when shutdown begins so long requests can finish cleanly; it does not abort requests itself.

## `Binding<T>`

Created via `Binding.bind<T>({ key })` or `container.bind<T>({ key })`.

| Method | Signature | Behavior |
|---|---|---|
| `Binding.isClassProvider` | `static isClassProvider<T>(target: unknown): target is TClass<IProvider<T>>` | True when `target.prototype.value` is a function |
| `toClass` / `toValue` / `toProvider` | chainable | Sets resolver (`BindingValueTypes`: `'class'`, `'value'`, `'provider'`) |
| `setScope` / `getScope` | `TBindingScope` | `BindingScopes.TRANSIENT` (`'transient'`, default) or `SINGLETON` (`'singleton'`) |
| `setTags` / `hasTag` / `getTags` | `string[]` | Manages tags |
| `boundClass` | `TClass<T> \| undefined` | Returns class for `toClass` bindings |
| `isSettled` | `boolean` | True for cached singleton or `toValue` |
| `getBindingMeta` | `getBindingMeta({ type })` | Returns resolver target if `type` matches; throws otherwise |
| `getValue` | `getValue(container?): T` | Resolves synchronously (`toClass`/`toProvider` require `container`) |
| `clearCache` | `void` | Clears cached singleton value (boxed, so `null`/`false`/`0`/`''`/`undefined` cache accurately) |

Artifact default scopes from `ArtifactApplication.getDefaultScope()`: `SERVICE` and `REPOSITORY` default to `TRANSIENT`; `CONFIGURATION`, `DATASOURCE`, `COMPONENT`, `CONTROLLER`, and `@provide` default to `SINGLETON`.

## `Container` API

Standalone usage: `new Container({ scope? })` (`scope` defaults to `'Container'`).

| Method | Behavior |
|---|---|
| `bind({ key })` / `set({ binding })` | Registers a binding (overwrites existing entry) |
| `isBound({ key })` / `getBinding({ key })` / `unbind({ key })` | Inspects or removes a binding |
| `get({ key, isOptional? })` | Resolves by key; throws when missing unless `isOptional: true` |
| `get({ target, isOptional? })` | Resolves a registered class with same checks as `@inject({ target })` |
| `gets({ bindings })` | Resolves entries as optional, returning `(T \| undefined)[]` |
| `resolve(cls)` / `instantiate(cls)` | Constructs `cls` via two-phase injection without requiring binding |
| `findByTag({ tag, exclude? })` | Returns bindings carrying `tag` |
| `startResolutionCounting()` / `stopResolutionCounting()` / `getResolutionCounts()` | Tracks `get()` hit counts |
| `clear()` / `reset()` | Clears singleton caches / deletes all bindings |

Limits:
- **Cycle detection:** Only runs synchronously and only past depth `64` (`CYCLE_CHECK_DEPTH`). Cycles across `await` are not detected.
- **Same-name check:** `target` resolution verifies `bound === target || bound.prototype instanceof target` and throws on unrelated classes sharing a key.

## `@inject` Decorator

Marks a constructor parameter or class property. Accepts **either** `target` **or** `key`, never both.

| Option | Type | Default | Description |
|---|---|---|---|
| `target` | `TInjectTarget` (class or `() => TClass`) | mutually exclusive with `key` | Resolves the binding key recorded for that class; use a thunk `() => Class` for circular imports |
| `key` | `TBindingKey` | mutually exclusive with `target` | Resolves by explicit string key |
| `isOptional` | `boolean` | `false` | Returns `undefined` instead of throwing when unbound or unregistered |

TypeScript does not check a parameter's type against `key`'s brand; annotate with `TBindingKeyValue<typeof MyKey>` to tie them together.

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

At decoration time, `@inject` throws if applied outside a constructor parameter or property, or if `key` is absent and `target` is not a function.

### Instantiation Algorithm (Two-Phase)

1. **Constructor injection:** Iterates `0..injectMetadata.length - 1`. A missing slot before a decorated parameter throws `[ClassName] Constructor parameter N has no @inject`. Resolves each slot and calls `Reflect.construct(cls, args)`.
2. **Property injection:** Resolves decorated properties and assigns via `Reflect.set`. If `Reflect.set` returns `false`, throws `[ClassName] Property '<name>' cannot be injected | It is read-only`.

Silent edge cases:
- **Zero `@inject` parameters:** no error; all constructor parameters receive `undefined`.
- **Undecorated parameter after the last `@inject`:** no error; trailing parameters receive `undefined`.
- Programmatic metadata exceptions: `@repository` writes parameter `0` (datasource); `CRUDControllerFactory.registerRepositoryInjection()` writes parameter `0` (repository).

## `MetadataRegistry` and `useRequestContext`

- `MetadataRegistry.getInstance()` is a `SingletonRealm` singleton holding `artifacts`, `models`, `datasources`, `repositories`, and `controllers`. It throws if two incompatible versions of `@venizia/ignis-kernel` load in one process. `getBindingKey()` reads own metadata only.
- `useRequestContext<AppEnv>()` returns the Hono `Context<AppEnv>` of the current execution frame, or `undefined` outside a request frame. It never throws.

## See also

- [Dependency Injection Guide](/guides/core-concepts/dependency-injection)
- [Providers Reference](./providers.md)
- [Services Reference](./services.md)
