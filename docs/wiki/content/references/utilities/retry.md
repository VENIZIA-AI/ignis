---
title: Retry
description: Backoff-driven retry helpers on Retry - Retry.run retries on errors, Retry.until retries until a result looks right
difficulty: intermediate
lastUpdated: 2026-12-17
---

# Retry

Two retry helpers on `Retry`. One retries when a call **throws**. The other retries when a call **succeeds but the result is not what you want yet**.

## In one example

```typescript
import { Retry } from '@venizia/ignis-helpers';

// Retries because the call THREW
const data = await Retry.run({
  operation: 'fetch-remote-config',
  execution: () => fetchConfig(),
  maxAttempts: 5,
});

// Retries because the result is not YET what we want
const order = await Retry.until({
  operation: 'wait-for-paid-order',
  execution: () => orderRepository.findById({ id: orderId }),
  until: result => result?.status === 'PAID',
  maxAttempts: 5,
});
```

> [!TIP] Works in the browser
> Import from `@venizia/ignis-helpers/core` instead, and every method above is available - the whole class is part of the browser-pure surface, verified by the repo's purity gate rather than by inspection.
>
> ```typescript
> import { Retry } from '@venizia/ignis-helpers/core';
> ```

## Which one do I need?

| Method | Retries when | Typical use |
|---|---|---|
| `Retry.run` | `execution` throws | Flaky network calls, connection setup |
| `Retry.until` | `until(result)` returns `false` | Polling until data is fresh or a job is done |

`Retry.until` powers the repository [`retry` option](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag).

Both share the same backoff engine and the same habit: on exhaustion, log one `logger.warn` and hand back the LAST outcome.

## `Retry.run`

```typescript
static run: <T>(opts: {
  operation: string;
  execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;
  maxAttempts?: number; // default 3
  maxTotal?: IDuration; // total budget across attempts and sleeps
  perAttemptTimeout?: IDuration; // race each attempt against a timeout
  backoff?: IRetryBackoffOptions;
  shouldRetry?: (context: IRetryContext) => boolean;
  getDelay?: (context: IRetryContext) => IDuration | undefined; // the least wait before the next attempt (a Retry-After)
  onRetry?: (context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>;
  signal?: AbortSignal;
  logger?: ILogger;
}) => Promise<T>;
```

The rules:

- Every thrown error retries, unless `shouldRetry` returns `false` - then it rethrows immediately. Use this for permanent errors like a `400`.
- Out of attempts or budget? The LAST error is thrown.
- `signal` aborts between attempts and during sleeps. It is also passed to `execution` - a running promise cannot be cancelled from outside, so honor it inside if you can.

## `Retry.until`

```typescript
static until: <T>(opts: {
  operation: string;
  execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;
  until: (result: T) => boolean; // return true to stop: "the result is good"
  maxAttempts?: number; // default 3
  maxTotal?: IDuration; // stop starting NEW attempts after this much time
  backoff?: IRetryBackoffOptions;
  signal?: AbortSignal;
  logger?: ILogger;
}) => Promise<T>;
```

The rules:

- A thrown error is never retried. It rethrows immediately. Only a successful call with a "not yet" result retries.
- Out of attempts or budget? The LAST result is returned as-is. No error.
- `maxTotal` never cuts a running read short. It only stops NEW attempts from starting. Zero just means "no retries" - one call still runs; a negative or non-numeric value throws.
- `maxAttempts` below `1` throws before anything runs.
- An aborted `signal` rejects the call - a cancelled caller does not want a stale result.

Use it for any polling: waiting for a job status to flip, for a downstream service to come up, for a replica to catch up.

## Backoff and jitter

Both helpers wait between attempts using `IRetryBackoffOptions`:

```typescript
interface IRetryBackoffOptions {
  strategy?: 'fixed' | 'linear' | 'exponential' | 'schedule'; // default exponential
  initialDelay?: IDuration; // default { value: 250, unit: 'millisecond' }
  multiplier?: number; // exponential growth factor, default 2
  maxDelay?: IDuration; // cap before jitter, default { value: 30, unit: 'second' }
  schedule?: readonly IDuration[]; // required for 'schedule'
  jitter?: 'none' | 'full' | 'equal'; // default full
}
```

| Strategy | Delay for attempt N |
|---|---|
| `fixed` | `initialDelay` |
| `linear` | `initialDelay * N` |
| `exponential` | `initialDelay * multiplier ** (N - 1)` |
| `schedule` | `schedule[N - 1]`, last entry repeats |

| Jitter | Effect |
|---|---|
| `none` | delay used as-is |
| `full` | random in `[0, delay)` |
| `equal` | random in `[delay/2, delay)` |

Prefer named constants? `RetryBackoffStrategies.EXPONENTIAL`, `RetryJitterModes.EQUAL`, etc.

> [!NOTE]
> These defaults (250ms, 30s cap) suit network retries. The repository `retry` option uses its own tighter defaults (50ms up to 500ms) - see [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag).

## Other exports

| Export | What it does |
|---|---|
| `Retry.isTimeout(error)` | `true` when the error is the per-attempt timeout of `Retry.run` (`perAttemptTimeout`), not an error of your own call. |
| `Retry.delayOf({ attempt, backoff })` | The delay in milliseconds that both helpers use, exposed for your own loops. It is never `NaN`: a `multiplier` that is not a number answers `0`. A refused duration (negative, not a number, unknown unit) throws, naming the option. |

## See also

- [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag) - the repository `retry` option built on `Retry.until`
- [Repository Read Retry changelog](/changelogs/2026-07-18-repository-read-retry) - what shipped and why
- [Utilities Overview](/references/utilities/)

**Files:**

- [`packages/helpers/src/modules/retry/retry.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/retry/retry.ts)
- [`packages/helpers/src/modules/retry/common/constants.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/retry/common/constants.ts)
- [`packages/helpers/src/modules/retry/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/retry/common/types.ts)
