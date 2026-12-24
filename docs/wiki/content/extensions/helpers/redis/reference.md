---
title: Redis Reference
description: Reference for AbstractRedisHelper, single/Cluster/Sentinel constructors, retry strategy, lifecycle utilities, and all nine Redis command interfaces.
difficulty: intermediate
---

# Redis Reference

Reference for `AbstractRedisHelper`, the three topology classes, `RedisHelperFactory`, `RedisConnection`, and `IRedisHelper`. For an introduction and examples, see [Redis](./).

Requires optional peer dependency `ioredis` (`^6.0.0`). All values and types below are exported from `@venizia/ignis-helpers`.

## Class Hierarchy and Type Guard

| Class | Extends | `getClient()` | Notes |
|---|---|---|---|
| `AbstractRedisHelper` | `BaseHelper` | `TRedisClient` (`Redis \| Cluster`) | Implements `IRedisHelper`; base class for all topologies |
| `RedisSingleHelper` | `AbstractRedisHelper<Redis>` | `Redis` | Single Redis node |
| `RedisClusterHelper` | `AbstractRedisHelper<Cluster>` | `Cluster` | Redis Cluster |
| `RedisSentinelHelper` | `AbstractRedisHelper<Redis>` | `Redis` | Sentinel-managed master or replica |

Use `AbstractRedisHelper.isRedisHelper(value)` instead of `instanceof`. It checks `REDIS_HELPER_BRAND` (`Symbol.for('@venizia/ignis-helpers:abstract-redis-helper')`), so it works across duplicate copies of `@venizia/ignis-helpers`.

## Shared Constructor Options

