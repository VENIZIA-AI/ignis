---
title: Cron
description: Schedule recurring in-process tasks with 6-field cron expressions, isolated execution frames, runtime rescheduling, and job duplication.
difficulty: beginner
---

# Cron

Your service needs to prune expired tokens nightly or send a digest every five minutes. **How do you run recurring jobs inside a Bun process without writing drifting `setInterval` loops by hand?**

`CronHelper` acts like an alarm clock with a schedule card: pass a cron expression, a callback, and a timezone, and it fires on time while isolating each tick from any caller's request context. Without a scheduler wrapper, missing timezones and unhandled tick errors quietly break maintenance tasks.

`CronHelper` lives on the subpath `@venizia/ignis-helpers/cron` (not `@venizia/ignis-helpers`). Install the optional `cron` peer dependency (`^4.4.0`):

```bash
bun add cron
```

## Quick start

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';
import { CronHelper } from '@venizia/ignis-helpers/cron';

const logger = LoggerFactory.getLogger(['CleanupCron']);

const job = new CronHelper({
  cronTime: '0 */5 * * * *',
  onTick: async () => {
    logger.for('onTick').info('Running scheduled cleanup');
  },
  autoStart: true,
  tz: 'Asia/Ho_Chi_Minh',
  errorHandler: (error) => {
    logger.for('errorHandler').error('Tick failed | Error: %s', error);
  },
});
```

Defaults to watch:

- **`autoStart` defaults to `false`.** Omit it and the job stays idle until you call `job.start()`.
- **`tz` defaults to `undefined`.** Omitting `tz` reads schedules in the host server's local timezone; set an explicit IANA timezone so dev and production match.
- **`errorHandler` defaults to `undefined`.** Pass one to catch sync throws and async rejections from `onTick`.
- **`cron` (`^4.4.0`) expects 6-field expressions** starting with seconds (`second minute hour day-of-month month day-of-week`).

> [!WARNING] A tick can run twice at the same time
> - **Every process runs its own job.** Three replicas of your app run each tick three times. For work that must happen once, use a [BullMQ job scheduler](/extensions/helpers/queue/) or take a lock first.
> - **A slow tick does not hold back the next one.** When `onTick` takes longer than the interval, two ticks overlap. Skip a tick yourself while the last one still runs.

## How it works

- **Immediate validation.** The constructor builds `CronJob` right away and throws `ApplicationError` on empty (`[CronHelper][configure] Invalid cronTime...`) or invalid expressions (`Invalid cron expression`).
- **Isolated execution frames.** `CronHelper` wraps `onTick`, function `onCompleted`, and `errorHandler` in `ExecutionFrames.root()` / `ExecutionFrames.listener()`, so ticks never inherit the caller's request or system rights. A shell command string passed to `onCompleted` runs through `cron` directly without a frame wrapper.
- **Stopping does not wait.** `stop()` and `configure()` prevent the next tick, but a tick that already runs goes on, also after `await job.stop()`. Before you close a database on shutdown, wait for that work yourself. If `instance` is unset, `start()` and `stop()` log at `error` level without throwing.

## Reschedule and duplicate

`modifyCronTime()` validates the new expression with the job's `tz` (throwing `ApplicationError` and keeping the current schedule if invalid) and swaps it in place. `duplicate()` clones options onto an independent job with a new `cronTime`.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';
import { CronHelper } from '@venizia/ignis-helpers/cron';

const logger = LoggerFactory.getLogger(['ReportCron']);

const dailyJob = new CronHelper({
  cronTime: '0 0 0 * * *',
  onTick: async () => {
    logger.for('onTick').info('Generating report');
  },
  tz: 'UTC',
});

dailyJob.modifyCronTime({ cronTime: '0 */10 * * * *', shouldFireOnTick: true });

const hourlyJob = dailyJob.duplicate({ cronTime: '0 0 * * * *' });
hourlyJob.start();
```

`shouldFireOnTick: true` triggers one immediate tick via `Execution.fireAndForget` (errors are logged, not thrown).

> [!WARNING] Duplicate inherits autoStart
> `duplicate()` copies `autoStart`, so duplicating an `autoStart: true` job starts the clone immediately. Stopping or rescheduling one job never affects the other.

## Reference

### `ICronHelperOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `cronTime` | `string` | required | 6-field cron pattern (for example `'0 */5 * * * *'`) |
| `onTick` | `() => TValueOrPromise<void>` | required | Callback invoked on each tick |
| `onCompleted` | `CronOnCompleteCommand \| null` | `undefined` | Function or command run when stopped via `stop()` |
| `autoStart` | `boolean` | `false` | Starts the job on construction |
| `tz` | `string` | `undefined` | IANA timezone (host timezone when omitted) |
| `errorHandler` | `(error: unknown) => void \| null` | `undefined` | Handles sync throws and async rejections from `onTick` |

### `CronHelper` members

| Member | Signature | Behavior |
|---|---|---|
| `CronHelper.newInstance` | `(opts: ICronHelperOptions): CronHelper` | Static alias for `new CronHelper(opts)` |
| `instance` | `CronJob` | Raw `cron` `CronJob` (`isActive`, `lastDate()`, `fireOnTick()`) |
| `start` / `stop` | `(): void` / `(): Promise<void>` | Starts the job / stops future ticks, without waiting for a running one |
| `configure` | `(): Promise<void>` | Calls `stop()`, then rebuilds `instance` |
| `modifyCronTime` | `(opts: { cronTime: string; shouldFireOnTick?: boolean }): void` | Validates and updates schedule in place (`shouldFireOnTick`: `false`) |
| `duplicate` | `(opts: { cronTime: string }): CronHelper` | Returns an independent `CronHelper` with cloned options |

## See also

- [Run Background Work](/guides/scenarios/run-background-work) - choosing between cron jobs, queues, and worker threads
- [Queue Helper](/extensions/helpers/queue/) - durable distributed jobs with retries via BullMQ
- [Services](/guides/core-concepts/services) - wiring scheduled jobs inside application services
