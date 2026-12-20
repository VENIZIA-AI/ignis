---
title: Kafka Consumer
description: KafkaConsumerHelper - message callbacks, automatic reconnect, and lag monitoring
difficulty: intermediate
---

# Consumer

The `KafkaConsumerHelper` wraps `@platformatic/kafka`'s `Consumer` with health tracking, graceful shutdown, message callbacks, group callbacks, automatic reconnect, and lag monitoring.

```typescript
class KafkaConsumerHelper<
  KeyType = string,
  ValueType = string,
  HeaderKeyType = string,
  HeaderValueType = string,
> extends BaseKafkaHelper<Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType>>
```

## Helper API

| Method | Signature | Description |
|--------|-----------|-------------|
| `newInstance(opts)` | `static newInstance<K,V,HK,HV>(opts): KafkaConsumerHelper<K,V,HK,HV>` | Factory method |
| `getConsumer()` | `(): Consumer<K,V,HK,HV>` | Access the underlying `Consumer` |
| `getStream()` | `(): MessagesStream \| null` | Get the active stream (after `start()`) |
| `start(opts)` | `(opts: IKafkaConsumeStartOptions): Promise<void>` | Start consuming (creates stream, wires callbacks, drives automatic reconnect) |
| `startLagMonitoring(opts)` | `(opts: { topics: string[]; interval?: IDuration }): void` | Start periodic lag monitoring |
| `stopLagMonitoring()` | `(): void` | Stop lag monitoring |
| `isHealthy()` | `(): boolean` | `true` when at least one broker connected |
| `isReady()` | `(): boolean` | `isHealthy()` **and** `consumer.isActive()` |
| `getHealthStatus()` | `(): TKafkaHealthStatus` | `'connected'` \| `'disconnected'` \| `'unknown'` |
| `getConnectedBrokerCount()` | `(): number` | Number of currently connected brokers |
| `close(opts?)` | `(opts?: { isForce?: boolean }): Promise<void>` | Stop lag, close stream, close consumer |

## IKafkaConsumerOptions

```typescript
interface IKafkaConsumerOptions<KeyType, ValueType, HeaderKeyType, HeaderValueType>
  extends IKafkaConnectionOptions
```

