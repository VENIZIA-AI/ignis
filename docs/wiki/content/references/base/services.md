---
title: Services Reference
description: Reference for BaseService, @service, registration, dependency injection, and abstract base services
difficulty: beginner
---

# Services Reference

`BaseService` is the base class for business logic, workflow coordination, and cross-repository operations. It extends `BaseHelper` (providing `this.logger`) and implements the marker interface `IService`.

## `BaseService` constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope name (typically `MyService.name`) |
| `identifier` | `string` | `''` | Optional tag distinguishing instances sharing a scope |

IGNIS does not ship a `BaseCrudService`. CRUD operations live on repositories (`DefaultCRUDRepository`).

## Registration

- **Stereotype (`@service()`):** decorate the class and list it in `configs.artifacts` (e.g., `AutoArtifacts`) or set `discoverArtifacts: true`. Default binding key: `services.<ClassName>`.
- **Manual (`this.service(Ctor, opts?)`):** call in `preConfigure()`. Fails if `configs.artifacts` is set and `bootChecks.binding.allowManual` is `false`.
- Precedence: call-site `opts` > `@service(...)` defaults > derived key and kind default scope.
- `TMixinOpts` accepts `binding`, `allowOverride`, and `options` only - **not `scope`**. Set non-default binding scopes on `@service({ scope })`.

## `@service` options

All fields come from `IArtifactRegistrationOptions`:

| Option | Type | Default | Description |
|---|---|---|---|
| `binding` | `{ namespace: string; key: string }` | `services.<ClassName>` | Pins the binding key |
| `allowOverride` | `boolean` | `true` (or `bootChecks.binding.allowOverride`) | When `false`, re-registering the key throws |
| `scope` | `TBindingScope` | `BindingScopes.TRANSIENT` | Binding lifetime |
| `order` | `number` | `0` | Registration order within services (lower first) |
| `when` | `TArtifactCondition` | `undefined` | Sync/async predicate; `false` skips registration |
| `after` | `ReadonlyArray<TClass<unknown>>` | `undefined` | Configurations only; ignored for services |

> [!WARNING]
> Services default to `BindingScopes.TRANSIENT`. Every injection or `get()` constructs a fresh instance, so instance fields do not persist across resolutions. Use `scope: BindingScopes.SINGLETON` (or store state externally) for shared state. Controllers are the opposite and default to `SINGLETON`.

## Example and dependency injection

Inject registered classes with `@inject({ target })` (or thunk `() => OtherService` for circular imports). Use `@inject({ key })` only for bound values/options.

```typescript
import { BaseService, BindingKey, inject, service } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { UserRepository } from '../repositories';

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
    @inject({ key: UserKeys.WELCOME_SUBJECT, isOptional: true })
    private readonly welcomeSubject?: string,
  ) {
    super({ scope: UserService.name });
  }

  async requireEmail(opts: { userId: string }): Promise<{ email: string; subject: string }> {
    const user = await this.userRepository.findById({ id: opts.userId });

    if (!user) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        message: `User not found: ${opts.userId}`,
      });
    }

    this.logger.for('requireEmail').info('Resolved user | userId: %s', opts.userId);

    return { email: user.email, subject: this.welcomeSubject ?? 'Welcome' };
  }
}
```

Resolve imperatively with `this.get({ target: UserService })`. Use `runInTransaction` for multi-repository writes (see [Transactions](/guides/core-concepts/persistent/transactions)).

## Abstract base services

Register only concrete subclasses, never the abstract base. Every constructor parameter of the concrete class must carry `@inject`, so pass non-injectable values like `scope` directly to `super(...)`:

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
    this.logger.for('run').info('Generating audit report');
  }
}
```

At runtime, `instantiate()` throws only if an undecorated parameter appears before a decorated one; zero `@inject` parameters or trailing undecorated parameters silently receive `undefined`. See [Instantiation Algorithm (Two-Phase)](./dependency-injection.md#instantiation-algorithm-two-phase).

## Provider vs Service

Use a service for business logic and orchestration; use a provider to build configured values or factory functions. See [Providers Reference](./providers.md#provider-vs-service).

## See also

- [Providers Reference](./providers.md)
- [Dependency Injection Reference](./dependency-injection.md)
- [Services Guide](/guides/core-concepts/services)
