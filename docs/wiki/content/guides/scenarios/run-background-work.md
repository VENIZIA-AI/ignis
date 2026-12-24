---
title: Run Background Work
description: Choose between cron jobs, BullMQ queues, and worker pools, then wire a Redis-backed queue and schedule into core-api.
---

# Run Background Work

Have slow or recurring work that should stay off HTTP handlers? Pick the matching helper:

| Need | Helper | Survives restart | Shared across replicas |
|---|---|---|---|
| Timer in this process | `CronHelper` | No | No (each replica fires its own) |
| Durable retried jobs | `BullMQHelper` (Redis) | Yes | Yes |
| CPU-heavy work off the event loop | `WorkerPoolHelper` | No | No |

Building on [Add a CRUD Resource](./add-a-crud-resource.md), this recipe schedules a BullMQ job every 10 seconds to count notes. Run commands in `services/core-api`.

## 1. Start Redis and install packages

```bash
docker run -d -p 127.0.0.1:6379:6379 redis:8-alpine
bun add bullmq ioredis cron
```

## 2. Add the jobs service

Create `src/services/jobs.service.ts`:

```ts
import { BaseService, inject, service } from '@venizia/ignis';
import {
  AppEnvs,
  BullQueueRoles,
  RedisDefaults,
  RedisSingleHelper,
} from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import { Parser } from '@venizia/ignis-helpers/core';
import { CronHelper } from '@venizia/ignis-helpers/cron';
import { NoteRepository } from '../repositories/note.repository';

interface ICountJob {
  requestedAt: string;
}

@service()
export class JobsService extends BaseService {
  private redis?: RedisSingleHelper;
  private producer?: BullMQHelper<ICountJob>;
  private worker?: BullMQHelper<ICountJob>;
  private schedule?: CronHelper;

  constructor(
    @inject({ target: NoteRepository })
    private noteRepository: NoteRepository,
  ) {
    super({ scope: JobsService.name });
  }

  start() {
    this.redis = new RedisSingleHelper({
      name: 'jobs',
      host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => {
          return Parser.toNumber({ input: raw });
        },
        defaultValue: 6379,
      }),
      password: AppEnvs.get('APP_ENV_REDIS_PASSWORD'),
      maxRetry: RedisDefaults.RETRY_FOREVER,
    });

    this.producer = BullMQHelper.newInstance<ICountJob>({
      queueName: 'note-reports',
      identifier: 'note-reports-producer',
      role: BullQueueRoles.QUEUE,
      redisConnection: this.redis,
      queueOptions: {
        defaultJobOptions: { attempts: 3, removeOnFail: false },
      },
    });

    this.worker = BullMQHelper.newInstance<ICountJob>({
      queueName: 'note-reports',
      identifier: 'note-reports-worker',
      role: BullQueueRoles.WORKER,
      redisConnection: this.redis,
      onWorkerData: async () => {
        const { count } = await this.noteRepository.count({ where: {} });
        this.logger.for('count-notes').info('Notes: %s', count);
      },
    });

    // 6-field cron: the first field is seconds.
    this.schedule = new CronHelper({
      cronTime: '*/10 * * * * *',
      autoStart: true,
      onTick: async () => {
        await this.producer?.add({
          name: 'count-notes',
          data: { requestedAt: new Date().toISOString() },
        });
      },
    });
  }

  async stop() {
    // Run every teardown step even if an earlier close throws.
    // Note: CronHelper.stop() does not wait for an in-flight onTick, so closing producer can race with it.
    const steps = [
      () => {
        return this.schedule?.stop();
      },
      () => {
        return this.worker?.close();
      },
      () => {
        return this.producer?.close();
      },
      () => {
        return this.redis?.disconnect();
      },
    ];

    for (const step of steps) {
      try {
        await step();
      } catch (error) {
        this.logger.for('stop').error('Background work teardown failed | error: %s', error);
      }
    }
  }
}
```

Watch these defaults and multi-replica behaviors:

- **Set `maxRetry: RedisDefaults.RETRY_FOREVER`:** `RedisSingleHelper` defaults to `5` retries; once ioredis gives up, BullMQ workers stay idle forever.
- **Failed jobs disappear by default:** `BullMQHelper` sets `removeOnComplete: true` and `removeOnFail: true` unless overridden in `queueOptions.defaultJobOptions` (and BullMQ defaults to `1` attempt).
- **Multiple replicas duplicate cron ticks:** every app instance runs `CronHelper`. For single-fire schedules across replicas, schedule in BullMQ or run the cron on one dedicated instance. `CronHelper.stop()` stops future ticks without waiting for a running tick.
- **Cleartext Redis TCP:** `RedisSingleHelper` has no `tls` option and opens an unencrypted TCP socket, so `APP_ENV_REDIS_PASSWORD` travels in cleartext unless tunneled or on a private network. Omit it when local Redis has no password.

## 3. Wire lifecycle hooks

In `src/application.ts`, import `JobsService` from `#src/services/jobs.service` and replace `postConfigure`:

```ts
postConfigure() {
  const jobs = this.get({ target: JobsService });

  this.registerPostStartHook({
    identifier: 'jobs.start',
    hook: () => {
      jobs.start();
    },
  });

  this.registerPostStopHook({
    identifier: 'jobs.stop',
    hook: () => {
      return jobs.stop();
    },
  });
}
```

## 4. Verify

Run `make dev`. Within 10 seconds the logs show `[JobsService-count-notes] Notes: 0`.

## Common errors

| Symptom | Fix |
|---|---|
| Redis connection errors | Start Redis, or set `APP_ENV_REDIS_HOST`, `APP_ENV_REDIS_PORT`, and `APP_ENV_REDIS_PASSWORD`. |
| Compiled binary cannot load `ioredis` or `bullmq` | Pass the imported package via `module` or register it at startup with `Modular.register`. |

## Next

- [Queue Helpers](../../extensions/helpers/queue/index.md)
- [Cron Helper](../../extensions/helpers/cron/index.md)
- [Worker Thread Helpers](../../extensions/helpers/worker-thread/index.md)
