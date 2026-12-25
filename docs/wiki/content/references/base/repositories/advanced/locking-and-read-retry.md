---
title: Locking and Read Retry
description: Pessimistic row-level locking on PostgreSQL and replica-lag read retry across repositories
difficulty: intermediate
---

# Locking and Read Retry

Use row-level locking to guard concurrent read-modify-write sequences inside a transaction. Use read retry to wait out replica lag after a write behind a replicated pool. For `ExtraOptions`, see [Advanced Repository Features](../advanced).

## Row-level locking

Acquire PostgreSQL pessimistic locks (`SELECT ... FOR ...`) by passing `options.lock` with an active `options.transaction`:

```typescript
import { LockStrengths } from '@venizia/ignis';

await itemRepository.runInTransaction({
  execute: async ({ transaction }) => {
    const item = await itemRepository.findOne({
      filter: { where: { id: 123 } },
      options: {
        transaction,
        lock: { strength: LockStrengths.UPDATE },
      },
    });

    if (!item) {
      return;
    }

    await itemRepository.updateById({
      id: item.id,
      data: { quantity: item.quantity - 1 },
      options: { transaction },
    });
  },
});
```

Supported on `find`, `findOne`, `findById` (delegates to `findOne`), and `findEvery` (forwards `options` to `find`). `count()` and `existsWith()` silently ignore `lock`.

### Lock strengths

| Constant | Literal | SQL clause | Use case |
|---|---|---|---|
| `LockStrengths.UPDATE` | `'update'` | `FOR UPDATE` | Exclusive write lock |
| `LockStrengths.NO_KEY_UPDATE` | `'no key update'` | `FOR NO KEY UPDATE` | Exclusive; allows `FOR KEY SHARE` |
| `LockStrengths.SHARE` | `'share'` | `FOR SHARE` | Shared read lock; blocks writes |
| `LockStrengths.KEY_SHARE` | `'key share'` | `FOR KEY SHARE` | Blocks key changes only |

### Wait behavior (`lock.config`)

| Config | Default | SQL clause | Behavior |
|---|---|---|---|
| omitted | `{}` | none | Waits until lock releases |
| `{ noWait: true }` | unset | `NOWAIT` | Throws immediately if locked |
| `{ skipLocked: true }` | unset | `SKIP LOCKED` | Skips locked rows |

`noWait` and `skipLocked` are mutually exclusive at the type level.

### Rules and SQLite

- **Transaction required:** throws `[<Repo>][validateLockOptions] Row-level locking requires a transaction`.
- **No `fields` or `include`:** row locks run only on the Core API path. Caller `fields` or `include` throws `[<Repo>][validateLockOptions] Row-level locking is incompatible with Query API`.
- **Default filters:** locked `findOne` / `findById` ignore default `fields` and `include` and read whole rows (keeping default `where` and `settings.access`). Locked `find` refuses default `fields` or `include`.
- **SQLite:** throws HTTP `501` (`core.not_supported`, `Row-level locking (SELECT ... FOR UPDATE)`). Use a `BEGIN IMMEDIATE` write transaction instead.

## Read retry (replica lag)

Pass `options.retry` on `find`, `findOne`, or `findById` to re-read with backoff until a predicate passes. Lives on `AbstractRepository`, so PostgreSQL, SQLite, and search repositories share it.

```typescript
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Statuses } from '@venizia/ignis-kernel/statuses';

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
        return result?.status === Statuses.CONFIRMED;
      },
    },
  },
});
```

### `IReadRetryOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `maxAttempts` | `number` | `3` | Total reads including first; `< 1` or `NaN` throws |
| `until` | `(result) => boolean` | per verb | Return `true` to stop |
| `maxTotal` | `IDuration` | unlimited | Budget for starting new attempts |
| `backoff` | `IRetryBackoffOptions` | exponential, 50 ms to 500 ms, equal jitter | Wait strategy between attempts |
| `signal` | `AbortSignal` | `undefined` | Cancels sleeps and stops loop |

Repository default `backoff`: `strategy: RetryBackoffStrategies.EXPONENTIAL`, `initialDelay: { value: 50, unit: DurationUnits.MILLISECOND }`, `maxDelay: { value: 500, unit: DurationUnits.MILLISECOND }`, `jitter: RetryJitterModes.EQUAL`.

Old `*Ms` names (`maxTotalMs`, `initialDelayMs`, `maxDelayMs`, `scheduleMs`) are rejected by TypeScript and silently ignored in plain JavaScript. Use `IDuration` with `DurationUnits`.

### Default `until` predicates

| Verb | Stops when |
|---|---|
| `findOne`, `findById` | Result is not `null` or `undefined` |
| `find` | Array is non-empty |
| `find` with `shouldQueryRange: true` | `data` is non-empty |

> [!WARNING] Empty results on find
> `find` retries on an empty array by default. Pass a custom `until` predicate or omit `retry` when zero rows is valid.

### Rules

- Database errors throw immediately without retrying.
- Exhausting `maxAttempts` or `maxTotal` returns the last result without throwing.
- Skipped whenever `options.transaction` is set (transactions route to the primary).
- `maxTotal` stops new attempts from starting; it does not abort an in-flight read.
- On `SoftDeletableRepository.findById`, `isStrict: true` runs after `retry` finishes.
- `retry` on a write verb is a compile error.

## See also

- [Repositories](../)
- [SoftDeletableRepository](../soft-deletable#findbyid-with-isstrict)
- [Retry utility](/references/utilities/retry)
