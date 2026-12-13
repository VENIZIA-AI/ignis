# Run Background Work

This guide adds background work to the app from [Add a CRUD Resource](./add-a-crud-resource.md). A schedule adds a job to a queue every 10 seconds and a worker counts the notes. The queue uses BullMQ and keeps jobs in Redis, so jobs survive a restart and several app instances can share the work. A schedule alone needs no Redis. Note that every app instance runs its own schedule.

These steps use IGNIS 0.5.0. A new preset app has 0.4.8: [move it to 0.5.0 first](./#move-a-preset-app-to-0-5-0).

All commands run in `services/core-api`.

## Steps

### 1. Start Redis

```bash
docker run -d -p 6379:6379 redis:8-alpine
```

### 2. Install the packages

```bash
bun add bullmq ioredis cron
```

### 3. Add the service

Create `src/services/jobs.service.ts`:

```ts
import { BaseService, inject, service, BindingKeys } from '@venizia/ignis';
import { AppEnvs, BullQueueRoles, RedisSingleHelper } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import { Parser } from '@venizia/ignis-helpers/core';
import { CronHelper } from '@venizia/ignis-helpers/cron';
import type { NoteRepository } from '../repositories/note.repository';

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
    @inject({ key: BindingKeys.build<NoteRepository>({ key: 'repositories.NoteRepository' }) })
    private noteRepository: NoteRepository,
  ) {
    super({ scope: JobsService.name });
  }

  start() {
    this.redis = new RedisSingleHelper({
      name: 'jobs',
      host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => Parser.toNumber({ input: raw }),
        defaultValue: 6379,
      }),
      password: AppEnvs.get('APP_ENV_REDIS_PASSWORD', { defaultValue: '' }),
    });

    this.producer = BullMQHelper.newInstance<ICountJob>({
      queueName: 'note-reports',
      identifier: 'note-reports-producer',
      role: BullQueueRoles.QUEUE,
      redisConnection: this.redis,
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

    // Every 10 seconds; the first field is seconds.
    this.schedule = new CronHelper({
      cronTime: '*/10 * * * * *',
      autoStart: true,
      onTick: async () => {
        await this.producer?.queue.add('count-notes', { requestedAt: new Date().toISOString() });
      },
    });
  }

  async stop() {
    await this.schedule?.stop();
    await this.worker?.close();
    await this.producer?.close();
    await this.redis?.disconnect();
  }
}
```

### 4. Wire it in the application

In `src/application.ts`, add `BindingKeys` to the import from `@venizia/ignis`, add:

```ts
import type { JobsService } from '#src/services/jobs.service';
```

Then replace the empty `postConfigure` with:

```ts
  postConfigure() {
    const jobs = this.get<JobsService>({
      key: BindingKeys.build<JobsService>({ key: 'services.JobsService' }),
    });
    this.registerPostStartHook({ identifier: 'jobs.start', hook: () => jobs.start() });
    this.registerPostStopHook({ identifier: 'jobs.stop', hook: () => jobs.stop() });
  }
```

The hooks start the work after the server is up and stop it when the app stops.

## What you see

Within 10 seconds of `make dev`, the log shows a line ending in:

```text
[JobsService-count-notes] Notes: 0
```

## Common errors

| Symptom | Fix |
| --- | --- |
| The app logs connection errors to Redis | Redis is not running, or set `APP_ENV_REDIS_HOST`, `APP_ENV_REDIS_PORT`, `APP_ENV_REDIS_PASSWORD`. |
| Lint says "All imports in the declaration are only used as types" for an injected class | Write `import type`. |

## Next

- [Queue](../../extensions/helpers/queue/index.md)
- [Cron](../../extensions/helpers/cron/index.md)
