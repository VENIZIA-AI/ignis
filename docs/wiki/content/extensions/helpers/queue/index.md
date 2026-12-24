---
title: Queue
description: Offload slow work across processes with BullMQ, sequence in-process tasks with SequentialQueueHelper, or exchange pub/sub messages over MQTT.
difficulty: intermediate
---

# Queue

**How do you hand off slow work or broadcast events without making callers wait?** IGNIS ships three queue helpers matched to different durability and delivery needs.

Picture a kitchen pass: the front counter pins order tickets to the rail and greets the next guest while cooks pull tickets at their own pace - or, for one cook working alone, a single tray worked front to back. Without a queue, HTTP handlers block on emails, webhooks, and batch jobs, and traffic spikes overload the process.

## Pick a backend

| Backend | Class | Import path | Peer dependency | Use when |
|---|---|---|---|---|
| BullMQ | `BullMQHelper` | `@venizia/ignis-helpers/bullmq` | `bullmq` (`^6.4.0`), `ioredis` (`^6.0.0`) | Jobs must survive restarts or run across workers |
| In-memory | `SequentialQueueHelper` | `@venizia/ignis-helpers` | None | One-at-a-time work in one process, no persistence |
| MQTT | `MQTTClientHelper` | `@venizia/ignis-helpers/mqtt` | `mqtt` (`^5.16.1`) | Lightweight pub/sub for devices and real-time events |

Only `SequentialQueueHelper` ships from the root export so optional peers stay off your base install. For high-throughput event streaming, see [Kafka Helpers](/extensions/helpers/kafka/).

## Durable jobs with BullMQ

Each `BullMQHelper` holds one `role` (`BullQueueRoles.QUEUE` or `BullQueueRoles.WORKER`), fixed at construction. Use `producer.add(...)` to stamp jobs with `metadata`, or `producer.queue.add(...)` for unstamped calls.

```ts
import {
  BullQueueRoles,
  LoggerFactory,
  RedisDefaults,
  RedisSingleHelper,
} from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';

interface IEmailJob {
  email: string;
  template: string;
}

const logger = LoggerFactory.getLogger(['EmailQueue']);

const redis = new RedisSingleHelper({
  name: 'queue-redis',
  host: 'localhost',
  port: 6379,
  maxRetry: RedisDefaults.RETRY_FOREVER,
});

const producer = BullMQHelper.newInstance<IEmailJob, { status: string }>({
  queueName: 'email-queue',
  identifier: 'email-producer',
  role: BullQueueRoles.QUEUE,
  redisConnection: redis,
});

const worker = BullMQHelper.newInstance<IEmailJob, { status: string }>({
  queueName: 'email-queue',
  identifier: 'email-worker',
  role: BullQueueRoles.WORKER,
  redisConnection: redis,
  numberOfWorker: 3,
  onWorkerData: async (job) => {
    logger.for('emailWorker').info('Sending %s to %s', job.data.template, job.data.email);
    return { status: 'sent' };
  },
  onWorkerDataFail: async (job, error) => {
    logger.for('emailWorker').error('Job %s failed: %s', job?.id, error.message);
  },
});

await producer.add({
  name: 'send-welcome',
  data: { email: 'user@example.com', template: 'welcome' },
});
```

Defaults that matter in production:

- **A failed job is gone.** BullMQ runs a job once unless you set `attempts`, and the helper sets `removeOnComplete: true` and `removeOnFail: true`, so nothing is left to retry or look at. For work you cannot lose, set `queueOptions.defaultJobOptions`, for example `{ attempts: 5, removeOnFail: false }`.
- **Concurrency and lock time:** workers default to `numberOfWorker: 1` and a 90-minute `lockDuration` (`BullMQDefaults.LOCK_DURATION`).
- **Clean frames and cleanup:** worker processors and listeners start in a fresh execution frame (no caller request or system rights). Call `await worker.close()` and `await producer.close()` on shutdown to quit duplicate Redis connections.

### The Redis connection requirement

Pass an `IRedisHelper` instance (`RedisSingleHelper`, `RedisSentinelHelper`, or `RedisClusterHelper`), never a raw ioredis client. One helper backs any number of queues and workers: `BullMQHelper` duplicates it via `duplicateClient()` and quits every duplicate in `close()`.

> [!IMPORTANT] Set maxRetry to RETRY_FOREVER for BullMQ
> Redis helpers default to `maxRetry: 5`. BullMQ never reconnects a client after ioredis gives up, leaving the worker idle permanently. Set `maxRetry: RedisDefaults.RETRY_FOREVER` (`-1`) on any Redis helper backing BullMQ; `BullMQHelper` logs an error if a duplicate connection ends.

All three Redis helpers set `maxRetriesPerRequest: null` automatically (merged into `clusterOptions.redisOptions` on Cluster), and `BullMQHelper` wraps cluster queue names in `{...}` hash tags automatically.

## Single-process sequencing

`SequentialQueueHelper` runs one item at a time in memory. Use `lock()` to pause processing while accepting items, `unlock({ shouldProcessNextElement: true })` to resume, and `settle()` to reject new items (it drains the active backlog only while `PROCESSING`; if `LOCKED` or `WAITING` with `autoDispatch: false`, it transitions straight to `SETTLED` without draining).

```ts
import { LoggerFactory, SequentialQueueHelper } from '@venizia/ignis-helpers';

interface IResizeTask {
  assetId: string;
  width: number;
}

const logger = LoggerFactory.getLogger(['ResizeQueue']);

const queue = new SequentialQueueHelper<IResizeTask>({
  identifier: 'resize-tasks',
  onMessage: async (opts) => {
    logger.for('onMessage').info('Resizing %s to %dpx', opts.queueElement.payload.assetId, opts.queueElement.payload.width);
  },
});

await queue.enqueue({ assetId: 'asset-1', width: 800 });
```

Defaults to watch: `storage` is unbounded in memory and lost on restart; a throwing `onMessage` is logged and its item is dropped (no built-in retries); and falsy payloads (`0`, `''`, `false`, `null`, `undefined`) are silently ignored by `enqueue()`. Each item runs in the caller's `AsyncLocalStorage` snapshot with a scoped execution frame (user and values kept, without request or system rights); items pushed straight into `storage` run in the construction context with no identity.

## Lightweight pub/sub with MQTT

`MQTTClientHelper` connects on construction and forwards messages to `onMessage`. Pass credentials in `options` (or percent-encode `user` and `password` with `encodeURIComponent` when building a URL); IGNIS redacts URL credentials and option secrets before logging.

```ts
import { AppEnvs, Execution, LoggerFactory } from '@venizia/ignis-helpers';
import { MQTTClientHelper } from '@venizia/ignis-helpers/mqtt';

const logger = LoggerFactory.getLogger(['SensorMqtt']);

const client = new MQTTClientHelper({
  identifier: 'sensor-client',
  url: 'mqtt://localhost:1883',
  options: { username: 'sensor', password: AppEnvs.getRequired('APP_ENV_MQTT_PASSWORD') },
  onConnect: () => {
    Execution.fireAndForget({
      logger,
      scope: 'subscribe',
      execution: client.subscribe({ topics: ['sensors/temperature'] }),
    });
  },
  onMessage: (opts) => {
    logger.for('onMessage').info('Topic %s: %s', opts.topic, opts.message.toString());
  },
});
```

Call `await client.close()` on shutdown; otherwise the MQTT client and its reconnect timer stay active indefinitely.

## See also

- [Queue Reference](/extensions/helpers/queue/reference)
- [Redis Helper](/extensions/helpers/redis/)
- [Kafka Helpers](/extensions/helpers/kafka/)
