---
title: Redis
description: A single data API - get/set, hashes, sets, lists, pub/sub, RedisJSON - across single-node, cluster, and Sentinel topologies
difficulty: intermediate
---

# Redis

The Redis helper gives you one data API for Redis. Talk to a single node, a sharded cluster, or a Sentinel-managed high-availability pair - the calls you write stay the same.

## In one example

`ioredis` is an optional peer - install it in the app that builds a Redis client (`bun add ioredis`). Without it the helper constructor throws `Please install 'ioredis'`. A compiled binary passes the module in instead - see [Run in a compiled binary](#run-in-a-compiled-binary).

Construct a single-node helper and round-trip a value through it.

```typescript
import { RedisSingleHelper } from '@venizia/ignis-helpers';

const redis = new RedisSingleHelper({
  name: 'cache',
  host: 'localhost',
  port: 6379,
  password: 'secret',
});

await redis.set({ key: 'session:42', value: { userId: 42, active: true } });

// The transform parses and checks; SessionSchema is your own zod schema
const session = await redis.get({
  key: 'session:42',
  transform: (text) => SessionSchema.parse(JSON.parse(text)),
});
console.log(session); // { userId: 42, active: true }
```

`autoConnect` defaults to `true`, so the client starts connecting inside the constructor - no explicit `connect()` call needed for this example.

## How it works

- **Three topologies, one interface.** `RedisSingleHelper`, `RedisClusterHelper`, and `RedisSentinelHelper` all extend `AbstractRedisHelper` and implement `IRedisHelper`. Only the constructor options differ.
- **The data API never changes.** `get`, `hSet`, `publish`, and every other method are identical across all three. Code written against `IRedisHelper` works unchanged, whichever topology backs it.

| Topology | Class | Fits |
|----------|-------|------|
| Single node | `RedisSingleHelper` | One Redis instance |
| Cluster | `RedisClusterHelper` | Data sharded across nodes |
| Sentinel | `RedisSentinelHelper` | Automatic failover for one logical master |

- **Pick a topology via the factory.** `RedisHelperFactory.single(opts)`, `.cluster(opts)` and `.sentinel(opts)` each take the options of one topology and return its concrete class, not the generic `IRedisHelper`.
- **Connection lifecycle is automatic.** With `autoConnect: true` (the default), the ioredis client starts connecting inside the constructor. Set `autoConnect: false` and call `connect()` yourself instead.
- **Reconnect backoff grows with each attempt:** about 1 s, 2 s, 4 s and so on up to 30 s, with half of each wait randomized. A successful reconnect resets it.
- **The default reconnects 5 times.** `maxRetry` defaults to `5`. Pass `-1` to reconnect forever, or `0` to never reconnect. Any other value is refused when the helper is built.

| `maxRetry` | Behavior |
|---|---|
| `5` (default) | Stop reconnecting after 5 attempts, and log once that it gave up |
| `0` | No reconnect - the client gives up after the first failed attempt |
| `-1` | Reconnect forever |
| Another positive integer | Stop reconnecting after that many attempts |

- **BullMQ compatibility.** Single, Sentinel and Cluster helpers all set `maxRetriesPerRequest: null`, which is what BullMQ requires. On a cluster, your own `clusterOptions.redisOptions` is merged with it; set the key there to change it.
- **Values are JSON-serialized automatically.**

| Method group | Behavior |
|---|---|
| `set`, `mSet`, `jSet`, `jPush` | `JSON.stringify` before writing |
| `getObject`, `getObjects` | `JSON.parse` on read |
| `jGet`, `jPop` | Answer JSON text (a list of texts for `jPop` on a `$` path); parse it yourself |
| `get`, `mGet` | Return the raw stored string, unless you pass `transform` |

Wrote a value with `set`? Read it back with `getObject`/`getObjects`.

- **Every method is camelCase.** `hSet`, `lPush`, `sAdd` - even where the underlying ioredis/Redis command is lowercase (`hset`, `lpush`, `sadd`). There is no lowercase alias.

## Common tasks

### Pick a topology

Switch topology by calling another factory method with its matching options. The rest of your code does not change.

```typescript
import { RedisHelperFactory, type IRedisHelper } from '@venizia/ignis-helpers';

const redis: IRedisHelper = RedisHelperFactory.single({
  name: 'app-cache',
  host: process.env.REDIS_HOST!,
  port: Number(process.env.REDIS_PORT),
  password: process.env.REDIS_PASSWORD,
});
```

See [Full reference](/extensions/helpers/redis/reference) for the cluster (`nodes`) and Sentinel (`sentinel`) constructor shapes. In all three, top-level `username` and `password` are the data nodes' credentials.

### Cache a value with a TTL

`options.expiresIn` on `set` is an `IDuration` (`{ value, unit }`), so the unit is written where the number is. `ttl()` reports remaining time in **seconds**, as a plain number.

```typescript
await redis.set({
  key: 'session:42',
  value: { userId: 42 },
  options: { expiresIn: { value: 60, unit: DurationUnits.SECOND } },
});

const remaining = await redis.ttl({ key: 'session:42' }); // seconds; -1 = no expiry, -2 = missing
```

### Publish and subscribe

A subscribed ioredis connection cannot run regular commands. Use a second helper instance for subscribing, and keep the first for data operations.

```typescript
const subscriber = new RedisSingleHelper({ name: 'sub', host: 'localhost', port: 6379, password: 'secret' });

subscriber.subscribe({ topic: 'events' });
subscriber.getClient().on('message', (channel, message) => {
  console.log(channel, JSON.parse(message.toString()));
});

await redis.publish({ topics: ['events'], payload: { type: 'user.created' } });
```

### Hashes, sets, and lists

Same key convention, one method family per data structure.

```typescript
await redis.hSet({ key: 'user:42', value: { name: 'Ada', role: 'admin' } });
const role = await redis.hGet({ key: 'user:42', field: 'role' });

await redis.sAdd({ key: 'tags:42', members: ['vip', 'beta'] });
await redis.lPush({ key: 'queue:emails', values: ['welcome@example.com'] });
```

### Drop to a raw command

`execute` calls any ioredis command directly. Reach for it when the typed API doesn't cover a command, like `SCAN`. Prefer `SCAN` over `keys()` in production - `keys()` blocks the server on large keyspaces.

```typescript
import { z } from 'zod';

const reply = await redis.execute('SCAN', [0, 'MATCH', 'user:*', 'COUNT', 100]);
// The reply is unknown: SCAN answers [cursor, keys], checked here with your own zod schema
const [cursor, matched] = z.tuple([z.string(), z.array(z.string())]).parse(reply);
```

### Run in a compiled binary

A `bun build --compile` binary ships without `node_modules`, so the helper cannot load `ioredis` by name. The constructor then throws `[Modular.loadSync] ioredis is required`. Import `ioredis` statically and pass it as `module`:

```typescript
import * as ioredis from 'ioredis';
import { RedisSingleHelper } from '@venizia/ignis-helpers';

const redis = new RedisSingleHelper({
  name: 'cache',
  host: 'localhost',
  port: 6379,
  password: 'secret',
  module: ioredis,
});
```

The static import is what puts `ioredis` inside the binary; `module` is how the helper finds it. The cluster and Sentinel helpers, and every `RedisHelperFactory` method, take the same option. To cover every helper at once, register it at the entrypoint instead: `Modular.register({ modules: { ioredis } })`.

## See also

- [Full reference](/extensions/helpers/redis/reference) - every method group, topology option, and lifecycle event
- [Queue Helper](/extensions/helpers/queue/) - `BullMQHelper` uses a Redis helper as its connection backend
- [Socket.IO Component](/extensions/components/socket-io/) - resolves an `AbstractRedisHelper` and calls `duplicateClient()` for its pub/sub adapter
- [Authorization Component](/extensions/components/authorization/) - the cached Casbin enforcer uses the helper's `get`/`set`/`del`
- [Migrating to the new Redis Helper API](/guides/migrations/redis-helpers-migration) - renames and breaking changes from the pre-refactor API

**Files:**

- [`packages/helpers/src/modules/redis/abstract.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/redis/abstract.helper.ts) - `AbstractRedisHelper`, the shared data API
- [`packages/helpers/src/modules/redis/single/single.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/redis/single/single.helper.ts) - `RedisSingleHelper`
- [`packages/helpers/src/modules/redis/cluster/cluster.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/redis/cluster/cluster.helper.ts) - `RedisClusterHelper`
- [`packages/helpers/src/modules/redis/sentinel/sentinel.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/redis/sentinel/sentinel.helper.ts) - `RedisSentinelHelper`
- [`packages/helpers/src/modules/redis/factory/factory.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/redis/factory/factory.ts) - `RedisHelperFactory`
