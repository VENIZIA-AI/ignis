---
title: Execution
description: Execution frames, sleep, timeouts, bounded concurrency, fire-and-forget, and signal combination
difficulty: beginner
---

# Execution

`Execution` manages running work: who it runs for (frames), sleeping, timeouts, bounded concurrency, and fire-and-forget. `Cancellation.any()` combines multiple `AbortSignal` instances.

Import `Execution`, `ExecutionModes`, and `Cancellation` from `@venizia/ignis-helpers/core` (browser-pure) or `@venizia/ignis-helpers`. `Execution` and `ExecutionModes` are also exported from `@venizia/ignis`.

## Frames

A frame identifies who runs: one web request, one job, or one piece of system work. `BaseApplication` opens a scoped frame for every request. Your code opens its own with `Execution.run()`.

See [Execution frames](/guides/core-concepts/execution) for jobs, hand-offs, row access, and lint rules.

```typescript
import { Execution, ExecutionModes } from '@venizia/ignis';

// Job for one user: starts empty with isRoot: true
await Execution.run({
  mode: ExecutionModes.SCOPED,
  isRoot: true,
  userId: job.data.userId,
  task: () => {
    return this.service.handle({ job });
  },
});

// System work: requires a non-blank reason; keeps enclosing request, user, and values
await Execution.run({
  mode: ExecutionModes.SYSTEM,
  reason: 'draft order reaper',
  task: () => {
    return this.reapAll();
  },
});

const frame = Execution.current(); // undefined outside every frame
```

| Rule | Behavior |
| --- | --- |
| Innermost frame wins | `mode` and `reason` come from that `Execution.run()` call only. |
| Nested frames inherit | `SCOPED` and `SYSTEM` runs inherit `request`, `userId`, and `values` unless `isRoot: true` is set. |
| `isRoot: true` | Allowed on `SCOPED` only. Drops parent `request`, `userId`, and `values`. Logs a warning once per route (up to 100 routes) when opened inside a frame with a request or user. |
| `SYSTEM` run | Rejects a blank `reason`. Logs the reason (at `info` with `requestId` inside a request, or `debug` without one). Warns once per reason (up to 100) when opened inside a scoped frame that has `values`. |
| Returned async work | A returned promise or async iterator keeps its frame after `run()` returns. |
| `values` | Deep-frozen copy of plain objects and arrays; class instances and functions stay as-is. |

> [!WARNING] Treat values and userId as trusted claims
> Never copy `values` or `userId` from a request body, query, header, or path without checking them against the authenticated caller.

A `SYSTEM` frame bypasses model `access` rules; a `SCOPED` frame passes through `resolve({ operation, scope })`. Hand-offs (`EventBus`, sequential queue) never keep `SYSTEM` rights and warn once per name (up to 100 names).

Event listeners managed by IGNIS (queue jobs, cron ticks, Kafka, MQTT, socket, TCP, UDP, worker-thread, secrets rotation) start a root scoped frame with nothing inherited. WebSocket events start a root frame with the client's user. Listeners you attach directly to a raw client must open their own frame.

Scripts and tests without an application call `ExecutionRunner.install()` first. The first install wins across duplicate module copies via `globalThis.ignisExecutionRunner`. Without a runner, `Execution.run()` throws `[Execution] no runner | call ExecutionRunner.install()` and `Execution.current()` returns `undefined`.

Declare custom `values` keys with module augmentation:

```typescript
declare module '@venizia/ignis' {
  interface IExecutionValues {
    tenantIds?: string[];
  }
}
```

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Execution.sleep` | `sleep(opts: { duration: IDuration }): Promise<void>` | required | Resolves after `duration`. Old `ms` key is refused at compile time. |
| `Execution.withTimeout` | `withTimeout<T>(opts: { call; timeout: IDuration; message?: string }): Promise<T>` | `message`: `[withTimeout] Timed out after <ms>ms` | Races `call` against `timeout`; rejects with HTTP `504` on timeout. Old `timeoutMs` key is refused at compile time. |
| `Execution.withLimit` | `withLimit<T>(opts: { tasks; limit; onTaskDone? }): Promise<T[]>` | `onTaskDone`: `undefined` | Runs at most `limit` tasks concurrently; returns results in input order. |
| `Execution.fireAndForget` | `fireAndForget(opts: { scope; execution; logger? }): void` | `logger`: `LoggerFactory.getLogger([scope])` | Logs rejections at `error` level with `%s`; ignores non-thenables. |
| `Execution.isPromiseLike` | `isPromiseLike<T>(value: T \| PromiseLike<T>): value is PromiseLike<T>` | required | Positional type guard for objects or functions with a callable `.then`. |
| `Execution.setRunner` | `setRunner(opts: { runner: IExecutionRunner }): void` | required | Installs the realm-wide runner; first install wins. |
| `Execution.current` | `current(): IExecutionFrame \| undefined` | none | Returns the active frame, or `undefined`. |
| `Execution.run` | `run<Result>(opts: TExecutionRunOptions<Result>): Result` | required | Runs `task` in a new frame and returns its sync value or promise. |
| `Cancellation.any` | `any(opts: { signals: AbortSignal[] }): AbortSignal` | required | Aborts with the first aborted signal and its `reason`. |

## Edge Cases and Limits

- **`withTimeout` ceiling:** `timeout` must be positive and at most `2_147_483_647` ms (signed 32-bit timer max). Otherwise it rejects without running `call` (`[withTimeout] timeout must be positive and at most 2147483647 ms | received: ...`).
- **`withTimeout` marks errors for `Retry.isTimeout`:** Timeout errors carry HTTP `504` and the `Symbol.for('@venizia/ignis-helpers:retry-timeout')` marker, so `Retry.isTimeout(error)` returns `true`. The timer clears in `finally`, and the losing `call` keeps running because promises cannot be cancelled.
- **`withLimit` traps:** Throws `[withLimit] limit must be a positive integer | received: <limit>` when `limit` is non-integer or `< 1`. `onTaskDone` fires only under backpressure (when `executing.size >= limit`), never for the final draining batch or when `tasks.length < limit`.
- **`fireAndForget` logging:** Uses `logger.for(scope).error(...)` when `logger` is passed, or `LoggerFactory.getLogger([scope])` otherwise. `%s` omits an error's own custom fields.
- **`Cancellation.any` fallback:** Checks `typeof AbortSignal.any === 'function'` on every call so late polyfills work. The fallback uses capture listeners bound to the output controller's signal so they clean up on abort.

## See also

- [Execution Frames Guide](/guides/core-concepts/execution) - Full guide to frames, hand-offs, and row access.
- [Retry](./retry.md) - Retries with backoff, `perAttemptTimeout`, and `Retry.isTimeout()`.
- [Utilities Overview](/references/utilities/) - All utility classes.
