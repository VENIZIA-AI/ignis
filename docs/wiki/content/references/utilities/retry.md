---
title: Retry
description: Backoff-driven retry helpers on Retry - Retry.run retries on errors, Retry.until retries until a result satisfies a predicate
difficulty: intermediate
---

# Retry

`Retry` provides two backoff-driven retry helpers: `Retry.run` retries when a call **throws**, and `Retry.until` retries when a call **succeeds** but its result does not yet satisfy a condition.

## Quick Example

```typescript
import { Retry } from '@venizia/ignis-helpers/core';

// Retries because the call threw
const data = await Retry.run({
  operation: 'fetch-remote-config',
  execution: () => {
    return fetchConfig();
  },
  maxAttempts: 5,
});

// Retries because the result is not yet what we want
const order = await Retry.until({
  operation: 'wait-for-paid-order',
  execution: () => {
    return orderRepository.findById({ id: orderId });
  },
  until: (result) => {
    return result?.status === 'PAID';
  },
  maxAttempts: 5,
});
```

> [!TIP] Browser-pure export
> `Retry`, `RetryBackoffStrategies`, `RetryJitterModes`, `IRetryBackoffOptions`, and `IRetryContext` are exported from `@venizia/ignis-helpers/core` as well as `@venizia/ignis-helpers`. `RetryDefaults` is exported from `@venizia/ignis-helpers`.

## Choosing Between `run` and `until`

| Method | Retries when | On exhaustion | Typical use |
| --- | --- | --- | --- |
| `Retry.run` | `execution` throws | Logs `warn` (if `logger` given) and rethrows last error. | Flaky network calls, connection setup. |
| `Retry.until` | `until(result)` returns `false` | Logs `warn` (if `logger` given) and returns last stale result. | Polling for read-after-write consistency or job status. |

`Retry.until` backs the repository [`retry` option](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag). Only wrap idempotent operations.

## `Retry.run` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `operation` | `string` | required | Operation label used in logs and error messages. |
| `execution` | `(context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>` | required | Work to execute (1-based `attempt`). |
| `maxAttempts` | `number` | `3` | Maximum attempts; values `< 1` throw before any attempt runs. |
| `maxTotal` | `IDuration` | `undefined` | Total budget across attempts and sleeps; unlimited when omitted. Old key `maxTotalMs` is rejected at compile time. |
| `perAttemptTimeout` | `IDuration` | `undefined` | Per-attempt timeout (clamped to remaining `maxTotal`). Old key `perAttemptTimeoutMs` is rejected at compile time. |
| `backoff` | `IRetryBackoffOptions` | exponential, 250 ms to 30 s, full jitter | Backoff and jitter settings; validated before attempt 1. |
| `shouldRetry` | `(context: IRetryContext) => TValueOrPromise<boolean>` | retry all errors | Return `false` to stop retrying and rethrow `context.error` immediately (for example, `400` errors). |
| `getDelay` | `(context: IRetryContext) => IDuration \| undefined` | `undefined` | Minimum wait before next attempt (such as a server `Retry-After` header). Acts as a floor: `Math.max(backoffDelay, asked)`. Old key `getDelayMs` is rejected at compile time. |
| `onRetry` | `(context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>` | `undefined` | Hook awaited before sleeping for the next attempt. |
| `signal` | `AbortSignal` | `undefined` | Checked before each attempt and wakes up backoff sleeps early; passed into `execution`. |
| `logger` | `ILogger` | `undefined` | Logs retries at `debug` and exhaustion at `warn` via `logger.for('Retry.run')`. |

`IRetryContext` is `{ attempt: number; error: unknown; elapsed: IDuration }`.

- Because JavaScript promises cannot be cancelled externally, a timed-out `execution` keeps running unless it honors `signal` itself.
- If `maxTotal` expires before the first attempt runs, `Retry.run` throws `[Retry.run][<operation>] Time budget exhausted before any attempt ran | maxTotal: <json>`.
- If `signal` aborts before an attempt or during backoff sleep, `Retry.run` throws `[Retry.run][<operation>] Aborted | Reason: ...` or `[Retry.run][<operation>] Aborted during backoff | Reason: ...`.

