---
title: Queue - Full Reference
description: Complete reference for BullMQHelper, SequentialQueueHelper, HfQueueHelper, and MQTTClientHelper - every option, method, and state transition
difficulty: intermediate
---

# Queue - Full Reference

Exhaustive reference for the Queue helper family. For a readable introduction and the most common tasks, start with the [Queue overview](/extensions/helpers/queue/).

**Files:**

- [`packages/helpers/src/modules/queue/bullmq/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/bullmq/helper.ts) - `BullMQHelper`
- [`packages/helpers/src/modules/queue/internal/sequential/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/internal/sequential/helper.ts) - `SequentialQueueHelper`
- [`packages/helpers/src/modules/queue/internal/sequential/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/internal/sequential/common/types.ts) - `QueueStatuses`, `TQueueStatus`, `TQueueElement`, `IQueueCallback`
- [`packages/helpers/src/modules/queue/internal/hf/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/internal/hf/helper.ts) - `HfQueueHelper`
- [`packages/helpers/src/modules/queue/mqtt/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/mqtt/helper.ts) - `MQTTClientHelper`

## Find what you need

| You want to | Go to |
|---|---|
| Pick a backend and see import paths | [Class Overview](#class-overview) / [Import Paths](#import-paths) |
| Construct a producer or worker and see every option | [BullMQHelper](#bullmqhelper) |
| Understand what a bad `role` or empty `queueName` does | [Configuration lifecycle](#configuration-lifecycle) |
| Run BullMQ against Redis Cluster | [Redis Cluster setup](#redis-cluster-setup) |
| Construct an in-memory sequential queue and see every option | [SequentialQueueHelper](#sequentialqueuehelper) |
| Understand the `WAITING`/`PROCESSING`/`LOCKED`/`SETTLED` state machine | [QueueStatuses and the state machine](#queuestatuses-and-the-state-machine) |
| Reach for a bare O(1) FIFO instead of a job queue | [HfQueueHelper](#hfqueuehelper) |
| Construct an MQTT client and see every option | [MQTTClientHelper](#mqttclienthelper) |
| Fix a thrown or logged error message | [Troubleshooting](#troubleshooting) |
| Copy the full import list | [Import Reference](#import-reference) |

## Class Overview

| Class | Extends | Peer dependency | Use case |
|-------|---------|------------------|----------|
| `BullMQHelper` | `BaseHelper` | `bullmq` | Redis-backed job queue - durable, multi-worker background processing |
| `SequentialQueueHelper` | `BaseHelper` | none | Single-process, in-memory, one-at-a-time sequencing |
| `HfQueueHelper` | `BaseHelper` | none | Generic O(1) FIFO primitive - single-threaded, no callbacks, no persistence |
| `MQTTClientHelper` | `BaseHelper` | `mqtt` | MQTT broker pub/sub - IoT and lightweight real-time events |

Kafka (`KafkaProducerHelper`, `KafkaConsumerHelper`, `KafkaAdminHelper`, `KafkaSchemaRegistryHelper`) is a fourth backend under the same `queue/` module tree. It's documented on its own page - see [Kafka Helpers](/extensions/helpers/kafka/).

## Import Paths

`BullMQHelper` and `MQTTClientHelper` live behind sub-path exports. That keeps their peer dependencies (`bullmq`, `mqtt`) from becoming hard dependencies of the base package. `SequentialQueueHelper`, `QueueStatuses`, `HfQueueHelper`, and `TBullQueueRole` ship from the root package instead.

```typescript
// Root package - no peer dependency
import { SequentialQueueHelper, QueueStatuses, HfQueueHelper } from '@venizia/ignis-helpers';
import type { TQueueStatus, TQueueElement, IQueueCallback, IHfQueueNode, TBullQueueRole } from '@venizia/ignis-helpers';

// BullMQ - sub-path export
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';

// MQTT - sub-path export
import { MQTTClientHelper, type IMQTTClientOptions } from '@venizia/ignis-helpers/mqtt';
```

Importing `@venizia/ignis-helpers/bullmq` does not load `bullmq`. The helper loads it through `Modular.loadSync` when it builds its queue or worker, in the constructor; that read returns the CommonJS copy, so load it with `Modular.load`, hand it over with `Modular.register` at the entrypoint (or pass `module`) when your own code imports `bullmq` and compares classes with `instanceof` - see [one copy of a peer](/references/utilities/module#one-copy-of-a-peer-that-ships-two-builds). A module that imports the helper but never constructs one runs without `bullmq` installed.

A `bun build --compile` binary has no `node_modules` for that lookup, and without help its first queue throws `[Modular.loadSync] bullmq is required`. Pass the module through `module`, as in [Run it in a compiled binary](#run-it-in-a-compiled-binary).

## BullMQHelper

`Source ->` [`packages/helpers/src/modules/queue/bullmq/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/bullmq/helper.ts)

