---
title: Providers Reference
description: Technical reference for BaseProvider, IProvider, and configuration-driven dependency injection
difficulty: advanced
---

# Providers Reference

Technical reference for `IProvider` and `BaseProvider` - the factory pattern for building values from the dependency injection (DI) container or returning factory functions at resolution time.

## Overview

A provider supplies a value when the container resolves a binding registered with `toProvider(...)`. Unlike a service, which holds business methods, a provider produces either:

- A configured instance (for example, a Hono middleware or a client built from options in the container).
- A factory function that callers invoke with runtime options (for example, choosing a mail transport or queue executor).

## `IProvider<T>` and `BaseProvider<T>`

`IProvider<T>` is declared in `@venizia/ignis-inversion` and re-exported by `@venizia/ignis`. Any class with a `value(container)` method implements it.

```typescript
import type { IContainer } from '@venizia/ignis-inversion';

export interface IProvider<T> {
  value(container: IContainer): T;
}
```

`BaseProvider<T>` is declared in `@venizia/ignis-kernel` and re-exported by `@venizia/ignis`. It extends `BaseHelper` so every subclass inherits a scoped logger at `this.logger`.

```typescript
import { BaseHelper } from '@venizia/ignis-helpers/core';
import type { IProvider } from '@venizia/ignis-inversion';
import type { Container } from '@venizia/ignis-kernel';

export abstract class BaseProvider<T> extends BaseHelper implements IProvider<T> {
  abstract value(container: Container): T;
}
```

### Constructor Options

`BaseProvider` inherits the `BaseHelper` constructor:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name, typically `MyProvider.name`. |
| `identifier` | `string` | `''` | Optional tag to distinguish multiple instances that share a scope. |

### Resolution Semantics

`Binding.toProvider()` accepts either a provider class (`TClass<IProvider<T>>`) or a plain function (`(container: IContainer) => T`):

- `Binding.isClassProvider(target)` distinguishes a class from a function by checking whether `target.prototype.value` is a function.
- For a class provider, the container calls `container.instantiate(provider)` (so constructor and property `@inject` decorators work) and then invokes `instance.value(container)`.
- For a function provider, the container invokes `provider(container)` directly.
- `Binding.getValue()` is synchronous. `value()` must return `T` synchronously; returning a `Promise` exposes the promise itself rather than an awaited value.
- The default binding scope is `BindingScopes.TRANSIENT`, so `value()` runs on every resolution. Call `.setScope(BindingScopes.SINGLETON)` when you want the container to cache the returned value.

## Provider vs Service

This table is the canonical comparison between providers and services in IGNIS.

| Aspect | Service | Provider |
| --- | --- | --- |
| **Purpose** | Business logic and orchestration | Factory that produces values, instances, or factory functions |
| **Base class** | `BaseService` | `BaseProvider<T>` (or implements `IProvider<T>`) |
| **Primary method** | Domain methods | `value(container): T` |
| **Registration** | `this.service(MyService)` or `@service()` | `this.bind({ key }).toProvider(MyProvider)` or `@provide()` |
| **Default scope** | `BindingScopes.TRANSIENT` (new instance per resolution) | `BindingScopes.TRANSIENT` (`value()` runs per resolution) |
| **Built-in examples** | `JWSTokenService`, `BasicTokenService` | `MailTransportProvider`, `MailQueueExecutorProvider`, `RequestSpyMiddleware` |

Use a service for application workflows, validation, and coordination across repositories. Use a provider when constructing a value depends on runtime configuration, container bindings, or a factory function.

## Registration Patterns

### 1. Class Provider

Extend `BaseProvider<T>` when you want scoped logging, dependency injection on the provider class, or reusable factory logic.

```typescript
import { BaseProvider, BindingKey, BindingNamespaces, BindingScopes } from '@venizia/ignis';
import type { Container } from '@venizia/ignis';

export interface IGreetingOptions {
  prefix: string;
}

export interface IGreeter {
  greet(name: string): string;
}

export class GreeterBindingKeys {
  static readonly OPTIONS = BindingKey.build<IGreetingOptions>({
    key: '@app/greeter/options',
  });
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
    const options = container.get({ key: GreeterBindingKeys.OPTIONS, isOptional: true }) ?? {
      prefix: 'Hello',
    };

    this.logger.for('value').info('Creating greeter | prefix: %s', options.prefix);

    return {
      greet: (name: string) => {
        return `${options.prefix}, ${name}`;
      },
    };
  }
}

// In Application.preConfigure()
this.bind({ key: GreeterBindingKeys.GREETER })
  .toProvider(GreeterProvider)
  .setScope(BindingScopes.SINGLETON);
```

### 2. Function Provider

For small bindings that do not need a class or `this.logger`, pass a function directly to `toProvider`:

