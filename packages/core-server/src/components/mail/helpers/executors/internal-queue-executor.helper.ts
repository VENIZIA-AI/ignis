import { SequentialQueueHelper } from '@venizia/ignis-helpers';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';
import {
  BaseHelper,
  getError,
  Retry,
  RetryBackoffStrategies,
  RetryJitterModes,
} from '@venizia/ignis-helpers/core';
import type {
  IInternalQueueMailExecutorOpts,
  IMailProcessorResult,
  IMailQueueExecutor,
  IMailQueueOptions,
  IMailQueueResult,
  IQueueJobPayload,
} from '../../common/index.ts';
import {
  MailBackoffTypes,
  MailDefaults,
  MailErrorCodes,
  MailExecutorErrors,
} from '../../common/index.ts';

/** In-process mail queue executor: jobs are lost on restart. Supports `delay`, `attempts` and `backoff`; call `close` to clear pending timers. */
export class InternalQueueMailExecutorHelper extends BaseHelper implements IMailQueueExecutor {
  // `setTimeout` fires after about 1 ms for any longer delay.
  private static readonly MAX_TIMER_DELAY_MS = 2_147_483_647;

  private queue: SequentialQueueHelper<IQueueJobPayload>;
  private jobIdCounter = 0;
  private delayedJobs: Map<string, NodeJS.Timeout> = new Map();
  /** Set by `close`: a job that fails afterwards must not arm a retry timer nobody will clear. */
  private isClosed = false;

  private processor?: (email: string) => Promise<IMailProcessorResult>;

  constructor(opts: IInternalQueueMailExecutorOpts) {
    super({ scope: InternalQueueMailExecutorHelper.name });

    this.queue = new SequentialQueueHelper<IQueueJobPayload>({
      identifier: opts.identifier,
      autoDispatch: true,
      onMessage: async ({ queueElement }) => {
        await this.processJob(queueElement.payload);
      },
      onDataEnqueue: ({ queueElement }) => {
        this.logger.for('onDataEnqueue').debug('Job enqueued | jobId: %s', queueElement.payload.id);
      },
      onStateChange: ({ from, to }) => {
        this.logger.for('onStateChange').debug('Queue state changed | from: %s | to: %s', from, to);
      },
    });

    this.logger.for(this.constructor.name).info('Internal queue executor initialized');
  }

  setProcessor(processor: (email: string) => Promise<IMailProcessorResult>): void {
    this.processor = processor;
    this.logger.for(this.setProcessor.name).info('Processor registered');
  }

  async enqueueVerificationEmail(
    email: string,
    options?: IMailQueueOptions,
  ): Promise<IMailQueueResult> {
    if (!this.processor) {
      throw getError({ message: MailExecutorErrors.PROCESSOR_NOT_SET });
    }

    if (this.isClosed) {
      throw getError({ message: MailExecutorErrors.CLOSED });
    }

    const requestedDelayMs = options?.delay
      ? DurationMultipliers.requireMilliseconds({ duration: options.delay, name: 'options.delay' })
      : 0;
    const jobId = `job_${++this.jobIdCounter}_${Date.now()}`;
    const job: IQueueJobPayload = {
      id: jobId,
      email,
      options,
      attempts: 0,
      scheduledAt: Date.now() + requestedDelayMs,
    };

    this.logger.for(this.enqueueVerificationEmail.name).debug('Queuing email | jobId: %s', jobId);

    if (requestedDelayMs > 0) {
      const delayMs = Math.min(
        requestedDelayMs,
        InternalQueueMailExecutorHelper.MAX_TIMER_DELAY_MS,
      );
      const timeout = setTimeout(() => {
        this.queue.enqueue(job).catch((error) => {
          this.logger
            .for(this.enqueueVerificationEmail.name)
            .error('Failed to enqueue delayed job | jobId: %s | error: %s', jobId, error);
        });
        this.delayedJobs.delete(jobId);
      }, delayMs);

      this.delayedJobs.set(jobId, timeout);

      this.logger
        .for(this.enqueueVerificationEmail.name)
        .info('Job scheduled with delay | jobId: %s | delay: %dms', jobId, delayMs);
    } else {
      await this.queue.enqueue(job);
    }

    return {
      jobId,
      queued: true,
      message: 'Email queued successfully (internal queue)',
    };
  }

