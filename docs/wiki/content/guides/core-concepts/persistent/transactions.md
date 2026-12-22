---
title: Transactions
description: Save several database changes together or not at all, across repositories and services, with runInTransaction
difficulty: intermediate
---

# Transactions

A transaction groups several repository and service operations into one unit: all of them are saved, or none. Use `runInTransaction()`, and pass its `transaction` to every operation through the `options` parameter, so they all share one database connection.

> [!NOTE] A SQL capability, not a Postgres-only feature
> Real transactions belong to the relational branch. `DataSourceRoot` defines the default `getCapabilities()` (`{ transactions: false }`) and `beginTransaction()`, which throws HTTP 501 (`core.not_supported`) through `ApplicationError.throwNotSupported`. `BaseRelationalDataSource` overrides both so PostgreSQL and SQLite open real transactions, each supplying its own `BEGIN` wording. Search datasources override `getCapabilities()` to report `transactions: false` (plus their own `search` flags) and inherit the 501 `beginTransaction()` from `DataSourceRoot`. See [Connectors](/references/base/connectors) for the capabilities model.

## runInTransaction

Pass a callback to `runInTransaction()`. It begins a transaction, commits when the callback resolves, and rolls back when it throws, rethrowing the original error.

```typescript
import type { OrderItemRepository, OrderRepository } from '#src/repositories';
import type { TOrderCreate, TOrderItemCreate } from '#src/models';

export async function createOrderWithItem(opts: {
  orderRepository: OrderRepository;
  orderItemRepository: OrderItemRepository;
  orderData: TOrderCreate;
  itemData: TOrderItemCreate;
}) {
  const { orderRepository, orderItemRepository, orderData, itemData } = opts;

  return orderRepository.runInTransaction({
    execute: async ({ transaction }) => {
      const { data: created } = await orderRepository.create({
        data: orderData,
        options: { transaction },
      });

      await orderItemRepository.create({
        data: { orderId: created.id, ...itemData },
        options: { transaction },
      });

      return created;
    },
  });
}
```

### `runInTransaction()` options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `execute` | `({ transaction }) => Promise<R>` | required | Callback executed inside the transaction |
| `transaction` | `TRelationalTransactionOf<DS>` | none | Existing transaction handle to join |
| `transactionOptions` | `TRelationalTransactionOptionsOf<DS>` | none | Options used when starting an owned handle, see [`beginTransaction()` options](#begintransaction-options) |

`runInTransaction()` behaves differently depending on whether you pass `transaction`:

| Step | Joined (`transaction` passed) | Owned (no `transaction`) |
| :--- | :--- | :--- |
| Begin | Never | `beginTransaction(transactionOptions)` |
| `transactionOptions` | Ignored (debug log emitted) | Used to begin |
| Commit | Never | After `execute` resolves |
| Rollback | Never | On failure, in its own `try...catch` |

When joined, `runInTransaction()` throws before `execute` runs if the handle is no longer active. The caller that began the transaction stays responsible for committing or rolling it back.

Forward an optional `transaction` parameter so a method works standalone or inside a caller's transaction:

```typescript
import type { IDatabaseTransaction } from '@venizia/ignis-connectors/postgres';
import type { OrderRepository } from '#src/repositories';
import type { TOrderCreate } from '#src/models';

export const createOrder = (opts: {
  orderRepository: OrderRepository;
  data: TOrderCreate;
  transaction?: IDatabaseTransaction;
}) =>
  opts.orderRepository.runInTransaction({
    transaction: opts.transaction,
    execute: async ({ transaction }) =>
      opts.orderRepository.create({ data: opts.data, options: { transaction } }),
  });
```

### If `execute` ends the owned transaction itself

Leave an owned transaction open so `runInTransaction()` can commit it. If `execute` calls `commit()` or `rollback()` directly, `runInTransaction()` does not end it a second time:

| `execute` outcome | What `runInTransaction()` does |
| :--- | :--- |
| Resolves, already committed | Logs warning, returns result, skips second commit |
| Resolves, rolled back or failed | Throws ended-before-commit error, skips rollback |
| Rejects, already ended | Rethrows original error, skips further rollback |

> [!WARNING] Always await manual end calls
> `runInTransaction()` reads transaction state through a `Symbol.for` registry key, so it recognizes IGNIS handles and `TransactionDouble` even across separate package copies. Always `await` any manual `commit()` or `rollback()` inside `execute`, or the state may appear settled before the database finishes. Prefer letting `runInTransaction()` own the transaction lifecycle.

An unrelated custom `ITransaction` implementation without the registry symbol cannot be inspected and reports the ended-before-commit error even after a successful commit.

## Atomic column updates with `sql`

Use Drizzle's `sql` template on `transaction.connector` inside `runInTransaction()` when the database must compute the new value itself, so two transfers at once do not overwrite each other.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { eq, sql } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const accountTable = pgTable('Account', {
  id: text('id').primaryKey(),
  balance: integer('balance').notNull(),
});

