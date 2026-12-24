---
title: Kafka Producer
description: KafkaProducerHelper - connection options, SASL/TLS, serialization, streaming, and transactions
difficulty: intermediate
---

# Producer

How do you publish events reliably without losing messages on broker hiccups? `KafkaProducerHelper` works like a loading dock: it holds broker connections, routes batches to partitions, waits for broker receipts, and drains open streams on shutdown.

## Basic usage

```typescript
import { stringSerializers } from '@platformatic/kafka';
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import { KafkaAcks, KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

const logger = LoggerFactory.getLogger(['OrderProducer']);

const helper = KafkaProducerHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-producer',
  serializers: stringSerializers,
  acks: KafkaAcks.ALL,
  compression: 'gzip',
  onBrokerConnect: ({ broker }) => {
    logger.info('Connected to %s:%d', broker.host, broker.port);
  },
});

await helper.getProducer().send({
  messages: [
    {
      topic: 'orders',
      key: 'order-123',
      value: JSON.stringify({ status: 'created' }),
      headers: { 'x-source': 'order-service' },
    },
  ],
});

await helper.close();
```

Open defaults when omitted: plaintext TCP (no TLS/SASL), `acks: KafkaAcks.LEADER` (`1`, leader only unless `idempotent: true` forces `KafkaAcks.ALL`), `compression: 'none'`, `autocreateTopics: false`, `strict: true`, `retries: 3` (`1s` delay), and driver timeouts (`5s` connect, `30s` request).

## Connection & Authentication

`IKafkaProducerOptions`, `IKafkaConsumerOptions`, and `IKafkaAdminOptions` all extend `IKafkaConnectionOptions`:

| Option | Type | Default | Description |
|---|---|---|---|
| `bootstrapBrokers` | `string[]` | required | Initial broker addresses (`host:port`) |
| `clientId` | `string` | required | Client identifier reported to Kafka |
| `retries` | `number` | `KafkaDefaults.RETRIES` (`3`) | Retry count for retriable failures |
| `retryDelay` | `IDuration` | `KafkaDefaults.RETRY_DELAY` (`1s`) | Delay between retries |
| `sasl` | `SASLOptions` | none | `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512`, `OAUTHBEARER`, or `GSSAPI` |
| `tls` / `ssl` | `TLSConnectionOptions` | none | Node.js TLS options (`ssl` aliases `tls`) |
| `connectTimeout` | `IDuration` | driver default (`5s`) | TCP connection timeout |
| `requestTimeout` | `IDuration` | driver default (`30s`) | Per-request timeout |

> [!WARNING] Connection options accepted by TypeScript but ignored at runtime
> `IKafkaConnectionOptions` extends `@platformatic/kafka`'s `ConnectionOptions`, so TypeScript accepts `socketFactory`, `maxInflights`, `keepAlive`, `connectionsMaxIdle`, `tlsServerName`, `ownerId`, `handleBackPressure`, and `context`. The helper forwards only the eight options above; those extra keys are silently ignored.

Load SASL credentials from environment variables and pair `PLAIN` with `tls`:

```typescript
import fs from 'node:fs';
import { SASLMechanisms, stringSerializers } from '@platformatic/kafka';
import { AppEnvs, DurationUnits } from '@venizia/ignis-helpers';
import { KafkaAcks, KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

const secureProducer = KafkaProducerHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-producer',
  serializers: stringSerializers,
  acks: KafkaAcks.ALL,
  sasl: {
    mechanism: SASLMechanisms.SCRAM_SHA_512,
    username: AppEnvs.getRequired('APP_ENV_KAFKA_USERNAME'),
    password: AppEnvs.getRequired('APP_ENV_KAFKA_PASSWORD'),
  },
  tls: {
    ca: fs.readFileSync(AppEnvs.getRequired('APP_ENV_KAFKA_CA_PATH')),
    cert: fs.readFileSync(AppEnvs.getRequired('APP_ENV_KAFKA_CERT_PATH')),
    key: fs.readFileSync(AppEnvs.getRequired('APP_ENV_KAFKA_KEY_PATH')),
  },
  connectTimeout: { value: 30, unit: DurationUnits.SECOND },
  requestTimeout: { value: 30, unit: DurationUnits.SECOND },
});
```

For `OAUTHBEARER`, pass `token` as a string or an async `() => Promise<string>` provider.

## Serialization and compression

The driver's wire format is `Buffer`. Generic types default to `string` at compile time only - pass `serializers` (`stringSerializer`, `stringSerializers`, `jsonSerializer`, `serializersFrom`) or `registry`, never both (passing both throws `UserError`):

```typescript
import { jsonSerializer, stringSerializer } from '@platformatic/kafka';
import { AppEnvs } from '@venizia/ignis-helpers';
import { KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

interface IOrderEvent {
  id: string;
  status: string;
}

const jsonProducer = KafkaProducerHelper.newInstance<string, IOrderEvent>({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-json-producer',
  serializers: { key: stringSerializer, value: jsonSerializer },
});
```

Compression accepts `'none'` (default), `'gzip'`, `'snappy'`, `'lz4'`, or `'zstd'`, and can be overridden per `send()` call.

## Transactions

`runInTransaction()` starts a transaction, passes `{ transaction, send, addConsumer, addOffset }` to your callback, commits on success, and aborts and rethrows on error.