### Constructor

```typescript
import { BullQueueRoles, RedisSingleHelper } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import { DurationUnits } from '@venizia/ignis-helpers/common';

const worker = new BullMQHelper({
  queueName: 'email-queue',
  identifier: 'email-worker',
  role: BullQueueRoles.WORKER,
  redisConnection: redisHelper,
  numberOfWorker: 3,
  lockDuration: { value: 10, unit: DurationUnits.MINUTE },
  onWorkerData: async job => {
    console.log(`Processing job ${job.id}:`, job.data);
    return { status: 'sent' };
  },
  onWorkerDataCompleted: async (job, result) => {
    console.log(`Job ${job.id} completed:`, result);
  },
  onWorkerDataFail: async (job, error) => {
    console.error(`Job ${job?.id} failed:`, error.message);
  },
});
```

`BullMQHelper.newInstance(opts)` is a static factory equivalent to `new BullMQHelper(opts)`.

### IBullMQOptions

`IBullMQOptions<TQueueElement = unknown, TQueueResult = unknown, TMetadata extends object = Record<string, unknown>>`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `queueName` | `string` | - | BullMQ queue name. Must be non-empty. |
| `identifier` | `string` | - | Scoped-logging identifier. |
| `role` | `TBullQueueRole` (`'queue' \| 'worker'`) | - | `'queue'` initializes a producer; `'worker'` initializes a consumer. |
| `redisConnection` | `IRedisHelper` | - | Connection backend. The helper passes a `duplicateClient()` of it to BullMQ - never a raw ioredis client. |
| `module` | `typeof import('bullmq')` | loaded by name | `bullmq` itself, for a compiled binary. Omitted, it is loaded when the queue or worker is built. |
| `prefix` | `string` | BullMQ's `bull` | The prefix of every Redis key of the queue, on the Queue and the Worker alike. Opt-in; see [Key prefix](#key-prefix). |
| `metadata` | `() => TValueOrPromise<TMetadata>` | - | A block stamped on every job added through `add`, outside `job.data`. See [Job metadata](#job-metadata). |
| `numberOfWorker` | `number` | `1` | Worker concurrency (BullMQ `Worker` `concurrency` option). Ignored for `role: 'queue'`. |
| `lockDuration` | `IDuration` | `{ value: 90, unit: DurationUnits.MINUTE }` | How long a worker holds a job's lock. Ignored for `role: 'queue'`. |
| `onWorkerData` | `(job: Job<TQueueElement, TQueueResult>, context: { metadata: TMetadata \| undefined }) => Promise<TQueueResult>` | - | Job processor; `context.metadata` is the stamp of the producer's helper. If omitted, the worker logs `id`, `name`, `data` at info level and resolves `undefined`. |
| `onWorkerDataCompleted` | `(job, result: TQueueResult) => Promise<void>` | - | Fired on the BullMQ `Worker` `'completed'` event. |
| `onWorkerDataFail` | `(job \| undefined, error: Error) => Promise<void>` | - | Fired on the BullMQ `Worker` `'failed'` event. `job` may be `undefined`. |

> [!IMPORTANT]
> Pass an `IRedisHelper` instance to `redisConnection`, **not** the raw ioredis client. `BullMQHelper` passes a `duplicateClient()` of it to BullMQ for each queue and each worker, and quits it in `close()`. One shared Redis helper can back any number of queues and workers. Give the Redis helper `maxRetry: -1`: BullMQ never reconnects a client that ioredis stopped reconnecting, and the helper logs an error when that happens.

### Run it in a compiled binary

A `bun build --compile` binary ships without `node_modules`, so neither `ioredis` nor `bullmq` can be found by name. Import both statically and hand each to the helper that loads it:

```typescript
import * as bullmq from 'bullmq';
import * as ioredis from 'ioredis';
import { BullQueueRoles, RedisSingleHelper } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';

const redisConnection = new RedisSingleHelper({
  name: 'queue-redis',
  host: 'localhost',
  port: 6379,
  password: 'secret',
  module: ioredis,
});

const producer = new BullMQHelper({
  identifier: 'email-producer',
  queueName: 'emails',
  role: BullQueueRoles.QUEUE,
  redisConnection,
  module: bullmq,
});
```

The static import is what puts each library inside the binary; `module` is how the helper finds it. To cover every helper at once instead, register both at the entrypoint: `Modular.register({ modules: { ioredis, bullmq } })`.

### Job metadata

`metadata` is a function run on every `add`; its answer (a plain object) is stored in the job's `opts.metadata`, **not** in `job.data`. A processor that parses `job.data` strictly sees exactly what the producer added, and a raw `Worker`, `QueueEvents` or a dashboard sees the same payload.

```typescript
const producer = BullMQHelper.newInstance<IMail, void, { requestId: string }>({
  queueName: 'mail',
  identifier: 'mail-producer',
  role: 'queue',
  redisConnection: redis,
  metadata: () => ({ requestId: requestContext.currentId() }),
});

await producer.add({ name: 'send', data: { to: 'a@b.c' }, opts: { attempts: 3 } });

const worker = BullMQHelper.newInstance<IMail, void, { requestId: string }>({
  queueName: 'mail',
  identifier: 'mail-worker',
  role: 'worker',
  redisConnection: redis,
  onWorkerData: async (job, { metadata }) => {
    // job.data is { to: 'a@b.c' }; metadata is { requestId } - or undefined for a job nobody stamped
  },
});
```

- A throw from `metadata` fails the `add`: a job is never enqueued unstamped by accident. The answer must be a plain object (not an array, `null` or a string).
- `data` may be any shape; it is forwarded as given and never read. A `metadata` key inside `data` is yours.
- `opts.metadata` set by the caller is refused: the stamp is the one source, never overwritten.
- The stamp goes through msgpack and Redis's Lua `cjson`: keep it to strings, numbers and non-empty values. An empty array comes back as `{}`, `null` fields vanish, and numbers keep about 14 significant digits.
- `readMetadata` returns what is stored, unvalidated: check the fields before you trust them.
- A job added by `queue.add` (or by another producer) has no stamp: the worker gets `metadata: undefined`.
- The stamp lives in the job's `opts` hash field, so a dashboard that shows job options shows it, and it lives as long as the job (the helper's default `removeOnComplete` deletes the job).

