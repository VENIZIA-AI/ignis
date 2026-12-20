---
title: Services Reference
description: Technical reference for BaseService, @service, and service registration
difficulty: beginner
---

# Services Reference

Technical reference for `BaseService` - the base class for application business logic, workflow coordination, and cross-repository operations in IGNIS.

## `BaseService` and `IService`

`BaseService` extends `BaseHelper` (providing a scoped logger at `this.logger`) and implements the marker interface `IService`.

```typescript
import { BaseHelper } from '@venizia/ignis-helpers/core';
import type { IService } from '@venizia/ignis-kernel';

export abstract class BaseService extends BaseHelper implements IService {
  constructor(opts: { scope: string; identifier?: string }) {
    super(opts);
  }
}
```

### Constructor Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Logger scope name, typically `MyService.name`. |
| `identifier` | `string` | `''` | Optional tag to distinguish multiple instances that share a scope. |

`IService` defines no required methods; it exists as a type constraint for service registration.

## Registering a Service

IGNIS supports stereotype-based registration with `@service()` and manual registration with `this.service(Ctor)`.

### With `@service()`

Decorate the class with `@service()` and configure `configs.artifacts` (for example `artifacts: AutoArtifacts`) or `discoverArtifacts: true` on the application. During boot, `registerArtifacts` binds the class before `preConfigure()`. See [Bootstrapping Reference](/references/base/bootstrapping) and [Registering Artifacts](/guides/core-concepts/application/bootstrapping).

```typescript
import { BaseService, service } from '@venizia/ignis';

@service()
export class AuthenticationService extends BaseService {
  constructor() {
    super({ scope: AuthenticationService.name });
  }
}
```

The default binding key is `services.<ClassName>` (namespace `BindingNamespaces.SERVICE`).

### By Hand with `this.service()`

`service()` is defined on `ArtifactApplication` (inherited by `RESTApplication` and `BaseApplication`). Call it inside `preConfigure()`:

```typescript
import { BaseApplication } from '@venizia/ignis';
import { AuthenticationService } from './services';

export class Application extends BaseApplication {
  preConfigure(): void {
    this.service(AuthenticationService);
  }
}
```

`this.service(target, opts?)` delegates to `registerArtifact` using `this.getDefaultScope({ namespace: BindingNamespaces.SERVICE })`, which returns `BindingScopes.TRANSIENT`.

- Registration precedence: explicit call-site `opts` override `@service(...)` decorator defaults, which override the derived key and kind default scope.
- `TMixinOpts` accepts `binding`, `allowOverride`, and `options` only. It does not accept `scope`; declare a non-default scope on the `@service({ scope })` decorator.
- Registering by hand inside `preConfigure()` or `postConfigure()` throws when `configs.artifacts` is set and `bootChecks.binding.allowManual` is `false`.

## `@service` Options

All options on `@service({ ... })` come from `IArtifactRegistrationOptions<ApplicationType>` and are optional:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `binding` | `{ namespace: string; key: string }` | derived (`services.<ClassName>`) | Pins the binding key. |
| `allowOverride` | `boolean` | `true` (or `bootChecks.binding.allowOverride`) | When `false`, re-registering the same key throws. |
| `scope` | `TBindingScope` | `BindingScopes.TRANSIENT` | Binding lifetime for the service. |
| `order` | `number` | `0` | Registration order within the same kind during `registerArtifacts`; lower runs first. |
| `when` | `TArtifactCondition<ApplicationType>` | `undefined` | Sync or async predicate evaluated during `registerArtifacts`; `false` skips registration. |
| `after` | `ReadonlyArray<TClass<unknown>>` | `undefined` | Topological ordering for configurations only; ignored for services. |

> [!WARNING]
> Services default to `BindingScopes.TRANSIENT`. Every injection or `get()` call constructs a fresh instance, so instance fields do not persist across resolutions. Store shared state in a repository, a dedicated singleton helper, or a service decorated with `scope: BindingScopes.SINGLETON`. Controllers are the opposite: they default to `BindingScopes.SINGLETON`.

```typescript
import { BaseService, BindingNamespaces, BindingScopes, service } from '@venizia/ignis';

@service({
  scope: BindingScopes.SINGLETON,
  binding: { namespace: BindingNamespaces.SERVICE, key: 'CustomMailer' },
})
export class MailerService extends BaseService {
  constructor() {
    super({ scope: MailerService.name });
  }
}
```

## Injecting Dependencies into Services

Inject registered classes (repositories, other services, datasources) by class reference with `@inject({ target })`. Use `@inject({ key })` only for bound values, option objects, or external keys. For circular imports, pass a thunk: `@inject({ target: () => OtherService })`.

