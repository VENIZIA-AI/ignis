---
title: Creating Components Guide
description: Build a reusable, configurable IGNIS component with typed binding keys, defaults, a service, and a controller.
difficulty: intermediate
---

# Creating Components Guide

When a feature spans multiple services, routes, and typed settings, how do you package it so any IGNIS application can enable and configure it without touching its internals? Build a custom component.

Like a self-contained kit, a custom component ships its own types, default settings, services, and controllers, while letting each host application override the defaults. For logic used in one app only, decorate classes directly in `src/` instead.

## Build `NotificationComponent`

### Step 1: Constants, types, and binding keys

Use `ConstClass` for option enums and `BindingKey.build<T>` for keys (plain string literals fail type-checking against `TBindingKey`):

```ts
// src/components/notification/common/types.ts
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

export class NotificationProviders extends ConstClass {
  static readonly EMAIL = 'EMAIL';
  static readonly SMS = 'SMS';
  static readonly PUSH = 'PUSH';
}

export type TNotificationProvider = TConstValue<typeof NotificationProviders>;

export interface INotificationOptions {
  provider: TNotificationProvider;
  defaultFrom?: string;
  retryCount?: number;
}
```

```ts
// src/components/notification/common/keys.ts
import { BindingKey } from '@venizia/ignis';
import type { INotificationOptions } from './types';

export class NotificationBindingKeys {
  static readonly OPTIONS = BindingKey.build<INotificationOptions>({
    key: '@app/notification/options',
  });
}
```

### Step 2: Service

Inject options by key. Omit `@service()` on internal classes so registration stays gated by the component:

```ts
// src/components/notification/services/notification.service.ts
import { BaseService, inject } from '@venizia/ignis';
import { type INotificationOptions, NotificationBindingKeys } from '../common';

export class NotificationService extends BaseService {
  constructor(
    @inject({ key: NotificationBindingKeys.OPTIONS })
    private readonly options: INotificationOptions,
  ) {
    super({ scope: NotificationService.name });
  }

  async send(opts: { userId: string; message: string }) {
    this.logger
      .for('send')
      .info('Sending | provider: %s | userId: %s', this.options.provider, opts.userId);
    return { sent: true, provider: this.options.provider };
  }
}
```

### Step 3: Route definitions and controller

```ts
// src/components/notification/controllers/definitions.ts
import { z } from '@hono/zod-openapi';
import { type IAuthRouteConfig, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { NotificationProviders } from '../common';

export const RouteConfigs = {
  SEND: {
    method: HTTP.Methods.POST,
    path: '/send',
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Notification payload',
        schema: z.object({ userId: z.string(), message: z.string().min(1) }),
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Send result',
      schema: z.object({
        sent: z.boolean(),
        provider: z.enum(NotificationProviders.values()),
      }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;
```

```ts
// src/components/notification/controllers/notification.controller.ts
import { BaseRESTController, controller, inject } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { NotificationService } from '../services';
import { RouteConfigs } from './definitions';

@controller({ path: '/notifications' })
export class NotificationController extends BaseRESTController {
  constructor(
    @inject({ target: NotificationService })
    private readonly notificationService: NotificationService,
  ) {
    super({ scope: NotificationController.name });
  }

  override binding() {
    this.bindRoute({ configs: RouteConfigs.SEND }).to({
      handler: async (context) => {
        const body = context.req.valid('json');
        const result = await this.notificationService.send(body);
        return context.json(result, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

### Step 4: Component class

Declare defaults in `super()`, check `this.isConfigured` before mutating bindings in `configure()`, and let call-site `{ options }` win:

```ts
// src/components/notification/component/notification.component.ts
import {
  BaseApplication,
  BaseComponent,
  Binding,
  CoreBindings,
  inject,
  type TValueOrPromise,
} from '@venizia/ignis';
import {
  type INotificationOptions,
  NotificationBindingKeys,
  NotificationProviders,
} from '../common';
import { NotificationController } from '../controllers';
import { NotificationService } from '../services';

const DEFAULT_OPTIONS: INotificationOptions = {
  provider: NotificationProviders.EMAIL,
  defaultFrom: 'noreply@example.com',
  retryCount: 3,
};

export class NotificationComponent extends BaseComponent<INotificationOptions> {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private readonly application: BaseApplication,
  ) {
    super({
      scope: NotificationComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [NotificationBindingKeys.OPTIONS]: Binding.bind({
          key: NotificationBindingKeys.OPTIONS,
        }).toValue(DEFAULT_OPTIONS),
      },
    });
  }

  override async configure(opts?: INotificationOptions): Promise<void> {
    if (this.isConfigured) {
      return;
    }

    if (opts !== undefined) {
      this.application.bind({ key: NotificationBindingKeys.OPTIONS }).toValue(opts);
    }

    await super.configure(opts);
  }

  override binding(): TValueOrPromise<void> {
    this.application.service(NotificationService);
    this.application.controller(NotificationController);
  }
}
```

Override order: call-site `{ options }` wins over a pre-bound `NotificationBindingKeys.OPTIONS`, which wins over `DEFAULT_OPTIONS`.

### Step 5: Register in the application

Use the defaults (`EMAIL`, 3 retries):

```ts
// src/application.ts (inside preConfigure)
import { NotificationComponent } from '#src/components/notification';

this.component(NotificationComponent);
```

Or pass options at registration:

```ts
// src/application.ts (inside preConfigure)
import { NotificationComponent, NotificationProviders } from '#src/components/notification';

this.component(NotificationComponent, {
  options: { provider: NotificationProviders.SMS, retryCount: 5 },
});
```

## Boot sequence

```mermaid
graph TD
    A["preConfigure: this.component(MyComponent, opts)"] --> B["Bound as SINGLETON under components.MyComponent"]
    B --> C["initialize: registerComponents()"]
    C --> D["constructor() runs with DI"]
    D --> E["configure(opts) stores this.options"]
    E --> F["initDefaultBindings() binds missing default keys"]
    F --> G["binding() registers services and controllers"]
    G --> H["isConfigured = true"]
```

## Folder layout and `AutoArtifacts`

Keep one class per file with a singular role suffix (`<name>.<role>.ts`) and an `index.ts` barrel in every folder; with three or more subfolders, `index.ts` is the only loose file at the root:

```text
src/components/notification/
├── index.ts
├── common/ (index.ts, keys.ts, types.ts)
├── component/ (index.ts, notification.component.ts)
├── controllers/ (index.ts, definitions.ts, notification.controller.ts)
└── services/ (index.ts, notification.service.ts)
```

> [!WARNING]
> If a component lives inside `src/` and its controller carries `@controller({ path })`, `AutoArtifacts` discovers and mounts that controller even when the component is never registered. To keep registration gated by the component, ship it in its own package or apply `Reflect.decorate([controller({ path })], NotificationController)` inside `binding()`.

## See also

- [Components Overview](./components)
- [Components Reference](/references/base/components)
- [REST Controllers](./rest-controllers)
