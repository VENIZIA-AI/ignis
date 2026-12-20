---
title: Locking and Read Retry
description: Pessimistic row-level locking on PostgreSQL and replica-lag read retry across repositories
difficulty: intermediate
---

# Locking and Read Retry

Use row-level locking to guard concurrent read-modify-write sequences inside a transaction. Use read retry to wait out replica lag after a write behind a replicated pool. For the `ExtraOptions` summary, see [Advanced Repository Features](/references/base/repositories/advanced).

## Row-level locking

Acquire PostgreSQL pessimistic locks (`SELECT ... FOR UPDATE` or `FOR SHARE`) by passing `lock` alongside an active `transaction`.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { LockStrengths } from '@venizia/ignis';
import { integer, pgTable } from 'drizzle-orm/pg-core';

const items = pgTable('Item', {
  id: integer('id').primaryKey(),
  quantity: integer('quantity').notNull(),
});
declare const itemRepository: DefaultCRUDRepository<typeof items>;

const tx = await itemRepository.beginTransaction();

try {
  const item = await itemRepository.findOne({
    filter: { where: { id: 123 } },
    options: {
      transaction: tx,
      lock: { strength: LockStrengths.UPDATE },
    },
  });

  if (!item) {
    throw new Error('Item not found');
  }

  await itemRepository.updateById({
    id: item.id,
    data: { quantity: item.quantity - 1 },
    options: { transaction: tx },
  });

  await tx.commit();
} catch (error) {
  await tx.rollback();
  throw error;
}
```

Supported methods are `find`, `findOne`, `findById` (delegates to `findOne`), and `findEvery` (forwards `options` to `find`). `count()` and `existsWith()` silently ignore `lock`: no row is locked and nothing is thrown.

### Lock strengths

Use `LockStrengths` constants or the matching string literals.

| Constant | Literal | SQL clause | Use case |
|---|---|---|---|
| `LockStrengths.UPDATE` | `'update'` | `FOR UPDATE` | Exclusive lock for writes |
| `LockStrengths.NO_KEY_UPDATE` | `'no key update'` | `FOR NO KEY UPDATE` | Exclusive; allows `FOR KEY SHARE` |
| `LockStrengths.SHARE` | `'share'` | `FOR SHARE` | Shared read lock; blocks writes |
| `LockStrengths.KEY_SHARE` | `'key share'` | `FOR KEY SHARE` | Weakest; blocks key changes only |

### Wait behavior

Set `lock.config` (`TLockConfig`) to control behavior when another transaction holds the lock.

| Config | Default | SQL clause | Behavior |
|---|---|---|---|
| omitted | `{}` | none | Waits until lock releases |
| `{ noWait: true }` | unset | `NOWAIT` | Throws immediately if locked |
| `{ skipLocked: true }` | unset | `SKIP LOCKED` | Skips locked rows |

`noWait` and `skipLocked` are mutually exclusive at the type level.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { LockStrengths } from '@venizia/ignis';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const jobs = pgTable('Job', {
  id: integer('id').primaryKey(),
  status: text('status').notNull(),
});
declare const jobRepository: DefaultCRUDRepository<typeof jobs>;

const tx = await jobRepository.beginTransaction();
const batch = await jobRepository.find({
  filter: { where: { status: 'pending' }, limit: 10 },
  options: {
    transaction: tx,
    lock: { strength: LockStrengths.UPDATE, config: { skipLocked: true } },
  },
});
await tx.commit();
```

### Default filters, limits, and SQLite

- **Transaction required:** calling a locked read without `options.transaction` throws `[<Repo>][validateLockOptions] Row-level locking requires a transaction`.
- **No `fields` or `include`:** row locks run only on the Core API path. Caller `fields` or `include` throws `[<Repo>][validateLockOptions] Row-level locking is incompatible with Query API`.
- **Default filter difference:** a locked `findOne` or `findById` ignores the model's default `fields` and `include` and reads whole rows, while keeping default `where` and `settings.access`. A locked `find` refuses default `fields` or `include`.
- **SQLite:** `SqliteQueryExecutor` sets `supportsRowLock = false` and throws HTTP `501` (`core.not_supported`, `Row-level locking (SELECT ... FOR UPDATE)`). Use a `BEGIN IMMEDIATE` write transaction on SQLite instead.

