---
title: Retry
description: Backoff-driven retries for thrown errors (Retry.run) and stale results (Retry.until)
difficulty: intermediate
---

# Retry

`Retry.run` retries when a call **throws**. `Retry.until` retries when a call **succeeds** but its result does not satisfy a predicate yet.

Import `Retry`, `RetryBackoffStrategies`, `RetryJitterModes`, `IRetryBackoffOptions`, and `IRetryContext` from `@venizia/ignis-helpers/core` (browser-pure) or `@venizia/ignis-helpers`. `RetryDefaults` is exported from `@venizia/ignis-helpers`.

## Quick Example

```typescript
import { DurationUnits } from '@venizia/ignis-helpers';
import { Retry } from '@venizia/ignis-helpers/core';
import { Statuses } from '@venizia/ignis-kernel/statuses';

// Retry when execution throws
const data = await Retry.run({
  operation: 'fetch-remote-config',
  execution: ({ signal }) => {
    return fetchConfig({ signal });
  },
  perAttemptTimeout: { value: 3, unit: DurationUnits.SECOND },
  maxAttempts: 5,
});

// Retry while the result is stale
const order = await Retry.until({
  operation: 'wait-for-paid-order',
  execution: () => {
    return orderRepository.findById({ id: orderId });
  },
  until: (result) => {
    return result?.status === Statuses.CONFIRMED;
  },
  maxAttempts: 5,
});
```

Only wrap idempotent operations.

| Method | Retries when | On exhaustion | Thrown errors |
| --- | --- | --- | --- |
| `Retry.run` | `execution` throws | Logs `warn` (if `logger` set) and rethrows last error | Retried unless `shouldRetry` returns `false` |
| `Retry.until` | `until(result)` returns `false` | Logs `warn` (if `logger` set) and returns last stale result | Never retried; propagated immediately |

## `Retry.run` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `operation` | `string` | required | Label used in logs and error messages. |
| `execution` | `(context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>` | required | Work to run (1-based `attempt`). |
| `maxAttempts` | `number` | `3` | Values `< 1` throw before attempt 1. |
| `maxTotal` | `IDuration` | `undefined` | Total budget across attempts and sleeps; unlimited when omitted. Old `maxTotalMs` is refused at compile time. |
| `perAttemptTimeout` | `IDuration` | `undefined` | Per-attempt timeout, clamped to remaining `maxTotal`. Old `perAttemptTimeoutMs` is refused at compile time. |
| `backoff` | `IRetryBackoffOptions` | exponential, 250 ms to 30 s, full jitter | Validated before attempt 1. |
| `shouldRetry` | `(context: IRetryContext) => TValueOrPromise<boolean>` | retry all errors | Return `false` to rethrow immediately. |
| `getDelay` | `(context: IRetryContext) => IDuration \| undefined` | `undefined` | Minimum wait before the next attempt (floor: `Math.max(backoffDelay, asked)`). Old `getDelayMs` is refused at compile time. |
| `onRetry` | `(context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>` | `undefined` | Awaited before sleeping for the next attempt. |
| `signal` | `AbortSignal` | `undefined` | Checked before each attempt and wakes sleeps early; passed into `execution`. |
| `logger` | `ILogger` | `undefined` | Logs retries at `debug` and exhaustion at `warn` via `logger.for('Retry.run')`. |

`IRetryContext` is `{ attempt: number; error: unknown; elapsed: IDuration }`.

- A timed-out `execution` keeps running unless it honors `signal` itself.
- `getDelay` participates in the `deadline` check, so a floor past `maxTotal` ends retries without sleeping.
- If `maxTotal` expires before attempt 1 runs, `Retry.run` throws `[Retry.run][<operation>] Time budget exhausted before any attempt ran | maxTotal: <json>`.