All three topology constructors accept these fields from `IRedisHelperCallbacks` and `IRedisModuleOption`:

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Helper identifier used in logs and `IRedisHelper.name` |
| `autoConnect` | `boolean` | `true` | Connect inside constructor; `false` sets `lazyConnect: true` |
| `maxRetry` | `number` | `5` (`RedisDefaults.MAX_RETRY`) | Reconnect attempts before stopping; see [Retry strategy](#retry-strategy) |
| `module` | `typeof import('ioredis')` | `Modular.loadSync('ioredis')` | Static `ioredis` module for compiled binaries |
| `onInitialized` | `(opts: { name: string; helper: IRedisHelper }) => void` | `undefined` | Fires synchronously at end of constructor |
| `onConnected` | `(opts: { name: string; helper: IRedisHelper }) => void` | `undefined` | Fires on `ioredis` `connect` event |
| `onReady` | `(opts: { name: string; helper: IRedisHelper }) => void` | `undefined` | Fires on `ioredis` `ready` event |
| `onError` | `(opts: { name: string; helper: IRedisHelper; error: unknown }) => void` | `undefined` | Fires on `ioredis` `error` event |

`reconnecting` events log at `WARN` level internally and have no callback.

## Construction - Single

`new RedisSingleHelper(opts)` takes `IRedisSingleHelperOptions` (shared options plus `IRedisNode` and `IRedisCredentials`):

| Field | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | required | Redis hostname |
| `port` | `string \| number` | `6379` (`RedisDefaults.PORT`) | Integer `1..65535`; blank or omitted falls back to `6379` |
| `username` | `string` | `undefined` | Redis ACL username; omit for `default` user |
| `password` | `string` | `undefined` | Redis password; omit when Redis has no password |
| `database` | `number` | `0` | Redis database index |

`RedisSingleHelper` does not expose `redisOptions` (no TLS option). Use `RedisSentinelHelper` or `RedisClusterHelper` when raw `ioredis` options are needed.

### Retry strategy

All three helpers build their reconnect strategy with `Retry.delayOf` and `RedisDefaults.RECONNECT_BACKOFF`: exponential backoff from `1` s, multiplier `2`, capped at `30` s, with equal jitter (between half and all of the computed delay).

| `attempt` (1-based) | Delay range |
|---|---|
| `1` | 0.5 - 1 s |
| `2` | 1 - 2 s |
| `3` | 2 - 4 s |
| `4` | 4 - 8 s |
| `5` | 8 - 16 s |
| `6` and later | 15 - 30 s |

- **Reset:** `ioredis` resets `retryAttempts` to `0` on `ready`.
- **Stop condition:** Returns `undefined` and logs one error (`Redis gave up reconnecting`) when `attempt > maxRetry`, unless `maxRetry` is `-1` (`RedisDefaults.RETRY_FOREVER`). `maxRetry: 0` stops on attempt `1`.
- **Validation:** `maxRetry` must be `0`, `-1`, or a positive integer; anything else throws at construction.
- **Scope:** Schedules reconnections only, not command retries.
- **Offline queue:** All topologies default `maxRetriesPerRequest` to `null` (required by BullMQ). Disconnected commands queue and flush on reconnect while retrying; with positive `maxRetry` they reject once `maxRetry` attempts fail, and with `maxRetry: 0` they reject with `Connection is closed.` once reconnect stops.

## Construction - Cluster

`new RedisClusterHelper(opts)` takes `IRedisClusterHelperOptions` (shared options plus):

| Field | Type | Default | Description |
|---|---|---|---|
| `nodes` | `IRedisNode[]` | required | Startup nodes; each `port` defaults to `6379` (integer `1..65535`) |
| `username` | `string` | `undefined` | Data-node ACL user applied via `redisOptions` to all nodes |
| `password` | `string` | `undefined` | Data-node password applied via `redisOptions` to all nodes |
| `clusterOptions` | `ClusterOptions` | `undefined` | Raw `ioredis` options merged over helper defaults |

**Defaults and precedence:** Helper sets `enableOfflineQueue: true`, `lazyConnect: !autoConnect`, `clusterRetryStrategy`, and `redisOptions.maxRetriesPerRequest: null`. `clusterOptions` overrides the top-level defaults and merges `redisOptions` key by key, except first-class `username`/`password` always win over `clusterOptions.redisOptions` (which only fills unset credentials). Nodes have no per-node credentials because `ioredis` applies only `redisOptions` to nodes discovered after startup. `duplicateClient()` builds a fresh `ioredis.Cluster(startupNodes, clusterOpts)` because `Cluster` has no `.duplicate()`.

## Construction - Sentinel

`new RedisSentinelHelper(opts)` takes `IRedisSentinelHelperOptions` (shared options plus):

| Field | Type | Default | Description |
|---|---|---|---|
| `sentinel` | `IRedisCredentials & { masterName; role?; nodes }` | required | Sentinel group, role, credentials, and endpoints (table below) |
| `username` | `string` | `undefined` | Data-node (master/replica) ACL username |
| `password` | `string` | `undefined` | Data-node (master/replica) password |
| `database` | `number` | `0` | Redis database index |
| `redisOptions` | `Partial<RedisOptions>` | `{}` | Raw `ioredis` options (`sentinelTLS`, `natMap`, `preferredSlaves`, `tls`) |

**`sentinel` fields:**

| Field | Type | Default | Description |
|---|---|---|---|
| `masterName` | `string` | required | Monitored group name (`sentinel monitor <name> ...`); maps to `ioredis` `name` (independent of helper `name`) |
| `nodes` | `IRedisNode[]` | required | Non-empty Sentinel endpoints; `port` defaults to `26379` (`RedisSentinelDefaults.PORT`) |
| `role` | `TRedisSentinelRole` | `RedisSentinelRoles.MASTER` (`'master'`) | `'master'` for writes or `RedisSentinelRoles.SLAVE` (`'slave'`) for reads |
| `username` | `string` | `undefined` | Sentinel process ACL user (`sentinelUsername`) |
| `password` | `string` | `undefined` | Sentinel process password (`sentinelPassword`) |

**Precedence (low to high):** helper defaults (`showFriendlyErrorStack`, `maxRetriesPerRequest: null`, `retryStrategy`) < `redisOptions` < first-class fields (`sentinels`, `name`, `role`, `db`, `lazyConnect`). Unset auth fields fall back to `redisOptions`. Set `maxRetry: -1` so queued commands survive failover.

**Sentinel authentication relationships:**

| From | To | App field | Server config |
|---|---|---|---|
| App | Sentinels | `sentinel.username`, `sentinel.password` | `requirepass` / ACL in `sentinel.conf` |
| App | Data nodes | `username`, `password` | `requirepass` / ACL in `redis.conf` |
| Sentinel | Data nodes | server-only | `sentinel auth-pass <group> <pass>` in `sentinel.conf` |
| Replica | Master | server-only | `masterauth` in `redis.conf` |

> [!WARNING] Missing sentinel auth-pass causes false failovers
> If data nodes require a password and `sentinel.conf` omits `sentinel auth-pass <group> <pass>`, Sentinels cannot check master health and trigger false failovers even when the app sets `password`.

## Selecting a Topology - the Factory

| Method | Options type | Returns |
|---|---|---|
| `RedisHelperFactory.single(opts)` | `IRedisSingleHelperOptions` | `RedisSingleHelper` |
| `RedisHelperFactory.cluster(opts)` | `IRedisClusterHelperOptions` | `RedisClusterHelper` |
| `RedisHelperFactory.sentinel(opts)` | `IRedisSentinelHelperOptions` | `RedisSentinelHelper` |

## Connection Lifecycle and `RedisConnection`

- `connect()` returns `false` (no-op) when `client.status` is `'ready'`, `'reconnecting'`, `'connecting'`, or `'connect'` (cluster intermediate state). Otherwise it awaits `client.connect()` and returns `client.status === 'ready'`.
- `disconnect()` returns `false` (no-op) when `client.status` is `'end'` or `'close'`. Otherwise it sends `QUIT` and returns `reply === 'OK'`.
- `duplicateClient()` returns an independent `TRedisClient` inheriting `lazyConnect: !autoConnect` (used by pub/sub, BullMQ, and Socket.IO/WebSocket adapters).

| `RedisConnection` method | Signature | Behavior |
|---|---|---|
| `waitForReady` | `(opts: { client: TRedisClient; timeout?: IDuration }): Promise<void>` | Resolves when `status === 'ready'`; rejects on first `error` or with `500` after `timeout` (default `30` s; `timeoutMs` rejected at compile time) |
| `ensureConnecting` | `(opts: { clients: TRedisClient[]; logger?: ILogger; scope: string }): void` | Calls `client.connect()` via `Execution.fireAndForget` for each client in `'wait'` status |

## Full Method Reference

`IRedisHelper` extends the nine interfaces below plus `readonly name: string`.

### Shared rules

- **Empty arrays return early:** `0` for `exists`, `del`, `hDel`, `sAdd`, `sRem`, `lPush`, `rPush`; `[]` for `mGet`, `getStrings`, `getObjects`; no-op for `mSet`.
- **Boolean replies:** `expire`, `expireAt`, `persist`, `hExists`, `sIsMember` map `result === 1` to `true`.
- **JSON serialization:** `set`, `mSet`, `jSet`, `jStringAppend`, `jPush` call `JSON.stringify` (`jNumberIncreaseBy` passes the number directly). `getObject`/`getObjects` call `JSON.parse` (returning `unknown`). `get`/`mGet` return raw strings unless `transform` is passed. `jGet` returns raw JSON text; `jPop` returns an array of JSON texts (or `null` elements) on a `$` path, or one text on a legacy path.
- **TTL units:**

| Method / field | Input | Redis command |
|---|---|---|
| `set` `options.expiresIn` | `IDuration` -> whole ms (rounds to nearest int, positive min `1` ms; `0`/unset = persistent; negative throws) | `PX` |
| `expire` `expiresIn` | `IDuration` -> whole s (rounds to nearest int, positive min `1` s; `seconds` rejected at compile time) | `EXPIRE` |
| `expireAt` `atEpochSeconds` | Unix epoch seconds | `EXPIREAT` |
| `ttl` return value | Remaining seconds (`-1` no expiry, `-2` missing) | `TTL` |

### `IRedisConnection`

| Method | Signature | Behavior |
|---|---|---|
| `getClient` | `(): TRedisClient` | Raw `ioredis` `Redis` or `Cluster` |
| `duplicateClient` | `(): TRedisClient` | Independent client with same config |
| `ping` | `(): Promise<string>` | Sends `PING` (`'PONG'`) |
| `connect` | `(): Promise<boolean>` | Connects if idle; `false` on no-op statuses |
| `disconnect` | `(): Promise<boolean>` | Sends `QUIT`; `false` if already closed/ended |

### `IRedisKey`

| Method | Signature | Behavior |
|---|---|---|
| `exists` | `(opts: { keys: string[] }): Promise<number>` | Count of existing keys |
| `expire` | `(opts: { key: string; expiresIn: IDuration }): Promise<boolean>` | Relative TTL in whole seconds |
| `expireAt` | `(opts: { key: string; atEpochSeconds: number }): Promise<boolean>` | Absolute TTL at epoch seconds |
| `ttl` | `(opts: { key: string }): Promise<number>` | Remaining TTL in seconds (`-1` / `-2`) |
| `persist` | `(opts: { key: string }): Promise<boolean>` | Removes expiry |
| `incr` / `decr` | `(opts: { key: string }): Promise<number>` | Atomic integer +/- 1 |
| `incrBy` / `decrBy` | `(opts: { key: string; value: number }): Promise<number>` | Atomic integer +/- `value` |

### `IRedisKeyValue`

| Method | Signature | Behavior |
|---|---|---|
| `set<T>` | `(opts: { key: string; value: T; options?: { log?: boolean; expiresIn?: IDuration } }): Promise<void>` | JSON-serializes `value`; optional `PX` expiry and info log |
| `get` | `(opts: { key: string }): Promise<string \| null>` / `get<T>(opts: { key: string; transform: (input: string) => T }): Promise<T \| null>` | Raw string or `transform(value)`; `null` if missing |
| `del` | `(opts: { keys: string[] }): Promise<number>` | Deletes keys; returns count deleted |
| `keys` | `(opts: { key: string }): Promise<string[]>` | `KEYS` glob search; avoid in production (use `SCAN` via `execute`) |
| `getString` / `getStrings` | `(opts: { key: string })` / `(opts: { keys: string[] })` | Aliases for `get` / `mGet` without transform |
| `getObject` / `getObjects` | `(opts: { key: string }): Promise<unknown>` / `(opts: { keys: string[] }): Promise<unknown[]>` | `get` / `mGet` with `JSON.parse`; validate before use |
| `mSet<T>` | `(opts: { payload: Array<{ key: string; value: T }>; options?: { log?: boolean } }): Promise<void>` | Bulk JSON-serialized write |
| `mGet` | `(opts: { keys: string[] }): Promise<(string \| null)[]>` / `mGet<T>(opts: { keys: string[]; transform: (input: string) => T }): Promise<(T \| null)[]>` | Bulk read with optional transform |

### `IRedisHash`

| Method | Signature | Behavior |
|---|---|---|
| `hSet<T extends Record<string, unknown>>` | `(opts: { key: string; value: T; options?: { log?: boolean } }): Promise<number>` | Sets hash fields; returns new field count |
| `hGetAll` | `(opts: { key: string; transform?: <T, R>(input: T) => R }): Promise<unknown>` | All fields/values with optional transform |
| `hGet` | `(opts: { key: string; field: string }): Promise<string \| null>` | Single field value |
| `hDel` | `(opts: { key: string; fields: string[] }): Promise<number>` | Deletes fields; returns count deleted |
| `hExists` | `(opts: { key: string; field: string }): Promise<boolean>` | `true` if field exists |
| `hKeys` / `hVals` | `(opts: { key: string }): Promise<string[]>` | All field names / all field values |
| `hIncrBy` | `(opts: { key: string; field: string; value: number }): Promise<number>` | Increments numeric field by `value` |
| `hLen` | `(opts: { key: string }): Promise<number>` | Field count |

### `IRedisSet`

| Method | Signature | Behavior |
|---|---|---|
| `sAdd` / `sRem` | `(opts: { key: string; members: Array<string \| number> }): Promise<number>` | Adds / removes members; returns count changed |
| `sMembers` | `(opts: { key: string }): Promise<string[]>` | All members |
| `sIsMember` | `(opts: { key: string; member: string \| number }): Promise<boolean>` | Membership test |
| `sCard` | `(opts: { key: string }): Promise<number>` | Member count |

### `IRedisList`

| Method | Signature | Behavior |
|---|---|---|
| `lPush` / `rPush` | `(opts: { key: string; values: Array<string \| number> }): Promise<number>` | Prepends / appends; returns new length |
| `lPop` / `rPop` | `(opts: { key: string }): Promise<string \| null>` | Pops head / tail (`null` if empty) |
| `lRange` | `(opts: { key: string; start: number; stop: number }): Promise<string[]>` | Inclusive 0-indexed slice (`-1` = last) |
| `lLen` | `(opts: { key: string }): Promise<number>` | List length |

### `IRedisPubSub`

| Method | Signature | Behavior |
|---|---|---|
| `publish<T>` | `(opts: { topics: string[]; payload: T; useCompress?: boolean }): Promise<void>` | Filters blank topics, JSON-serializes `payload` to `Buffer`, optionally runs `zlib.deflateSync` (`useCompress`, default `false`), caps concurrency at `RedisConcurrency.PUBLISH_LIMIT` (`32`). Logs error and returns when topics are empty or `payload` is falsy. |
| `subscribe` / `unsubscribe` | `(opts: { topic: string }): void` | Runs via `Execution.fireAndForget`; blank topics and `ioredis` callback errors log at `error` level without throwing |

### `IRedisJSON`

Requires the RedisJSON module on the Redis server.

| Method | Signature | Behavior |
|---|---|---|
| `jSet<T>` | `(opts: { key: string; path: string; value: T }): Promise<string \| null>` | `JSON.SET` with `JSON.stringify(value)` |
| `jGet` | `(opts: { key: string; path?: string }): Promise<string \| null>` | `JSON.GET`; `path` defaults to `'$'` |
| `jDelete` | `(opts: { key: string; path?: string }): Promise<number>` | `JSON.DEL`; `path` defaults to `'$'` |
| `jNumberIncreaseBy` | `(opts: { key: string; path: string; value: number }): Promise<string \| null>` | `JSON.NUMINCRBY` |
| `jStringAppend` | `(opts: { key: string; path: string; value: string }): Promise<Array<number \| null> \| number \| null>` | `JSON.STRAPPEND` with `JSON.stringify(value)` |
| `jPush<T>` | `(opts: { key: string; path: string; value: T }): Promise<Array<number \| null> \| number \| null>` | `JSON.ARRAPPEND` with `JSON.stringify(value)` |
| `jPop` | `(opts: { key: string; path: string }): Promise<unknown>` | `JSON.ARRPOP` (array on `$` path, single string on legacy path) |

### `IRedisCommand`

| Method | Signature | Behavior |
|---|---|---|
| `execute` | `(command: string, parameters?: Array<string \| number \| Buffer>): Promise<unknown>` | Calls `client.call(command, parameters)`; validate `unknown` reply before use |

## Errors

| Trigger | Error message pattern |
|---|---|
| Missing `ioredis` (runtime) | `[Modular.loadSync] ioredis is required, resolved from <root>. Please install 'ioredis' \| Error: ...` |
| Missing `ioredis` (compiled binary) | `[Modular.loadSync] ioredis cannot be loaded in this compiled binary, resolved from <root> \| Error: ...` |
| Invalid `port` / `nodes[i].port` | `[<Scope>] <option> must be a whole number from 1 to 65535 \| value: <value>` |
| Invalid `maxRetry` | `[<Scope>] maxRetry must be 0, -1 (forever) or a positive integer \| name: <name> \| value: <value>` |
| Missing/empty `sentinel.nodes` | `[RedisSentinelHelper] sentinel.nodes is required \| pass sentinel: { masterName, nodes }` |
| Negative/invalid `expiresIn` or `timeout` | `[DurationMultipliers.requireMilliseconds] <name> must be { value: a non-negative number, unit: ... }` |
| `RedisConnection.waitForReady` timeout | `Redis client did not become ready within <ms>ms (status: <status>)` (HTTP `500`) |

## See also

- [Redis](./) - quick start, topology overview, and common tasks
- [Queue Helper](/extensions/helpers/queue/) - `BullMQHelper` uses `IRedisHelper` and `duplicateClient()`
- [Migrating to the new Redis Helper API](/guides/migrations/redis-helpers-migration) - renames and breaking changes from the previous Redis API
