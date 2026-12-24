---
title: Kafka
description: Apache Kafka producer, consumer, admin, and schema registry helpers built on @platformatic/kafka
difficulty: intermediate
---

# Kafka

How do services exchange high-volume events without losing work when a receiver is offline? Apache Kafka works like a shared append-only ledger: producers append entries to topics, and each consumer group tracks its own read bookmark independently.

IGNIS wraps `@platformatic/kafka` (`^2.14.0`) under `@venizia/ignis-helpers/kafka` so apps that do not use Kafka never pull the driver in:

```bash
bun add @platformatic/kafka
```

## Quick start

Construct a helper with `newInstance()`, reach the native `@platformatic/kafka` client via its getter, and close through the helper:

```typescript
import { stringSerializers } from '@platformatic/kafka';
import { AppEnvs } from '@venizia/ignis-helpers';
import { KafkaAcks, KafkaProducerHelper } from '@venizia/ignis-helpers/kafka';

const producer = KafkaProducerHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'order-producer',
  serializers: stringSerializers,
  acks: KafkaAcks.ALL,
});

await producer.getProducer().send({
  messages: [{ topic: 'orders', key: 'order-1', value: JSON.stringify({ status: 'created' }) }],
});

await producer.close();
```

By default, connected helpers use plaintext TCP (no TLS, no SASL), retry `3` times (`1s` delay), and use driver timeouts (`5s` connect, `30s` request). Configure `tls` and `sasl` for non-local brokers - see [Connection & Authentication](./producer#connection-authentication).

## Helpers and guides

| Helper / topic | Wraps | Native getter | Guide |
|---|---|---|---|
| `KafkaProducerHelper` | `Producer` | `getProducer()` | [Producer](./producer) - publish, stream, SASL/TLS, transactions |
| `KafkaConsumerHelper` | `Consumer` | `getConsumer()` | [Consumer](./consumer) - callbacks, retries, reconnect, lag |
| `KafkaAdminHelper` | `Admin` | `getAdmin()` | [Admin](./admin) - topics, groups, offsets, ACLs |
| `KafkaSchemaRegistryHelper` | `ConfluentSchemaRegistry` | `getRegistry()` | [Schema Registry](./schema-registry) - Avro, Protobuf, JSON Schema |
| Integration & fixes | - | - | [Examples & Troubleshooting](./examples) |
| Standalone binaries | - | - | [Compiling to a Single Binary](./compile-binary) |

Exported constants: `KafkaDefaults`, `KafkaAcks`, `KafkaGroupProtocol`, `KafkaHealthStatuses`, `KafkaClientEvents`, and `KafkaBrokersDownReasons`.

## Shared health and shutdown

`KafkaProducerHelper`, `KafkaConsumerHelper`, and `KafkaAdminHelper` extend `BaseKafkaHelper` and share one health and shutdown surface (`shutdownTimeout` defaults to `30s`, validated at construction to be positive and at most `2147483647` ms):

| Method | Returns | Behavior |
|---|---|---|
| `isHealthy()` | `boolean` | `true` while any broker is in the connected set |
| `isReady()` | `boolean` | `true` while status is `'connected'` (consumer also requires `getConsumer().isActive()`) |
| `getHealthStatus()` | `TKafkaHealthStatus` | `'unknown'` before connect, `'connected'` while connected, `'disconnected'` when none remain or after `close()` |
| `getConnectedBrokerCount()` | `number` | Currently connected broker count |
| `close(opts?)` | `Promise<void>` | Bounded graceful close, or immediate with `{ isForce: true }` |

Per-class differences:

- **Consumer:** `isReady()` stays `false` until `start()` joins the group and activates the client.
- **Admin:** `close()` sets status to `'disconnected'` without clearing the broker set, so `isHealthy()` stays `true` after `close()`. Use `isReady()`.
- **Schema Registry:** extends `BaseHelper` directly - no broker connection, health methods, or `close()`.

> [!WARNING] Single-binary builds need bundler plugins
> Register `PlatformaticKafkaPlugin.build()` when compiling with `bun build --compile`, or the binary crashes before boot. See [Compiling to a Single Binary](./compile-binary).

## See also

- [Producer](./producer) - shared connection options, SASL/TLS, and transactions
- [Consumer](./consumer) - failure handling, automatic reconnect, and lag monitoring
- [Queue Helpers](../queue/) - BullMQ, MQTT, and in-memory queue backends
