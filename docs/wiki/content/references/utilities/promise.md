---
title: Execution
description: Sleeping, time limits, bounded concurrency and fire-and-forget, plus small Promise and error helpers
difficulty: beginner
lastUpdated: 2026-10-30
---

# Execution

`Execution` (and `Parser.toError`) are for working with Promises - sleeping, bounding concurrency, firing-and-forgetting async work safely, and normalizing thrown values.

`Execution` was `PromiseUtility`: `executeWithLimit` is `withLimit` and `voidExecution` is `fireAndForget`. `bun run devz codemod execution-class` moves your calls. The older bare functions (`sleep`, `executePromiseWithLimit`, `voidExecution`, `toError`) are removed too; `bun run devz codemod namespace-functions` moves those.

## In one example

```typescript
import { Execution } from '@venizia/ignis-helpers';

const tasks = [
  () => Execution.sleep({ duration: { value: 1000, unit: DurationUnits.MILLISECOND } }).then(() => 'Task 1 done'),
  () => Execution.sleep({ duration: { value: 500, unit: DurationUnits.MILLISECOND } }).then(() => 'Task 2 done'),
  () => Execution.sleep({ duration: { value: 1200, unit: DurationUnits.MILLISECOND } }).then(() => 'Task 3 done'),
];

const results = await Execution.withLimit({
  tasks,
  limit: 2,
  onTaskDone: ({ result }) => console.log('A task finished:', result),
});
```

## Frames

An execution frame says who is running: one web request, one job, one piece of system work. A `BaseApplication` opens a frame for every request; your code opens its own with `run`.

The guide [Execution frames](/guides/core-concepts/execution) covers jobs, hand-offs, row access, lint rules and troubleshooting.

```typescript
import { Execution, ExecutionModes } from '@venizia/ignis';

// a job: it runs for one user
await Execution.run({
  mode: ExecutionModes.SCOPED,
  userId: job.data.userId,
  task: () => this.service.handle({ job }),
});

// work that belongs to nobody
await Execution.run({
  mode: ExecutionModes.SYSTEM,
  reason: 'draft order reaper',
  task: () => this.reapAll(),
});

const frame = Execution.current(); // undefined outside every frame
```

| Rule | Meaning |
|---|---|
| The innermost frame wins | the mode comes from that call alone |
| A nested frame inherits | the request, the user and the values; never the mode or the reason |
| `isRoot: true` | a scoped frame that inherits nothing: for a listener of your own. Warned once when it leaves a request or a user |
| A system run | needs a `reason` that is not blank, and is logged with it (and the request id inside a request) |
| After `run` returns | a promise still running keeps its frame |
| `values` | the frame holds a frozen copy: arrays and plain objects at any depth |

`values` and `userId` are claims your code makes. Never copy them from a request (body, query, header, path) without checking them against the caller.

Declare your own value keys once:

```typescript
declare module '@venizia/ignis' {
  interface IExecutionValues {
    tenantIds?: string[];
  }
}
```

### Where the framework starts a frame

| Work | Frame |
|---|---|
| web request, gRPC call | scoped, with the request |
| queue job, cron tick, Kafka and MQTT message, socket, TCP, UDP and worker-thread event, secrets rotation | root: scoped, nothing of whoever started the listener |
| websocket event | root, with the client's user |
| event bus handler | the publisher's request, user and values; never system |
| sequential queue element | the user and values at enqueue; no request, never system |

Work that needs every row opens its own system run where it is handled. A hand-off that drops system rights is logged once per queue or event name. A queue job carries no identity by itself: pass it through the job metadata and open the frame in the processor. A listener you register on a client yourself (a Redis `message`, for one) opens its own frame.

What a query sees: a system frame lifts a model's [`access`](/guides/core-concepts/persistent/model-settings#_4-access) without calling `resolve`; a scoped frame is handed to `resolve({ operation, scope })`. The audit columns take the frame's `userId`, else the request's user.

A script or a test with no application calls `ExecutionRunner.install()` first. Without a runner, `run` throws and `current()` is `undefined`; the other methods work, a browser included.

## Methods

| Method | What it does |
|--------|--------------|
| `Execution.sleep` | Resolves after a `duration` (`IDuration`) |
| `Execution.withTimeout` | Runs `call` and rejects with a `504` error when `timeout` passes first; the call keeps running |
| `Execution.withLimit` | Runs `tasks` with at most `limit` running concurrently |
| `Execution.fireAndForget` | Fire-and-forget: routes a rejection to the logger |
| `Parser.toError` | Normalizes a `catch`-block value into an `Error` |
| `Execution.isPromiseLike` | Type guard: `true` when `value` has a callable `.then` |

### Signatures

```typescript
Execution.sleep({ duration }: { duration: IDuration }): Promise<void>;

Execution.withTimeout<T>(opts: {
  call: () => TValueOrPromise<T>;
  timeout: IDuration; // a positive duration of at most 2_147_483_647 ms
  message?: string;
}): Promise<T>;

Execution.withLimit<T>(opts: {
  tasks: Array<() => Promise<T>>;
  limit: number;
  onTaskDone?: <R>(opts: { result: R }) => TValueOrPromise<void>;
}): Promise<T[]>;

Execution.fireAndForget(opts: {
  logger?: ILogger;
  scope: string;
  execution: TValueOrPromise<unknown>;
}): void;

Parser.toError({ error }: { error: unknown }): Error;

Execution.isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T>;
```

### Behavior

- **`withLimit`** calls `onTaskDone` each time the limit is hit and a slot frees up. It throws if `limit` is not a positive integer.
- **`fireAndForget`** routes a rejection of `execution` to `logger.for(scope).error(...)`, or to `console.error` without a logger, instead of an unhandled rejection. Synchronous values pass through untouched.
- **`Parser.toError`** passes an existing `Error` through and wraps anything else in an `ApplicationError` carrying `String(error)`.
- **`Execution.isPromiseLike`** takes its value as a positional argument, because a type guard narrows its own parameter.

## Notes

- **`withLimit` validates `limit` eagerly** - a non-integer or a value below `1` throws immediately, before any task runs.
- **`onTaskDone` only fires under backpressure.** It runs when the number of in-flight tasks reaches `limit` and `Promise.race` resolves one of them - not after every task.
- **`fireAndForget` is not a `BaseHelper` member** because `BaseHelper` cannot carry `protected` members on classes the container instantiates anonymously (TS4094). It is a static on its own class so factory-built controllers can still use it.

## See also

- [Utilities Overview](/references/utilities/) - all utility functions
- [Timing](/references/utilities/#timing) - `Execution.sleep`, used to build the tasks in the example above

**Files:**

- [`packages/helpers/src/modules/execution/execution.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/execution/execution.ts)
- [`packages/helpers/src/modules/parser/error.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/parser/error.ts)
