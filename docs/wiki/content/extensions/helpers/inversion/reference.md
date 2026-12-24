---
title: Inversion (DI) Reference
description: API reference for Container, Binding, MetadataRegistry, BindingVerifier, @inject, types, and errors
difficulty: intermediate
---

# Inversion (DI) Reference

API reference for `@venizia/ignis-inversion`. For guided examples and typed keys, see the [Inversion overview](/extensions/helpers/inversion/).

## Package and imports

- **Package:** `@venizia/ignis-inversion` (ES modules only; runs on Bun `>=1.5`, browsers, and Web Workers).
- **Main exports:** `Container`, `BaseContainer`, `AbstractContainer`, `Binding`, `BindingKey`, `BindingScopes`, `BindingValueTypes`, `BindingVerifier`, `MetadataRegistry`, `metadataRegistry`, `MetadataKeys`, `inject`, `BaseHelper`, `Logger`, `Resolver`, `Value`, `ApplicationError`, `getError`, `fromError`, `MessageCode`, `ErrorScopes`, plus their interfaces and types.
- **Framework re-exports:** `@venizia/ignis` re-exports `Binding`, `BindingKey`, `BindingScopes`, `BindingValueTypes`, `Resolver`, and the binding/inject types.
- **`reflect-metadata`:** Imported by `MetadataRegistry` (and anything using `Container` or `@inject`), not by the package root, so error-only browser bundles do not ship it.

## Container

Hierarchy: `AbstractContainer` (`BaseHelper`, `IContainer`) -> `BaseContainer` (storage, cycle check, resolution counting) -> `Container` (two-phase `instantiate()`).

| Constructor option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | `'Container'` | Logging and error context label; does not affect resolution |

### Methods

| Method | Signature | Behavior |
|---|---|---|
| `bind` | `bind<T>(opts: { key: TBindingKey<T> }): Binding<T>` | Creates and registers a `Binding` under `key` |
| `get` | `get<T>(opts: { key: TBindingKey<T>; isOptional?: boolean } \| { target: TClass<T>; isOptional?: boolean }): T \| undefined` | Resolves by key or registered class; throws if missing unless `isOptional: true` |
| `gets` | `gets<T extends unknown[]>(opts: { bindings: ... }): { [K in keyof T]: T[K] \| undefined }` | Resolves a tuple; forces `isOptional: true` on every entry |
| `getBinding` | `getBinding<T>(opts: { key: TBindingKey<T> }): TNullable<Binding<T>>` | Returns the raw `Binding` without resolving |
| `set` | `set<T>(opts: { binding: Binding<T> }): void` | Registers an external `Binding` under `binding.key` |
| `isBound` | `isBound(opts: { key: TBindingKey }): boolean` | Checks whether `key` is registered |
| `unbind` | `unbind(opts: { key: TBindingKey }): boolean` | Removes `key`; returns `true` if present |
| `resolve` | `resolve<T>(cls: TClass<T>): T` | Alias for `instantiate(cls)` |
| `instantiate` | `instantiate<T>(cls: TClass<T>): T` | Instantiates `cls` with constructor and property injection |
| `findByTag` | `findByTag<T = unknown>(opts: { tag: string; exclude?: string[] \| Set<string> }): Binding<T>[]` | Returns bindings carrying `tag`, minus `exclude` keys |
| `startResolutionCounting` | `startResolutionCounting(): void` | Clears counts and starts tracking `get()` hits (call after startup) |
| `stopResolutionCounting` | `stopResolutionCounting(): void` | Stops counting and keeps collected counts |
| `getResolutionCounts` | `getResolutionCounts(): ReadonlyMap<string, number>` | Copy of resolution counts for bound keys resolved at least once |
| `clear` | `clear(): void` | Clears every binding's singleton cache; keeps bindings |
| `reset` | `reset(): void` | Removes all bindings |
| `getMetadataRegistry` | `getMetadataRegistry(): MetadataRegistry` | Returns the shared `metadataRegistry` singleton |

> [!NOTE] Accepted-and-ignored option in gets
> Each `gets()` entry accepts `isOptional?: boolean` in its type, but `gets()` ignores `isOptional: false` and always resolves with `isOptional: true`. Every tuple slot is `T[K] | undefined`.