declare const accountRepository: DefaultCRUDRepository<typeof accountTable>;

export async function transferFunds(opts: { fromId: string; toId: string; amount: number }) {
  const { fromId, toId, amount } = opts;

  await accountRepository.runInTransaction({
    execute: async ({ transaction }) => {
      await transaction.connector
        .update(accountTable)
        .set({ balance: sql`${accountTable.balance} - ${amount}` })
        .where(eq(accountTable.id, fromId));

      await transaction.connector
        .update(accountTable)
        .set({ balance: sql`${accountTable.balance} + ${amount}` })
        .where(eq(accountTable.id, toId));
    },
  });
}
```

Queries on `transaction.connector` bypass the model's default filter, `settings.access` row scope, and hidden-property exclusion.

## Manual transactions

Prefer [`runInTransaction()`](#runintransaction). It does everything in this section for you. Call `beginTransaction()` yourself only when one callback cannot hold the whole unit of work.

Pass the handle to each operation through `options.transaction`, and commit at the end. Wrap `rollback()` in its own `try...catch` (see the warning below).

```typescript
import type { ILogger } from '@venizia/ignis-helpers';
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import type { OrderService } from '#src/services';
import type { ProfileRepository, UserRepository } from '#src/repositories';
import type { TProfileCreate, TUserCreate } from '#src/models';