```typescript
import { BaseService, BindingKey, inject, service } from '@venizia/ignis';
import { UserRepository } from '../repositories';
import { EmailService } from './email.service';

export class UserKeys {
  static readonly WELCOME_SUBJECT = BindingKey.build<string>({
    key: '@app/users/welcome-subject',
  });
}

@service()
export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,

    @inject({ target: EmailService })
    private readonly emailService: EmailService,

    @inject({ key: UserKeys.WELCOME_SUBJECT, isOptional: true })
    private readonly welcomeSubject?: string,
  ) {
    super({ scope: UserService.name });
  }

  async sendWelcome(opts: { userId: string }): Promise<void> {
    const user = await this.userRepository.findById({ id: opts.userId });

    if (!user) {
      return;
    }

    const subject = this.welcomeSubject ?? 'Welcome';
    await this.emailService.send({ to: user.email, subject });
  }
}
```

See [Dependency Injection Reference](./dependency-injection.md) for `BindingNamespaces`, `BindingKey.build`, `Container.get({ target })`, and the two-phase instantiation rules.

## Resolving a Service Imperatively

To resolve a service outside constructor injection (for example, inside `postConfigure()` or a post-start hook), pass the class to `get({ target })`:

```typescript
const userService = this.get({ target: UserService });
await userService.sendWelcome({ userId: 'user-1' });
```

## Service Patterns

### Logging

`BaseService` inherits `this.logger` from `BaseHelper`. Use `.for('methodName')` to tag log lines by method:

```typescript
this.logger.for('createOrder').info('Creating order | userId: %s', opts.userId);
```

### Error Handling

Throw framework errors with `getError({ statusCode, message })` from `@venizia/ignis-helpers/core` so the error middleware formats the HTTP response consistently. See [Error Helpers](/extensions/helpers/error/).

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

throw getError({
  statusCode: HTTP.ResultCodes.RS_4.NotFound,
  message: `User not found: ${opts.userId}`,
});
```

### Transactions

Coordinate multi-repository writes in a service using `runInTransaction` or a managed transaction handle from the datasource. See [Transactions](/guides/core-concepts/persistent/transactions) for safe commit, rollback, and nested-transaction patterns.

### Abstract Base Services

When several services share dependencies and helper methods, define an abstract base class. Register only the concrete subclasses, never the abstract base.

The container calls `instantiate()` on the concrete subclass only, so every constructor parameter of the concrete class must carry `@inject`. A non-injectable value such as `scope: string` cannot be a parameter on the concrete constructor; hardcode it in the concrete class and pass it to `super(...)`.

```typescript
import { BaseService, inject, service } from '@venizia/ignis';
import { UserRepository } from '../repositories';

export abstract class BaseReportService extends BaseService {
  constructor(
    scope: string,
    @inject({ target: UserRepository })
    protected readonly userRepository: UserRepository,
  ) {
    super({ scope });
  }

  abstract run(): Promise<void>;

  protected logStep(title: string): void {
    this.logger.for('step').info('%s', title);
  }
}

@service()
export class AuditReportService extends BaseReportService {
  constructor(
    @inject({ target: UserRepository })
    userRepository: UserRepository,
  ) {
    super(AuditReportService.name, userRepository);
  }

  async run(): Promise<void> {
    this.logStep('Generating audit report');
  }
}
```

> [!IMPORTANT]
> `BaseReportService` itself is abstract and is never passed to `instantiate()`. Only the concrete class that the container instantiates is subject to the `@inject` rule on its constructor parameters. At runtime, `instantiate()` only throws when an undecorated parameter appears before a decorated one; zero `@inject` parameters or trailing undecorated parameters silently receive `undefined`. See [Instantiation Algorithm (Two-Phase)](./dependency-injection.md#instantiation-algorithm-two-phase).

### No Built-in CRUD Service

IGNIS does not ship a `BaseCrudService`. CRUD operations live in repositories (`DefaultCRUDRepository`). Services hold business logic, validation, and coordination across repositories or external systems.

## Provider vs Service

Use a service for business logic and workflow orchestration; use a provider when producing a configured value, middleware, or factory function. See [Providers Reference](./providers.md#provider-vs-service) for the full comparison.

## See Also

- [Providers Reference](./providers.md) - Factory pattern and Provider vs Service comparison
- [Dependency Injection Reference](./dependency-injection.md) - `Container`, `BindingKey`, `BindingNamespaces`, `@inject`
- [Bootstrapping Reference](/references/base/bootstrapping) - Artifact registration and boot checks
- [Transactions](/guides/core-concepts/persistent/transactions) - `runInTransaction` and datasource transaction handling
- [Services Guide](/guides/core-concepts/services) - Building application services
