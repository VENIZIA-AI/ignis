---
title: Kafka Admin
description: KafkaAdminHelper - topic, consumer group, offset, config, ACL, and quota management
difficulty: intermediate
---

# Admin

Need to create topics during deployment, inspect stalled consumer groups, or reset offsets before a replay? `KafkaAdminHelper` acts like a building manager: it configures topics, permissions, and group offsets before producers and consumers move in.

`KafkaAdminHelper` wraps `@platformatic/kafka`'s `Admin` (with no generic type parameters) and exposes the full native API via `getAdmin()`.

## Basic usage

```typescript
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import { KafkaAdminHelper } from '@venizia/ignis-helpers/kafka';

const logger = LoggerFactory.getLogger(['KafkaAdmin']);

const helper = KafkaAdminHelper.newInstance({
  bootstrapBrokers: AppEnvs.getRequired('APP_ENV_KAFKA_BROKERS').split(','),
  clientId: 'cluster-admin',
});

const admin = helper.getAdmin();

await admin.createTopics({
  topics: ['orders'],
  partitions: 6,
  replicas: 3,
  configs: [
    { name: 'retention.ms', value: '604800000' },
    { name: 'compression.type', value: 'zstd' },
  ],
});

const topics = await admin.listTopics({ includeInternals: false });
logger.info('Topics: %j | Ready: %s', topics, helper.isReady());

await helper.close();
```

Open defaults: plaintext TCP (no TLS/SASL), `retries: 3` (`1s` delay), driver timeouts (`5s` connect, `30s` request), and `shutdownTimeout: 30s`. Configure `tls` and `sasl` via [Connection & Authentication](./producer#connection-authentication).

## Common operations

| Category | Methods on `helper.getAdmin()` |
|---|---|
| Topics & partitions | `createTopics`, `deleteTopics`, `listTopics`, `createPartitions` (increase only), `deleteRecords` |
| Consumer groups | `listGroups`, `describeGroups`, `deleteGroups`, `removeMembersFromConsumerGroup` |
| Offsets | `listOffsets`, `listConsumerGroupOffsets`, `alterConsumerGroupOffsets`, `deleteConsumerGroupOffsets` |
| Configs | `describeConfigs`, `alterConfigs`, `incrementalAlterConfigs` |
| ACLs & quotas | `createAcls`, `describeAcls`, `deleteAcls`, `describeClientQuotas`, `alterClientQuotas` |
| Logs | `describeLogDirs` |

Reset committed offsets for an inactive consumer group:

```typescript
await admin.alterConsumerGroupOffsets({
  groupId: 'order-processing',
  topics: [{ name: 'orders', partitionOffsets: [{ partition: 0, offset: 0n }] }],
});
```

## Shutdown and health

`close()` calls `admin.close()` bounded by `shutdownTimeout` (`30s` default); `{ isForce: true }` skips the timeout wrapper.

> [!WARNING] Check isReady after closing an admin helper
> `KafkaAdminHelper.close()` sets health status to `'disconnected'` without clearing the connected-broker set. After `close()`, `isReady()` returns `false`, while `isHealthy()` still returns `true`. Use `isReady()` to check whether an admin helper is open.

## Reference

`IKafkaAdminOptions` extends [IKafkaConnectionOptions](./producer#connection-authentication).

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | `'kafka-admin'` | Scoped logger identifier |
| `shutdownTimeout` | `IDuration` | `KafkaDefaults.SHUTDOWN_TIMEOUT` (`30s`) | Graceful close timeout (`<= 2147483647` ms) |
| `onBrokerConnect` / `onBrokerDisconnect` | `TKafkaBrokerEventCallback` | none | Broker socket hooks (`{ broker }`) |

| Method | Returns | Description |
|---|---|---|
| `KafkaAdminHelper.newInstance(opts)` | `KafkaAdminHelper` | Creates an admin helper |
| `getAdmin()` | `Admin` | Underlying `@platformatic/kafka` `Admin` |
| `close(opts?)` | `Promise<void>` | Closes the admin client |

Shared health methods live in [Kafka Overview](./#shared-health-and-shutdown).

## See also

- [Producer](./producer) - shared connection and SASL/TLS options
- [Consumer](./consumer) - consumer groups and lag monitoring
- [Examples & Troubleshooting](./examples) - deploy-time topic setup script