## Read retry (replica lag)

Behind a replicated pool, a read immediately after a write can hit a stale replica. Pass `options.retry` to re-read with backoff until a predicate passes.

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

const orders = pgTable('Order', {
  id: integer('id').primaryKey(),
  status: text('status').notNull(),
});
declare const orderRepository: DefaultCRUDRepository<typeof orders>;

const created = await orderRepository.findById({
  id: 42,
  options: { retry: { maxAttempts: 4 } },
});

const paid = await orderRepository.findById({
  id: 42,
  options: {
    retry: {
      maxTotal: { value: 2, unit: DurationUnits.SECOND },
      backoff: {
        initialDelay: { value: 50, unit: DurationUnits.MILLISECOND },
        maxDelay: { value: 300, unit: DurationUnits.MILLISECOND },
      },
      until: (result) => {
        return result?.status === 'PAID';
      },
    },
  },
});
```

Read retry lives on `AbstractRepository`, so PostgreSQL, SQLite, and search (Typesense, Meilisearch) repositories inherit the same behavior.

### Options (`IReadRetryOptions`)

| Option | Type | Default | Meaning |
|---|---|---|---|
| `maxAttempts` | `number` | `3` | Total reads including first; `< 1` or `NaN` throws |
| `until` | `(result) => boolean` | per verb | Return `true` to stop retrying |
| `maxTotal` | `IDuration` | unlimited | Budget for starting new attempts |
| `backoff` | `IRetryBackoffOptions` | exponential, 50 ms to 500 ms, equal jitter (below) | Wait strategy between attempts |
| `signal` | `AbortSignal` | `undefined` | Cancels loop and rejects on abort |

The repository default `backoff` differs from `Retry.until`'s standalone default:

- `strategy`: `RetryBackoffStrategies.EXPONENTIAL`
- `initialDelay`: `{ value: 50, unit: DurationUnits.MILLISECOND }`
- `maxDelay`: `{ value: 500, unit: DurationUnits.MILLISECOND }`
- `jitter`: `RetryJitterModes.EQUAL`

`maxTotalMs` (and `initialDelayMs`, `maxDelayMs`, `scheduleMs`) is not read: TypeScript refuses it, plain JavaScript silently ignores it. Use `maxTotal` and `IDuration` objects with `DurationUnits`.

### Default `until` predicates

| Verb | Predicate argument | Stops when |
|---|---|---|
| `findOne`, `findById` | `TNullable<R>` | Result is not `null` or `undefined` |
| `find` | `Array<R>` | Array is non-empty |
| `find` with `shouldQueryRange: true` | `{ data: Array<R>; range }` | `data` is non-empty |

> [!WARNING] Empty results on `find`
> `find` retries on an empty array by default. If zero rows is a valid result, pass a custom `until` predicate or omit `retry` so you do not waste all attempts.

### Rules and limits

- **Errors never retry:** database errors throw immediately without waiting.
- **No error on exhaustion:** when `maxAttempts` or `maxTotal` runs out, the last result is returned as-is.
- **Skipped in transactions:** transactions run on the primary, so `retry` is skipped whenever `options.transaction` is set. Locked reads require a transaction and never retry.
- **In-flight calls finish:** `maxTotal` stops new attempts from starting; it does not abort an attempt already running. Pass `signal` to cancel sleeps and stop between attempts.
- **`isStrict` runs last:** on [SoftDeletableRepository.findById](/references/base/repositories/soft-deletable#findbyid-with-isstrict), `isStrict: true` runs after `retry` finishes, so it waits out replica lag before throwing `404`.
- **Read verbs only:** `retry` on a write verb is a compile error.

For standalone retry outside repositories, see [Retry utility](/references/utilities/retry).