export async function registerUser(opts: {
  userRepository: UserRepository;
  profileRepository: ProfileRepository;
  orderService: OrderService;
  logger: ILogger;
  userData: TUserCreate;
  profileData: TProfileCreate;
}) {
  const { userRepository, profileRepository, orderService, logger, userData, profileData } = opts;

  const tx = await userRepository.beginTransaction({
    isolationLevel: IsolationLevels.SERIALIZABLE,
  });

  try {
    const { data: user } = await userRepository.create({
      data: userData,
      options: { transaction: tx },
    });

    await profileRepository.create({
      data: { userId: user.id, ...profileData },
      options: { transaction: tx },
    });

    await orderService.createInitialOrder({ userId: user.id, transaction: tx });

    await tx.commit();
    return user;
  } catch (error) {
    try {
      await tx.rollback();
    } catch (rollbackError) {
      logger.error('Rollback failed | %s', rollbackError);
    }

    throw error;
  }
}
```

> [!WARNING] `commit()` and `rollback()` throw on failure
> A failed `COMMIT` throws instead of resolving, destroys the connection where the driver supports it (`pg` destroys it; `postgres-js` returns it to the pool), and sets the transaction state to `FAILED`. Calling `rollback()` is a silent no-op only when the transaction already ended in `FAILED`. Always nest `rollback()` in its own `try...catch` so a failed rollback or an already-ended handle never replaces the original error.

When `COMMIT` responds with command tag `ROLLBACK`, `CommitOutcome.assertCommitted()` throws `TransactionErrors.COMMIT_ROLLED_BACK` (HTTP 500, `core.database.commit_rolled_back`), destroys the connection, and marks the transaction `FAILED`. This happens when an earlier statement failed inside the transaction and the database aborted it before commit.

See [Postgres Drivers & Supabase](./postgres-drivers) for the driver destroy asymmetry between `node-postgres` and `postgres-js`.

### `beginTransaction()` options

| Option | Engine | Type | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `isolationLevel` | Postgres | `TIsolationLevel` | `'READ COMMITTED'` | Isolation level for `BEGIN` |
| `beginMode` | SQLite | `TSqliteBeginMode` | `'IMMEDIATE'` | Locking mode for `BEGIN` |

Passing `isolationLevel` to a SQLite datasource throws HTTP 501 (`core.not_supported`) naming the valid `beginMode` values (`DEFERRED`, `IMMEDIATE`, `EXCLUSIVE`).

## Transaction object

`BaseRelationalDataSource.beginTransaction()` returns an `IRelationalTransaction`. Engine subclasses narrow that handle:

- `BasePostgresDataSource.beginTransaction()` returns `IDatabaseTransaction`, adding `isolationLevel`.
- `BaseSqliteDataSource.beginTransaction()` returns `ISqliteTransaction`, adding `beginMode`.

| Member | Type | Description |
| :--- | :--- | :--- |
| `connector` | `TConnector` | Drizzle connector bound to the dedicated connection |
| `isolationLevel` | `TIsolationLevel` | Postgres only: resolved isolation level |
| `beginMode` | `TSqliteBeginMode` | SQLite only: resolved `BEGIN` locking mode |
| `isActive` | `boolean` | `true` while state is `ACTIVE` |
| `commit()` | `Promise<void>` | Commits and releases; throws and destroys on failure |
| `rollback()` | `Promise<void>` | Rolls back and releases; throws and destroys on failure |

### Second-end rules

`TransactionLifecycle.end()` enforces strict state transitions:

- Calling `commit()` on any ended transaction (`COMMITTED`, `ROLLED_BACK`, or `FAILED`) throws `[Transaction][commit] Transaction already ended`.
- Calling `rollback()` on a `COMMITTED` or `ROLLED_BACK` transaction throws `[Transaction][rollback] Transaction already ended`.
- Calling `rollback()` on a `FAILED` transaction is a silent no-op because the transaction is already torn down.

Nest `rollback()` in its own `try...catch`; see [Manual transactions](#manual-transactions).

## Isolation levels (PostgreSQL)

PostgreSQL datasources validate `isolationLevel` against `IsolationLevels` before building the `BEGIN` statement:

| Level | Description | Use case |
| :--- | :--- | :--- |
| `READ COMMITTED` | Default. Sees data committed before each query | General operations; prevents dirty reads |
| `REPEATABLE READ` | Sees a snapshot from the transaction start | Reports and consistent multi-query reads |
| `SERIALIZABLE` | Strictest level; emulates serial execution | Financial writes and strict invariants |

A string literal (`'SERIALIZABLE'`) works too. A value typed `string` does not compile; one that reaches the database through the neutral type is refused at runtime with an error listing the three levels.

`READ UNCOMMITTED` is not accepted because PostgreSQL treats it as `READ COMMITTED`.

Under `SERIALIZABLE`, any statement can fail with a serialization failure (SQLSTATE `40001`), `COMMIT` included. Run the whole unit again in a new transaction.

## Service and controller patterns

Accept an optional `transaction` parameter in service methods and forward it to every repository call:

```typescript
import { BaseService, BindingKey, inject } from '@venizia/ignis';
import type { IDatabaseTransaction } from '@venizia/ignis-connectors/postgres';
import type { OrderItemRepository, OrderRepository } from '#src/repositories';
import type { TOrderCreate, TOrderItemCreate } from '#src/models';

export class OrderService extends BaseService {
  constructor(
    @inject({ key: BindingKey.build<OrderRepository>({ key: 'repositories.OrderRepository' }) })
    private _orderRepository: OrderRepository,
    @inject({
      key: BindingKey.build<OrderItemRepository>({ key: 'repositories.OrderItemRepository' }),
    })
    private _orderItemRepository: OrderItemRepository,
  ) {
    super({ scope: OrderService.name });
  }