### Two-phase `instantiate()` and collision checks

1. **Constructor phase:** Reads `IInjectMetadata[]` via `getInjectMetadata({ target: cls })`, resolves each slot's key (from `key`, class `target`, or `() => Class`), calls `get()`, and invokes `Reflect.construct(cls, args)`. An empty slot before or between decorated parameters throws.
2. **Property phase:** Reads `Map<string | symbol, IPropertyMetadata>` via `getPropertiesMetadata({ target: instance })` and assigns each value with `Reflect.set`. A failed write throws `[ClassName] Property 'name' cannot be injected | It is read-only`.
3. **Same-name collision check:** When resolving by `target`, if the recorded key is bound to a different class that is neither `target` nor a subclass of `target`, resolution throws naming both classes.

## Binding

Create with `container.bind({ key })` or `Binding.bind<T>({ key })`. Keys containing `.` auto-tag with the first segment (`'services.UserService'` -> `'services'`).

| Method | Signature | Behavior |
|---|---|---|
| `toClass` | `toClass(value: TClass<T>): this` | Instantiates `value` via `container.instantiate()` |
| `toValue` | `toValue(value: T): this` | Returns `value` directly |
| `toProvider` | `toProvider(value: TBindingProvider<T>): this` | Calls `(container) => T` or instantiates an `IProvider<T>` class and calls `.value(container)` |
| `setScope` / `getScope` | `(scope: TBindingScope): this` / `(): TBindingScope` | `BindingScopes.SINGLETON` or `TRANSIENT` (default) |
| `setTags` / `hasTag` / `getTags` | `(...tags: string[]): this` / `(tag: string): boolean` / `(): string[]` | Manage binding tags |
| `boundClass` | `(): TClass<T> \| undefined` | Returns class for `toClass` bindings, else `undefined` |
| `isSettled` | `(): boolean` | `true` for `toValue` or cached singletons |
| `getBindingMeta` | `(opts: { type: TBindingValueType }): TBindingResolverValue<T>` | Returns raw resolver; throws if `type` mismatches |
| `getValue` | `(container?: IContainer): T` | Resolves value (`CLASS` and `PROVIDER` throw if `container` is omitted) |
| `clearCache` | `(): void` | Clears this binding's singleton cache |
| `Binding.bind` | `static bind<T = unknown>(opts: { key: TBindingKey<T> }): Binding<T>` | Standalone `Binding` for `container.set({ binding })` |
| `Binding.isClassProvider` | `static isClassProvider<T>(target: unknown): target is TClass<IProvider<T>>` | Checks `typeof target.prototype.value === 'function'` |

```typescript
import { BindingKey, Container } from '@venizia/ignis-inversion';
import type { IContainer, IProvider } from '@venizia/ignis-inversion';

interface IDbConfig {
  host: string;
}

class DbConnection {
  readonly host: string;
  constructor(opts: { host: string }) {
    this.host = opts.host;
  }
}

const DB_CONFIG = BindingKey.build<IDbConfig>({ namespace: 'config', key: 'db' });
const DB_CONNECTION = BindingKey.build<DbConnection>({ namespace: 'db', key: 'connection' });

class DbConnectionProvider implements IProvider<DbConnection> {
  value(container: IContainer): DbConnection {
    const config = container.get({ key: DB_CONFIG });
    return new DbConnection({ host: config.host });
  }
}

const container = new Container({ scope: 'App' });
container.bind({ key: DB_CONFIG }).toValue({ host: 'localhost' });
container.bind({ key: DB_CONNECTION }).toProvider(DbConnectionProvider);
const connection = container.get({ key: DB_CONNECTION });
```

## Decorator (`@inject`) and `BindingKey`

| `TInjectOptions` option | Type | Default | Description |
|---|---|---|---|
| `key` | `TBindingKey` | required without `target` | Key from `BindingKey.build<T>()` |
| `target` | `TInjectTarget` | required without `key` | Class or deferred `() => Class` (never pass both `key` and `target`) |
| `isOptional` | `boolean` | `false` | Returns `undefined` when unbound or unregistered |
| `registry` | `MetadataRegistry` | `metadataRegistry` | Custom registry override |

