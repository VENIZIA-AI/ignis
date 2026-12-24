---
title: Queue - Reference
description: Complete options, methods, state machine, and error reference for BullMQHelper, SequentialQueueHelper, HfQueueHelper, and MQTTClientHelper.
difficulty: intermediate
---

# Queue Reference

Options, methods, defaults, and errors for the queue helpers. For walkthroughs, see [Queue](/extensions/helpers/queue/).

## Exports and peers

Requires Bun `>= 1.5`.

| Class | Import path | Peer dependencies | Loading |
|---|---|---|---|
| `BullMQHelper` | `@venizia/ignis-helpers/bullmq` | `bullmq` (`^6.4.0`), `ioredis` (`^6.0.0`) | Lazy (`Modular.loadSync` on construction) |
| `SequentialQueueHelper` | `@venizia/ignis-helpers` | None | Built-in |
| `HfQueueHelper` | `@venizia/ignis-helpers` | None | Built-in |
| `MQTTClientHelper` | `@venizia/ignis-helpers/mqtt` | `mqtt` (`^5.16.1`) | Static top-level import |

Importing `@venizia/ignis-helpers/bullmq` without constructing a helper works without `bullmq` installed. In a `bun build --compile` binary, static-import `bullmq` and `ioredis` and pass them via `module` (or call `Modular.register({ modules: { ioredis, bullmq } })` at startup). Do the same if your code checks `instanceof` against `bullmq` classes; see [one copy of a peer](/references/utilities/module#one-copy-of-a-peer-that-ships-two-builds).

## BullMQHelper

`BullMQHelper<TQueueElement = unknown, TQueueResult = unknown, TMetadata extends object = Record<string, unknown>>` wraps one BullMQ `Queue` or `Worker`.

### IBullMQOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `queueName` | `string` | required | Non-empty queue name. |
| `identifier` | `string` | required | Scoped-logging identifier. |
| `role` | `TBullQueueRole` (`'queue' \| 'worker'`) | required | `BullQueueRoles.QUEUE` builds `.queue`; `BullQueueRoles.WORKER` builds `.worker`. |
| `redisConnection` | `IRedisHelper` | required | Duplicated per instance via `duplicateClient()`. |
| `module` | `typeof import('bullmq')` | loaded lazily | Pre-loaded `bullmq` module for compiled binaries. |
| `prefix` | `string` | BullMQ's `'bull'` | Shared Redis key prefix on Queue and Worker. No whitespace or `{`/`}`. |
| `metadata` | `() => TValueOrPromise<TMetadata>` | `undefined` | Producer hook stamped into `job.opts.metadata` by `add()`. |
| `numberOfWorker` | `number` | `1` (`BullMQDefaults.NUMBER_OF_WORKER`) | Worker concurrency. Ignored for `'queue'`. |
| `lockDuration` | `IDuration` | `{ value: 90, unit: DurationUnits.MINUTE }` (`BullMQDefaults.LOCK_DURATION`) | Job lock duration (validated via `DurationMultipliers.requireMilliseconds`). Ignored for `'queue'`. |
| `queueOptions` | `Omit<QueueOptions, 'connection'>` | `undefined` | Merged into `Queue` options. `defaultJobOptions` merges key-by-key over `{ removeOnComplete: true, removeOnFail: true }`. |
| `workerOptions` | `Omit<WorkerOptions, 'connection' \| 'concurrency' \| 'lockDuration'>` | `undefined` | Merged under helper-owned `connection`, `concurrency`, `lockDuration`, and `prefix`. |
| `onWorkerData` | `(job: Job<TQueueElement, TQueueResult>, context: IBullMQJobContext<TMetadata>) => Promise<TQueueResult>` | logs job at `info`, resolves `undefined` | Job processor; `context.metadata` holds the stamp or `undefined`. |
| `onWorkerDataCompleted` | `(job: Job<TQueueElement, TQueueResult>, result: TQueueResult) => Promise<void>` | `undefined` | BullMQ `'completed'` callback. |
| `onWorkerDataFail` | `(job: Job<TQueueElement, TQueueResult> \| undefined, error: Error) => Promise<void>` | `undefined` | BullMQ `'failed'` callback. |

### Methods and properties

| Member | Signature | Description |
|---|---|---|
| `static newInstance` | `newInstance<T, R, M>(opts: IBullMQOptions<T, R, M>): BullMQHelper<T, R, M>` | Factory equivalent to `new BullMQHelper(opts)`. |
| `static readMetadata` | `readMetadata<M>(opts: { job: Pick<Job, 'opts'> \| undefined }): M \| undefined` | Reads `job.opts.metadata` without schema validation. |
| `add` | `add(opts: { name; data; opts?: JobsOptions }): Promise<Job>` | Enqueues a job stamped by `metadata`. Requires `role: 'queue'`. |
| `configure` | `configure(): void` | Dispatches to `configureQueue()` or `configureWorker()`. Called in constructor. |
| `configureQueue` | `configureQueue(): void` | Builds `.queue` and attaches an `'error'` listener. |
| `configureWorker` | `configureWorker(): void` | Builds `.worker` and attaches `'completed'`, `'failed'`, and `'error'` listeners. |
| `close` | `close(): Promise<void>` | Closes `.worker`, closes `.queue`, and quits (falling back to `disconnect()`) every duplicate Redis client. Runs all steps even on failure, throwing one aggregated `ApplicationError`. |
| `queue` | `Queue<TQueueElement, TQueueResult>` | Underlying `Queue` (`role: 'queue'`). Direct `queue.add()` is unstamped. |
| `worker` | `Worker<TQueueElement, TQueueResult>` | Underlying `Worker` (`role: 'worker'`). |

### Behavior rules

- **Silent misconfiguration:** falsy `role` logs `'Invalid client role to configure'` and returns; any other unknown string does nothing silently (no log, no throw). Empty `queueName` logs `'Invalid queue name'` or `'Invalid worker name'` and returns. Both leave `.queue` and `.worker` `undefined`.
- **Listener safety:** `.queue` and `.worker` always attach an `'error'` listener so transient Redis errors do not crash `EventEmitter`. Worker `processor`, `completed`, and `failed` run in `ExecutionFrames.listener`. `onWorkerDataCompleted` and `onWorkerDataFail` run in `QueueHook.invoke` (sync throws and rejections logged and absorbed).
- **Job metadata:** `add()` runs `metadata()` and stores the plain-object result in `job.opts.metadata` (`job.data` is untouched). It throws if `metadata()` throws, returns a non-object/array/`null`, or if the caller passed `opts.metadata`. Msgpack + Redis Lua `cjson` turn empty arrays into `{}`, drop `null` fields, and keep ~14 significant digits. Metadata is visible in dashboards and deleted with the job.
- **Key prefix:** must be a non-empty string with no whitespace or `{`/`}`; differing `queueOptions.prefix` or `workerOptions.prefix` throws at construction.
- **Cluster mode:** `resolveQueueName()` structurally detects cluster clients (`isCluster === true` or `typeof nodes === 'function'`) and wraps `queueName` as `{queueName}` unless it already starts with `{`. Pass cluster `username`/`password` top-level on `RedisClusterHelper`.

> [!WARNING] Changing a queue prefix strands existing jobs
> Waiting, active, delayed, failed, and repeatable jobs and job schedulers live under `<old prefix>:<queue>:*`. To migrate: stop producers, drain workers on the old prefix, switch producers and workers together, re-register schedulers with `upsertJobScheduler` on the new prefix, remove old schedulers with a `Queue` on the old prefix, then delete remaining old keys.

## SequentialQueueHelper

Single-process, in-memory FIFO queue driven by an internal generator.

### Constructor options

Takes `IQueueCallback<TElementPayload> & { identifier: string }`.

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Identifier and logger scope suffix (`SequentialQueueHelper_<identifier>`). |
| `autoDispatch` | `boolean` | `true` | Calls `nextMessage()` after `enqueue()`. |
| `onMessage` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | `undefined` | Element processor. Omitting it warns on first `nextMessage()` and never processes items. |
| `onDataEnqueue` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | `undefined` | Awaited after push, inside the item's hand-off frame. |
| `onDataDequeue` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | `undefined` | Fire-and-forget after shift. |
| `onStateChange` | `(opts: { identifier: string; from: TQueueStatus; to: TQueueStatus }) => TValueOrPromise<void>` | `undefined` | Fired on state transitions (awaited during processing, fire-and-forget from `lock`/`unlock`/`settle`). |

All four hooks run via `QueueHook` (sync throws and rejections logged and absorbed). `TQueueElement<T>` is `{ isLocked: boolean; payload: T }`, where `isLocked` marks the active head item separately from queue-level `lock()`.

### QueueStatuses and state machine

```mermaid
flowchart LR
    WAITING["WAITING (000_WAITING)"] -->|"enqueue / nextMessage"| PROCESSING["PROCESSING (100_PROCESSING)"]
    PROCESSING -->|"done"| WAITING
    WAITING -->|"lock()"| LOCKED["LOCKED (200_LOCKED)"]
    PROCESSING -->|"lock()"| LOCKED
    LOCKED -->|"unlock()"| WAITING
    WAITING -->|"settle()"| SETTLED["SETTLED (300_SETTLED)"]
    LOCKED -->|"settle()"| SETTLED
    PROCESSING -->|"settle() after drain"| SETTLED
```

| Constant | Value | Meaning |
|---|---|---|
| `QueueStatuses.WAITING` | `'000_WAITING'` | Idle; ready for `nextMessage()`. |
| `QueueStatuses.PROCESSING` | `'100_PROCESSING'` | Running `onMessage` on the head element. |
| `QueueStatuses.LOCKED` | `'200_LOCKED'` | Paused; accepts `enqueue()`, skips processing until `unlock()`. |
| `QueueStatuses.SETTLED` | `'300_SETTLED'` | Terminal; permanently rejects new elements. |

Numeric prefixes enable lexicographical state guards (`>= LOCKED`, `> LOCKED`).

### Methods and properties

| Member | Signature | Description |
|---|---|---|
| `storage` | `Array<TQueueElement<T>>` | Public backing array. Direct pushes bypass `enqueue()` context capture. |
| `enqueue` | `enqueue(payload: T): Promise<void>` | Pushes element and increments `totalEvent`. Logs and no-ops if `SETTLED` or settling; silently no-ops if `payload` is falsy. |
| `dequeue` | `dequeue(): TQueueElement<T> \| undefined` | Shifts head element and invokes `onDataDequeue`. |
| `nextMessage` | `nextMessage(): void` | Advances generator only when `state === WAITING`; otherwise warns and returns. |
| `lock` | `lock(): void` | Moves to `LOCKED`. Logs an error and no-ops if `LOCKED` or `SETTLED`. |
| `unlock` | `unlock(opts: { shouldProcessNextElement?: boolean }): void` | Moves to `WAITING` and calls `nextMessage()` unless `shouldProcessNextElement` is `false` (default `true`). Logs an error and no-ops if `SETTLED`. |
| `settle` | `settle(): void` | Requests settle. Enters `SETTLED` immediately unless `PROCESSING` (drains `storage` first when `PROCESSING`). Irreversible. |
| `isSettled` | `isSettled(): boolean` | `true` when `state === SETTLED` and `storage` is empty. |
| `close` | `close(): void` | Calls `settle()` and terminates the generator via `generator.return(...)`; queued items behind an active item are not dispatched. |
| `getElementAt` | `getElementAt(position: number): TQueueElement<T>` | Returns `storage[position]`. |
| `getState` | `getState(): TQueueStatus` | Current `TQueueStatus`. |
| `getTotalEvent` | `getTotalEvent(): number` | Monotonic count of enqueued items. |
| `getProcessingEvents` | `getProcessingEvents(): Set<TQueueElement<T>>` | Active head element(s) mid-`onMessage`. |

## HfQueueHelper

Single-consumer, amortized O(1) FIFO primitive backed by an array and moving head index (no callbacks, no persistence, not thread-safe, unbounded). Compacts when the consumed prefix exceeds 256 entries and covers at least half the array. `IHfQueueNode<T>` is `{ readonly value: T; isCancelled: boolean }`.

| Member | Signature | Description |
|---|---|---|
| `constructor` | `new HfQueueHelper<T>(opts?: { scope?: string })` | Takes `scope` (default `'HfQueueHelper'`), not `identifier`. |
| `size` | `get size(): number` | Count of live entries. |
| `enqueue` | `enqueue(opts: { value: T }): IHfQueueNode<T>` | Appends in O(1) and returns a cancel handle. |
| `dequeue` | `dequeue(): T \| null` | Removes and returns the next live value, skipping cancelled nodes. `null` when empty. |
| `cancel` | `cancel(opts: { node: IHfQueueNode<T> }): void` | Marks `node` cancelled in O(1); idempotent. |
| `drain` | `drain(): T[]` | Removes and returns all live values in FIFO order, resetting the queue. |

## MQTTClientHelper

Connects via `mqtt.connect(url, options)` on construction, redacting `url` (`Redact.urlCredentials`) and `options` (`Redact.secrets`) before logging. All five callbacks run in `QueueHook.invoke`.

### IMQTTClientOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Scoped-logging identifier. |
| `url` | `string` | required | Non-empty broker URL. Empty throws `ApplicationError` (`500`). |
| `options` | `mqtt.IClientOptions` | required | Passed directly to `mqtt.connect`. |
| `onMessage` | `(opts: { topic: string; message: Buffer }) => void` | required | Message handler; runs inside `ExecutionFrames.root`. |
| `onConnect` | `() => void` | `undefined` | `'connect'` callback. |
| `onDisconnect` | `() => void` | `undefined` | `'disconnect'` callback. |
| `onError` | `(error: Error) => void` | `undefined` | `'error'` callback. |
| `onClose` | `(error?: Error) => void` | `undefined` | `'close'` callback. |

### Methods

| Member | Signature | Description |
|---|---|---|
| `configure` | `configure(): void` | Connects and wires listeners. No-op while `client` exists (even if disconnected) until `close()` clears it. |
| `getClient` | `getClient(): mqtt.MqttClient \| undefined` | Underlying `mqtt.MqttClient`. |
| `subscribe` | `subscribe(opts: { topics: Array<string> }): Promise<unknown>` | Subscribes and resolves with `topics`. Rejects (`400`) when not connected. |
| `publish` | `publish(opts: { topic: string; message: string \| Buffer }): Promise<unknown>` | Publishes and resolves with `{ topic, message }`. Rejects (`400`) when not connected. |
| `close` | `close(opts?: { isForce?: boolean }): Promise<void>` | Ends client (`isForce` defaults to `false`) and clears reference. Idempotent. |

## Errors and silent failures

| Helper | Message or symptom | Behavior | Cause and fix |
|---|---|---|---|
| `BullMQHelper` | `Invalid queue name` / `Invalid worker name` | Logged only | Empty `queueName`; `.queue`/`.worker` stay `undefined`. |
| `BullMQHelper` | `Invalid client role to configure` | Logged only | Falsy `role`. Pass `BullQueueRoles.QUEUE` or `BullQueueRoles.WORKER`. |
| `BullMQHelper` | `.queue` and `.worker` `undefined`, no log | Silent | Non-empty invalid `role` (for example `'Worker'`). Use `BullQueueRoles`. |
| `BullMQHelper` | `[BullMQHelper][id] Invalid prefix` | Thrown | `prefix` is empty or has whitespace or `{`/`}`. |
| `BullMQHelper` | `queueOptions.prefix (...) differs from prefix (...)` | Thrown | Set `prefix` once or match both values. |
| `BullMQHelper` | `[BullMQHelper][id] add needs a helper with role 'queue'` | Thrown | Called `add()` on a worker or unconfigured queue. |
| `BullMQHelper` | `opts.metadata is stamped by the helper's metadata option` | Thrown | Caller passed `opts.metadata` to `add()`. |
| `BullMQHelper` | `The metadata option must answer a plain object` | Thrown | `metadata()` returned `null`, an array, or a primitive. |
| `BullMQHelper` | `[Modular.loadSync] bullmq is required` (or `bullmq cannot be loaded in this compiled binary` when compiled) | Thrown | `bullmq` not installed or missing in compiled binary; install or pass `module`. |
| `BullMQHelper` | `The Redis client ended, so BullMQ can no longer move jobs` | Logged only | Redis helper exhausted `maxRetry`. Set `maxRetry: RedisDefaults.RETRY_FOREVER`. |
| `SequentialQueueHelper` | Items never run | Logged (`warn`) or silent | Missing `onMessage`, `LOCKED`, `autoDispatch: false` without `nextMessage()`, `SETTLED`, or falsy payload. |
| `MQTTClientHelper` | `[configure] Invalid url to configure mqtt client!` | Thrown (`500`) | Empty `url`. |
| `MQTTClientHelper` | `MQTT Client is not available to subscribe topic!` / `... to publish message!` | Rejected (`400`) | Called before `'connect'` or after disconnect/`close()`. |

## See also

- [Queue](/extensions/helpers/queue/)
- [Redis Helper Reference](/extensions/helpers/redis/reference)
- [Kafka Helpers](/extensions/helpers/kafka/)
