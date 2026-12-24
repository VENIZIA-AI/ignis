---
title: Providers Reference
description: Reference for IProvider, BaseProvider, and built-in providers
difficulty: advanced
---

# Providers Reference

A provider supplies a value when the container resolves a binding registered with `toProvider(...)`.

## `IProvider<T>` and `BaseProvider<T>`

`IProvider<T>` (`@venizia/ignis-inversion`) requires `value(container: IContainer): T`. `BaseProvider<T>` (`@venizia/ignis-kernel`) extends `BaseHelper` (providing `this.logger`) and declares `abstract value(container: Container): T`.

| Option (`BaseProvider`) | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope name (typically `MyProvider.name`) |
| `identifier` | `string` | `''` | Optional tag distinguishing instances sharing a scope |

Resolution rules:
- `Binding.toProvider()` accepts a class (`prototype.value` is a function) or a function `(container) => T`.
- Class providers are constructed via `container.instantiate(provider)` (supporting `@inject`), then `instance.value(container)` is called.
- `Binding.getValue()` is **synchronous**. Returning a `Promise` exposes the unawaited promise.
- Default scope is **`BindingScopes.TRANSIENT`**, so `value()` runs on every resolution. Call `.setScope(BindingScopes.SINGLETON)` to cache the result.

## Provider vs Service

| Aspect | Service | Provider |
|---|---|---|
| Purpose | Business logic and orchestration | Factory returning values, instances, or factory functions |
| Base class | `BaseService` | `BaseProvider<T>` (or implements `IProvider<T>`) |
| Primary method | Domain methods | `value(container): T` |
| Registration | `this.service(MyService)` or `@service()` | `this.bind({ key }).toProvider(MyProvider)` or `@provide()` |
| Default scope | `BindingScopes.TRANSIENT` | `BindingScopes.TRANSIENT` (`@provide()` defaults to `SINGLETON`) |

## Registration patterns

### Class provider

```typescript
import { BaseProvider, BindingKey, BindingNamespaces, BindingScopes } from '@venizia/ignis';
import type { Container } from '@venizia/ignis';

export interface IGreeter {
  greet(name: string): string;
}

export class GreeterBindingKeys {
  static readonly PREFIX = BindingKey.build<string>({ key: '@app/greeter/prefix' });
  static readonly GREETER = BindingKey.build<IGreeter>({
    namespace: BindingNamespaces.PROVIDER,
    key: 'Greeter',
  });
}

export class GreeterProvider extends BaseProvider<IGreeter> {
  constructor() {
    super({ scope: GreeterProvider.name });
  }

  value(container: Container): IGreeter {
    const prefix = container.get({ key: GreeterBindingKeys.PREFIX, isOptional: true }) ?? 'Hello';

    return {
      greet: (name: string) => {
        return `${prefix}, ${name}`;
      },
    };
  }
}

// In Application.preConfigure()
this.bind({ key: GreeterBindingKeys.GREETER })
  .toProvider(GreeterProvider)
  .setScope(BindingScopes.SINGLETON);
```

### Function provider and `@provide`

- Function provider: `this.bind({ key }).toProvider((container) => { ... }).setScope(BindingScopes.SINGLETON);`
- Component/configuration method: decorate with `@provide({ key, scope? })` (defaults to `SINGLETON`). See [Components Reference](./components.md#decorators-component-and-provide).

## Built-in providers

- **`MailTransportProvider`** (`@venizia/ignis/mail`): returns `(options: TMailOptions) => IMailTransport` for `NODEMAILER`, `MAILGUN`, `AMAZON_SES`, and `CUSTOM` (checks `send` and `verify`). Throws `MailErrors.INVALID_CONFIGURATION` (500) for unknown providers or invalid options.
- **`MailQueueExecutorProvider`** (`@venizia/ignis/mail`): returns `(config: TMailQueueExecutorConfig) => IMailQueueExecutor` for `DIRECT`, `INTERNAL_QUEUE`, and `BULLMQ`.
- **`RequestSpyMiddleware`** (internal, bound by `RequestTrackerComponent`): implements `IProvider<MiddlewareHandler>`.

> [!WARNING]
> `RequestSpyMiddleware` parses and logs request bodies only in recognized development environments (`EnvironmentNames.DEVELOPMENT_ENVS`, fail-closed). Redaction masks secret-shaped keys only, so fields like `nationalId`, `cardNumber`, and `ssn` are written verbatim if body logging is enabled. Outside development, only JSON bodies are parsed (returning HTTP 400 on malformed JSON). Query parameters `code` and `state` are masked in every environment.

## Pitfalls

- `container.get({ key })` returns the value from `value()`, never the provider instance.
- Omitting `.setScope(BindingScopes.SINGLETON)` rebuilds clients/pools on every resolution.
- Mutating shared option objects inside `value()` leaks state across resolutions.

## See also

- [Services Reference](./services.md)
- [Dependency Injection Reference](./dependency-injection.md)
- [Components Reference](./components.md)