## `Retry.until` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `operation` | `string` | required | Operation label used in logs and error messages. |
| `execution` | `(context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>` | required | Read/poll to execute (1-based `attempt`). |
| `until` | `(result: T) => boolean` | required | Return `true` to stop and return `result`. |
| `maxAttempts` | `number` | `3` | Maximum attempts; values not `>= 1` (including `NaN`) throw before attempt 1. |
| `maxTotal` | `IDuration` | `undefined` | Bounds when a new attempt may start; never interrupts an in-flight call. A budget of `0` allows 1 attempt and no retries; a negative or non-numeric value throws. |
| `backoff` | `IRetryBackoffOptions` | exponential, 250 ms to 30 s, full jitter | Validated before attempt 1 so a bad backoff never discards a fetched result. |
| `signal` | `AbortSignal` | `undefined` | Checked before each attempt and during backoff sleeps; an aborted signal rejects the call. |
| `logger` | `ILogger` | `undefined` | Logs unmet predicates at `debug` and exhaustion at `warn` via `logger.for('Retry.until')`. |

Thrown errors inside `Retry.until` are never retried and propagate immediately. Fractional `maxAttempts` allows no attempt past its whole part (`attempt + 1 > maxAttempts`).

## Backoff and Jitter

`IRetryBackoffOptions` (all fields optional; old `*Ms` keys are rejected at compile time):

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `strategy` | `TRetryBackoffStrategy` | `RetryBackoffStrategies.EXPONENTIAL` (`'exponential'`) | Delay growth formula (`'fixed'`, `'linear'`, `'exponential'`, `'schedule'`). |
| `initialDelay` | `IDuration` | `{ value: 250, unit: 'millisecond' }` | Base delay (`RetryDefaults.INITIAL_DELAY`). |
| `multiplier` | `number` | `2` | Exponential growth factor; ignored by other strategies. |
| `maxDelay` | `IDuration` | `{ value: 30, unit: 'second' }` | Upper cap applied before jitter (`RetryDefaults.MAX_DELAY`). |
| `schedule` | `readonly IDuration[]` | `[]` | Required and non-empty when `strategy` is `'schedule'`; the last entry repeats. |
| `jitter` | `TRetryJitterMode` | `RetryJitterModes.FULL` (`'full'`) | Randomness applied to the capped delay (`'none'`, `'full'`, `'equal'`). |

| Strategy | Formula for 1-based attempt `N` |
| --- | --- |
| `fixed` | `initialDelay` |
| `linear` | `initialDelay * N` |
| `exponential` | `initialDelay * multiplier ** (N - 1)` |
| `schedule` | `schedule[min(N - 1, schedule.length - 1)]` |

| Jitter | Effect |
| --- | --- |
| `none` | Delay used as-is. |
| `full` | `Math.floor(Math.random() * delay)` (uniform in `[0, delay)`). |
| `equal` | `Math.floor(delay / 2 + Math.random() * (delay / 2))` (in `[delay / 2, delay)`). |

> [!NOTE] Default differences
> `Retry`'s defaults (250 ms initial, 30 s cap) suit network calls. The repository `retry` option uses tighter defaults (50 ms up to 500 ms); see [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag).

## Other Methods and Errors

| Method | Signature | Behavior |
| --- | --- | --- |
| `Retry.isTimeout` | `isTimeout(error: unknown): boolean` | Returns `true` only for per-attempt timeouts raised by `Retry.run` (checks `Symbol.for('@venizia/ignis-helpers:retry-timeout')`). Returns `false` for `Execution.withTimeout` errors and task errors. |
| `Retry.delayOf` | `delayOf(opts: { attempt: number; backoff?: IRetryBackoffOptions }): number` | Returns the jittered delay in milliseconds for 1-based `attempt`. Never returns `NaN`: a `multiplier` that yields `NaN` or any non-positive delay returns `0`. A refused duration throws, naming the option. |

Common validation errors thrown before any attempt runs:

- `[Retry.run][<operation>] maxAttempts must be >= 1 | Got: <n>`
- `[Retry.until][<operation>] maxAttempts must be >= 1 | Got: <n>`
- `[Retry.delayOf] Unknown backoff strategy '<strategy>' | Expected one of: fixed, linear, exponential, schedule`
- `[Retry.delayOf] Unknown jitter mode '<jitter>' | Expected one of: none, full, equal`
- `[Retry.delayOf] strategy SCHEDULE requires a non-empty backoff.schedule`
- `[Retry.run][<operation>] Timed out after <ms>ms` (marked for `Retry.isTimeout`)

## See Also

- [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag) - Repository `retry` option built on `Retry.until`.
- [Execution](./promise.md) - `Execution.withTimeout()` and `Execution.sleep()`.
- [Duration](./duration.md) - `IDuration` units and conversion.
- [Utilities Overview](/references/utilities/) - All utility classes.
