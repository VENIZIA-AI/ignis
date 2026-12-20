---
title: Execution
description: Execution frames, sleeping, time limits, bounded concurrency, fire-and-forget, and signal combination
difficulty: beginner
---

# Execution

`Execution` manages running work: who it runs for (frames), waiting, time limits, bounded concurrency, and fire-and-forget. `Cancellation.any()` combines multiple `AbortSignal` instances.

## Quick Example

```typescript
import { DurationUnits, Execution } from '@venizia/ignis-helpers';

const tasks = [
  () => {
    return Execution.sleep({ duration: { value: 1000, unit: DurationUnits.MILLISECOND } }).then(() => {
      return 'Task 1 done';
    });
  },
  () => {
    return Execution.sleep({ duration: { value: 500, unit: DurationUnits.MILLISECOND } }).then(() => {
      return 'Task 2 done';
    });
  },
  () => {
    return Execution.sleep({ duration: { value: 1200, unit: DurationUnits.MILLISECOND } }).then(() => {
      return 'Task 3 done';
    });
  },
];

const results = await Execution.withLimit({
  tasks,
  limit: 2,
  onTaskDone: ({ result }) => {
    console.log('A task finished:', result);
  },
});
```

Import `Execution`, `ExecutionModes`, and `Cancellation` from `@venizia/ignis-helpers/core` (browser-pure) or `@venizia/ignis-helpers`. `Execution` and `ExecutionModes` are also exported from `@venizia/ignis`.

## Frames

An execution frame identifies who is running: one web request, one job, or one piece of system work. `BaseApplication` opens a scoped frame for every request; your code opens its own with `Execution.run()`.

See [Execution frames](/guides/core-concepts/execution) for jobs, hand-offs, row access, lint rules, and troubleshooting.

```typescript
import { Execution, ExecutionModes } from '@venizia/ignis';

// A job running for one user (starts with no inherited caller identity when isRoot is true)
await Execution.run({
  mode: ExecutionModes.SCOPED,
  isRoot: true,
  userId: job.data.userId,
  task: () => {
    return this.service.handle({ job });
  },
});

// System work: sets mode to SYSTEM with a required reason; keeps enclosing request, user, and values
await Execution.run({
  mode: ExecutionModes.SYSTEM,
  reason: 'draft order reaper',
  task: () => {
    return this.reapAll();
  },
});

const frame = Execution.current(); // undefined outside every frame
```

| Rule | Meaning |
| --- | --- |
| The innermost frame wins | `mode` and `reason` come from that `Execution.run()` call alone. |
| Nested frames inherit | Both `SCOPED` and `SYSTEM` runs inherit `request`, `userId`, and `values` from the enclosing frame unless `isRoot: true` is set. |
| `isRoot: true` | Only allowed on `SCOPED` runs. Starts from nothing (no request, user, or values from the caller). Logged once with a warning when it leaves a parent request or user. |
| `SYSTEM` run | Requires a non-blank `reason` string and is logged with it (plus the request ID inside a request). Keeps the enclosing frame's `request`, `userId`, and `values`. |
| After `run` returns | A returned promise or async iterator keeps its frame for the work it starts, as `AsyncLocalStorage.run` does. |
| `values` | Holds a frozen copy (arrays and plain objects frozen at any depth; class instances kept as-is). |

> [!WARNING] Treat `values` and `userId` as trusted claims
> Never copy `values` or `userId` directly from a request (body, query, header, or path) without verifying them against the authenticated caller.

Declare custom value keys once via module augmentation:

```typescript
declare module '@venizia/ignis' {
  interface IExecutionValues {
    tenantIds?: string[];
  }
}
```

### Where the Framework Starts a Frame

| Work | Frame |
| --- | --- |
| Web request, gRPC call | Scoped, with the request. |
| Queue job, cron tick, Kafka and MQTT message, socket, TCP, UDP, and worker-thread event, secrets rotation | Root: scoped, nothing inherited from whoever started the listener. |
| WebSocket event | Root, with the client's user. |
| Event bus handler | Publisher's request, user, and values; never system. |
| Sequential queue element | User and values captured at enqueue; no request, never system. |

Work that needs every row opens its own `SYSTEM` run where it is handled. A hand-off that drops system rights is logged once per queue or event name (up to 100 distinct names). A queue job carries no identity by itself: pass it through job metadata and open the frame in the processor. A listener you register directly on a client (such as a Redis `message` listener) must open its own frame.

What a query sees: a `SYSTEM` frame lifts a model's [`access`](/guides/core-concepts/persistent/model-settings#_4-access) without calling `resolve`; a `SCOPED` frame is passed to `resolve({ operation, scope })`. Audit columns take the frame's `userId`, or else the request's user.

