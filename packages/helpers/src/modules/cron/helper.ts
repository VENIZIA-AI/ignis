import { Value } from '@venizia/ignis-inversion';
import { BaseHelper } from '#src/modules/base';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import { CronJob, type CronOnCompleteCommand, CronTime } from 'cron';
import type { TValueOrPromise } from '@venizia/ignis-inversion';
import { ApplicationError } from '../error/index.ts';

/** Options for `CronHelper`. */
export interface ICronHelperOptions {
  cronTime: string;
  onTick: () => TValueOrPromise<void>;
  onCompleted?: CronOnCompleteCommand | null;
  /**
   * Starts the job on construction.
   * @default false
   */
  autoStart?: boolean;
  /** The time zone the schedule is read in. */
  tz?: string;
  errorHandler?: (error: unknown) => void | null;
}

/** Wraps one cron job. The constructor throws an `ApplicationError` when `cronTime` is empty or not a valid cron expression. */
export class CronHelper extends BaseHelper {
  private cronTime: string;
  private onTick: () => TValueOrPromise<void>;
  private onCompleted?: CronOnCompleteCommand | null;
  private autoStart: boolean;
  private tz?: string;
  private errorHandler?: (error: unknown) => void | null;

  public instance: CronJob;

  constructor(opts: ICronHelperOptions) {
    super({ scope: CronHelper.name, identifier: opts.cronTime ?? CronHelper.name });

    const { cronTime, onTick, onCompleted, autoStart = false, tz, errorHandler } = opts;
    this.cronTime = cronTime;
    this.onTick = onTick;
    this.onCompleted = onCompleted;
    this.autoStart = autoStart ?? false;
    this.tz = tz;
    this.errorHandler = errorHandler;

    this.buildInstance();
  }

  static newInstance(opts: ICronHelperOptions) {
    return new CronHelper(opts);
  }

  /** Builds the job. Synchronous, so the constructor still THROWS on a bad cronTime. */
  protected buildInstance(): void {
    if (!this.cronTime || Value.isEmpty({ value: this.cronTime })) {
      throw ApplicationError.getError({
        message: '[CronHelper][configure] Invalid cronTime to configure application cron!',
      });
    }

    try {
      const { onTick, onCompleted, errorHandler } = this;
      // A command string is run by the library as a process: only a function is app code in this process.
      const onComplete: typeof onCompleted =
        typeof onCompleted === 'function'
          ? function (this: ThisParameterType<typeof onCompleted>) {
              return ExecutionFrames.root({
                task: () => {
                  return onCompleted.call(this);
                },
              });
            }
          : onCompleted;
      this.instance = CronJob.from({
        cronTime: this.cronTime,
        // Each call starts from nothing: never the rights of whoever built or started the job. The receiver (the job)
        // and the arguments the library passes are the handler's, as before.
        onTick: function (...args) {
          return ExecutionFrames.root({
            task: () => {
              return Reflect.apply(onTick, this, args);
            },
          });
        },
        onComplete,
        start: this.autoStart,
        errorHandler: errorHandler && ExecutionFrames.listener({ handler: errorHandler }),
        timeZone: this.tz,
      });
    } catch (error) {
      throw ApplicationError.getError({
        message: `[CronHelper][configure] Invalid cron expression | cronTime: ${this.cronTime} | error: ${error}`,
      });
    }
  }

  /** Async because `CronJob.stop()` resolves only once an in-flight tick finishes; fire-and-forgetting it would let the replacement job start while the old handler is still running. */
  async configure(): Promise<void> {
    if (this.instance) {
      await this.instance.stop();
    }

    this.buildInstance();
  }

  start() {
    if (!this.instance) {
      this.logger.for('start').error(' Invalid cron instance to start cronjob!');

      return;
    }

    this.instance.start();
  }

  async stop() {
    if (!this.instance) {
      this.logger.for(this.stop.name).error('Invalid cron instance to stop cronjob!');

      return;
    }

    await this.instance.stop();
  }

  modifyCronTime(opts: { cronTime: string; shouldFireOnTick?: boolean }) {
    const { cronTime, shouldFireOnTick = false } = opts;

    let nextCronTime: CronTime;

    try {
      nextCronTime = new CronTime(cronTime, this.tz);
    } catch (error) {
      throw ApplicationError.getError({
        message: `[CronHelper][modifyCronTime] Invalid cron expression | cronTime: ${cronTime} | error: ${error}`,
      });
    }

    this.instance.setTime(nextCronTime);
    this.cronTime = cronTime;

    if (shouldFireOnTick) {
      Execution.fireAndForget({
        logger: this.logger,
        scope: this.modifyCronTime.name,
        execution: this.instance.fireOnTick(),
      });
    }
  }

  duplicate(opts: { cronTime: string }) {
    const { cronTime } = opts;

    const options: ICronHelperOptions = {
      cronTime: cronTime,
      onTick: this.onTick,
      onCompleted: this.onCompleted,
      autoStart: this.autoStart,
      tz: this.tz,
      errorHandler: this.errorHandler,
    };

    return CronHelper.newInstance(options);
  }
}