Plus the shared [Connection & Authentication](./producer#connection-authentication) options (`bootstrapBrokers`, `clientId`, `retries`, `sasl`, `tls`, ...), documented once on the Producer page.

### Consumer Configuration

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `groupId` | `string` | - | Consumer group ID. **Required** |
| `identifier` | `string` | `'kafka-consumer'` | Scoped logging identifier |
| `deserializers` | `Partial<Deserializers<K,V,HK,HV>>` | - | Key/value/header deserializers |
| `autocommit` | `boolean \| IDuration` | `false` | Auto-commit offsets. `true` = default interval, an `IDuration` = custom interval |
| `sessionTimeout` | `IDuration` | `{ value: 60, unit: DurationUnits.SECOND }` | Session timeout - consumer removed from group if no heartbeat |
| `heartbeatInterval` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | Heartbeat interval - must be less than `sessionTimeout` |
| `rebalanceTimeout` | `IDuration` | `sessionTimeout` | Max time for rebalance. Defaults to the value of `sessionTimeout` |
| `highWaterMark` | `number` | `1024` | Stream buffer size (messages) |
| `minSize` | `ISize` | `KafkaDefaults.MIN_SIZE`, `{ value: 1, unit: SizeUnits.BYTE }` | Min size per fetch response |
| `maxSize` | `ISize` | `KafkaDefaults.MAX_SIZE`, `{ value: 10, unit: SizeUnits.MEGABYTE }` | Max size per fetch response per partition |
| `maxWaitTime` | `IDuration` | `{ value: 5, unit: DurationUnits.SECOND }` | Max time the broker waits for `minSize` |
| `metadataMaxAge` | `IDuration` | `{ value: 5, unit: DurationUnits.MINUTE }` | Metadata cache TTL |
| `groupProtocol` | `'classic' \| 'consumer'` | `'classic'` | Consumer group protocol. `'consumer'` = KIP-848 (Kafka 3.7+) |
| `groupInstanceId` | `string` | - | Static group membership ID - prevents rebalance on restart |
| `shutdownTimeout` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | How long `close()` waits for each stage. Graceful: up to one `shutdownTimeout` to end the stream, the consume loop and the client, then up to one more to force the client closed. Forced: up to one `shutdownTimeout` for the client. Positive, at most `2147483647` milliseconds |
| `registry` | `SchemaRegistry` | - | Schema registry for auto deser |

### Lifecycle Callbacks

| Option | Type | Description |
|--------|------|-------------|
| `onBrokerConnect` | `TKafkaBrokerEventCallback` | Called when broker connects |
| `onBrokerDisconnect` | `TKafkaBrokerEventCallback` | Called when broker disconnects |

### Message Callbacks

| Option | Type | Description |
|--------|------|-------------|
| `onMessage` | `TKafkaMessageCallback<K,V,HK,HV>` | Called for each message. Receives `{ message }` |
| `onMessageDone` | `TKafkaMessageDoneCallback<K,V,HK,HV>` | Called after `onMessage` succeeds. Receives `{ message }` |
| `onMessageError` | `TKafkaMessageErrorCallback<K,V,HK,HV>` | Called on processing error. Receives `{ error, message? }` |
| `onStreamError` | `TKafkaStreamErrorCallback` | Called on a stream `'error'` event. Receives `{ error }` |
| `onReconnectError` | `TKafkaReconnectErrorCallback` | Called when a reconnect attempt fails. Receives `{ error, attempt, maxAttempts }` |

`onStreamError` and `onReconnectError` take priority over `onMessageError`. Set either one and the matching failures stop reaching `onMessageError` entirely. Leave them unset and both fall back to it, which is why a reconnect failure looks like a message error until you split them apart.

Only `onReconnectError` carries `attempt` and `maxAttempts`. The fallback into `onMessageError` drops both, so a consumer that wants to alert on the last attempt has to set `onReconnectError`.

### Consumer Group Callbacks

| Option | Type | Description |
|--------|------|-------------|
| `onGroupJoin` | `TKafkaGroupJoinCallback` | Receives `{ groupId, memberId, generationId? }` |
| `onGroupLeave` | `TKafkaGroupLeaveCallback` | Receives `{ groupId, memberId }` |
| `onGroupRebalance` | `TKafkaGroupRebalanceCallback` | Receives `{ groupId }` |
| `onHeartbeatError` | `TKafkaHeartbeatErrorCallback` | Receives `{ error, groupId?, memberId? }` |

### Lag Monitoring Callbacks

| Option | Type | Description |
|--------|------|-------------|
| `onLag` | `TKafkaLagCallback` | Receives `{ lag }` (Offsets map) |
| `onLagError` | `TKafkaLagErrorCallback` | Receives `{ error }` |

## Basic Example

```typescript
import { KafkaConsumerHelper } from '@venizia/ignis-helpers/kafka';
import { stringDeserializers } from '@platformatic/kafka';

const helper = KafkaConsumerHelper.newInstance({
  bootstrapBrokers: ['localhost:9092'],
  clientId: 'order-consumer',
  groupId: 'order-processing',
  deserializers: stringDeserializers,

  // Message lifecycle
  onMessage: async ({ message }) => {
    console.log(`${message.topic}[${message.partition}] @${message.offset}: ${message.key} -> ${message.value}`);
    await message.commit();
  },
  onMessageDone: ({ message }) => {
    console.log(`Done processing: ${message.key}`);
  },
  onMessageError: ({ error, message }) => {
    console.error('Processing failed:', error.message, message?.key);
  },

  // Consumer group events
  onGroupJoin: ({ groupId, memberId }) => console.log(`Joined ${groupId} as ${memberId}`),
  onGroupLeave: ({ groupId }) => console.log(`Left ${groupId}`),
  onGroupRebalance: ({ groupId }) => console.log(`Rebalance in ${groupId}`),
  onHeartbeatError: ({ error }) => console.error('Heartbeat failed:', error),

  // Broker events
  onBrokerConnect: ({ broker }) => console.log(`Connected to ${broker.host}:${broker.port}`),
  onBrokerDisconnect: ({ broker }) => console.log(`Disconnected from ${broker.host}`),

  // Lag monitoring
  onLag: ({ lag }) => {
    for (const [topic, partitionLags] of lag) {
      partitionLags.forEach((lagValue, partition) => {
        if (lagValue > 1000n) {
          console.warn(`High lag on ${topic}[${partition}]: ${lagValue}`);
        }
      });
    }
  },
  onLagError: ({ error }) => console.error('Lag monitoring error:', error),
});

// Start consuming
await helper.start({ topics: ['orders'] });

// Start lag monitoring (optional)
helper.startLagMonitoring({ topics: ['orders'], interval: { value: 10, unit: DurationUnits.SECOND } });

// Health check
helper.isHealthy(); // true when at least one broker connected
helper.isReady();   // true when at least one broker connected AND consumer is active

// Shutdown
await helper.close();
```

## Message Callback Flow

When `start()` is called, the helper creates a `MessagesStream` and wires the callbacks:

```
Stream 'data' event
  -> onMessage({ message })
    +-- success -> onMessageDone({ message })
    +-- error   -> onMessageError({ error, message })

Stream 'error' event
  -> onStreamError({ error })            if set
  -> onMessageError({ error })           otherwise (no message available)

Reconnect attempt failed
  -> onReconnectError({ error, attempt, maxAttempts })   if set
  -> onMessageError({ error })                            otherwise (attempt count lost)
```

- **`onMessage` is the main processing callback.** Put your business logic here.
- **`onMessageDone` fires only after `onMessage` resolves successfully.** Use it for logging, metrics, and similar side effects. An error thrown from `onMessageDone` also triggers `onMessageError`.
- **`onMessageError` fires if `onMessage` throws.** It is also the fallback for stream and reconnect errors when the dedicated callbacks are unset. Those cases carry no `message`.
- **`onStreamError` and `onReconnectError` win when set.** The consumer checks each one first and only falls back to `onMessageError`. Setting them separates transport failures from business-logic failures in your alerting.
- **The stream `'error'` listener is always attached**, whether or not you pass `onMessageError`. An `EventEmitter` `'error'` event with zero listeners becomes an uncaught exception.
- **Pull-style consumers benefit too.** Without this listener, a consumer using `start()` + `getStream()` with no `onMessage` would take down the whole process on the first broker drop.

## When a message fails

> [!WARNING] A failed message is not retried
> When `onMessage` throws, the consumer logs it, calls `onMessageError` without waiting for it, and takes the next message. A later `commit()` on the same partition commits past the failed one. Without that commit, a restart or a reconnect can bring it again.

This handler retries, stores a message it cannot handle in another topic, and only then commits:

```typescript
import type { Message } from '@platformatic/kafka';
import { Execution, getError, LoggerFactory, Parser } from '@venizia/ignis-helpers';

type TOrderMessage = Message<string, string, string, string>;

export const createOnMessage = (opts: {
  handle: (opts: { message: TOrderMessage }) => Promise<unknown>; // must be idempotent
  deadLetter: (opts: { message: TOrderMessage; error: unknown }) => Promise<unknown>;
  attempts?: number;
  waitMs?: number;
  commitTimeout?: IDuration;
}) => {
  const { handle, deadLetter, attempts = 3, waitMs = 500, commitTimeout = { value: 10, unit: DurationUnits.SECOND } } = opts;
  const logger = LoggerFactory.getLogger(['OrderConsumer']);
  let isStopped = false;

  // Resolves with nothing once `handle` succeeds, else with the last error.
  const handleWithRetry = async (opts: { message: TOrderMessage }) => {
    const { topic, partition, offset } = opts.message;
    let failure: { error: unknown } | undefined;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await handle(opts);

        return undefined;
      } catch (error) {
        failure = { error };
        const reason = Parser.toError({ error }).message;

        logger.error('Failed %s[%d] @%s, attempt %d: %s', topic, partition, offset, attempt, reason);

        if (attempt < attempts) {
          await Execution.sleep({ duration: { value: waitMs * attempt, unit: DurationUnits.MILLISECOND } });
        }
      }
    }

    return failure;
  };

  return async ({ message }: { message: TOrderMessage }) => {
    // After a message that could be neither handled nor stored, nothing more is handled or committed.
    if (isStopped) {
      throw getError({ message: 'Consumer stopped: a dead-letter write failed' });
    }

    const failure = await handleWithRetry({ message });

    if (failure) {
      try {
        await deadLetter({ message, error: failure.error });
      } catch (error) {
        isStopped = true; // before the throw: the next message must not be committed
        throw error;
      }
    }

    await Execution.withTimeout({ call: () => message.commit(), timeout: commitTimeout });
  };
};
```

```typescript
import { stringDeserializers, stringSerializers } from '@platformatic/kafka';
import { KafkaAcks, KafkaConsumerHelper, KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

const deadLetters = KafkaProducerHelper.newInstance({
  bootstrapBrokers: ['localhost:9092'],
  clientId: 'order-dead-letters',
  serializers: stringSerializers,
  acks: KafkaAcks.ALL,
});

const consumer = KafkaConsumerHelper.newInstance({
  bootstrapBrokers: ['localhost:9092'],
  clientId: 'order-consumer',
  groupId: 'order-processing',
  deserializers: stringDeserializers,
  autocommit: false,
  onMessage: createOnMessage({
    handle: ({ message }) => saveOrder({ message }),
    deadLetter: ({ message }) =>
      deadLetters.getProducer().send({
        messages: [{ topic: 'orders.dead-letter', key: message.key, value: message.value }],
      }),
  }),
  onMessageError: ({ error }) => raiseAlert({ error }),
});

await consumer.start({ topics: ['orders'], fallbackMode: 'earliest' });
```

`saveOrder` and `raiseAlert` are your own work.

Your side:

- `handle` resolves only once its work is durable. It must also be safe when the same message runs again, or at the same time on two consumers: save a "done" marker together with the work, in one atomic step.
- The log carries the message of each error. Keep message values out of it.
- The dead-letter topic must exist: the producer does not create it by default. Its records can be duplicates, so replay them through the same `handle`.
- With the defaults the waits add up to 1.5 seconds, so a longer outage can send every message to the dead-letter topic.

Behaviour to expect:

- The consumer handles one message at a time: while one is retried, all its partitions wait. A dead-lettered message leaves the order.
- A crash before the commit runs a message again. A rebalance during a retry can run it, and messages already buffered, on two consumers. A late commit from the old consumer can then move the committed offset back.
- Once a dead-letter write fails, every later message ends in `onMessageError` and nothing more is committed. The consumer does not leave its group. Restart the process, or create a new consumer with a new `createOnMessage()`: the old callback keeps refusing.
- A `commit()` can stay pending, for example after the consumer closed. The handler gives up after `commitTimeout`. This does not cancel the commit.
- Do not `await` `close()` inside `onMessage`: `close()` waits for the handler.
- `close()` from outside waits for the running handler, so a `handle` that never settles blocks it. If the handler succeeds, its message is committed. The messages not yet handled come after a restart.

Run against a development broker:

| What | Cases |
|------|-------|
| With this handler | dead-letter, a dead-letter write that fails (two partitions), `close()` during a retry, a commit after close |
| With other scripts | a failed message passed by a later commit, `close()` inside the handler, a crash before the commit, a rebalance during a retry |
| Read in the source only | a commit left pending by a rebalance, the offset moving back, a `handle` that never settles, the topic not being created |
| Not run | the helper wiring above (type-checked only), a commit that the broker refuses, network or broker errors, TLS |

## start()

`start()` creates the consume stream and wires all message callbacks. Call it explicitly after construction - the constructor never calls it for you. It also guards against duplicate starts: calling it twice logs a warning and returns immediately.

```typescript
interface IKafkaConsumeStartOptions {
  topics: string[];
  mode?: MessagesStreamModeValue;
  fallbackMode?: MessagesStreamFallbackModeValue;
  reconnectDelay?: IDuration;
  maxReconnectAttempts?: number;
}
```

| Mode | Description |
|------|-------------|
| `'committed'` (default) | Resume from last committed offset. **Recommended for production** |
| `'latest'` | Start from the latest offset (skip existing messages) |
| `'earliest'` | Start from the beginning of the topic |
| `'manual'` | Start from explicitly provided offsets |

| Fallback | Description |
|----------|-------------|
| `'latest'` (default) | Start from latest - ignore historical messages |
| `'earliest'` | Start from beginning - process all historical messages |
| `'fail'` | Throw an error |

A partition with no committed offset follows `fallbackMode`. With `'latest'`, a consumer that stops before its first commit on that partition does not receive what was sent to it while the consumer was down. Set `fallbackMode: 'earliest'` when no message may be skipped: until its first commit on that partition, it then receives the partition from the beginning again.

| Reconnect option | Default | Description |
|-------------------|---------|-------------|
| `reconnectDelay` | `{ value: 2, unit: DurationUnits.SECOND }` | Delay before each automatic reconnect attempt |
| `maxReconnectAttempts` | `5` | Consecutive reconnect attempts before the consume loop gives up |

```typescript
// Production pattern: a partition with no commit yet starts at the beginning
await helper.start({ topics: ['orders'], fallbackMode: 'earliest' });

// Replay all historical messages
await helper.start({ topics: ['orders'], mode: 'earliest' });

// Custom mode and reconnect budget
await helper.start({
  topics: ['orders'],
  mode: 'committed',
  fallbackMode: 'earliest',
  reconnectDelay: { value: 5, unit: DurationUnits.SECOND },
  maxReconnectAttempts: 10,
});
```

## Automatic reconnect

When `onMessage` is provided, `start()` drives a background consume loop on top of the stream. That loop reconnects on its own:

- **Only the callback-driven loop reconnects.** A pull-style consumer using `getStream()` or `consumer.consume()` directly owns its own retry logic. The helper's automatic reconnect runs only inside `startConsumeLoop`, which is wired exclusively when `onMessage` is set.
- **A full broker outage marks the session stale.** This happens when every broker disconnects - `getConnectedBrokerCount()` drops to `0` via `client:broker:disconnect` or `client:broker:failed` events.
- **The helper reacts immediately.** It destroys the current stream right away, instead of waiting for the stream to error out on its own.
- **Reconnect rebuilds the client after a stale session.** The next attempt, after `reconnectDelay`, constructs a brand-new `@platformatic/kafka` `Consumer` with the original options and swaps it in.
- **A fresh client forces a clean group rejoin**, instead of reusing session state Kafka has likely already expired. Lag monitoring re-arms automatically on the new client.
- **Attempts are capped.** After `maxReconnectAttempts` consecutive failures, the consume loop exits and logs an error. Message processing stops until you call `start()` again with a new set of options.
- **Every retry is logged**: the attempt number, the delay, and the current connected-broker count. A stuck reconnect loop stays visible in application logs without extra instrumentation.
- **Every failed attempt also calls back.** `onReconnectError` receives `{ error, attempt, maxAttempts }`, for both the client rebuild and the reconnect itself. Without it the error falls through to `onMessageError`, which sees only `{ error }` and cannot tell you how close the loop is to giving up. Set `onReconnectError` to alert when `attempt` reaches `maxAttempts`.

## Lag Monitoring

```typescript
// Start monitoring (polls every interval)
helper.startLagMonitoring({ topics: ['orders'], interval: { value: 10, unit: DurationUnits.SECOND } });

// Stop monitoring
helper.stopLagMonitoring();
```

Lag data arrives through the `onLag` callback; errors through `onLagError`. `interval` defaults to 30 seconds. Calling `startLagMonitoring()` twice logs a warning instead of starting a second poll loop.

For one-time lag checks, use the underlying consumer directly:

```typescript
const lag = await helper.getConsumer().getLag({ topics: ['orders'] });
```

## Graceful Shutdown

`close()` implements an ordered shutdown:

1. Stop lag monitoring
2. Close the stream (`await stream?.close()` - the promise is awaited, no callback)
3. Close the consumer client (calls `client.close(true)` with graceful timeout, or force)
4. Set health status to `'disconnected'`

```typescript
// Graceful (recommended)
await helper.close();

// Force
await helper.close({ isForce: true });
```

## Direct Stream Access

If you don't use the callback pattern, you can access the stream directly after `start()`:

```typescript
// After start()
const stream = helper.getStream();

// Or use the consumer directly (bypass helper's start())
const consumer = helper.getConsumer();
const stream = await consumer.consume({
  topics: ['orders'],
  mode: 'committed',
  fallbackMode: 'latest',
});

for await (const message of stream) {
  await processMessage(message);
  await message.commit();
}
```

## API Reference (`@platformatic/kafka`)

### Message Object

```typescript
interface Message<Key, Value, HeaderKey, HeaderValue> {
  topic: string;
  key: Key;
  value: Value;
  partition: number;
  offset: bigint;
  timestamp: bigint;
  headers: Map<HeaderKey, HeaderValue>;
  metadata: Record<string, unknown>;
  commit(callback?: (error?: Error) => void): void | Promise<void>;
  toJSON(): MessageJSON<Key, Value, HeaderKey, HeaderValue>;
}
```

> [!WARNING]
> `message.offset` and `message.timestamp` are `bigint`. When using `JSON.stringify`, provide a custom replacer:
> ```typescript
> JSON.stringify(data, (_key, value) => (typeof value === 'bigint' ? value.toString() : value))
> ```

### MessagesStream

`MessagesStream` extends `Readable` from `node:stream`. Three consumption patterns:

**Async Iterator** (sequential, backpressure):
```typescript
for await (const message of stream) {
  await processMessage(message);
  await message.commit();
}
```

**Event-Based** (high-throughput):
```typescript
stream.on('data', (message) => {
  processMessage(message);
  message.commit();
});
```

**Pause/Resume** (manual flow control):
```typescript
stream.on('data', async (message) => {
  stream.pause();
  await heavyProcessing(message);
  message.commit();
  stream.resume();
});
```

### Offset Management

```typescript
// Manual commit (when autocommit: false)
for await (const message of stream) {
  await processMessage(message);
  await message.commit();
}

// Bulk commit
await consumer.commit({
  offsets: [
    { topic: 'orders', partition: 0, offset: 150n, leaderEpoch: 0 },
    { topic: 'orders', partition: 1, offset: 300n, leaderEpoch: 0 },
  ],
});

// List offsets
const offsets = await consumer.listOffsets({ topics: ['orders'] });
const committed = await consumer.listCommittedOffsets({
  topics: [{ topic: 'orders', partitions: [0, 1, 2] }],
});
```

### Consumer Group Management

```typescript
consumer.groupId;        // string
consumer.memberId;       // string | null
consumer.generationId;   // number
consumer.assignments;    // GroupAssignment[] | null
consumer.isActive();     // boolean

// Static membership - prevents rebalance on restart
const helper = KafkaConsumerHelper.newInstance({
  ...
  groupInstanceId: 'worker-1',
  sessionTimeout: { value: 60, unit: DurationUnits.SECOND },
});
```

### Consumer Group Partitioning

When multiple consumers share the same `groupId`, Kafka distributes topic partitions across group members:

```
Topic "orders" (3 partitions)
+-- Partition 0 -> Consumer A
+-- Partition 1 -> Consumer B
+-- Partition 2 -> Consumer C
```

- Each partition is assigned to **exactly one** consumer in the group
- If a consumer leaves/crashes, its partitions are redistributed (**rebalance**)
- If consumers > partitions, excess consumers sit idle
- Messages within a partition are processed **in order**

> [!TIP]
> Create topics with enough partitions for your expected parallelism. You can increase partitions later with `admin.createPartitions()`, but you cannot decrease them.

## See also

- [Kafka Overview](./) - the four helpers, shared health/close API, and the compile-binary caveat
- [Producer](./producer) - the sending side, plus the shared Connection & Authentication options
- [Admin](./admin) - create topics and inspect consumer groups from outside the running consumer
- [Examples & Troubleshooting](./examples) - IoC wiring and the common connection-error lookup table

**Files:**

- [`packages/helpers/src/modules/queue/kafka/consumer/consumer.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/kafka/consumer/consumer.ts) - `KafkaConsumerHelper`, consume loop, automatic reconnect
- [`packages/helpers/src/modules/queue/kafka/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/kafka/base.ts) - `BaseKafkaHelper`, shared health tracking and shutdown
- [`packages/helpers/src/modules/queue/kafka/common/types/consumer.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/queue/kafka/common/types/consumer.ts) - `IKafkaConsumerOptions`, `IKafkaConsumeStartOptions`
