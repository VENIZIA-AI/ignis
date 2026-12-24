---
title: Inversion (DI)
description: Standalone IoC container with decorator-based injection, typed binding keys, and singleton or transient scoping
difficulty: intermediate
---

# Inversion (DI)

What happens when twenty classes wire their own collaborators with `new`, and you need to share one database pool across the app or swap a collaborator in tests?

A dependency injection container works like a hotel concierge desk. Instead of every guest tracking down a driver or chef themselves, each guest states what they need by class or ticket, and the desk hands back the right one - fresh each time or shared for the whole stay. Without it, a single wiring change ripples through every constructor.

`@venizia/ignis-inversion` is the standalone IoC container behind IGNIS. Use it directly in libraries, standalone scripts, or custom providers; inside a full `@venizia/ignis` app, `app.service()`, `app.controller()`, and `@repository` register these bindings for you.

## In one example

```typescript
import { BindingKey, BindingScopes, Container, inject } from '@venizia/ignis-inversion';
import type { TBindingKeyValue } from '@venizia/ignis-inversion';

const APP_NAME = BindingKey.build<string>({ namespace: 'config', key: 'appName' });

class UserService {
  constructor(
    @inject({ key: APP_NAME })
    readonly appName: TBindingKeyValue<typeof APP_NAME>,
  ) {}
}

const USER_SERVICE = BindingKey.build<UserService>({ namespace: 'services', key: 'UserService' });

const container = new Container({ scope: 'MyApp' });
container.bind({ key: APP_NAME }).toValue('BillingAPI');
container.bind({ key: USER_SERVICE }).toClass(UserService).setScope(BindingScopes.SINGLETON);

const userService = container.get({ key: USER_SERVICE });
```

Classes need no class decorator to be bindable. A dotted key such as `'services.UserService'` automatically tags the binding with its first segment (`'services'`).

## Bindings, scopes, and resolution rules

| Resolver | Behavior |
|---|---|
| `toClass(Cls)` | Instantiates `Cls` with constructor and property injection |
| `toValue(val)` | Returns `val` directly |
| `toProvider(fn \| ProviderClass)` | Calls `(container) => value` or instantiates an `IProvider` class and calls `.value(container)` |

| Scope | Constant | Behavior |
|---|---|---|
| Transient | `BindingScopes.TRANSIENT` | New instance on every resolution (default) |
| Singleton | `BindingScopes.SINGLETON` | Caches the first result on the `Binding` (including `null`, `undefined`, and rejected promises) |

> [!IMPORTANT] Default scope is transient and singleton cache lives on the Binding
> Omitting `setScope()` builds a new instance on every `get()`. With `BindingScopes.SINGLETON`, the cache lives on the `Binding` instance rather than the container: rebinding a key creates a fresh `Binding`, and holding an old `Binding` reference keeps its own cache even after `container.clear()` or `container.reset()`.

- **Undecorated constructor holes throw, trailing ones do not.** Every constructor parameter before or between `@inject` parameters must carry `@inject`, or `instantiate()` throws naming the class and parameter index. Any undecorated parameter after the last `@inject` parameter is not checked and silently receives `undefined`. A parameter **after** the last `@inject` one is not checked: it silently receives `undefined`.
- **Property injection requires the container.** Plain `new MyClass()` skips `@inject` properties and leaves them `undefined`; use `container.get()`, `container.resolve(MyClass)`, or `container.instantiate(MyClass)`.
- **Circular dependencies throw.** Synchronous cycles throw `Circular dependency | ...`; tracking activates once 64 resolutions are nested, so the stack trace is deep and the printed key chain starts at depth 65. Cycles across `await` are not detected.

## Injecting by class or by key

`@inject` accepts either a class (`target`) or a typed key (`key`), never both. Prefer `target` for registered artifacts so key renames never touch consumer files.

```typescript
import { BindingKey, Container, inject, metadataRegistry } from '@venizia/ignis-inversion';

class OrderRepository {}
class AuditLogger {}

class OrderService {
  constructor(
    @inject({ target: OrderRepository })
    readonly orderRepository: OrderRepository,
    @inject({ target: AuditLogger, isOptional: true })
    readonly auditLogger?: AuditLogger,
  ) {}
}

const ORDER_REPO = BindingKey.build<OrderRepository>({ namespace: 'repositories', key: 'OrderRepository' });
const ORDER_SERVICE = BindingKey.build<OrderService>({ namespace: 'services', key: 'OrderService' });

const container = new Container({ scope: 'Orders' });
metadataRegistry.setBindingKey({ target: OrderRepository, key: ORDER_REPO });
container.bind({ key: ORDER_REPO }).toClass(OrderRepository);
container.bind({ key: ORDER_SERVICE }).toClass(OrderService);

const repo = container.get({ target: OrderRepository });
const service = container.get({ key: ORDER_SERVICE });
```

When a circular import leaves a class `undefined` at decoration time, pass a deferred function: `@inject({ target: () => { return OrderRepository; } })`.

`isOptional: true` returns `undefined` instead of throwing when a key is unbound or a `target` class is unregistered. Batch `container.gets()` ignores per-entry `isOptional: false` and resolves every slot as optional (`T | undefined`).

## Typed keys

`BindingKey.build<T>({ namespace?, key })` returns a dotted string branded with value type `T` at compile time. Container methods and `@inject({ key })` accept only keys built this way: raw strings fail at compile time only (`assertKey` accepts any string at runtime), while non-strings such as symbols and `{ namespace, key }` objects fail at runtime too.

```typescript
import { BindingKey, Container, inject } from '@venizia/ignis-inversion';
import type { TBindingKeyValue } from '@venizia/ignis-inversion';

interface IMailer {
  send(opts: { to: string }): void;
}

class ConsoleMailer implements IMailer {
  send(opts: { to: string }): void {
    console.log(opts.to);
  }
}

const MAILER = BindingKey.build<IMailer>({ namespace: 'services', key: 'Mailer' });

class Notifier {
  constructor(
    @inject({ key: MAILER })
    readonly mailer: TBindingKeyValue<typeof MAILER>,
  ) {}
}

const container = new Container({ scope: 'Mail' });
container.bind({ key: MAILER }).toValue(new ConsoleMailer());

const mailer = container.get({ key: MAILER });
const notifier = container.resolve(Notifier);
```

- **Type argument is required.** Omitting `<T>` fails to compile; pass `BindingKey.build<unknown>({ ... })` when a key has no single value type.
- **Generic code.** Where `T` is not yet concrete, build with `BindingKey.build<unknown>({ ... })` and return `TBindingKey<T>` (the brand is bivariant).
- **Union or untyped keys.** A key union or bare `TBindingKey` resolves to `unknown`; narrow the key before calling `get`.

> [!WARNING] Decorator parameters are not type-checked against typed keys
> Parameter decorators receive no parameter type from TypeScript, so `@inject({ key: MAILER })` cannot verify the parameter matches `IMailer`. Annotate key-injected parameters and properties with `TBindingKeyValue<typeof KEY>`, or resolve via `container.get({ key })`.

## See also

- [Inversion Reference](/extensions/helpers/inversion/reference) - full `Container`, `Binding`, `MetadataRegistry`, `BindingVerifier`, and errors
- [Dependency Injection Guide](/guides/core-concepts/dependency-injection) - DI in full `@venizia/ignis` apps
- [Application](/guides/core-concepts/application/) - `Application` extends `Container`
