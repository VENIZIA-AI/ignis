---
title: Performance Optimization
description: Profile slow code, tune Postgres queries and pools, cache safely with Redis, offload CPU work, and scale IGNIS across replicas.
difficulty: intermediate
---

# Performance Optimization

Your IGNIS API feels instant locally, so why does latency spike under real traffic? Usually one of four bottlenecks is responsible: an oversized query, an N+1 relation loop, synchronous CPU work blocking the event loop, or hot-path string formatting in logs.

Think of the event loop and database pool like checkout lanes: one shopper dragging an oversized cart (`find` with a huge `limit`) or counting coins synchronously on the main thread holds up every request behind them.

## Measure before optimizing

Wrap suspect operations with `Timing.measure` to log start and duration in milliseconds:

```typescript
import { LogLevels, Timing } from '@venizia/ignis-helpers';

await Timing.measure({
  logger: this.logger,
  level: LogLevels.INFO,
  scope: 'ReportService',
  description: 'Build monthly report',
  task: async () => {
    await buildMonthlyReport();
  },
});
```

> [!NOTE] Timing.measure defaults to debug level
> If you omit `level`, `Timing.measure` logs at `debug`, which produces no output unless `DEBUG` is enabled or `LoggerFactory.use({ level })` opens debug. Omit `logger` and it falls back to `console`. See [Timing Reference](/references/utilities/performance).

## Optimize database queries and indexes

Every repository read should follow four habits:

- **Always set `limit`.** Without one, `find` and each included `many` relation return at most `settings.query.limit.default ?? 10` rows, and nothing says the result was cut. A top-level `limit` above `settings.query.limit.max` (default `1000`) throws; a relation's `limit` has no such ceiling.
- **Select only the columns you need** with `fields: { id: true, name: true }`.
- **Avoid N+1 queries** with `include`, and keep nesting to **at most 2 levels** (for example `User -> orders -> items`). Deeper nesting adds query construction and mapping overhead; run separate queries instead.
- **Batch bulk writes** with `createAll({ data: items })` instead of calling `create` in a loop.

```typescript
const users = await userRepository.find({
  filter: {
    fields: { id: true, name: true, email: true },
    where: { status: 'ACTIVE' },
    limit: 20,
    include: [
      {
        relation: 'orders',
        scope: {
          limit: 10,
          include: [{ relation: 'items', scope: { limit: 50 } }],
        },
      },
    ],
  },
});
```

On PostgreSQL, JSON path filters use `#>>` (text extraction) in `where` clauses and `#>` in `order` clauses (for example `order: ['metadata.nested[0].field ASC']`). See [Filter System Reference](/references/base/filter-system/quick-reference) for the full operator table.

Define composite and partial indexes on your table const before passing it to `ModelFactory.defineEntity`. Use `.inlineParams()` on partial index predicates so Drizzle migrations emit literal SQL instead of `$1`:

```typescript
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis';
import { eq } from 'drizzle-orm';
import { index, pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable(
  'User',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    email: text('email').notNull().unique(),
    status: text('status').notNull(),
    ...PostgresTzEnricher.generateColumnDefs(),
  },
  (table) => {
    return [
      index('idx_user_status_created').on(table.status, table.createdAt),
      index('idx_active_email')
        .on(table.email)
        .where(eq(table.status, 'ACTIVE').inlineParams()),
    ];
  },
);

export class User extends ModelFactory.defineEntity({ table: userTable }) {}
```

Keep transactions short and use the default `IsolationLevels.READ_COMMITTED` unless you have strict consistency requirements - `REPEATABLE READ` and `SERIALIZABLE` reduce concurrency and can trigger retries. See [Transactions](/guides/core-concepts/persistent/transactions).

## Tune connection pooling

Assign a configured `pg.Pool` to `this.client` in `configure()`; `NodePostgresDriver` initializes the Drizzle connector lazily on first use, and `application.stop()` closes registered datasources automatically:

```typescript
import { BasePostgresDataSource, datasource } from '@venizia/ignis';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { Pool } from 'pg';

export interface IPostgresSettings {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BasePostgresDataSource<IPostgresSettings> {
  constructor(opts: { settings: IPostgresSettings }) {
    super({ name: PostgresDataSource.name, config: opts.settings });
  }

  override configure(): void {
    this.client = new Pool({
      host: this.settings.host,
      port: this.settings.port,
      user: this.settings.user,
      password: this.settings.password,
      database: this.settings.database,
      max: 20,
      min: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      maxUses: 7_500,
    });
  }

  override getConnectionString(): string {
    const user = encodeURIComponent(this.settings.user);
    const password = encodeURIComponent(this.settings.password);

    return `postgresql://${user}:${password}@${this.settings.host}:${this.settings.port}/${this.settings.database}`;
  }
}
```

Watch `pool.totalCount`, `pool.idleCount`, and `pool.waitingCount`: persistent `waitingCount > 0` means `max` is too low (or queries are holding connections too long); `idleCount === totalCount` means `max` can be lowered.

## Process large datasets in bounded batches

Page through large tables with `limit` and `offset`, and run independent item work with bounded concurrency via `Execution.withLimit` instead of awaiting items one by one in a loop:

```typescript
import { Execution } from '@venizia/ignis-helpers';