### Key prefix

`prefix` sets the prefix of every Redis key the queue uses (BullMQ's default is `bull`), on the Queue and on the Worker, so one option cannot leave them disagreeing. It is opt-in and unset changes nothing. It is a non-empty string without whitespace or braces (a brace would move the cluster hash tag the helper puts around the queue name). A `queueOptions.prefix` or `workerOptions.prefix` that differs from it is refused.

A developer machine that sometimes runs against the shared DEV Redis must not take DEV jobs. Give it a prefix of its own and leave DEV, UAT and PROD on today's keys:

```typescript
const developer = process.env.USER ?? process.env.USERNAME ?? 'dev';
const prefix = process.env.NODE_ENV === 'development' ? `bull:local:${developer}` : undefined;

const worker = BullMQHelper.newInstance({ queueName: 'mail', identifier: 'mail-worker', role: 'worker', redisConnection: redis, prefix });
```

> [!WARNING]
> Changing the prefix of a queue that already has data **strands the old keys**: waiting, active, delayed and failed jobs, repeatable jobs and job schedulers all live under `<old prefix>:<queue>:*`, and a helper with the new prefix sees an empty queue. To move a queue: stop the producers; let the workers drain the queue under the old prefix; switch producers and workers to the new prefix together; re-register repeatable jobs and job schedulers on the new prefix (`upsertJobScheduler`) and remove the old ones with a `Queue` on the old prefix; then delete what is left under the old prefix.

### Configuration lifecycle

The constructor calls `configure()`, which switches on `role`:

| `role` | Method called | Result |
|--------|---------------|--------|
| `'queue'` | `configureQueue()` | Builds `this.queue` (BullMQ `Queue`); attaches an `'error'` listener |
| `'worker'` | `configureWorker()` | Builds `this.worker` (BullMQ `Worker`); attaches `'completed'`, `'failed'`, `'error'` listeners |
| missing (falsy) | neither | Logs `'Invalid client role to configure'` and returns - **does not throw** |
| any other value | neither | **Silent.** No log, no throw. `this.queue` and `this.worker` both stay `undefined` |

> [!WARNING]
> A typo'd `role` (for example `'Worker'` instead of `'worker'`) hits the "any other value" row above - not the "missing" row. Nothing gets logged. The helper looks constructed, but `.queue` and `.worker` are both `undefined` until you call one and hit a `TypeError`.

`configureQueue()` and `configureWorker()` each guard on `queueName`. An empty `queueName` logs `'Invalid queue name'` (or `'Invalid worker name'`) and returns - `this.queue` / `this.worker` stay `undefined`. Neither path throws. A misconfigured helper fails later instead, the first time you call `.queue.add(...)` or use `.worker`.

> [!NOTE]
> An `'error'` event with no listener is re-thrown by Node's `EventEmitter` and crashes the process. `BullMQHelper` always attaches an `'error'` listener to both `queue` and `worker`. A transient Redis error gets logged instead of taking the process down.

`onWorkerDataCompleted` and `onWorkerDataFail` run through an internal hook wrapper. It absorbs both synchronous throws and rejected promises, logging them instead of propagating. A broken callback can't crash the worker or block the next job.

### Cluster queue name wrapping

- **Detects cluster mode.** `resolveQueueName()` checks whether `redisConnection.getClient()` is a cluster client: `isCluster === true`, or a `nodes` function (a structural check, not `instanceof Cluster`).
- **Wraps the name in a hash-tag.** When the connection is a cluster and `queueName` does not already start with `{`, the name is wrapped: `email-queue` becomes `{email-queue}`.
- **Why.** This forces BullMQ's queue keys onto a single cluster slot, which BullMQ requires for cluster mode. You do not need to wrap the name yourself.

### Default job options

Every job added via `queue.add()` is created with:

```typescript
defaultJobOptions: {
  removeOnComplete: true,
  removeOnFail: true,
}
```

BullMQ does not retain job records after they finish (success or failure). Your `queueOptions.defaultJobOptions` merge over these key by key: `{ attempts: 3 }` adds retries and keeps both clean-up defaults, and `removeOnFail: false` turns one off.

### Redis Cluster setup

`RedisClusterHelper` sets `maxRetriesPerRequest: null` by default, which BullMQ requires. It merges that key with your `clusterOptions.redisOptions`, so TLS and the like keep it; an explicit value of yours wins. The password is top-level, for every node:

```typescript
import { BullQueueRoles, RedisClusterHelper } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';

const redisHelper = new RedisClusterHelper({
  name: 'cluster-redis',
  nodes: [
    { host: 'node1.redis.example.com', port: 6379 },
    { host: 'node2.redis.example.com', port: 6379 },
    { host: 'node3.redis.example.com', port: 6379 },
  ],
  password: 'your-password',
  clusterOptions: {
    enableReadyCheck: true,
    scaleReads: 'slave',
    redisOptions: { tls: {} },
  },
});

const worker = BullMQHelper.newInstance({
  queueName: 'my-queue',
  identifier: 'cluster-worker',
  role: BullQueueRoles.WORKER,
  redisConnection: redisHelper,
  onWorkerData: async job => {
    // process job
  },
});
```

### close()

```typescript
await producer.close();
await consumer.close();
```

Calls `worker?.close()` then `queue?.close()` in sequence, then quits every connection it handed to BullMQ (BullMQ never quits a client it is given). All of it runs even if a step fails, so a failing worker close never leaks a Redis connection. If either fails, `close()` throws one `ApplicationError` aggregating both failure messages - only after both close attempts have run.

### API summary

| Member | Returns | Description |
|--------|---------|--------------|
| `static newInstance(opts)` | `BullMQHelper` | Factory, equivalent to `new BullMQHelper(opts)`. |
| `configure()` | `void` | Dispatches to `configureQueue()` or `configureWorker()` based on `role`. Called automatically by the constructor. |
| `configureQueue()` | `void` | Builds the BullMQ `Queue`. |
| `configureWorker()` | `void` | Builds the BullMQ `Worker`. |
| `close()` | `Promise<void>` | Gracefully closes worker and queue connections. |
| `add({ name, data, opts? })` | `Promise<Job>` | Adds a job, stamped by the `metadata` option. `role: 'queue'` only. |
| `static readMetadata({ job })` | `TMetadata \| undefined` | The stamp on a job, for `onWorkerDataCompleted`, `onWorkerDataFail` and a direct `Worker`. |
| `queue` | `Queue<TQueueElement, TQueueResult>` | Present when `role: 'queue'`. Adding through it directly is allowed and **unstamped**. |
| `worker` | `Worker<TQueueElement, TQueueResult>` | Present when `role: 'worker'`. |

## SequentialQueueHelper

`Source ->` [`packages/helpers/src/modules/queue/internal/sequential/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/internal/sequential/helper.ts)

A generator-driven, in-memory queue that processes one element at a time within a single process - no Redis, no persistence.

### Constructor

```typescript
import { SequentialQueueHelper } from '@venizia/ignis-helpers';

const queue = new SequentialQueueHelper<string>({
  identifier: 'task-queue',
  autoDispatch: true,
  onMessage: async ({ identifier, queueElement }) => {
    console.log(`[${identifier}] Processing:`, queueElement.payload);
  },
  onDataEnqueue: async ({ identifier, queueElement }) => {
    console.log(`[${identifier}] Enqueued:`, queueElement.payload);
  },
  onDataDequeue: async ({ identifier, queueElement }) => {
    console.log(`[${identifier}] Dequeued:`, queueElement.payload);
  },
  onStateChange: async ({ identifier, from, to }) => {
    console.log(`[${identifier}] State: ${from} -> ${to}`);
  },
});
```

### IQueueCallback

`IQueueCallback<TElementPayload>`, constructed together with `identifier: string`.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `autoDispatch` | `boolean` | `true` | When `true`, `enqueue()` automatically calls `nextMessage()`. |
| `onMessage` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | - | Message processor. If omitted, the internal generator logs a warning and never initializes - nothing is ever processed. |
| `onDataEnqueue` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | - | Fired after an element is pushed onto `storage`. |
| `onDataDequeue` | `(opts: { identifier: string; queueElement: TQueueElement<T> }) => TValueOrPromise<void>` | - | Fired after an element is shifted off `storage`. |
| `onStateChange` | `(opts: { identifier: string; from: TQueueStatus; to: TQueueStatus }) => TValueOrPromise<void>` | - | Fired on every state transition. |

All four hooks run through an internal wrapper that absorbs synchronous throws and promise rejections, logging them instead. A broken callback can't break the state machine.

### TQueueElement

```typescript
type TQueueElement<T> = { isLocked: boolean; payload: T };
```

`isLocked` marks whether the head element is currently being handed to `onMessage`. It is distinct from the queue-level `lock()`/`unlock()` state below.

### QueueStatuses and the state machine

```
WAITING ──enqueue──> PROCESSING ──done──> WAITING
   │                     │
   └──lock()──> LOCKED <─┘
                  │
              unlock()──> WAITING
                  │
              settle()──> SETTLED (terminal)
```

| State | Value | Description |
|-------|-------|-------------|
| `QueueStatuses.WAITING` | `'000_WAITING'` | Idle, ready to process the next element. |
| `QueueStatuses.PROCESSING` | `'100_PROCESSING'` | Currently running `onMessage` for the head element. |
| `QueueStatuses.LOCKED` | `'200_LOCKED'` | Paused. Elements can still be enqueued; nothing processes until `unlock()`. |
| `QueueStatuses.SETTLED` | `'300_SETTLED'` | Terminal. No further elements accepted. |

- **Why numeric prefixes.** `'000_...'` through `'300_...'` make `state >= QueueStatuses.LOCKED` and `state > QueueStatuses.LOCKED` valid string comparisons. `lock()` and `unlock()` use exactly that to guard against re-entering from an invalid state.

### Processing loop

Internally, `_messageListener()` is a generator that loops `while (true) { yield this.handleMessage(); }`. `nextMessage()` calls `generator.next()` only when `state === WAITING`. Any other state logs a warning and returns without advancing. `handleMessage()`:

1. Reads the head element (`getElementAt(0)`). Returns early if it's empty or already `isLocked`.
2. Transitions `WAITING -> PROCESSING` (skipped if already `LOCKED`/`SETTLED`).
3. Marks the head `isLocked = true`, adds it to `processingEvents`, and awaits `onMessage`.
4. Dequeues the completed element and removes it from `processingEvents`.
5. Transitions back to `WAITING` (skipped if `LOCKED`/`SETTLED`).
6. Checks `storage`:

| `storage` after step 5 | What happens |
|---|---|
| Empty, and `settle()` was requested | Transitions to `SETTLED` and stops |
| Empty, and no `settle()` requested | Stops here. The queue idles until the next `enqueue()` |
| Not empty | Calls `nextMessage()` to continue the loop immediately |

A failing `onMessage` handler is logged and swallowed by the same hook wrapper described above. The element is still dequeued, and the loop continues. `onMessage` owns its own retry policy - the queue itself never retries.

### Methods

| Method | Returns | Description |
|--------|---------|--------------|
| `enqueue(payload)` | `Promise<void>` | Pushes an element onto `storage`; guarded (see below) |
| `dequeue()` | `TQueueElement<T> \| undefined` | Shifts the head element off `storage` and fires `onDataDequeue`. |
| `nextMessage()` | `void` | Advances the generator. Only effective when `state === WAITING`; otherwise logs a warning and returns. |
| `lock()` | `void` | Transitions to `LOCKED`. No-ops (logs an error) if already `LOCKED` or `SETTLED`. |
| `unlock(opts)` | `void` | Transitions to `WAITING`; guarded (see below) |
| `settle()` | `void` | Sets the settle flag and moves toward `SETTLED` |
| `isSettled()` | `boolean` | `true` when `state === SETTLED` and `storage` is empty. |
| `close()` | `void` | Calls `settle()`, then terminates the generator via `generator.return(...)`. |
| `getElementAt(position)` | `TQueueElement<T>` | Peek at an element by index (`storage[position]`). |
| `getState()` | `TQueueStatus` | Current state. |
| `getTotalEvent()` | `number` | Total elements ever enqueued (monotonic counter, not decremented on dequeue). |
| `getProcessingEvents()` | `Set<TQueueElement<T>>` | The element(s) currently mid-`onMessage`. |

`enqueue()` no-ops (logs an error) if `state === SETTLED` or settle was requested, and no-ops silently if `payload` is falsy. It calls `nextMessage()` when `autoDispatch` is `true`.

`unlock(opts)` takes `opts: { shouldProcessNextElement?: boolean }` (default `true`). It no-ops (logs an error) if `state > LOCKED` (that is, already `SETTLED`), and calls `nextMessage()` unless `shouldProcessNextElement` is `false`.

`settle()` transitions immediately to `SETTLED` unless the state is `PROCESSING`; in that case `handleMessage()` finishes the transition once `storage` empties.

> [!NOTE]
> Once `SETTLED`, `enqueue()` permanently rejects new elements - there is no way to reopen a settled queue. Construct a new `SequentialQueueHelper` instance instead.

## HfQueueHelper

`Source ->` [`packages/helpers/src/modules/queue/internal/hf/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/internal/hf/helper.ts)

- **O(1) FIFO, not a job queue.** A generic, high-frequency, single-consumer primitive for enqueue, dequeue, and cancel. It's backed by an array plus a moving head index - never `Array.shift()`, which is O(n).
- **No callbacks, no state machine, not thread-safe.** It is the low-level queue the pool helper's waiter list is built on, not a job-processing API.
- **Reach for `SequentialQueueHelper` instead** unless you specifically need a bare FIFO with cancellable entries.

```typescript
import { HfQueueHelper } from '@venizia/ignis-helpers';

const queue = new HfQueueHelper<{ task: string }>({ scope: 'my-waiter-queue' });

const node = queue.enqueue({ value: { task: 'resize-image' } });
queue.cancel({ node }); // O(1) removal without scanning

const next = queue.dequeue(); // null when empty
const remaining = queue.drain(); // remove + return every live value, emptying the queue
```

| Member | Returns | Description |
|--------|---------|--------------|
| constructor | - | `opts?: { scope?: string }` - unlike other queue helpers, this takes `scope`, not `identifier`. |
| `size` | `number` (getter) | Count of live (enqueued, not yet dequeued or cancelled) entries. |
| `enqueue(opts)` | `IHfQueueNode<T>` | `opts: { value: T }`. Appends and returns a node handle. |
| `dequeue()` | `T \| null` | Removes and returns the next live value in FIFO order, skipping cancelled nodes. `null` when empty. |
| `cancel(opts)` | `void` | `opts: { node: IHfQueueNode<T> }`. Marks a queued node cancelled; idempotent. |
| `drain()` | `T[]` | Removes and returns every remaining live value in FIFO order, emptying the queue. |

Consumed entries are compacted out of the backing array once the consumed prefix exceeds 256 entries and covers at least half the array. This keeps every operation amortized O(1).

## MQTTClientHelper

`Source ->` [`packages/helpers/src/modules/queue/mqtt/helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/mqtt/helper.ts)

### Constructor

```typescript
import { MQTTClientHelper } from '@venizia/ignis-helpers/mqtt';

const client = new MQTTClientHelper({
  identifier: 'iot-gateway',
  url: 'mqtt://broker.example.com:1883',
  options: { keepalive: 60 },
  onConnect: () => {
    client.subscribe({ topics: ['devices/+/status'] });
  },
  onMessage: ({ topic, message }) => {
    console.log(topic, message.toString());
  },
  onDisconnect: () => console.log('Disconnected'),
  onError: error => console.error('Connection error:', error.message),
  onClose: error => {
    if (error) console.error('Connection closed with error:', error);
  },
});
```

The constructor calls `configure()` automatically, which connects via `mqtt.connect(url, options)`. Calling `configure()` again is a no-op (logs and returns) whenever `this.client` already exists - even if that client later disconnected without you calling `close()`.

### IMQTTClientOptions

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `identifier` | `string` | - | Scoped-logging identifier. |
| `url` | `string` | - | MQTT broker URL. Must be non-empty - throws an `ApplicationError` (status 500) if empty. |
| `options` | `mqtt.IClientOptions` | - | MQTT.js client options (username, password, keepalive, ...). |
| `onMessage` | `(opts: { topic: string; message: Buffer }) => void` | - | Required. Message handler for all subscribed topics. |
| `onConnect` | `() => void` | - | Fired on the `'connect'` event. |
| `onDisconnect` | `() => void` | - | Fired on the `'disconnect'` event. |
| `onError` | `(error: Error) => void` | - | Fired on the `'error'` event. |
| `onClose` | `(error?: Error) => void` | - | Fired on the `'close'` event. |

> [!NOTE]
> At connect time, `MQTTClientHelper` logs the broker `url` through `Redact.urlCredentials()` and `options` through `Redact.secrets()`. A password embedded in the URL (`mqtts://user:hunter2@broker:8883`) never reaches the log. Only `mqtts://user:[REDACTED]@broker:8883` does.

### Methods

| Method | Returns | Description |
|--------|---------|--------------|
| `configure()` | `void` | Connects to the broker and wires the client listeners; the constructor calls it |
| `getClient()` | `mqtt.MqttClient \| undefined` | The underlying MQTT.js client. |
| `subscribe(opts)` | `Promise<string[]>` | `opts: { topics: string[] }`. Rejects with an `ApplicationError` (status 400) if the client is not connected. |
| `publish({ topic, message })` | `Promise<{ topic, message }>` | Rejects with an `ApplicationError` (status 400) if the client is not connected. |
| `close(opts?)` | `Promise<void>` | Ends the client; resolves once the driver reports the connection ended |

`configure()` wires the `connect`, `disconnect`, `message`, `error` and `close` listeners, and is a no-op if `this.client` already exists.

`close(opts?)` takes `opts?: { isForce?: boolean }` (default `false`) and ends the client via `client.end(isForce, undefined, callback)`. It is safe to call more than once.

## Troubleshooting

### "Invalid queue name" / "Invalid worker name"

**Cause:** `queueName` is empty when `BullMQHelper` configures a queue or worker. This is a **logged error, not a thrown exception** - `this.queue` / `this.worker` are never assigned.

**Fix:** Provide a non-empty `queueName`:

```typescript
// Wrong - this.queue stays undefined, calling .queue.add(...) throws later
new BullMQHelper({ queueName: '', role: 'queue', identifier: 'x', redisConnection: redis });

// Correct
new BullMQHelper({ queueName: 'my-email-queue', role: 'queue', identifier: 'x', redisConnection: redis });
```

### "Invalid client role to configure"

**Cause:** `role` is missing or empty (falsy). Logged, not thrown.

**Also watch for:** a `role` that IS a non-empty string but not `'queue'`/`'worker'` (a typo like `'Worker'`) triggers **no log at all**. `configure()` silently does nothing, and `this.queue`/`this.worker` both stay `undefined` - see [Configuration lifecycle](#configuration-lifecycle).

**Fix:**

```typescript
new BullMQHelper({ role: 'worker', queueName: 'q', identifier: 'x', redisConnection: redis, /* ... */ });
```

### "Invalid url to configure mqtt client!"

**Cause:** `url` is empty when constructing `MQTTClientHelper`. **This one throws** an `ApplicationError` (status 500).

**Fix:**

```typescript
new MQTTClientHelper({ url: 'mqtt://localhost:1883', identifier: 'x', options: {}, onMessage: () => {} });
```

### "MQTT Client is not available to subscribe topic!" / "... to publish message!"

**Cause:** `subscribe()` or `publish()` called before the client finished connecting, or after it disconnected. Rejects with an `ApplicationError` (status 400).

**Fix:** Call `subscribe()`/`publish()` from inside `onConnect`, or check `client.getClient()?.connected` first.

### Elements not processing in `SequentialQueueHelper`

**Checklist:**
- `onMessage` must be provided - without it, the generator never initializes and nothing is ever processed.
- Check `getState()`. A `LOCKED` queue accepts `enqueue()` but never processes. Call `unlock({ shouldProcessNextElement: true })` to resume.
- Check `autoDispatch`. If it's `false`, call `nextMessage()` manually after each `enqueue()`.
- Check `isSettled()`. A settled queue rejects new elements - construct a new instance instead.

## Import Reference

```typescript
import {
  SequentialQueueHelper,
  QueueStatuses,
  HfQueueHelper,
} from '@venizia/ignis-helpers';

import type {
  TQueueStatus,
  TQueueElement,
  IQueueCallback,
  IHfQueueNode,
  TBullQueueRole,
} from '@venizia/ignis-helpers';

import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';

import { MQTTClientHelper } from '@venizia/ignis-helpers/mqtt';
import type { IMQTTClientOptions } from '@venizia/ignis-helpers/mqtt';
```

## See also

- [Queue overview](/extensions/helpers/queue/) - introduction and the most common tasks
- [Redis Helper - Full Reference](/extensions/helpers/redis/reference) - `IRedisHelper`, `duplicateClient()`, and the `maxRetriesPerRequest` defaults per topology
- [Kafka Helpers](/extensions/helpers/kafka/) - the fourth queueing backend
- [BullMQ documentation](https://docs.bullmq.io/) - underlying job queue library
- [MQTT.js](https://github.com/mqttjs/MQTT.js) - underlying MQTT client library