  async createOrderWithItems(opts: {
    orderData: TOrderCreate;
    items: TOrderItemCreate[];
    transaction?: IDatabaseTransaction;
  }) {
    const { orderData, items, transaction } = opts;

    const { data: order } = await this._orderRepository.create({
      data: orderData,
      options: { transaction },
    });

    for (const item of items) {
      await this._orderItemRepository.create({
        data: { ...item, orderId: order.id },
        options: { transaction },
      });
    }

    return order;
  }
}
```

Start and end the transaction at the HTTP handler boundary with `runInTransaction()`:

```typescript
import {
  BaseRESTController,
  BindingKey,
  controller,
  inject,
  post,
  type TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import type { OrderRepository } from '#src/repositories';
import type { OrderService } from '#src/services';
import type { TOrderCreate, TOrderItemCreate } from '#src/models';
import { OrderRoutes } from '#src/routes';

@controller({ path: '/orders' })
export class OrderController extends BaseRESTController {
  constructor(
    @inject({ key: BindingKey.build<OrderRepository>({ key: 'repositories.OrderRepository' }) })
    private _orderRepository: OrderRepository,
    @inject({ key: BindingKey.build<OrderService>({ key: 'services.OrderService' }) })
    private _orderService: OrderService,
  ) {
    super({ scope: OrderController.name });
  }

  @post({ configs: OrderRoutes.CREATE })
  async createOrder(context: TRouteContext) {
    const body = context.req.valid<{ order: TOrderCreate; items: TOrderItemCreate[] }>('json');

    const order = await this._orderRepository.runInTransaction({
      transactionOptions: { isolationLevel: IsolationLevels.SERIALIZABLE },
      execute: ({ transaction }) =>
        this._orderService.createOrderWithItems({
          orderData: body.order,
          items: body.items,
          transaction,
        }),
    });

    return context.json(order, HTTP.ResultCodes.RS_2.Created);
  }
}
```

## How transactions work internally

Every repository method on `RelationalBaseRepository` awaits `acquireConnector()`, which ensures a deferred-open datasource is open and then delegates to `resolveConnector()`. When a transaction is passed, `resolveConnector()` validates that it is active and relational before returning its connection-scoped connector.

```typescript
import { AbstractRelationalDataSource } from '@venizia/ignis-connectors/relational';
import { getError } from '@venizia/ignis-helpers';
import type { ITransaction } from '@venizia/ignis-kernel';

// Inside RelationalBaseRepository (simplified)
protected async acquireConnector(opts?: { transaction?: ITransaction }) {
  await this.dataSource.ensureOpen?.();
  return this.resolveConnector(opts);
}

protected resolveConnector(opts?: { transaction?: ITransaction }) {
  const { transaction } = opts ?? {};

  if (!transaction) {
    return this.dataSource.getConnector();
  }

  if (!transaction.isActive) {
    throw getError({
      message: `[${this.constructor.name}][resolveConnector] Transaction is no longer active`,
    });
  }

  if (!AbstractRelationalDataSource.isRelationalTransaction(transaction)) {
    throw getError({
      message: `[${this.constructor.name}][resolveConnector] Transaction is not a relational transaction`,
    });
  }

  return transaction.connector;
}
```

See [Repositories Reference](/references/base/repositories/) for more repository transaction methods and options.

## Best practices

1. **Prefer `runInTransaction()`** for owned transactions so commit, rollback, and error preservation stay in one place.
2. **Nest manual `rollback()` calls** in their own `try...catch`; see [Manual transactions](#manual-transactions).
3. **Keep transactions short** to avoid exhausting pool connections or holding SQLite's single writer slot.
4. **Pass `transaction` explicitly** to every service and repository call that must participate in the atomic unit.

## See also

- **Related concepts:**
  - [Repositories](/guides/core-concepts/persistent/repositories): Repository transaction API
  - [Services](/guides/core-concepts/services): Coordinating transactional operations
  - [Controllers](/guides/core-concepts/rest-controllers): Starting transactions in HTTP handlers
  - [DataSources](/guides/core-concepts/persistent/datasources): Database connections and deferred open
- **References:**
  - [Repositories API](/references/base/repositories/): Transaction methods and options
  - [DataSources overview](/references/base/datasources): Connection and driver overview
  - [DataSources full reference](/references/base/datasources-reference#transaction-support): Transaction architecture
- **Tutorials & best practices:**
  - [E-commerce API](/guides/tutorials/ecommerce-api): Order creation with transactions
  - [Data Modeling](/best-practices/data-modeling): Transaction design patterns
  - [Common Pitfalls](/best-practices/common-pitfalls): Transaction anti-patterns
- **External resources:**
  - [PostgreSQL Transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html)
  - [PostgreSQL Isolation Levels](https://www.postgresql.org/docs/current/transaction-iso.html)
