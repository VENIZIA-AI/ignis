---
title: Kafka Consumer
description: KafkaConsumerHelper - message callbacks, failure handling, automatic reconnect, and lag monitoring
difficulty: intermediate
---

# Consumer

How do you read a continuous Kafka stream across restarts and replicas without skipping messages or crashing on broker drops? Picture a consumer group as a team of clerks: Kafka assigns each partition to one clerk at a time, and each clerk stamps its bookmark (`commit()`) only after the work is durably saved.

## Basic usage

Construct `KafkaConsumerHelper`, then call `start()` explicitly - construction never begins consuming.

```typescript
import { stringDeserializers } from '@platformatic/kafka';
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import { KafkaConsumerHelper } from '@venizia/ignis-helpers/kafka';

const logger = LoggerFactory.getLogger(['OrderConsumer']);

const helper = KafkaConsumerHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-consumer',
  groupId: 'order-processing',
  deserializers: stringDeserializers,
  onMessage: async ({ message }) => {
    logger.info('%s[%d] @%s: %s', message.topic, message.partition, message.offset, message.key);
    await message.commit();
  },
  onMessageError: ({ error, message }) => {
    logger.error('Message failed (%s): %s', message?.key ?? 'stream', error.message);
  },
  onReconnectError: ({ error, attempt, maxAttempts }) => {
    logger.error('Reconnect %d/%d failed: %s', attempt, maxAttempts, error.message);
  },
});

await helper.start({ topics: ['orders'], fallbackMode: 'earliest' });

// On shutdown
await helper.close();
```

Open defaults when omitted:

