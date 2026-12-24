---
title: Kafka Schema Registry
description: KafkaSchemaRegistryHelper - Avro, Protobuf, and JSON Schema serialization with Confluent Schema Registry
difficulty: intermediate
---

# Schema Registry

How do independent teams evolve Kafka payload shapes without silently breaking consumers? Think of a schema registry as a shared blueprint desk: producers stamp each payload with a registered schema ID, and consumers look up that ID to decode and validate on arrival.

`KafkaSchemaRegistryHelper` wraps `@platformatic/kafka`'s `ConfluentSchemaRegistry` (Avro, Protobuf, JSON Schema). It extends `BaseHelper` directly - it opens no broker connection and has no health methods or `close()`.

## End-to-end usage

Create one registry helper with your payload types, then pass `registry.getRegistry()` to both producer and consumer:

```typescript
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import {
  KafkaAcks,
  KafkaConsumerHelper,
  KafkaProducerHelper,
  KafkaSchemaRegistryHelper,
} from '@venizia/ignis-helpers/kafka';

interface IOrderPayload {
  id: number;
  total: number;
}

const ORDER_SCHEMA_ID = 1;
const logger = LoggerFactory.getLogger(['OrderEvents']);
const brokers = AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(',');

const registry = KafkaSchemaRegistryHelper.newInstance<string, IOrderPayload>({
  url: AppEnvs.getRequired('APP_ENV_SCHEMA_REGISTRY_URL'),
  auth: {
    username: AppEnvs.getRequired('APP_ENV_SCHEMA_REGISTRY_USERNAME'),
    password: AppEnvs.getRequired('APP_ENV_SCHEMA_REGISTRY_PASSWORD'),
  },
  jsonValidateSend: true,
});

const producer = KafkaProducerHelper.newInstance<string, IOrderPayload>({
  bootstrapBrokers: brokers,
  clientId: 'order-producer',
  acks: KafkaAcks.ALL,
  registry: registry.getRegistry(),
});

const consumer = KafkaConsumerHelper.newInstance<string, IOrderPayload>({
  bootstrapBrokers: brokers,
  clientId: 'order-consumer',
  groupId: 'order-processing',
  registry: registry.getRegistry(),
  onMessage: async ({ message }) => {
    logger.info('Order %d total=%d', message.value.id, message.value.total);
    await message.commit();
  },
});

await consumer.start({ topics: ['orders'], fallbackMode: 'earliest' });

await producer.getProducer().send({
  messages: [
    {
      topic: 'orders',
      key: 'order-1',
      value: { id: 1, total: 99.99 },
      metadata: { schemas: { value: ORDER_SCHEMA_ID } },
    },
  ],
});
```

Key defaults and constraints:

- **`metadata.schemas` is required on produce.** Without `metadata: { schemas: { value: schemaId } }`, the serializer silently falls back to plain JSON/string encoding with no schema wire header and no validation.
- **`jsonValidateSend` defaults to `false`.** JSON Schema validates on consume by default; set `jsonValidateSend: true` to validate before sending.
- **Wire schema IDs decode for `value` only.** Keys and headers fall back to UTF-8 string and JSON deserializers.
- **Do not combine `registry` with `serializers` or `deserializers`.** Passing both throws `UserError`.
- **Prefer `registry` over `getSerializers()` / `getDeserializers()`.** Passing `registry` wires automatic schema fetching; standalone serializer/deserializer maps throw `Schema with ID <id> not found.` unless you pre-fetch schemas with `registry.getRegistry().fetchSchema(...)`.
- **Protobuf requires optional peer `protobufjs`.** Without `auth`, registry HTTP calls are unauthenticated (use `https://` with credentials).

> [!WARNING] Registry options accepted by TypeScript but ignored at runtime
> `IKafkaSchemaRegistryOptions` extends `ConfluentSchemaRegistryOptions`, so TypeScript accepts `headers`, `timeout`, `retries`, `retryDelay`, `tls`, `ssl`, `protobufLegacyFallback`, and `jsonAjvOptions`. `KafkaSchemaRegistryHelper` forwards only `url`, `auth`, `protobufTypeMapper`, and `jsonValidateSend`; the rest are silently ignored and keep driver defaults (`timeout: 5s`, `retries: 3`, `retryDelay: 1s`, `protobufLegacyFallback: true`).

## Reference

| Option | Type | Default | Description |
|---|---|---|---|
| `url` | `string` | required | Confluent Schema Registry base URL |
| `auth` | `{ username?: string \| CredentialProvider; password?: string \| CredentialProvider; token?: string \| CredentialProvider }` | none | Basic auth or bearer `token` (string or async provider) |
| `protobufTypeMapper` | `ConfluentSchemaRegistryProtobufTypeMapper` | `${topic}-${type}` | Maps `(schemaId, payloadType, message)` to a Protobuf type name |
| `jsonValidateSend` | `boolean` | `false` | Validate JSON Schema payloads on produce |
| `identifier` | `string` | `'kafka-schema-registry'` | Scoped logger identifier |

| Method | Returns | Description |
|---|---|---|
| `KafkaSchemaRegistryHelper.newInstance(opts)` | `KafkaSchemaRegistryHelper<K, V, HK, HV>` | Creates a schema registry helper |
| `getRegistry()` | `ConfluentSchemaRegistry<K, V, HK, HV>` | Underlying registry for producer/consumer `registry` option |
| `getSerializers()` / `getDeserializers()` | `Serializers` / `Deserializers` | Raw schema serializer and deserializer maps |

## See also

- [Producer](./producer) - wire `registry` into `KafkaProducerHelper`
- [Consumer](./consumer) - wire `registry` into `KafkaConsumerHelper`
- [Compiling to a Single Binary](./compile-binary) - required Bun plugins for standalone executables