A script or test with no application calls `ExecutionRunner.install()` first (which calls `Execution.setRunner({ runner })`; the first install wins across duplicate module copies via `globalThis.ignisExecutionRunner`). Without a runner, `Execution.run()` throws `[Execution] no runner | call ExecutionRunner.install()` and `Execution.current()` returns `undefined`. The other `Execution` methods work without a runner, including in browsers.

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Execution.sleep` | `sleep(opts: { duration: IDuration }): Promise<void>` | required | Resolves after `duration` via `setTimeout`. Old `ms` key is rejected at compile time (`ms?: never`). |
| `Execution.withTimeout` | `withTimeout<T>(opts: { call; timeout: IDuration; message?: string }): Promise<T>` | `message`: default text | Races `call` against `timeout`; rejects with HTTP `504` on timeout. Old `timeoutMs` key is rejected at compile time. |
| `Execution.withLimit` | `withLimit<T>(opts: { tasks; limit; onTaskDone? }): Promise<T[]>` | `onTaskDone`: `undefined` | Runs at most `limit` tasks concurrently and returns results in input order. |
| `Execution.fireAndForget` | `fireAndForget(opts: { scope; execution; logger? }): void` | `logger`: `LoggerFactory.getLogger([scope])` | Attaches a `.catch` handler that logs unhandled rejections with `%s`. Ignores synchronous values. |
| `Execution.isPromiseLike` | `isPromiseLike<T>(value: T \| PromiseLike<T>): value is PromiseLike<T>` | required | Type guard returning `true` for a non-null object or function with a callable `.then`. |
| `Execution.setRunner` | `setRunner(opts: { runner: IExecutionRunner }): void` | required | Installs the realm-wide execution runner. First install wins. |
| `Execution.current` | `current(): IExecutionFrame \| undefined` | none | Returns the active frame, or `undefined` outside every frame. |
| `Execution.run` | `run<Result>(opts: TExecutionRunOptions<Result>): Result` | required | Runs `task` inside a new frame and returns its sync value or promise. |
| `Cancellation.any` | `any(opts: { signals: AbortSignal[] }): AbortSignal` | required | Returns a signal that aborts with the first input signal that aborts, falling back when `AbortSignal.any` is unavailable. |

## Behavior and Limits

- **`withTimeout` limits and timer cleanup:** `timeout` must be positive and at most `2_147_483_647` ms (signed 32-bit timer ceiling); otherwise it rejects without running `call` (`[withTimeout] timeout must be positive and at most 2147483647 ms | received: ...`). The timer is cleared in `finally` on every path. The timeout error carries `statusCode: 504` and default message `[withTimeout] Timed out after <timeoutMs>ms`. The call's own rejection passes through unchanged, and a losing `call` keeps running because JS promises cannot be cancelled.
- **`withTimeout` does not trigger `Retry.isTimeout`:** `Execution.withTimeout` does not attach `Retry`'s internal timeout marker. If callers inspect `Retry.isTimeout(error)`, use `Retry.run({ maxAttempts: 1, perAttemptTimeout, ... })` instead.
- **`withLimit` validation and `onTaskDone`:** Throws `[withLimit] limit must be a positive integer | received: <limit>` immediately when `limit` is not an integer or is `< 1`. `onTaskDone` fires only under backpressure (when `executing.size >= limit` and `Promise.race` resolves one task), not for the final draining batch after the loop exits.
- **`fireAndForget` logger fallback:** When `logger` is omitted, `fireAndForget` uses `LoggerFactory.getLogger([scope])` (not `console.error`), logging `'Unhandled error in fire-and-forget execution | Error: %s'`. When `logger` is passed, it calls `logger.for(scope).error(...)`. It is a static method on `Execution` rather than a `BaseHelper` member so factory-built controllers do not hit TypeScript error TS4094.
- **`isPromiseLike` parameter style:** Takes `value` positionally because a TypeScript type guard narrows its own parameter.
- **`Cancellation.any` fallback:** Checks `typeof AbortSignal.any === 'function'` on every call (so late polyfills are picked up) and otherwise attaches capture listeners that clean themselves up when the returned signal aborts.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Timing](./index.md#timing) - `Execution.sleep()` and `Timing.seconds()`.
- [Retry](./retry.md) - Retries with `perAttemptTimeout` and `Retry.isTimeout()`.
- [Parser](./parse.md) - `Parser.toError()` for normalizing thrown values.
- [Execution Frames Guide](/guides/core-concepts/execution) - Full guide to frames, hand-offs, and row access.
