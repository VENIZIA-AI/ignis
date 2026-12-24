---
title: Transactions
description: Save several database changes together or not at all, across repositories and services, with runInTransaction
difficulty: intermediate
---

# Transactions

A transaction groups several repository and service operations into one unit: all of them are saved, or none. Use `runInTransaction()`, and pass its `transaction` to every operation through the `options` parameter so they share one database connection.

> [!NOTE] Relational capability only
> `BaseRelationalDataSource` (PostgreSQL and SQLite) opens real transactions. `DataSourceRoot` and search datasources report `getCapabilities().transactions === false`, and their `beginTransaction()` throws HTTP 501 (`core.not_supported`). See [Connectors](/references/base/connectors).

## runInTransaction

Pass a callback to `runInTransaction()`. It begins a transaction, commits when the callback resolves, and rolls back when it throws, rethrowing the original error.

```typescript
import type { TOrderCreate, TOrderItemCreate } from '#src/models';
import type { OrderItemRepository, OrderRepository } from '#src/repositories';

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
| `transaction` | `TRelationalTransactionOf<DS>` | `undefined` | Existing transaction handle to join |
| `transactionOptions` | `TRelationalTransactionOptionsOf<DS>` | `undefined` | Options used when starting an owned handle, see [`beginTransaction()` options](#begintransaction-options) |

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
import type { TOrderCreate } from '#src/models';
import type { OrderRepository } from '#src/repositories';
import type { IDatabaseTransaction } from '@venizia/ignis-connectors/postgres';

export const createOrder = (opts: {
  orderRepository: OrderRepository;
  data: TOrderCreate;
  transaction?: IDatabaseTransaction;
}) => {
  return opts.orderRepository.runInTransaction({
    transaction: opts.transaction,
    execute: async ({ transaction }) => {
      return opts.orderRepository.create({ data: opts.data, options: { transaction } });
    },
  });
};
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

Use Drizzle's `sql` template on `transaction.connector` inside `runInTransaction()` when the database must compute the new value itself, so two concurrent transfers do not overwrite each other.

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

> [!WARNING] Direct connector queries bypass model guards
> Queries on `transaction.connector` bypass the model's default filter, `settings.access` row scope, and hidden-property exclusion.

## Manual transactions

Prefer [`runInTransaction()`](#runintransaction). Call `beginTransaction()` yourself only when one callback cannot hold the whole unit of work. Pass the handle through `options.transaction`, commit at the end, and nest `rollback()` in its own `try...catch`.

```typescript
import type { TProfileCreate, TUserCreate } from '#src/models';
import type { ProfileRepository, UserRepository } from '#src/repositories';
import type { OrderService } from '#src/services';
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import type { ILogger } from '@venizia/ignis-helpers';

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

> [!WARNING] commit() and rollback() throw on failure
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

`BaseRelationalDataSource.beginTransaction()` returns an `IRelationalTransaction`, narrowed to `IDatabaseTransaction` (Postgres, adding `isolationLevel`) or `ISqliteTransaction` (SQLite, adding `beginMode`):

| Member | Type | Description |
| :--- | :--- | :--- |
| `connector` | `TConnector` | Drizzle connector bound to the dedicated connection |
| `isolationLevel` | `TIsolationLevel` | Postgres only: resolved isolation level |
| `beginMode` | `TSqliteBeginMode` | SQLite only: resolved `BEGIN` locking mode |
| `isActive` | `boolean` | `true` while state is `ACTIVE` |
| `commit()` | `Promise<void>` | Commits and releases; throws and destroys on failure |
| `rollback()` | `Promise<void>` | Rolls back and releases; throws and destroys on failure |

Passing an ended or non-relational transaction handle to a repository throws `[<Repo>][resolveConnector] Transaction is no longer active` or `Transaction is not a relational transaction`.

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

String literals such as `'SERIALIZABLE'` work too; an untyped `string` is refused at runtime with an error listing the three levels. `READ UNCOMMITTED` is not accepted because PostgreSQL treats it as `READ COMMITTED`.

Under `SERIALIZABLE`, any statement (including `COMMIT`) can fail with SQLSTATE `40001`. Retry the whole unit in a new transaction.

## Service and controller patterns

Accept an optional `transaction` parameter in service methods and forward it to every repository call:

```typescript
import type { TOrderCreate, TOrderItemCreate } from '#src/models';
import { OrderItemRepository, OrderRepository } from '#src/repositories';
import { BaseService, inject, service } from '@venizia/ignis';
import type { IDatabaseTransaction } from '@venizia/ignis-connectors/postgres';

@service()
export class OrderService extends BaseService {
  constructor(
    @inject({ target: OrderRepository })
    private _orderRepository: OrderRepository,
    @inject({ target: OrderItemRepository })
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

Start and end the transaction at the HTTP handler boundary with `runInTransaction()`. Configure `authenticate` and `authorize` on `OrderRoutes.CREATE` (routes without `authenticate` are public, and `authenticate` alone allows any signed-in user):

```typescript
import { OrderRepository } from '#src/repositories';
import { OrderRoutes } from '#src/routes';
import { OrderService } from '#src/services';
import { BaseRESTController, controller, inject, post } from '@venizia/ignis';
import type { TContextOf } from '@venizia/ignis';
import { IsolationLevels } from '@venizia/ignis-connectors/postgres';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/orders' })
export class OrderController extends BaseRESTController {
  constructor(
    @inject({ target: OrderRepository })
    private _orderRepository: OrderRepository,
    @inject({ target: OrderService })
    private _orderService: OrderService,
  ) {
    super({ scope: OrderController.name });
  }

  override binding(): void {}

  @post({ configs: OrderRoutes.CREATE })
  async createOrder(context: TContextOf<typeof OrderRoutes.CREATE>) {
    const body = context.req.valid('json');

    const order = await this._orderRepository.runInTransaction({
      transactionOptions: { isolationLevel: IsolationLevels.SERIALIZABLE },
      execute: ({ transaction }) => {
        return this._orderService.createOrderWithItems({
          orderData: body.order,
          items: body.items,
          transaction,
        });
      },
    });

    return context.json(order, HTTP.ResultCodes.RS_2.Created);
  }
}
```

Keep transactions short to avoid exhausting pool connections or holding SQLite's single writer slot.

## See also

- [Repositories Reference](/references/base/repositories/) - repository transaction methods and options
- [Postgres Drivers & Supabase](./postgres-drivers) - driver connection destroy behavior
- [DataSources](/references/base/datasources) - connection and deferred-open overview
