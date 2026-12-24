---
title: Dependency Injection
description: Bind classes, values, and providers in the IGNIS container, inject them with @inject, and use standalone containers in tests.
difficulty: beginner
---

# Dependency Injection

How do controllers and services get the repositories and settings they need without constructing them by hand? Dependency injection (DI) wires them through a shared container.

The container works like a supply desk: every service, repository, and config registers once, and any class hands over a slip (`@inject`) to receive the right instance. Without DI, classes hard-code `new` calls, rely on globals, and resist mocking in tests.

> [!WARNING]
> Inside an IGNIS application, always import `inject` from `@venizia/ignis` (or `@venizia/ignis-kernel`), never from `@venizia/ignis-inversion`. The standalone decorator writes to a separate registry that `BaseApplication` does not read.

## A small example

```ts
// src/services/user.service.ts
import { BaseService, inject, service } from '@venizia/ignis';
import { UserRepository } from '#src/repositories';

@service()
export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  getById(opts: { id: string }) {
    return this.userRepository.findById({ id: opts.id });
  }
}
```

```ts
// src/controllers/user.controller.ts
import { BaseRESTController, controller, inject } from '@venizia/ignis';
import { UserService } from '#src/services';

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService })
    private readonly userService: UserService,
  ) {
    super({ scope: UserController.name });
  }

  override binding() {
    // Use this.userService inside route handlers
  }
}
```

## How instantiation works

```mermaid
graph TD
    A["Register binding"] --> B["Container stores Binding under key"]
    B --> C["Resolve consumer"]
    C --> D["Read @inject metadata"]
    D --> E["Resolve constructor params"]
    E --> F["Construct instance"]
    F --> G["Assign @inject properties"]
```

Decorate every constructor parameter with `@inject`; the sole exception is parameter 0 of a `@repository({ model, dataSource })` class, which injects its datasource automatically. Property injection works on writable fields, though constructor injection keeps dependencies explicit.

## Binding and injecting

With `artifacts: AutoArtifacts`, decorated classes register automatically before `preConfigure()`. Services and repositories default to `TRANSIENT`; controllers, datasources, components, and configurations default to `SINGLETON`.

For plain values, custom keys, or scopes inside `preConfigure()`, use `BindingKey.build<T>` and `this.bind({ key })`:

```ts
import { BindingKey, BindingScopes } from '@venizia/ignis';
import { ReportService } from '#src/services';

const API_KEY = BindingKey.build<string>({ key: 'config.apiKey' });
const REPORT_SERVICE = BindingKey.build<ReportService>({
  namespace: 'services',
  key: 'ReportService',
});

this.bind({ key: API_KEY }).toValue('local-dev-key');
this.bind({ key: REPORT_SERVICE }).toClass(ReportService).setScope(BindingScopes.SINGLETON);
```

In a class, `@inject` supports registered classes (`target`), circular-import thunks (`target: () => BillingService`), value keys (`key`), and optional bindings (`isOptional: true`):

```ts
import { BaseService, BindingKey, inject, service } from '@venizia/ignis';
import { BillingService } from './billing.service';
import { CacheService } from './cache.service';

const API_KEY = BindingKey.build<string>({ key: 'config.apiKey' });

@service()
export class OrderService extends BaseService {
  constructor(
    @inject({ target: () => BillingService })
    private readonly billingService: BillingService,

    @inject({ key: API_KEY })
    private readonly apiKey: string,

    @inject({ target: CacheService, isOptional: true })
    private readonly cache?: CacheService,
  ) {
    super({ scope: OrderService.name });
  }
}
```

Outside constructor injection, call `application.get({ target })` or `application.get({ key, isOptional })`.

## Providers

Use a provider when building a dependency requires runtime logic (for example, reading config before constructing a client). Bind a factory `(container) => value` or a `BaseProvider<T>` subclass with `.toProvider(...)`:

```ts
import { BindingKey, BindingScopes } from '@venizia/ignis';

const API_CONFIG_KEY = BindingKey.build<{ baseUrl: string }>({ key: 'configs.api' });
const API_CLIENT_KEY = BindingKey.build<{ baseUrl: string }>({ key: 'services.ApiClient' });

this.bind({ key: API_CLIENT_KEY })
  .toProvider((container) => {
    return { baseUrl: container.get({ key: API_CONFIG_KEY }).baseUrl };
  })
  .setScope(BindingScopes.SINGLETON);
```

## Standalone containers

Outside an HTTP server (unit tests, workers), create an isolated `Container` from `@venizia/ignis-inversion` (its only runtime dependency is `reflect-metadata`). It shares no bindings with `BaseApplication`:

```ts
import { describe, expect, test } from 'bun:test';
import { BindingKey, Container, inject } from '@venizia/ignis-inversion';

interface IUserRepo {
  findById(opts: { id: string }): Promise<{ id: string; name: string }>;
}

const USER_REPO = BindingKey.build<IUserRepo>({ key: 'repositories.UserRepository' });
const USER_SVC = BindingKey.build<UserLookupService>({ key: 'services.UserLookupService' });

class UserLookupService {
  constructor(@inject({ key: USER_REPO }) private readonly repo: IUserRepo) {}

  getUser(opts: { id: string }) {
    return this.repo.findById({ id: opts.id });
  }
}

describe('UserLookupService', () => {
  test('reads from the bound repository', async () => {
    const container = new Container({ scope: 'TestContainer' });
    container.bind({ key: USER_REPO }).toValue({
      findById: async (opts) => {
        return { id: opts.id, name: 'Test User' };
      },
    });
    container.bind({ key: USER_SVC }).toClass(UserLookupService);

    const user = await container.get({ key: USER_SVC }).getUser({ id: '1' });
    expect(user.name).toBe('Test User');
  });
});
```

## Limits

- **Circular dependencies**: Any synchronous circular dependency throws `Circular dependency | ...`. The check triggers once 64 nested resolutions accumulate, so the error stack trace is long. Async cycles across `await` are not detected.
- **Silent constructor gap**: Only an undecorated parameter *before* a decorated one throws; zero `@inject` parameters or trailing undecorated parameters silently receive `undefined`.
- **Full API and errors**: See [Dependency Injection Reference](/references/base/dependency-injection) for all `Container` methods, registration helpers, default scopes, and error messages.

## See also

- [Dependency Injection Reference](/references/base/dependency-injection)
- [Services](./services)
- [Inversion Package Reference](/extensions/helpers/inversion/)