const processUsersInBatches = async (opts: {
  batchSize: number;
  concurrency: number;
}) => {
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const batch = await userRepository.find({
      filter: { limit: opts.batchSize, offset, order: ['id ASC'] },
    });

    await Execution.withLimit({
      limit: opts.concurrency,
      tasks: batch.map((user) => {
        return async () => {
          await processUser({ user });
        };
      }),
    });

    hasMore = batch.length === opts.batchSize;
    offset += opts.batchSize;
  }
};
```

## Cache shared reads with Redis

Use `RedisSingleHelper` for shared caches across replicas (`MemoryStorageHelper` is single-process only: each replica holds a separate copy). Always disconnect Redis clients in a post-stop hook so the process exits cleanly:

```typescript
import { z } from '@hono/zod-openapi';
import { AppEnvs, DurationUnits, RedisSingleHelper } from '@venizia/ignis-helpers';

const CountrySchema = z.object({ code: z.string(), name: z.string() });
const CountryListSchema = z.array(CountrySchema);

const redis = new RedisSingleHelper({
  name: 'catalog-cache',
  host: AppEnvs.getRequired('APP_ENV_REDIS_HOST'),
  port: AppEnvs.getRequired('APP_ENV_REDIS_PORT'),
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
});

// Close the client when the application stops.
application.registerPostStopHook({
  identifier: 'close-catalog-cache',
  hook: async () => {
    await redis.disconnect();
  },
});

const getPublicCountries = async () => {
  const cached = await redis.get({
    key: 'catalog:countries:public',
    transform: (text) => {
      return CountryListSchema.parse(JSON.parse(text));
    },
  });

  if (cached) {
    return cached;
  }

  const countries = await countryRepository.find({
    filter: { where: { isPublic: true }, limit: 300 },
  });

  await redis.set({
    key: 'catalog:countries:public',
    value: countries,
    options: { expiresIn: { value: 5, unit: DurationUnits.MINUTE } },
  });

  return countries;
};
```

> [!WARNING] Never cache scoped rows by id alone
> Caching a tenant-scoped or user-scoped record under `user:<id>` bypasses row access filters on later reads. Cache only public reference data, or include the full access scope (such as tenant and principal scope) in the cache key.

See [Redis Helper](/extensions/helpers/redis/) for Sentinel, Cluster, and pipeline options.

## Offload CPU work and scale replicas

Move synchronous CPU-heavy tasks (crypto, compression, large data transforms taking more than a few milliseconds) off the main thread with [Worker Thread Helper](/extensions/helpers/worker-thread/).

`Bun.serve` starts without `reusePort`, so two IGNIS processes cannot share one port. Scale across CPU cores by running one container replica per core or binding separate ports behind a reverse proxy (`APP_ENV_SERVER_PORT=3000`, `3001`, ...).

## Zero-allocation logging on hot paths

For latency-critical loops (trading engines, high-frequency telemetry), use `HfLogger` instead of the standard logger. `HfLogger` writes into a lazy 16 MiB ring buffer (65,536 entries x 256 bytes) and drains in batches through `HfLogFlusher`:

```typescript
import { HfLogFlusher, HfLogger, LogLevels } from '@venizia/ignis-helpers';

const hfLogger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');

const flusher = new HfLogFlusher();
flusher.start(); // Default flush interval: 100 ms

application.registerPostStopHook({
  identifier: 'stop-hf-logger',
  hook: async () => {
    flusher.stop();
    await flusher.flush();
  },
});

// Zero-allocation hot path:
hfLogger.log(LogLevels.INFO, MSG_ORDER_SENT);
```

Keep these silent limits in mind:

- Only `log(level, preEncodedBytes)` is zero-allocation; passing a string or `...args` falls back to formatting.
- Scope truncates silently at **32 UTF-8 bytes** and messages at **213 UTF-8 bytes**.
- If the producer laps the ring before a flush, older entries are overwritten and the flusher logs a dropped-count warning.

See [HfLogger](/extensions/helpers/logger/hf-logger) for custom sinks and batch sizing.

## See also

- [Filter System Reference](/references/base/filter-system/quick-reference)
- [HfLogger](/extensions/helpers/logger/hf-logger)
- [Deployment Strategies](./deployment-strategies)
