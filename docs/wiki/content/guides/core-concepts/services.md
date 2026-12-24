---
title: Services
description: Encapsulate business rules, coordinate repositories, and run transactions in IGNIS services.
difficulty: beginner
---

# Services

**Where do business rules, multi-repository writes, and transactions live?** In IGNIS, they live in services.

If a controller is the front counter taking orders and repositories are the pantry fetching ingredients, a service is the kitchen following the recipe. Without services, rules get copied across HTTP routes and jobs, and testing business logic forces you to send HTTP requests.

## Your first service

Extend `BaseService`, add `@service()`, and pass `{ scope: ClassName.name }` to `super()` so log lines carry the class name. Inject registered classes with `@inject({ target })` and plain values with `@inject({ key })`:

```ts
// src/services/notification.service.ts
import { BaseService, BindingKey, inject, service } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import { UserRepository } from '#src/repositories';

export const NotificationKeys = {
  SENDER_EMAIL: BindingKey.build<string>({ key: 'config.notification.senderEmail' }),
};

@service()
export class NotificationService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,

    @inject({ key: NotificationKeys.SENDER_EMAIL })
    private readonly senderEmail: string,
  ) {
    super({ scope: NotificationService.name });
  }

  async getRecipient(opts: { userId: string }) {
    const logger = this.logger.for('getRecipient');
    const user = await this.userRepository.findById({ id: opts.userId });

    if (!user) {
      logger.warn('Account missing | userId: %s', opts.userId);
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        message: 'User not found',
      });
    }

    return { from: this.senderEmail, user };
  }
}
```

Always pass an explicit `limit` to `repository.find(...)` so queries stay bounded. `this.logger.for('methodName')` returns a child logger prefixed `[Scope-methodName]`; pass values as extra `%s` arguments and never log passwords, tokens, or raw payloads.

## Registering a service

With `artifacts: AutoArtifacts`, IGNIS discovers `@service()` classes automatically under `services.<ClassName>`. **Default scope is transient** (each resolution builds a new instance); pass `@service({ scope: BindingScopes.SINGLETON })` for services holding shared state such as caches or clients.

For dynamic startup choices, call `this.service(MyService)` inside `preConfigure()` (throws if `configs.artifacts` is set and `bootChecks.binding.allowManual` is `false`). For options (`binding`, `allowOverride`, `order`, `when`, `after`), see [Services Reference](/references/base/services).

## Transactions across repositories

Use `repository.runInTransaction({ execute })` to make multi-repository writes atomic. Run side effects (emails, webhooks, background jobs) **after** the owning `runInTransaction` resolves; when joining a caller's transaction via `transaction`, leave side effects to the caller that owns the commit.

```ts
// src/services/checkout.service.ts
import { BaseService, inject, service } from '@venizia/ignis';
import { Execution } from '@venizia/ignis-helpers';
import { OrderItemRepository, OrderRepository } from '#src/repositories';
import { AuditService } from './audit.service';

export interface ICheckoutItem {
  productId: string;
  quantity: number;
}

@service()
export class CheckoutService extends BaseService {
  constructor(
    @inject({ target: OrderRepository })
    private readonly orderRepository: OrderRepository,

    @inject({ target: OrderItemRepository })
    private readonly orderItemRepository: OrderItemRepository,

    @inject({ target: AuditService })
    private readonly auditService: AuditService,
  ) {
    super({ scope: CheckoutService.name });
  }

  async placeOrder(opts: { userId: string; items: ICheckoutItem[] }) {
    const logger = this.logger.for('placeOrder');

    const order = await this.orderRepository.runInTransaction({
      execute: async ({ transaction }) => {
        const { data: created } = await this.orderRepository.create({
          data: { userId: opts.userId },
          options: { transaction },
        });

        await this.orderItemRepository.createAll({
          data: opts.items.map((item) => {
            return {
              orderId: created.id,
              productId: item.productId,
              quantity: item.quantity,
            };
          }),
          options: { transaction },
        });

        return created;
      },
    });

    logger.info('Order placed | orderId: %s', order.id);

    Execution.fireAndForget({
      logger,
      scope: 'recordOrderAudit',
      execution: this.auditService.recordOrder({ orderId: order.id }),
    });

    return order;
  }
}
```

Passing an already-committed or rolled-back transaction throws `[RepositoryName][runInTransaction] Transaction is no longer active`. See [Transactions](./persistent/transactions) for locking reads (such as stock deductions) and nested rules.

## How layers connect

```mermaid
graph LR
    A["HTTP Request"] --> B["Controller"]
    B --> C["Service A"]
    C --> D["Service B"]
    C --> E["Repository A"]
    D --> F["Repository B"]
    E --> G[("Database")]
    F --> G
```

Controllers validate input and delegate to services (or a repository for one plain read or write). For factories that build configured instances at runtime, use `BaseProvider<T>` instead; see [Providers Reference](/references/base/providers).

## See also

- [Services Reference](/references/base/services)
- [Transactions](./persistent/transactions)
- [Dependency Injection](./dependency-injection)
