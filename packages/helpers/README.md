<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-helpers.webp" alt="@venizia/ignis-helpers - Logger, Redis, queues, storage, crypto and networking for any Bun project."></a></h1>

Production utilities for IGNIS and for any Bun project: a scoped logger, Redis, queues, object storage, crypto, dates, IDs, networking and worker threads. `@venizia/ignis` already depends on it; install it directly when you use the helpers on their own or need one of the sub-paths below.

## Install

```bash
bun add @venizia/ignis-helpers
```

The root entry loads with no optional peer installed. Every third-party backend (pino, ioredis, bullmq, Kafka, ...) is an optional peer you add only when you use it - see [Entry points](#entry-points).

## Example

Choose a logger provider once at the entrypoint, then take scoped loggers and helpers anywhere:

```typescript
// bun add pino ioredis
import { LoggerFactory, RedisHelperFactory } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger });

const logger = LoggerFactory.getLogger(['CacheService']);

const redis = RedisHelperFactory.single({
  name: 'cache',
  host: '127.0.0.1',
  port: 6379,
  password: Bun.env.REDIS_PASSWORD ?? '',
});

await redis.set({ key: 'user:1', value: { name: 'IGNIS' }, options: { expiresIn: { value: 60, unit: 'second' } } });
const user = await redis.get({ key: 'user:1', transform: JSON.parse });

logger.for('warmup').info('Cache warmed | user: %j', user);
```

Notice that your code only ever types against `ILogger`. `LoggerFactory.use()` swaps the backend for every logger handed out so far. With no provider chosen, the factory uses the console; `@venizia/ignis` selects Winston when an application starts.

Dates and IDs need no peer at all:

```typescript
import { TemporalHelper } from '@venizia/ignis-helpers/temporal';
import { UUIDHelper } from '@venizia/ignis-helpers/uuid';

const temporal = new TemporalHelper({ tz: 'UTC' });
const paidAt = temporal.parse({ value: '20260919120000', pattern: 'YYYYMMDDHHmmss' });
paidAt.toISOString(); // '2026-09-19T12:00:00.000Z'

UUIDHelper.getInstance().v7(); // time-ordered, for a database key
```

`TemporalHelper` uses the runtime's `Temporal` by default. To use a date library you already have, pass `DayjsTemporalAdapter` or `LuxonTemporalAdapter` - this package imports neither.

## Entry points

A helper that imports an optional peer as a value lives only on its own sub-path, so the root entry stays peer-free and a bundler packages only the backends you import.

| Sub-path | What it gives | Extra peers |
|---|---|---|
| `.` | Everything peer-free: `LoggerFactory`, `ILogger`, `HfLogger`, Redis helpers (`RedisHelperFactory`), `SequentialQueueHelper`, disk and in-memory storage, `AES` / `RSA` / `ECDH`, fetch and TCP / TLS / UDP helpers, Bun WebSocket server, `SecretHelperFactory`, `ApplicationEnvironment`, `WorkerPoolHelper`, `Retry`, `TemporalHelper`, `UUIDHelper`, `SnowflakeUIDHelper`, `Modular`, `getError` | none to load. `ioredis` to use Redis; `hono` for the JSX types |
| `./core` | Browser-safe runtime classes: `BaseHelper`, the error module, `Retry`, `TemporalHelper`, `UUIDHelper`, `TreeBuilder`, `TreeWalker`, `SlugHelper`, `URLPolicy`, parse utilities | none |
| `./common` | Constants, types, redaction and resolvers | none |
| `./uuid` | `UUIDHelper` and the standalone `UUIDV4Generator`, `UUIDV5Generator`, `UUIDV7Generator` | none |
| `./temporal` | `TemporalHelper` and the `Native`, `Dayjs`, `Luxon` temporal adapters | none (your own `dayjs` or `luxon` if you pick that adapter) |
| `./winston` | `WinstonLogger` | `winston`, `winston-transport`, `winston-daily-rotate-file` |
| `./pino` | `PinoLogger` | `pino` (`pino-pretty` for text output, `pino-roll` for file rotation) |
| `./bullmq` | `BullMQHelper` | `bullmq` |
| `./mqtt` | `MQTTClientHelper` | `mqtt` |
| `./kafka` | `KafkaProducerHelper`, `KafkaConsumerHelper`, `KafkaAdminHelper`, schema registry, bundler plugins | `@platformatic/kafka` |
| `./bun-s3` | `BunS3Helper` | none - Bun's native S3 client (Bun only) |
| `./socket-io` | `SocketIOServerHelper`, `SocketIOClientHelper` | `socket.io`, `@socket.io/redis-adapter`, `@socket.io/redis-emitter`; `socket.io-client` for the client |
| `./socket-io/client` | The browser-safe client: `SocketIOClientHelper` with nothing from node in its graph, and the event names and option types it speaks | none - you pass `{ io }` from `socket.io-client` |
| `./axios` | `AxiosFetcher`, `AxiosNetworkRequest` | `axios` |
| `./cron` | `CronHelper` | `cron` |
| `./hashicorp-vault` | `HashiCorpVaultHelper` | `node-vault` |
| `./dotenv-vault` | `DotenvVaultHelper` | `@dotenvx/dotenvx` |

Every entry ships as ES modules.

### Compiled binaries

`ioredis`, `bullmq`, `socket.io-client`, `node-vault` and `@dotenvx/dotenvx` load by name at runtime. A `bun build --compile` binary has no `node_modules` to find them in. Import the peer yourself and hand it over, either through the helper's `module` option or once at the entrypoint:

```typescript
import * as ioredis from 'ioredis';
import { Modular } from '@venizia/ignis-helpers';

Modular.register({ modules: { ioredis } });
```

A binary needs no `LoggerFactory.use()`: the console is the default logger. Details: [Modular](https://ignis.venizia.ai/references/utilities/module).

## Where it sits

`dev-configs -> inversion -> {filter, helpers} -> {boot, kernel} -> connectors -> {core-worker, core-server}`. It depends on `@venizia/ignis-inversion`; `boot`, `kernel` and everything later depend on it.

## Links

[Helpers documentation](https://ignis.venizia.ai/extensions/helpers/) -
[Logger](https://ignis.venizia.ai/extensions/helpers/logger/) -
[Temporal](https://ignis.venizia.ai/extensions/helpers/temporal/) -
[UID](https://ignis.venizia.ai/extensions/helpers/uid/) -
[Changelog](https://ignis.venizia.ai/changelogs/) -
[Issues](https://github.com/VENIZIA-AI/ignis/issues)

MIT licensed - see [LICENSE.md](LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>@venizia/ignis-helpers is part of IGNIS, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