Constructor parameters store `{ key | target, index, isOptional }`; properties store `{ bindingKey | target, isOptional }`. Decorating anything else or passing neither `key` nor a function/class `target` throws at decoration time.

| `BindingKey.build<T>` option | Type | Default | Description |
|---|---|---|---|
| `key` | `string` | required | Non-empty key name; empty string throws |
| `namespace` | `string` | omitted | Optional prefix joined with `.` (empty string is omitted) |

The type argument `<T>` is required (`TTypeArgumentRequired`); see [Typed keys](/extensions/helpers/inversion/#typed-keys).

## MetadataRegistry

Shared singleton `metadataRegistry` over `reflect-metadata`.

| Method | Signature | Behavior |
|---|---|---|
| `define` / `get` / `has` / `delete` | `opts: { target, key: TMetadataKey, value? }` | Generic reflect-metadata operations (`TMetadataKey = string \| symbol`) |
| `getKeys` | `(opts: { target }): TMetadataKey[]` | Lists `string` and `symbol` metadata keys |
| `getMethodNames` | `(opts: { target: TClass<T> }): string[]` | Own non-constructor prototype method names |
| `clearMetadata` | `(opts: { target }): void` | Deletes all metadata keys on `target` |
| `setInjectMetadata` / `getInjectMetadata` | `(opts: { target, index, metadata })` / `(opts: { target })` | Constructor `IInjectMetadata[]` (copy-on-write per subclass) |
| `setPropertyMetadata` / `getPropertiesMetadata` / `getPropertyMetadata` | `(opts: { target, propertyName, metadata? })` | Property `Map<string \| symbol, IPropertyMetadata>` on `target.constructor` (copy-on-write per subclass) |
| `setBindingKey` / `getBindingKey` | `(opts: { target, key, isProvisional? })` / `(opts: { target })` | Own `BINDING_KEY` metadata only (`isProvisional` defaults to `false`; subclasses do not inherit parent keys) |

Two non-provisional `setBindingKey` calls with different keys on the same class log `[setBindingKey] Rebound under a different key`. A non-provisional call replaces a provisional key silently. `IInjectMetadata`, `IPropertyMetadata`, and `IBindingKeyRecord` carry no index signatures.

## Verifying a Container

`BindingVerifier.verify` resolves every binding in the listed namespaces and collects all failures without throwing or changing registrations (it still invokes constructors/providers, caches singletons, and increments resolution counts if active). `BindingVerifier.assertResolve` runs `verify` and throws one `ApplicationError` if any binding failed or any `skip` entry matched nothing.

```typescript
import { BindingKey, BindingVerifier, Container } from '@venizia/ignis-inversion';

class LegacyMailer {}
class InvoiceService {}

const container = new Container({ scope: 'VerifyDemo' });
container.bind({ key: BindingKey.build<LegacyMailer>({ namespace: 'services', key: 'LegacyMailer' }) }).toClass(LegacyMailer);
container.bind({ key: BindingKey.build<InvoiceService>({ namespace: 'services', key: 'InvoiceService' }) }).toClass(InvoiceService);

const result = BindingVerifier.verify({
  container,
  namespaces: ['services'],
  skip: [LegacyMailer],
});

BindingVerifier.assertResolve({
  container,
  namespaces: ['services'],
  skip: [LegacyMailer],
  scope: 'startup',
});
```

| Option | Type | Default | Description |
|---|---|---|---|
| `container` | `IContainer` | required | Container to verify |
| `namespaces` | `string[]` | required | Top-level namespace tags (dot-containing namespaces are not supported) |
| `skip` | `TBindingSkip[]` | `[]` | Classes (exact match, not subclasses), class names, or binding keys to skip |
| `scope` | `string` | required (`assertResolve` only) | Bracket label for the thrown message |

`verify` returns `{ verified: string[], failures: IBindingFailure[], unmatchedSkips: TBindingSkip[] }`, where each failure carries `{ key, message, missingKey?, unregisteredClass?, error }`. `assertResolve` throws with `extra: { failures, missing, unmatchedSkips }` (here `failures` omits the raw `error` field and `unmatchedSkips` is `string[]`), where `missing` maps each missing key or unregistered class name to the bindings that needed it:

```text
[startup] 1 binding(s) cannot be resolved | services.Invoice: Binding key: services.Tax is not bounded in context!
```

## Constants and supporting utilities

| Export | Values or summary |
|---|---|
| `BindingScopes` | `SINGLETON` (`'singleton'`), `TRANSIENT` (`'transient'`) |
| `BindingValueTypes` | `CLASS` (`'class'`), `VALUE` (`'value'`), `PROVIDER` (`'provider'`) |
| `MetadataKeys` | `PROPERTIES` (`Symbol.for('ignis:properties')`), `INJECT` (`Symbol.for('ignis:inject')`), `BINDING_KEY` (`Symbol.for('ignis:binding-key')`) |
| `ApplicationError`, `getError`, `fromError`, `MessageCode`, `ErrorScopes` | Structured error factory; see [Error Helper](/extensions/helpers/error/) |
| `Logger` | Static `console` logger (`info`, `warn`, `error`, `debug`, `enableDebug({ enabled })`); `debug` runs when enabled or `process.env.DEBUG` is set at load time |
| `Resolver` | `isClass` (requires ES2020+ `class` output), `resolveValue`, `resolveValueAsync`, `resolveInjectTarget` |
| `Value` | Browser-safe `isEmpty({ value })` and shallow `omit({ source, keys })` |
| Shared types | `TNullable`, `TValueOrPromise`, `TValueOf`, `TClass`, `TAbstractClass`, `TConstValue`, `TBindingKey`, `TBindingKeyValue`, `TMetadataKey`, `TInjectTarget`, `IProvider`, `IBindingTag` |

## Troubleshooting

| Error or symptom | Cause | Fix |
|---|---|---|
| `Binding key: X is not bounded in context!` | Key is unbound or misspelled | Bind with `BindingKey.build<T>()`, check `container.isBound({ key })`, or set `isOptional: true` |
| `[caller] A binding key is a string made by BindingKey.build<T>(...)` | Symbol or `{ namespace, key }` passed at runtime | Build keys via `BindingKey.build<T>({ namespace?, key })` |
| `[BindingKey][build] Invalid key to build` | Empty `key` | Pass a non-empty `key` string |
| `[getValue] Invalid context/container to ...` | `binding.getValue()` called without a `Container` | Resolve via `container.get({ key })` |
| `[getBindingMeta] Invalid resolver type` | `type` mismatches binding's resolver | Match `CLASS`, `VALUE`, or `PROVIDER` |
| `[ClassName] Constructor parameter N has no @inject` | Undecorated parameter before or between `@inject` params | Decorate every constructor parameter or use `toProvider()` |
| `@inject was given no binding key and no class` | Missing key and `undefined` `target` (often a circular import) | Use `@inject({ target: () => { return MyClass; } })`, break the cycle, or inject by `key` |
| `[ClassName] ... names 'X', which is not registered as an artifact` | `target` class has no recorded binding key | Register `X` before resolution or pass `isOptional: true` |
| `[ClassName] ... is bound to a different class named 'Y'` | Two unrelated classes share a derived key | Rename one class, re-export the registered class, or inject by `key` |
| `[ClassName] Property 'name' cannot be injected \| It is read-only` | `@inject` on a read-only property | Make the property writable or use constructor injection |
| `Circular dependency \| A -> B -> A` | Synchronous cycle detected past depth 64 | Break the cycle with a provider, event, or intermediate service |
| Property injection stays `undefined` | Created with `new MyClass()` | Use `container.get()`, `container.resolve(MyClass)`, or `container.instantiate(MyClass)` |
| `getInjectMetadata` returns `undefined` | Missing decorator flags in `tsconfig.json` | Enable `experimentalDecorators` and `emitDecoratorMetadata` |

## See also

- [Inversion overview](/extensions/helpers/inversion/) - guided introduction, scopes, and typed keys
- [Dependency Injection Guide](/guides/core-concepts/dependency-injection) - framework-layer DI with `@venizia/ignis`
- [Error Helper](/extensions/helpers/error/) - `ApplicationError`, `getError`, and catalogued errors
