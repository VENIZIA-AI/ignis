---
title: Redis
description: One Redis data API - strings, hashes, sets, lists, pub/sub, and RedisJSON - across single-node, Cluster, and Sentinel topologies.
difficulty: intermediate
---

# Redis

Your app needs shared state across instances or pub/sub messaging between workers. **How do you talk to Redis without rewriting every command when you move from one local server to Sentinel or a Cluster?**

Treat `IRedisHelper` like a wall socket: whether power comes from one server (`RedisSingleHelper`), a failover group (`RedisSentinelHelper`), or a sharded cluster (`RedisClusterHelper`), every plug - `get`, `set`, `hSet`, `publish` - fits the same interface. Without one contract, changing topology means rewriting connection setup, reconnect backoff, and client duplication everywhere.

Install the optional `ioredis` peer dependency (`^6.0.0`):

```bash
bun add ioredis
```

Missing `ioredis` throws `[Modular.loadSync] ioredis is required...` at construction (for compiled binaries, see [Run in a compiled binary](#run-in-a-compiled-binary)).

## Quick start

Build a single-node helper and round-trip a scoped session value with an expiration:

```typescript
import { AppEnvs, DurationUnits, RedisSingleHelper } from '@venizia/ignis-helpers';
import { z } from 'zod';

const SessionSchema = z.object({
  tenantId: z.string(),
  userId: z.string(),
  active: z.boolean(),
});

const redis = new RedisSingleHelper({
  name: 'cache',
  host: 'localhost',
  port: 6379,
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
});

await redis.set({
  key: 'tenant:acme:session:tok_9f3a',
  value: { tenantId: 'acme', userId: 'usr_12', active: true },
  options: { expiresIn: { value: 15, unit: DurationUnits.MINUTE } },
});

const session = await redis.get({
  key: 'tenant:acme:session:tok_9f3a',
  transform: (text) => {
    return SessionSchema.parse(JSON.parse(text));
  },
});

const remainingSeconds = await redis.ttl({ key: 'tenant:acme:session:tok_9f3a' });
```

Defaults to watch in this sample:

- **Open auth and no TLS by default.** `username` and `password` are optional (omitting both connects unauthenticated as `default`). `RedisSingleHelper` has no `redisOptions` escape hatch for TLS; use `RedisSentinelHelper` or `RedisClusterHelper` when TLS is required.
- **No expiry by default.** `set()` without `options.expiresIn` (or with `0`) stores a persistent key.
- **`autoConnect` defaults to `true`.** The client connects inside the constructor; pass `autoConnect: false` to call `await redis.connect()` later.
- **`maxRetry` defaults to `5`, `maxRetriesPerRequest` defaults to `null`.** Reconnects back off from 0.5 s up to a 30 s cap; the default 5 attempts stop at 8 - 16 s (`RedisDefaults.RETRY_FOREVER` / `-1` retries forever; `0` never reconnects). Commands wait in the offline queue while disconnected, which BullMQ requires.
- **Share one helper per logical connection.** Constructing a helper per request opens a new connection each time; bind one singleton instance and reuse it.

## Pick a topology

All three classes extend `AbstractRedisHelper` and implement `IRedisHelper`.

| Topology | Class | Factory | Fits |
|---|---|---|---|
| Single node | `RedisSingleHelper` | `RedisHelperFactory.single(opts)` | One Redis instance |
| Cluster | `RedisClusterHelper` | `RedisHelperFactory.cluster(opts)` | Data sharded across nodes |
| Sentinel | `RedisSentinelHelper` | `RedisHelperFactory.sentinel(opts)` | Automatic failover for one master |

Type service dependencies as `IRedisHelper`, and check instances at runtime with `AbstractRedisHelper.isRedisHelper(value)` rather than `instanceof` (it checks a `Symbol.for` brand across duplicate package copies).

Top-level `username` and `password` always authenticate to the **data nodes**; Sentinel's own credentials go in `sentinel.username` and `sentinel.password`. See [Redis Reference](./reference#selecting-a-topology-the-factory) for Cluster and Sentinel options and [Retry strategy](./reference#retry-strategy) for backoff details.

Every data method is camelCase (`hSet`, `lPush`, `sAdd`) with no lowercase aliases. String and RedisJSON writes JSON-serialize automatically (read strings back with `getObject` or `get` + `transform`, and RedisJSON keys with `jGet`), and empty batch arrays return early without calling Redis.

## Common tasks

### Publish and subscribe

A subscribed `ioredis` connection cannot run regular commands. Use a separate helper or `duplicateClient()` for subscriptions:

```typescript
import { AppEnvs, LoggerFactory, RedisSingleHelper } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['RedisEvents']);
const publisher = new RedisSingleHelper({ name: 'pub', host: 'localhost', password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD') });
const subscriber = new RedisSingleHelper({ name: 'sub', host: 'localhost', password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD') });

subscriber.subscribe({ topic: 'events' });
subscriber.getClient().on('message', (channel, message) => {
  logger.for('onMessage').info('Channel: %s | Payload: %s', channel, message);
});

await publisher.publish({
  topics: ['events'],
  payload: { type: 'invoice.paid', invoiceId: 'inv_100' },
});
```

`subscriber.subscribe({ topic: 'events' })` runs fire-and-forget, so publishing immediately after can drop the message before the subscription settles (await `subscriber.getClient().subscribe('events')` if ordering matters). `publish()` skips blank topics and falsy payloads (logging an error instead of throwing) and caps concurrent topic publishes at 32 per call.

### Hashes, sets, and lists

```typescript
import { AppEnvs, RedisSingleHelper } from '@venizia/ignis-helpers';

const redis = new RedisSingleHelper({ name: 'cache', host: 'localhost', password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD') });

await redis.hSet({ key: 'tenant:acme:flags', value: { darkMode: 'true', maxSeats: '25' } });
const maxSeats = await redis.hGet({ key: 'tenant:acme:flags', field: 'maxSeats' });

await redis.sAdd({ key: 'feature:beta:tenants', members: ['acme', 'globex'] });
await redis.lPush({ key: 'queue:webhooks', values: ['evt_01', 'evt_02'] });
```

### Run a raw command

Use `execute()` for commands outside the typed API, such as `SCAN`. Avoid `keys()` in production because `KEYS` blocks Redis on large keyspaces.

```typescript
import { AppEnvs, RedisSingleHelper } from '@venizia/ignis-helpers';
import { z } from 'zod';

const ScanReplySchema = z.tuple([z.string(), z.array(z.string())]);
const redis = new RedisSingleHelper({ name: 'cache', host: 'localhost', password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD') });

const reply = await redis.execute('SCAN', [0, 'MATCH', 'tenant:acme:*', 'COUNT', 100]);
const [cursor, matchedKeys] = ScanReplySchema.parse(reply);
```

### Run in a compiled binary

A `bun build --compile` binary has no `node_modules` on disk, so `Modular.loadSync` throws `[Modular.loadSync] ioredis cannot be loaded in this compiled binary...`. Import `ioredis` statically and pass it as `module`:

```typescript
import { AppEnvs, RedisSingleHelper } from '@venizia/ignis-helpers';
import * as ioredis from 'ioredis';

const redis = new RedisSingleHelper({
  name: 'cache',
  host: 'localhost',
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
  module: ioredis,
});
```

Every topology class and factory method accepts `module`. To register `ioredis` once at startup for all helpers, call `Modular.register({ modules: { ioredis } })`.

## See also

- [Redis Reference](./reference) - topology constructors, retry strategy, lifecycle hooks, and every method signature
- [Queue Helper](/extensions/helpers/queue/) - `BullMQHelper` uses `IRedisHelper` as its connection backend
- [Migrating to the new Redis Helper API](/guides/migrations/redis-helpers-migration) - renames and breaking changes from the previous Redis API