- **No TLS or SASL** - see [Connection & Authentication](./producer#connection-authentication).
- **`autocommit: false`** - call `await message.commit()` after durable work, or offsets never advance.
- **`mode: 'committed'` and `fallbackMode: 'latest'`** - when a partition has no committed offset yet, `'latest'` skips records written while the consumer was down. Set `fallbackMode: 'earliest'` so no initial records are skipped.
- **No automatic retry on `onMessage` errors**; `maxReconnectAttempts: 5` (`2s` delay); `shutdownTimeout: 30s`.

## Multiple replicas

When multiple replicas share one `groupId`, Kafka assigns each partition to **one** active consumer at a time. Ordering holds within each partition, excess replicas beyond the partition count sit idle, and crashes trigger a rebalance. Set `groupInstanceId` (static membership) to avoid rebalances during restarts shorter than `sessionTimeout`.

## Callback flow and error routing

```mermaid
flowchart LR
  StreamData["Stream message"] --> OnMessage["onMessage({ message })"]
  OnMessage -->|"resolves"| OnDone["onMessageDone({ message })"]
  OnMessage -->|"throws"| OnMsgErr["onMessageError({ error, message })"]
  OnDone -->|"throws"| OnMsgErr
  StreamErr["Stream error event"] --> CheckStream{"onStreamError set?"}
  CheckStream -->|"yes"| OnStreamErr["onStreamError({ error })"]
  CheckStream -->|"no"| OnMsgErrNoMsg["onMessageError({ error })"]
  ReconnErr["Reconnect failure"] --> CheckReconn{"onReconnectError set?"}
  CheckReconn -->|"yes"| OnReconnErr["onReconnectError({ error, attempt, maxAttempts })"]
  CheckReconn -->|"no"| OnMsgErrNoMsg
```

- `onStreamError` and `onReconnectError` take precedence over `onMessageError`. Only `onReconnectError` receives `{ attempt, maxAttempts }`.
- `start()` always attaches a stream `'error'` listener, even with no callbacks, so pull-style consumers do not crash on a broker drop.

## When a message fails

> [!WARNING] A failed message is not retried
> When `onMessage` throws, the helper logs the error, fires `onMessageError` without awaiting it, and moves to the next message. A later `message.commit()` on that partition commits past the failed offset. Without a commit, a restart or rebalance delivers it again.

Retry transient errors, route poison messages to a dead-letter topic, and commit only after handling or dead-lettering succeeds:

```typescript
import type { Message } from '@platformatic/kafka';
import { stringDeserializers, stringSerializers } from '@platformatic/kafka';
import {
  AppEnvs,
  DurationMultipliers,
  DurationUnits,
  Execution,
  getError,
  type IDuration,
  LoggerFactory,
  Parser,
} from '@venizia/ignis-helpers';
import {
  KafkaAcks,
  KafkaConsumerHelper,
  KafkaProducerHelper,
} from '@venizia/ignis-helpers/kafka';

type TOrderMessage = Message<string, string, string, string>;

const buildResilientHandler = (opts: {
  handle: (opts: { message: TOrderMessage }) => Promise<unknown>;
  deadLetter: (opts: { message: TOrderMessage; error: unknown }) => Promise<unknown>;
  attempts?: number;
  baseDelay?: IDuration;
  commitTimeout?: IDuration;
}) => {
  const {
    handle,
    deadLetter,
    attempts = 3,
    baseDelay = { value: 500, unit: DurationUnits.MILLISECOND },
    commitTimeout = { value: 10, unit: DurationUnits.SECOND },
  } = opts;
  const baseDelayMs = DurationMultipliers.requireMilliseconds({
    duration: baseDelay,
    name: 'baseDelay',
  });
  const logger = LoggerFactory.getLogger(['OrderConsumer']);
  let isStopped = false;

  return async ({ message }: { message: TOrderMessage }) => {
    if (isStopped) {
      throw getError({ message: 'Consumer stopped: dead-letter write failed' });
    }

    let failure: { error: unknown } | undefined;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await handle({ message });
        failure = undefined;
        break;
      } catch (error) {
        failure = { error };
        logger.error(
          'Failed %s[%d] @%s attempt %d/%d: %s',
          message.topic,
          message.partition,
          message.offset,
          attempt,
          attempts,
          Parser.toError({ error }).message,
        );

        if (attempt < attempts) {
          await Execution.sleep({
            duration: { value: baseDelayMs * attempt, unit: DurationUnits.MILLISECOND },
          });
        }
      }
    }

    if (failure) {
      try {
        await deadLetter({ message, error: failure.error });
      } catch (error) {
        isStopped = true;
        throw error;
      }
    }

    await Execution.withTimeout({
      call: () => {
        return message.commit();
      },
      timeout: commitTimeout,
    });
  };
};

const brokers = AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(',');
const deadLetters = KafkaProducerHelper.newInstance({
  bootstrapBrokers: brokers,
  clientId: 'order-dead-letters',
  serializers: stringSerializers,
  acks: KafkaAcks.ALL,
});

const saveOrder = async (opts: { message: TOrderMessage }) => {
  // Persist order + processed message marker atomically
  void opts.message;
};

const consumer = KafkaConsumerHelper.newInstance({
  bootstrapBrokers: brokers,
  clientId: 'order-consumer',
  groupId: 'order-processing',
  deserializers: stringDeserializers,
  onMessage: buildResilientHandler({
    handle: ({ message }) => {
      return saveOrder({ message });
    },
    deadLetter: ({ message }) => {
      return deadLetters.getProducer().send({
        messages: [{ topic: 'orders.dead-letter', key: message.key, value: message.value }],
      });
    },
  }),
  onMessageError: ({ error }) => {
    LoggerFactory.getLogger(['OrderAlerts']).error('Consumer error: %s', error.message);
  },
});

await consumer.start({ topics: ['orders'], fallbackMode: 'earliest' });
```

Operational invariants:

- **Idempotency:** A crash before `commit()` or a rebalance during retries can run the same message twice (even concurrently on two replicas). Store a processed-message marker atomically with your write.
- **Dead-letter topic:** Pre-create it (`autocreateTopics` defaults to `false`). Keep sensitive payloads out of error logs.
- **Blocking and recovery:** Retries pause all partitions on that consumer (default waits total `1.5s`, so a longer outage sends every message to the dead-letter topic), and dead-lettering breaks strict order. Once a dead-letter write fails, `isStopped` blocks further commits so offsets cannot skip the lost message; restart to recover.
- **Bounded commits:** A `commit()` during shutdown or rebalance can stay pending; `Execution.withTimeout` caps the wait without canceling the underlying request. A late `commit()` from a previous owner after a rebalance can move the committed offset backward.

## Starting, reconnect, lag, and direct streams

Calling `start()` twice logs a warning and returns.

> [!WARNING] Manual offsets require the native consumer
> `IKafkaConsumeStartOptions` accepts `mode: 'manual'` in its type, but `start()` does not accept an `offsets` array, so `@platformatic/kafka` throws `Must specify offsets when the stream mode is MANUAL.`. Call `helper.getConsumer().consume({ topics, mode: 'manual', offsets })` directly instead.

**Automatic reconnect** runs **only when `onMessage` is set** (pull consumers handle reconnects themselves). When `getConnectedBrokerCount()` hits `0`, the helper marks the session stale, destroys the stream immediately, waits `reconnectDelay`, rebuilds a fresh `Consumer` for a clean group rejoin (re-arming lag monitoring), and stops after `maxReconnectAttempts` consecutive failures (processing stays stopped until you call `start()` again).

**Lag monitoring:** call `helper.startLagMonitoring({ topics, interval })` (default `30s`) to deliver lag maps to `onLag` / `onLagError`, `stopLagMonitoring()` to stop, or `await helper.getConsumer().getLag({ topics })` for a one-shot check.

**Pull-style stream:** omit `onMessage` and iterate `helper.getStream()` after `start()` (or `helper.getConsumer().consume(...)`). `message.offset` and `message.timestamp` are `bigint` - call `message.toJSON()` instead of passing `message` directly to `JSON.stringify`.

## Shutdown

`close()` stops lag monitoring, closes the stream and client, and resets health state to `'disconnected'`:

- **Graceful (default):** waits up to one `shutdownTimeout` (`30s`) to close the stream (committing queued offsets), drain the consume loop (including any running `onMessage`), and close the client; on timeout, waits up to one more `shutdownTimeout` for a forced client close.
- **Forced (`{ isForce: true }`):** skips waiting for the consume loop and waits up to one `shutdownTimeout` for `client.close(true)`.

Never `await helper.close()` inside `onMessage` - graceful `close()` waits for `onMessage` and deadlocks until `shutdownTimeout`.

## Reference

### Consumer options

`IKafkaConsumerOptions<KeyType = string, ValueType = string, HeaderKeyType = string, HeaderValueType = string>` extends [IKafkaConnectionOptions](./producer#connection-authentication).

| Option | Type | Default | Description |
|---|---|---|---|
| `groupId` | `string` | required | Consumer group ID |
| `identifier` | `string` | `'kafka-consumer'` | Scoped logger identifier |
| `deserializers` | `Partial<Deserializers<K, V, HK, HV>>` | none (`Buffer`) | Deserializers (cannot pair with `registry`) |
| `autocommit` | `boolean \| IDuration` | `KafkaDefaults.AUTOCOMMIT` (`false`) | `true` commits each fetched batch on push (before `onMessage` finishes); `IDuration` commits on an interval (`>= 100ms`) |
| `sessionTimeout` | `IDuration` | `KafkaDefaults.SESSION_TIMEOUT` (`60s`) | Heartbeat expiry timeout |
| `heartbeatInterval` | `IDuration` | `KafkaDefaults.HEARTBEAT_INTERVAL` (`10s`) | Heartbeat cadence (`<= sessionTimeout`, `<= rebalanceTimeout`) |
| `rebalanceTimeout` | `IDuration` | `sessionTimeout` | Max rebalance window (`>= sessionTimeout`) |
| `highWaterMark` | `number` | `KafkaDefaults.HIGH_WATER_MARK` (`1024`) | Stream message buffer limit |
| `minSize` | `ISize` | `KafkaDefaults.MIN_SIZE` (`1 byte`) | Min bytes per fetch response |
| `maxSize` | `ISize` | `KafkaDefaults.MAX_SIZE` (`10 MB`) | Max bytes per fetch response (per-partition capped at `min(maxSize, 1 MB)`) |
| `maxWaitTime` | `IDuration` | `KafkaDefaults.MAX_WAIT_TIME` (`5s`) | Max broker wait for `minSize` |
| `metadataMaxAge` | `IDuration` | `KafkaDefaults.METADATA_MAX_AGE` (`5m`) | Cluster metadata cache TTL |
| `groupProtocol` | `TKafkaGroupProtocol` | `KafkaGroupProtocol.CLASSIC` (`'classic'`) | `'classic'` or `'consumer'` (KIP-848, Kafka `3.7+`) |
| `groupInstanceId` | `string` | none | Static membership ID |
| `shutdownTimeout` | `IDuration` | `KafkaDefaults.SHUTDOWN_TIMEOUT` (`30s`) | Per-stage shutdown cap (`<= 2147483647` ms) |
| `registry` | `SchemaRegistry` | none | Schema registry (cannot pair with `deserializers`) |
| `onBrokerConnect` / `onBrokerDisconnect` | `TKafkaBrokerEventCallback` | none | Broker socket hooks (`{ broker }`) |
| `onMessage` / `onMessageDone` | message callbacks | none | Main handler and post-success hook (`{ message }`) |
| `onMessageError` | `TKafkaMessageErrorCallback<K, V, HK, HV>` | none | Handler error hook and fallback (`{ error, message? }`) |
| `onStreamError` / `onReconnectError` | error callbacks | none | Dedicated transport/reconnect hooks (override `onMessageError`) |
| `onGroupJoin` / `onGroupLeave` / `onGroupRebalance` / `onHeartbeatError` | group callbacks | none | Consumer group lifecycle hooks |
| `onLag` / `onLagError` | lag callbacks | none | Lag polling hooks (`{ lag }` / `{ error }`) |

### `start()` options

| Option | Type | Default | Description |
|---|---|---|---|
| `topics` | `string[]` | required | Topics to subscribe to |
| `mode` | `MessagesStreamModeValue` | `KafkaDefaults.CONSUME_MODE` (`'committed'`) | `'committed'`, `'latest'`, or `'earliest'` |
| `fallbackMode` | `MessagesStreamFallbackModeValue` | `KafkaDefaults.CONSUME_FALLBACK_MODE` (`'latest'`) | Offset when uncommitted: `'latest'`, `'earliest'`, or `'fail'` |
| `reconnectDelay` | `IDuration` | `KafkaDefaults.RECONNECT_DELAY` (`2s`) | Wait before each reconnect attempt |
| `maxReconnectAttempts` | `number` | `KafkaDefaults.MAX_RECONNECT_ATTEMPTS` (`5`) | Consecutive reconnect failures before stopping |

### Helper API

| Method | Returns | Description |
|---|---|---|
| `KafkaConsumerHelper.newInstance(opts)` | `KafkaConsumerHelper<K, V, HK, HV>` | Creates a consumer helper |
| `getConsumer()` | `Consumer<K, V, HK, HV>` | Underlying `@platformatic/kafka` `Consumer` |
| `getStream()` | `MessagesStream \| null` | Active stream after `start()` |
| `start(opts)` | `Promise<void>` | Starts stream and callback consume loop |
| `startLagMonitoring(opts)` / `stopLagMonitoring()` | `void` | Starts (default `30s`) or stops lag polling |
| `isReady()` | `boolean` | `getHealthStatus() === 'connected'` and `getConsumer().isActive()` |
| `close(opts?)` | `Promise<void>` | Stops lag, closes stream and client, resets health state |

Shared health methods live in [Kafka Overview](./#shared-health-and-shutdown).

## See also

- [Producer](./producer) - connection options, SASL/TLS, and producing messages
- [Admin](./admin) - create topics, inspect groups, and reset offsets
- [Examples & Troubleshooting](./examples) - IoC wiring and common error lookup
