---
title: Kafka Examples & Troubleshooting
description: Deploy-time topic setup script, IGNIS IoC wiring, Docker listener config, and common Kafka errors
difficulty: intermediate
---

# Examples & Troubleshooting

Two integration patterns - provisioning topics during deployment and wiring Kafka helpers into IGNIS IoC - plus fixes for common runtime errors.

## Deploy-time topic setup

Run once from a migration step or CI job. Add `tls` and `sasl` from [Connection & Authentication](./producer#connection-authentication) for non-local brokers (defaults are plaintext TCP).

```typescript
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import { KafkaAdminHelper } from '@venizia/ignis-helpers/kafka';

const logger = LoggerFactory.getLogger(['TopicSetup']);

const setupTopics = async () => {
  const helper = KafkaAdminHelper.newInstance({
    bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
    clientId: 'topic-setup',
  });

  try {
    const admin = helper.getAdmin();

    await admin.createTopics({
      topics: ['orders', 'inventory', 'notifications'],
      partitions: 6,
      replicas: 3,
      configs: [
        { name: 'retention.ms', value: '604800000' },
        { name: 'compression.type', value: 'zstd' },
      ],
    });

    const topics = await admin.listTopics({ includeInternals: false });
    logger.info('Topics: %j | Ready: %s', topics, helper.isReady());
  } finally {
    await helper.close();
  }
};

await setupTopics();
```

## Wiring helpers into IGNIS IoC

Bind each helper once at boot under a typed `BindingKey` and inject it via `@inject({ key })`. Below, `OrderEventService` publishes to `order-events` and the bound consumer receives and commits each message:

```typescript
import { stringDeserializers, stringSerializers } from '@platformatic/kafka';
import { BaseService, BindingKey, inject, service } from '@venizia/ignis';
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import {
  KafkaAcks,
  KafkaConsumerHelper,
  KafkaProducerHelper,
} from '@venizia/ignis-helpers/kafka';

interface IOrderCreatedEvent {
  orderId: string;
  total: number;
}

const KAFKA_PRODUCER = BindingKey.build<KafkaProducerHelper>({ namespace: 'kafka', key: 'producer' });
const KAFKA_CONSUMER = BindingKey.build<KafkaConsumerHelper>({ namespace: 'kafka', key: 'consumer' });

@service()
export class OrderEventService extends BaseService {
  constructor(
    @inject({ key: KAFKA_PRODUCER }) private readonly producer: KafkaProducerHelper,
    @inject({ key: KAFKA_CONSUMER }) private readonly consumer: KafkaConsumerHelper,
  ) {
    super({ scope: OrderEventService.name });
  }

  async publishOrderCreated(opts: { event: IOrderCreatedEvent }): Promise<void> {
    await this.producer.getProducer().send({
      messages: [
        { topic: 'order-events', key: opts.event.orderId, value: JSON.stringify(opts.event) },
      ],
    });
    this.logger.for('publishOrderCreated').info('Published order %s', opts.event.orderId);
  }

  async startConsuming(): Promise<void> {
    await this.consumer.start({ topics: ['order-events'], fallbackMode: 'earliest' });
  }
}

// Application boot (`app` is your BaseApplication instance)
const brokers = AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(',');
const consumerLogger = LoggerFactory.getLogger(['OrderEventConsumer']);

app.bind({ key: KAFKA_PRODUCER }).toValue(
  KafkaProducerHelper.newInstance({
    bootstrapBrokers: brokers,
    clientId: 'order-service-producer',
    serializers: stringSerializers,
    acks: KafkaAcks.ALL,
  }),
);

app.bind({ key: KAFKA_CONSUMER }).toValue(
  KafkaConsumerHelper.newInstance({
    bootstrapBrokers: brokers,
    clientId: 'order-service-consumer',
    groupId: 'order-service',
    deserializers: stringDeserializers,
    onMessage: async ({ message }) => {
      consumerLogger.info('Processed order-events key=%s @%s', message.key, message.offset);
      await message.commit();
    },
    onMessageError: ({ error, message }) => {
      consumerLogger.error('Failed key=%s: %s', message?.key ?? 'stream', error.message);
    },
  }),
);
```

Nothing closes these helpers for you. Close both when the application stops, inside `preConfigure()`:

```typescript
this.registerPostStopHook({
  identifier: 'kafka.close',
  hook: async () => {
    await this.get({ key: KAFKA_CONSUMER }).close();
    await this.get({ key: KAFKA_PRODUCER }).close();
  },
});
```

This sample uses plaintext TCP (`no TLS/SASL`) and no automatic retry on `onMessage` failure; add `tls` / `sasl` and wrap `onMessage` with retry/dead-letter handling from [Consumer](./consumer#when-a-message-fails) in production.

## Troubleshooting

| Symptom / error | Cause | Fix |
|---|---|---|
| `ECONNREFUSED localhost:9092` | Remote client hitting `localhost` advertised listener | Set `KAFKA_ADVERTISED_LISTENERS` to the external host IP |
| `Request timed out` | Unreachable broker or stalled SASL handshake | Check network/TLS and raise `connectTimeout` / `requestTimeout` |
| `Connection closed` | Plaintext client hitting a SASL/TLS listener | Match `sasl` and `tls` to `KAFKA_LISTENER_SECURITY_PROTOCOL_MAP` |
| `Cannot find a suitable SASL mechanism` | Client `sasl.mechanism` mismatches broker | Match `sasl.mechanism` to one listed in the error |
| `Failed to deserialize a message` | Mismatched serializers and deserializers | Align both sides; use a new group or topic to bypass bad data |
| `JSON.stringify` fails on `BigInt` | `message.offset` and `message.timestamp` are `bigint` | Call `message.toJSON()` instead |
| Consumer stays idle | More consumers in group than topic partitions | Add partitions (`admin.createPartitions`) or reduce replicas |
| `isHealthy()` is `false` | All brokers disconnected or failed | Check `getConnectedBrokerCount()`, broker hosts, and SASL/TLS |
| Consumer `isReady()` is `false` | `start()` not called or consumer left group | Call `await consumer.start({ topics })` and inspect reconnect hooks |
| Admin `isHealthy()` stays `true` after `close()` | `close()` leaves connected-broker set populated | Check `admin.isReady()` instead |
| Graceful `close()` times out | Slow in-flight work or `await close()` inside `onMessage` | Raise `shutdownTimeout`, remove nested `close()`, or pass `{ isForce: true }` |

### Docker listener configuration

External clients reaching a Dockerized broker need separate internal and external listeners:

```yaml
environment:
  DOCKER_HOST_IP: '192.0.2.100' # Replace with your host IP
  KAFKA_ADVERTISED_LISTENERS: INTERNAL://kafka-1:29092,EXTERNAL://${DOCKER_HOST_IP}:19092
  KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: INTERNAL:PLAINTEXT,EXTERNAL:SASL_PLAINTEXT,CONTROLLER:PLAINTEXT
```

## See also

- [Producer](./producer) - connection options, SASL/TLS, serialization, and transactions
- [Consumer](./consumer) - failure handling, automatic reconnect, and lag monitoring
- [Compiling to a Single Binary](./compile-binary) - Bun bundler plugins for standalone binaries