- Requires `idempotent: true` (otherwise throws `Cannot begin a transaction on a non-idempotent producer.`). `idempotent: true` forces `acks: KafkaAcks.ALL` and `maxInflights: 1`. Because `BaseKafkaHelper` fills `retries: 3` by default, `idempotent: true` silently keeps `retries: 3` instead of raising it to `Number.MAX_SAFE_INTEGER`.
- Set a stable `transactionalId` in production so restarts fence older instances; omitting it generates a random UUID per process.
- Only one transaction can be active per producer at a time.

```typescript
import { type Message, stringSerializers } from '@platformatic/kafka';
import { AppEnvs } from '@venizia/ignis-helpers';
import { type KafkaConsumerHelper, KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

const txProducer = KafkaProducerHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-transformer',
  serializers: stringSerializers,
  idempotent: true,
  transactionalId: 'order-transformer-1',
});

const transformAndCommit = async (opts: {
  consumer: KafkaConsumerHelper;
  message: Message<string, string, string, string>;
  outputValue: string;
}) => {
  return txProducer.runInTransaction(async ({ send, addConsumer, addOffset }) => {
    await addConsumer(opts.consumer.getConsumer());
    await addOffset(opts.message);

    return send({
      messages: [{ topic: 'orders.processed', key: opts.message.key, value: opts.outputValue }],
    });
  });
};
```

## Streaming batches and partitioning

Use `helper.getProducer().asStream(opts)` for batched `Writable` writes (`batchSize` defaults to `100`, `batchTime` defaults to `10` ms). Reports are off by default (`reportMode: 'none'`); set `'batch'` or `'message'` and attach `'delivery-report'` before the first `write()`:

```typescript
const stream = helper.getProducer().asStream({
  batchSize: 100,
  batchTime: 1000,
  reportMode: 'batch',
});

stream.on('delivery-report', (report) => {
  logger.info('Batch %d flushed: %d messages', report.batchId, report.count);
});

stream.write({ topic: 'events', key: 'e1', value: JSON.stringify({ type: 'click' }) });
await stream.close();
```

Without an explicit `partition`, keys hash with murmur2 (same key, same partition), missing keys round-robin, and a custom `partitioner` overrides both:

```typescript
await helper.getProducer().send({
  messages: [{ topic: 'events', key: 'tenant-a', value: 'payload' }],
  partitioner: (message) => {
    const key = message.key ?? '';

    return key.length > 0 ? key.charCodeAt(0) % 3 : 0;
  },
});
```

Send `value: undefined` with a `key` to write a tombstone on a compacted topic.

## Shutdown

`helper.close()` calls `producer.close(true)` bounded by `shutdownTimeout` (`30s` default), flushing lingering sends and ending open `ProducerStream`s before closing broker sockets, then resets health state to `'disconnected'`. `{ isForce: true }` skips the timeout wrapper.

## Reference

`IKafkaProducerOptions<KeyType = string, ValueType = string, HeaderKeyType = string, HeaderValueType = string>` extends [IKafkaConnectionOptions](#connection-authentication).

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | `'kafka-producer'` | Scoped logger identifier |
| `serializers` | `Partial<Serializers<K, V, HK, HV>>` | none (`Buffer`) | Serializers (cannot pair with `registry`) |
| `compression` | `CompressionAlgorithmValue` | `'none'` | `'none'`, `'gzip'`, `'snappy'`, `'lz4'`, `'zstd'` |
| `acks` | `TKafkaAcks` | `1` (`-1` if `idempotent`) | `KafkaAcks.NONE`, `LEADER`, or `ALL` |
| `idempotent` | `boolean` | `false` | Idempotent writes; required for transactions |
| `transactionalId` | `string` | random UUID | Stable transaction ID for fencing |
| `strict` | `boolean` | `KafkaDefaults.STRICT` (`true`) | Fails sends to unknown topics |
| `autocreateTopics` | `boolean` | `KafkaDefaults.AUTOCREATE_TOPICS` (`false`) | Auto-create topics on first send |
| `shutdownTimeout` | `IDuration` | `KafkaDefaults.SHUTDOWN_TIMEOUT` (`30s`) | Graceful close timeout (`<= 2147483647` ms) |
| `registry` | `SchemaRegistry` | none | Schema registry (cannot pair with `serializers`) |
| `onBrokerConnect` / `onBrokerDisconnect` | `TKafkaBrokerEventCallback` | none | Broker socket hooks (`{ broker }`) |

| Method | Returns | Description |
|---|---|---|
| `KafkaProducerHelper.newInstance(opts)` | `KafkaProducerHelper<K, V, HK, HV>` | Creates a producer helper |
| `getProducer()` | `Producer<K, V, HK, HV>` | Underlying `@platformatic/kafka` `Producer` |
| `runInTransaction(cb)` | `Promise<R>` | Runs `cb` inside a Kafka transaction |
| `close(opts?)` | `Promise<void>` | Closes producer and resets health state |

Shared health methods live in [Kafka Overview](./#shared-health-and-shutdown).

## See also

- [Consumer](./consumer) - consume the topics this producer writes to
- [Schema Registry](./schema-registry) - schema-validated serialization via `registry`
- [Examples & Troubleshooting](./examples) - IoC wiring and connection error lookup