```typescript
import { BindingKey, BindingScopes } from '@venizia/ignis';

const API_BASE_URL = BindingKey.build<string>({ key: '@app/api/base-url' });
const FULL_HEALTH_URL = BindingKey.build<string>({ key: '@app/api/health-url' });

this.bind({ key: API_BASE_URL }).toValue('https://api.example.com');
this.bind({ key: FULL_HEALTH_URL })
  .toProvider((container) => {
    const baseUrl = container.get({ key: API_BASE_URL });

    return `${baseUrl}/health`;
  })
  .setScope(BindingScopes.SINGLETON);
```

### 3. Provider Returning a Factory Function

When a caller picks an implementation at runtime (such as a transport driver or queue backend), return a typed factory function from `value()`. This is the pattern used by `MailTransportProvider` and `MailQueueExecutorProvider`.

```typescript
import { BaseProvider, BindingKey, BindingNamespaces, BindingScopes } from '@venizia/ignis';
import type { Container } from '@venizia/ignis';

type TFormatterFn = (input: string) => string;

const FORMATTER_KEY = BindingKey.build<TFormatterFn>({
  namespace: BindingNamespaces.PROVIDER,
  key: 'Formatter',
});

export class FormatterProvider extends BaseProvider<TFormatterFn> {
  constructor() {
    super({ scope: FormatterProvider.name });
  }

  value(_container: Container): TFormatterFn {
    return (input: string) => {
      return input.trim().toUpperCase();
    };
  }
}

this.bind({ key: FORMATTER_KEY })
  .toProvider(FormatterProvider)
  .setScope(BindingScopes.SINGLETON);
```

### 4. Component `@provide` Method Decorator

Inside a component class, decorate a method with `@provide({ key, scope? })`. During artifact registration, IGNIS binds `key` to a lazy provider that resolves the component and invokes the method. Unlike `Binding.toProvider()`, `@provide` defaults to `BindingScopes.SINGLETON`. See [Components Reference](./components.md#decorators-component-and-provide) for details and an example.

## Built-in Provider Examples

### `MailTransportProvider`

Exported from `@venizia/ignis/mail`. Extends `BaseProvider<TGetMailTransportFn>` and returns `(options: TMailOptions) => IMailTransport`. It validates the configuration and creates the matching transport for:

- `MailProviders.NODEMAILER`
- `MailProviders.MAILGUN`
- `MailProviders.AMAZON_SES`
- `MailProviders.CUSTOM` (checks that the custom object implements `send` and `verify`)

An unknown provider, or options of the wrong shape for the provider, throws `MailErrors.INVALID_CONFIGURATION` with status 500.

### `MailQueueExecutorProvider`

Exported from `@venizia/ignis/mail`. Extends `BaseProvider<TGetMailQueueExecutorFn>` and returns `(config: TMailQueueExecutorConfig) => IMailQueueExecutor`. It supports:

- `MailQueueExecutorTypes.DIRECT`
- `MailQueueExecutorTypes.INTERNAL_QUEUE`
- `MailQueueExecutorTypes.BULLMQ`

### `RequestSpyMiddleware`

Extends `BaseHelper` and implements `IProvider<MiddlewareHandler>`. It is not exported from a package entry point: `RequestTrackerComponent` binds it with `toProvider` and the container resolves it. Its `value()` takes no `container` argument, which `IProvider<T>` allows. Its `value()` method returns a Hono middleware built with `defineMiddleware(...)` that logs incoming and outgoing request details and duration.

> [!NOTE]
> `RequestSpyMiddleware` parses and logs the request body only in recognized development environments (`EnvironmentNames.DEVELOPMENT_ENVS`, fail-closed). Log redaction only masks secret-shaped keys, so personal fields such as `nationalId`, `cardNumber`, and `ssn` would be written verbatim outside development. Outside development, it parses only JSON bodies (so malformed payloads still return HTTP 400). In every environment it masks the OAuth callback query parameters `code` and `state`.

## Common Pitfalls

- **Expecting `get()` to return the provider instance.** `container.get({ key })` returns the value produced by `value()`, never the provider. To call `value()` yourself, instantiate the provider class directly.
- **Missing `.setScope(BindingScopes.SINGLETON)`.** A provider defaults to `TRANSIENT`. Creating expensive clients, pools, or caches without `SINGLETON` rebuilds them on every resolution.
- **Returning an unawaited `Promise`.** `Binding.getValue()` does not `await`. If a caller expects a resolved object, initialize async resources during boot (for example, in a component's `binding()` method) and bind the resolved value with `toValue(...)`.
- **Mutating shared options inside `value()`.** Copy option objects before modifying them so concurrent or repeated resolutions do not leak state across callers.
- **Confusing `toProvider` with `toClass`.** Use `toClass(MyService)` for normal classes; use `toProvider(MyProvider)` only when the container should call `value(container)` to obtain the bound value.

## See Also

- [Services Reference](./services.md) - `BaseService`, `@service`, and service registration
- [Dependency Injection Reference](./dependency-injection.md) - `Container`, `Binding`, `BindingKey`, and `@inject`
- [Components Reference](./components.md) - `@provide` method decorator and component bindings
- [Middlewares Reference](./middlewares.md) - `RequestSpyMiddleware` and middleware registration
- [Services Guide](/guides/core-concepts/services) - Building application services