  /** Releases every pending delayed/backoff timer - a live `setTimeout` holds the event loop open past the executor. */
  async close(): Promise<void> {
    this.isClosed = true;

    const pendingCount = this.delayedJobs.size;

    const delayedJobsValues = this.delayedJobs.values();

    for (const timeout of delayedJobsValues) {
      clearTimeout(timeout);
    }

    this.delayedJobs.clear();

    this.logger.for(this.close.name).info('Executor closed | Cleared timers: %d', pendingCount);
  }

  private async processJob(job: IQueueJobPayload): Promise<void> {
    if (!this.processor) {
      this.logger.for(this.processJob.name).error('Processor not set | jobId: %s', job.id);

      return;
    }

    const maxAttempts = job.options?.attempts ?? MailDefaults.ATTEMPTS;

    this.logger
      .for(this.processJob.name)
      .info(
        'Processing job | jobId: %s | email: %s | attempt: %d/%d',
        job.id,
        job.email,
        job.attempts + 1,
        maxAttempts,
      );

    try {
      const result = await this.processor(job.email);

      // A processor reports SMTP rejection by RETURNING `{ success: false }`; watching only for throws completes the job and drops the mail.
      if (result?.success === false) {
        throw getError({
          messageCode: MailErrorCodes.SEND_FAILED,
          message: `[processJob] Processor reported failure | jobId: ${job.id} | reason: ${result.message}`,
        });
      }

      this.logger.for(this.processJob.name).info('Job completed successfully | jobId: %s', job.id);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : error;
      job.attempts++;

      if (this.isClosed) {
        this.logger
          .for(this.processJob.name)
          .warn('Job failed after close, not retried | jobId: %s | error: %s', job.id, errorMsg);
      } else if (job.attempts < maxAttempts) {
        const backoffDelay = this.calculateBackoff(job);

        this.logger
          .for(this.processJob.name)
          .warn(
            'Job failed, retrying | jobId: %s | attempt: %d/%d | retryIn: %dms | error: %s',
            job.id,
            job.attempts,
            maxAttempts,
            backoffDelay,
            errorMsg,
          );

        const timeout = setTimeout(() => {
          this.queue.enqueue(job).catch((reenqueueError) => {
            this.logger
              .for(this.processJob.name)
              .error('Failed to re-enqueue job | jobId: %s | error: %s', job.id, reenqueueError);
          });
          this.delayedJobs.delete(job.id);
        }, backoffDelay);

        this.delayedJobs.set(job.id, timeout);
      } else {
        this.logger
          .for(this.processJob.name)
          .error(
            'Job failed permanently after %d attempts | jobId: %s | error: %s',
            maxAttempts,
            job.id,
            errorMsg,
          );
      }
    }
  }

  private calculateBackoff(job: IQueueJobPayload): number {
    const backoff = job.options?.backoff;

    if (!backoff) {
      return DurationMultipliers.requireMilliseconds({
        duration: MailDefaults.BACKOFF_DELAY,
        name: 'MailDefaults.BACKOFF_DELAY',
      });
    }

    return Retry.delayOf({
      attempt: job.attempts,
      backoff: {
        strategy:
          backoff.type === MailBackoffTypes.EXPONENTIAL
            ? RetryBackoffStrategies.EXPONENTIAL
            : RetryBackoffStrategies.FIXED,
        initialDelay: backoff.delay,
        maxDelay: {
          value: InternalQueueMailExecutorHelper.MAX_TIMER_DELAY_MS,
          unit: DurationUnits.MILLISECOND,
        },
        jitter: RetryJitterModes.NONE,
      },
    });
  }
}
