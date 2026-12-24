---
title: Components
description: Bundle services, controllers, bindings, and defaults into reusable plug-in modules, and use IGNIS built-in components.
difficulty: intermediate
---

# Components

Need to add authentication, health checks, or a shared domain feature without wiring ten bindings by hand? Bundle them into a component and attach it in one line.

A component acts like an expansion card: you plug it into the application once, and it brings its own services, routes, middleware, and default settings. Without components, every app repeats the same setup code across `preConfigure()`.

## A small component

Extend `BaseComponent`, inject `CoreBindings.APPLICATION_INSTANCE`, and register the component's services and controllers in `binding()`:

```ts
// src/components/notification/component/notification.component.ts
import {
  BaseApplication,
  BaseComponent,
  BaseService,
  CoreBindings,
  inject,
  type TValueOrPromise,
} from '@venizia/ignis';

class NotificationService extends BaseService {
  constructor() {
    super({ scope: NotificationService.name });
  }
}

export class NotificationComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private readonly application: BaseApplication,
  ) {
    super({
      scope: NotificationComponent.name,
      initDefault: { enable: true, container: application },
    });
  }

  override binding(): TValueOrPromise<void> {
    this.application.service(NotificationService);
  }
}
```

Register it inside `preConfigure()` with `this.component(NotificationComponent)`. IGNIS binds it as a singleton under `components.<ClassName>` and runs `configure(opts)` during `initialize()`.

## Built-in components

- **Main barrel (`@venizia/ignis`)**: `AuthenticateComponent`, `AuthorizeComponent`, `HealthCheckComponent`, `ServerInfoComponent`, `APIReferenceComponent`, `RequestTrackerComponent`.
- **Subpath imports**: `GRPCComponent` (`@venizia/ignis/grpc`), `MailComponent` (`@venizia/ignis/mail`), `SocketIOComponent` (`@venizia/ignis/socket-io`), `StaticAssetComponent` (`@venizia/ignis/static-asset`), `WebSocketComponent` (`@venizia/ignis/websocket`).

`x-request-id` is installed by `RESTApplication.registerDefaultMiddlewares()`, not by `RequestTrackerComponent`. See [Built-in Components](/extensions/components/) and [Components Reference](/references/base/components) for details and lifecycle options.

## Configuring options

Pass `{ options }` at the call site, or bind the component's options key before registering (call-site `{ options }` wins on components that support both):

```ts
// Call-site options (inside preConfigure)
this.component(HealthCheckComponent, {
  options: { restOptions: { path: '/status' } },
});
```

```ts
// Pre-bound options key (inside preConfigure)
import { HealthCheckBindingKeys, HealthCheckComponent, type IHealthCheckOptions } from '@venizia/ignis';

this.bind<IHealthCheckOptions>({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS }).toValue({
  restOptions: { path: '/status' },
});
this.component(HealthCheckComponent);
```

## Limits

- `configure()` is idempotent: once `this.isConfigured` is `true`, a second call returns immediately without changing options or re-running `binding()`.
- Components auto-discovered via `@component()` and `configs.artifacts` receive `this.options === undefined`; bind their options keys before boot instead.
- A datasource registered inside a component's `binding()` is picked up in a second sweep; a component registered inside a datasource is not configured.

## See also

- [Creating Components Guide](./components-guide)
- [Components Reference](/references/base/components)
- [Built-in Components](/extensions/components/)