## `Retry.until` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `operation` | `string` | required | Label used in logs and error messages. |
| `execution` | `(context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>` | required | Read or poll to run (1-based `attempt`). |
| `until` | `(result: T) => boolean` | required | Return `true` to stop and return `result`. |
| `maxAttempts` | `number` | `3` | Values not `>= 1` (including `NaN`) throw before attempt 1. |
| `maxTotal` | `IDuration` | `undefined` | Bounds when a new attempt may start; never interrupts an in-flight call. `0` allows 1 attempt and no retries. |
| `backoff` | `IRetryBackoffOptions` | exponential, 250 ms to 30 s, full jitter | Validated before attempt 1 so a bad config never discards a fetched result. |
| `signal` | `AbortSignal` | `undefined` | Checked before each attempt and during sleeps; abort rejects the call. |
| `logger` | `ILogger` | `undefined` | Logs unmet predicates at `debug` and exhaustion at `warn` via `logger.for('Retry.until')`. |

Fractional `maxAttempts` stops when `attempt + 1 > maxAttempts` (no attempt past its whole part).

## Backoff and Jitter

`IRetryBackoffOptions` rejects old `*Ms` keys (`initialDelayMs`, `maxDelayMs`, `scheduleMs`) at compile time.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `strategy` | `TRetryBackoffStrategy` | `'exponential'` | `'fixed'`: `initialDelay`. `'linear'`: `initialDelay * N`. `'exponential'`: `initialDelay * multiplier ** (N - 1)`. `'schedule'`: `schedule[min(N - 1, length - 1)]`. |
| `initialDelay` | `IDuration` | `250 ms` (`RetryDefaults.INITIAL_DELAY`) | Base delay. |
| `multiplier` | `number` | `2` | Exponential factor; ignored by other strategies. |
| `maxDelay` | `IDuration` | `30 s` (`RetryDefaults.MAX_DELAY`) | Cap applied **before** jitter. |
| `schedule` | `readonly IDuration[]` | `[]` | Must be non-empty when `strategy` is `'schedule'`; last entry repeats. |
| `jitter` | `TRetryJitterMode` | `'full'` | `'none'`: as-is. `'full'`: `[0, delay)`. `'equal'`: `[delay / 2, delay)`. |

> [!NOTE] Repository read-retry uses tighter defaults
> `Retry` defaults (250 ms to 30 s) fit network calls. The repository `retry` option overrides them with tighter bounds; see [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag).

## Helpers and Errors

- **`Retry.isTimeout(error: unknown): boolean`** - Returns `true` for per-attempt timeouts from `Retry.run` and timeouts from `Execution.withTimeout`. Both attach `Symbol.for('@venizia/ignis-helpers:retry-timeout')`. Returns `false` for task errors.
- **`Retry.delayOf(opts: { attempt: number; backoff?: IRetryBackoffOptions }): number`** - Returns jittered delay in ms for 1-based `attempt`. Never returns `NaN` (`NaN` or non-positive delays return `0`). Throws on invalid strategy, jitter, empty schedule, or invalid duration.

Validation and runtime error messages:

- `[Retry.run][<operation>] maxAttempts must be >= 1 | Got: <n>`
- `[Retry.until][<operation>] maxAttempts must be >= 1 | Got: <n>`
- `[Retry.delayOf] Unknown backoff strategy '<strategy>' | Expected one of: fixed, linear, exponential, schedule`
- `[Retry.delayOf] Unknown jitter mode '<jitter>' | Expected one of: none, full, equal`
- `[Retry.delayOf] strategy SCHEDULE requires a non-empty backoff.schedule`
- `[Retry.run][<operation>] Timed out after <ms>ms` (marked for `Retry.isTimeout`)
- `[Retry.run][<operation>] Aborted | Reason: <reason>` / `[Retry.run][<operation>] Aborted during backoff | Reason: <reason>`

## See also

- [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag) - Repository `retry` option built on `Retry.until`.
- [Execution](./promise.md) - `Execution.withTimeout()` and `Execution.sleep()`.
- [Duration](./duration.md) - `IDuration` units and conversion.
