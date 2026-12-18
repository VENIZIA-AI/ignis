import { EventEmitter } from 'node:events';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import type { JobsOptions } from 'bullmq';
import {
  BullMQExecutorModes,
  MailBackoffTypes,
  MailDefaults,
  MailExecutorErrors,
} from '#src/components/mail/common/index';
import type {
  IMailProcessorResult,
  IMailQueueOptions,
  IQueueJobPayload,
} from '#src/components/mail/common/index';
import {
  BullMQMailExecutorHelper,
  DirectMailExecutorHelper,
  InternalQueueMailExecutorHelper,
} from '#src/components/mail/helpers/index';
import { LoggerFactory, type IRedisHelper } from '@venizia/ignis-helpers';
import { getError } from '@venizia/ignis-helpers/core';
import { catchError, ProcessorCallTracker, successProcessorResult } from './fakes.ts';

const sleep = (ms: number) => {
  return new Promise<void>((resolve) => {
    return setTimeout(resolve, ms);
  });
};

describe('DirectMailExecutorHelper', () => {
  test('enqueue without setProcessor throws PROCESSOR_NOT_SET', async () => {
    const executor = new DirectMailExecutorHelper();

    const error = await catchError(() => {
      return executor.enqueueVerificationEmail('a@b.com');
    });

    expect(error.message).toBe(MailExecutorErrors.PROCESSOR_NOT_SET);
  });

  test('runs the processor inline and reports queued: false', async () => {
    const executor = new DirectMailExecutorHelper();
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);

      return successProcessorResult;
    });

    const result = await executor.enqueueVerificationEmail('a@b.com');

    expect(tracker.calls).toEqual(['a@b.com']);
    expect(result.queued).toBe(false);
    expect(result.result).toEqual(successProcessorResult);
  });

  test('a SYNCHRONOUSLY throwing processor rejects the caller and leaves the executor usable', async () => {
    const executor = new DirectMailExecutorHelper();
    let shouldThrow = true;

    executor.setProcessor((email: string) => {
      if (shouldThrow) {
        throw new Error('sync boom');
      }

      return Promise.resolve({ ...successProcessorResult, message: email });
    });

    const syncError = await catchError(() => {
      return executor.enqueueVerificationEmail('a@b.com');
    });

    expect(syncError.message).toBe('sync boom');

    shouldThrow = false;
    const result = await executor.enqueueVerificationEmail('c@d.com');
    expect(result.result?.message).toBe('c@d.com');
  });
});

describe('InternalQueueMailExecutorHelper', () => {
  test('enqueue without setProcessor throws PROCESSOR_NOT_SET', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-no-processor' });

    const error = await catchError(() => {
      return executor.enqueueVerificationEmail('a@b.com');
    });

    expect(error.message).toBe(MailExecutorErrors.PROCESSOR_NOT_SET);
    await executor.close();
  });

  test('dispatches the job to the processor', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-dispatch' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);

      return successProcessorResult;
    });

    const result = await executor.enqueueVerificationEmail('a@b.com');
    expect(result.queued).toBe(true);

    await tracker.waitFor({ expected: 1 });
    expect(tracker.calls).toEqual(['a@b.com']);
    await executor.close();
  });

  test('a poison job retries up to `attempts` and then STOPS - it never loops forever', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-poison' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);
      throw new Error('always fails');
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      attempts: 3,
      backoff: { type: 'fixed', delay: { value: 1, unit: DurationUnits.MILLISECOND } },
    });

    await tracker.waitFor({ expected: 3 });
    await sleep(30);

    expect(tracker.calls).toHaveLength(3);
    await executor.close();
  });

  test('a processor that RESOLVES with success:false is a failure, not a completed job', async () => {
    // The trap: a processor reports an SMTP rejection by RETURNING `{ success: false }` rather than throwing, and a queue that only watches for throws marks the job completed, deletes it, and the mail is gone with no retry and no trace.
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-soft-failure' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);

      return {
        success: false,
        message: 'SMTP 535',
        expiresIn: { value: 0, unit: DurationUnits.MINUTE },
      };
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      attempts: 3,
      backoff: { type: 'fixed', delay: { value: 1, unit: DurationUnits.MILLISECOND } },
    });

    await tracker.waitFor({ expected: 3 });
    await sleep(30);

    // Retried like any other failure, and it stops at `attempts`.
    expect(tracker.calls).toHaveLength(3);
    await executor.close();
  });

  test('a SYNCHRONOUSLY throwing processor is caught per job - the queue survives it', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-sync-throw' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor((email: string) => {
      tracker.record(email);
      throw new Error('sync boom');
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      attempts: 1,
      backoff: { type: 'fixed', delay: { value: 1, unit: DurationUnits.MILLISECOND } },
    });

    await tracker.waitFor({ expected: 1 });

    // Queue still accepts and dispatches work after the synchronous throw.
    const survivor = new ProcessorCallTracker();
    executor.setProcessor(async (email: string) => {
      survivor.record(email);

      return successProcessorResult;
    });

    await executor.enqueueVerificationEmail('c@d.com');
    await survivor.waitFor({ expected: 1 });

    expect(survivor.calls).toEqual(['c@d.com']);
    await executor.close();
  });

  test('close() clears pending delayed timers instead of leaking them', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-delay-leak' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);

      return successProcessorResult;
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      delay: { value: 60_000, unit: DurationUnits.MILLISECOND },
    });
    expect(executor['delayedJobs'].size).toBe(1);

    await executor.close();

    expect(executor['delayedJobs'].size).toBe(0);
    await sleep(10);
    expect(tracker.calls).toHaveLength(0);
  });
});

describe('InternalQueueMailExecutorHelper - backoff', () => {
  const TIMER_MAX_MS = 2_147_483_647;

  const delayAfter = (opts: { attempts: number; backoff?: IMailQueueOptions['backoff'] }) => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-backoff' });
    const job: IQueueJobPayload = {
      id: 'job',
      email: 'a@b.com',
      attempts: opts.attempts,
      scheduledAt: 0,
      options: { backoff: opts.backoff },
    };

    return executor['calculateBackoff'](job);
  };

  test('exponential doubles from the delay, with no jitter and no 30 s limit', () => {
    const backoff: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.EXPONENTIAL,
      delay: { value: 1000, unit: DurationUnits.MILLISECOND },
    };

    expect(
      [1, 2, 3, 7].map((attempts) => {
        return delayAfter({ attempts, backoff });
      }),
    ).toEqual([1000, 2000, 4000, 64_000]);
  });

  test('fixed keeps the delay, and no backoff is the default delay', () => {
    const backoff: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.FIXED,
      delay: { value: 45_000, unit: DurationUnits.MILLISECOND },
    };

    expect(delayAfter({ attempts: 3, backoff })).toBe(45_000);
    expect(delayAfter({ attempts: 3 })).toBe(1_000);
  });

  test('a backoff that is not a number is refused, and zero for very many attempts is no delay', () => {
    const fixed: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.FIXED,
      delay: { value: Number.NaN, unit: DurationUnits.MILLISECOND },
    };
    const exponential: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.EXPONENTIAL,
      delay: { value: 0, unit: DurationUnits.MILLISECOND },
    };

    expect(() => {
      return delayAfter({ attempts: 1, backoff: fixed });
    }).toThrow('initialDelay');
    expect(delayAfter({ attempts: 2000, backoff: exponential })).toBe(0);
  });

  test('a delay never passes the longest delay a timer can hold', () => {
    const exponential: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.EXPONENTIAL,
      delay: { value: 1000, unit: DurationUnits.MILLISECOND },
    };
    const fixed: IMailQueueOptions['backoff'] = {
      type: MailBackoffTypes.FIXED,
      delay: { value: 2 ** 31, unit: DurationUnits.MILLISECOND },
    };

    expect(delayAfter({ attempts: 40, backoff: exponential })).toBe(TIMER_MAX_MS);
    expect(delayAfter({ attempts: 2000, backoff: exponential })).toBe(TIMER_MAX_MS);
    expect(delayAfter({ attempts: 1, backoff: fixed })).toBe(TIMER_MAX_MS);
  });

  test('an enqueue delay past the timer limit waits, it does not fire at once', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-long-delay' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);

      return successProcessorResult;
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      delay: { value: 2 ** 31, unit: DurationUnits.MILLISECOND },
    });
    await sleep(50);
    await executor.close();

    expect(tracker.calls).toHaveLength(0);
  });

  test('a retry past the timer limit waits, it does not fire at once', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-long-backoff' });
    const tracker = new ProcessorCallTracker();

    executor.setProcessor(async (email: string) => {
      tracker.record(email);
      throw getError({ message: 'smtp down' });
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      attempts: 3,
      backoff: {
        type: MailBackoffTypes.FIXED,
        delay: { value: 2 ** 31, unit: DurationUnits.MILLISECOND },
      },
    });
    await tracker.waitFor({ expected: 1 });
    await sleep(50);
    await executor.close();

    expect(tracker.calls).toHaveLength(1);
  });
});

/** Worker/queue doubles: no Redis, no BullMQ. Only the executor's own bookkeeping is under test. */
class FakeWorkerHelper {
  isClosed = false;
  worker: { close: () => Promise<void> };

  constructor(private opts: { failOnClose?: boolean } = {}) {
    this.worker = {
      close: async () => {
        if (this.opts.failOnClose) {
          throw new Error('worker close failed');
        }

        this.isClosed = true;
      },
    };
  }

  /** What `BullMQHelper.close()` is to the executor: closes the worker, then quits the connections handed to BullMQ. */
  close(): Promise<void> {
    return this.worker.close();
  }
}

class FakeQueueHelper {
  isClosed = false;
  addedJobs: Array<{ name: string; payload: IQueueJobPayload; options: JobsOptions }> = [];

  /** What the executor calls: the helper's own `add`. */
  async add(opts: { name: string; data: IQueueJobPayload; opts: JobsOptions }) {
    this.addedJobs.push({ name: opts.name, payload: opts.data, options: opts.opts });

    return { id: 'bull-1' };
  }

  queue = {
    close: async () => {
      this.isClosed = true;
    },
  };

  close(): Promise<void> {
    return this.queue.close();
  }
}

class FakeRedisConnection {
  isDisconnected = false;

  async disconnect(): Promise<boolean> {
    this.isDisconnected = true;

    return true;
  }
}

/** The real constructor opens a Redis connection, so the executor is built off its prototype with collaborators injected - the teardown/mode/enqueue logic under test is entirely its own. */
const buildBullMQExecutor = (opts: {
  mode: string;
  workerHelpers?: FakeWorkerHelper[];
  queueHelper?: FakeQueueHelper;
  redisConnection?: FakeRedisConnection;
  processor?: (email: string) => Promise<IMailProcessorResult>;
}) => {
  const executor: BullMQMailExecutorHelper = Object.create(BullMQMailExecutorHelper.prototype);

  const queueHelper = opts.queueHelper ?? new FakeQueueHelper();
  const redisConnection = opts.redisConnection ?? new FakeRedisConnection();
  const workerHelpers = opts.workerHelpers ?? [];

  Object.assign(executor, {
    logger: LoggerFactory.getLogger([BullMQMailExecutorHelper.name]),
    scope: BullMQMailExecutorHelper.name,
    identifier: 'bullmq-test',
    mode: opts.mode,
    queueIdentifier: 'bullmq-test',
    queueName: 'mail',
    jobIdCounter: 0,
    workerHelpers,
    queueHelper: opts.mode === BullMQExecutorModes.WORKER_ONLY ? undefined : queueHelper,
    redisConnection,
    processor: opts.processor,
  });

  return { executor, queueHelper, redisConnection, workerHelpers };
};

describe('InternalQueueMailExecutorHelper - close', () => {
  test('a job that fails after close arms no retry timer, and a new job is refused', async () => {
    const executor = new InternalQueueMailExecutorHelper({ identifier: 'mail-closed' });
    const release: { fail?: () => void } = {};
    const started = new Promise<void>((resolve) => {
      executor.setProcessor(async () => {
        resolve();
        await new Promise<void>((done) => {
          release.fail = done;
        });

        throw new Error('smtp down');
      });
    });

    await executor.enqueueVerificationEmail('a@b.com');
    await started;
    await executor.close();
    release.fail?.();
    await Bun.sleep(10);

    expect(executor['delayedJobs'].size).toBe(0);

    const error = await catchError(() => {
      return executor.enqueueVerificationEmail('c@d.com');
    });

    expect(error.message).toBe(MailExecutorErrors.CLOSED);
  });
});

describe('BullMQMailExecutorHelper - teardown', () => {
  test('clearWorkers closes EVERY worker and empties the list even when one close fails', async () => {
    const failing = new FakeWorkerHelper({ failOnClose: true });
    const healthy = new FakeWorkerHelper();

    const { executor } = buildBullMQExecutor({
      mode: BullMQExecutorModes.BOTH,
      workerHelpers: [failing, healthy],
    });

    await executor.clearWorkers();

    expect(healthy.isClosed).toBe(true);
    expect(executor.getWorkerCount()).toBe(0);
  });

  test('removeWorker drops the worker from the list even when its close rejects', async () => {
    const failing = new FakeWorkerHelper({ failOnClose: true });

    const { executor } = buildBullMQExecutor({
      mode: BullMQExecutorModes.BOTH,
      workerHelpers: [failing],
    });

    const error = await catchError(() => {
      return executor.removeWorker(0);
    });

    expect(error.message).toBe('worker close failed');
    expect(executor.getWorkerCount()).toBe(0);
  });

  test('removeWorker rejects an out-of-range index without touching the list', async () => {
    const { executor } = buildBullMQExecutor({
      mode: BullMQExecutorModes.BOTH,
      workerHelpers: [new FakeWorkerHelper()],
    });

    const result = await executor.removeWorker(5);
    expect(result).toBe(false);
    const result2 = await executor.removeWorker(-1);
    expect(result2).toBe(false);
    expect(executor.getWorkerCount()).toBe(1);
  });

  test('close() tears down workers AND queue even when a worker close fails', async () => {
    const failing = new FakeWorkerHelper({ failOnClose: true });
    const healthy = new FakeWorkerHelper();

    const { executor, queueHelper, redisConnection } = buildBullMQExecutor({
      mode: BullMQExecutorModes.BOTH,
      workerHelpers: [failing, healthy],
    });

    const error = await catchError(() => {
      return executor.close();
    });

    expect(error.message).toContain('worker close failed');

    expect(healthy.isClosed).toBe(true);
    expect(queueHelper.isClosed).toBe(true);
    expect(redisConnection.isDisconnected).toBe(false);
    expect(executor.getWorkerCount()).toBe(0);
  });

  /** The Redis helper is the application's: an executor that quit it would take down every other user of the connection. */
  test('close() on a healthy executor resolves, closes the queue, and leaves the Redis helper open', async () => {
    const { executor, queueHelper, redisConnection } = buildBullMQExecutor({
      mode: BullMQExecutorModes.BOTH,
      workerHelpers: [new FakeWorkerHelper()],
    });

    await executor.close();

    expect(queueHelper.isClosed).toBe(true);
    expect(redisConnection.isDisconnected).toBe(false);
  });
});

/** What a Redis helper's `duplicateClient()` hands BullMQ: an emitter with a status, `quit()` and `disconnect()`. */
class FakeDuplicate extends EventEmitter {
  status = 'ready';
  quits = 0;

  async quit(): Promise<string> {
    this.quits += 1;
    this.status = 'end';

    return 'OK';
  }

  disconnect(): void {
    this.status = 'end';
  }
}

/** A Redis helper of any topology: BullMQ gets a duplicate per queue and worker, and the helper quits each one in `close()`. */
const buildRedisHelper = (opts: { client: Record<string, unknown> }) => {
  const state = { isDisconnected: false, duplicates: new Array<FakeDuplicate>() };
  // Only `getClient`, `duplicateClient` and `disconnect` are used, so the rest of the interface stays unbuilt.
  const helper: IRedisHelper = Object.create(Object.prototype);

  Object.assign(helper, {
    getClient: () => {
      return opts.client;
    },
    duplicateClient: () => {
      const duplicate = new FakeDuplicate();
      state.duplicates.push(duplicate);

      return duplicate;
    },
    disconnect: async () => {
      state.isDisconnected = true;

      return true;
    },
  });

  return { helper, state };
};

/** `bullmq` itself, replaced: no Redis, but the real `BullMQHelper` runs and names the queue. */
const buildFakeBullMQ = () => {
  const queues: Array<{ name: string; connection: unknown; prefix?: string }> = [];
  const workers: Array<{ name: string; connection: unknown; prefix?: string }> = [];

  class FakeQueue {
    constructor(name: string, options: { connection: unknown; prefix?: string }) {
      queues.push({ name, connection: options.connection, prefix: options.prefix });
    }

    on() {
      return this;
    }

    async close() {}
  }

  class FakeWorker {
    constructor(
      name: string,
      _processor: unknown,
      options: { connection: unknown; prefix?: string },
    ) {
      workers.push({ name, connection: options.connection, prefix: options.prefix });
    }

    on() {
      return this;
    }

    async close() {}
  }

  return {
    module: { Queue: FakeQueue, Worker: FakeWorker } as unknown as typeof import('bullmq'),
    queues,
    workers,
  };
};

describe("BullMQMailExecutorHelper - the Redis helper is the application's", () => {
  test('a sentinel-shaped helper is used as given, and the queue keeps its plain name', async () => {
    const client = { sentinels: [{ host: 'sentinel-1', port: 26379 }] };
    const sentinel = buildRedisHelper({ client });
    const { module, queues } = buildFakeBullMQ();

    const executor = new BullMQMailExecutorHelper({
      redis: sentinel.helper,
      queue: { identifier: 'mail-queue', name: 'mail' },
      mode: BullMQExecutorModes.QUEUE_ONLY,
      module,
    });

    expect(queues).toEqual([
      { name: 'mail', connection: sentinel.state.duplicates[0], prefix: undefined },
    ]);
    expect(sentinel.state.duplicates.length).toBe(1);

    await executor.close();

    expect(
      sentinel.state.duplicates.map((duplicate) => {
        return duplicate.quits;
      }),
    ).toEqual([1]);
    expect(sentinel.state.isDisconnected).toBe(false);
  });

  test('a cluster-shaped helper names the queue with a hash tag so its keys share one slot', async () => {
    const cluster = buildRedisHelper({ client: { isCluster: true } });
    const { module, queues, workers } = buildFakeBullMQ();

    const executor = new BullMQMailExecutorHelper({
      redis: cluster.helper,
      queue: { identifier: 'mail-queue', name: 'mail' },
      mode: BullMQExecutorModes.BOTH,
      module,
    });
    await executor.setProcessor(
      async () => {
        return successProcessorResult;
      },
      {
        numberOfWorkers: 2,
      },
    );

    expect(
      queues.map((queue) => {
        return queue.name;
      }),
    ).toEqual(['{mail}']);
    expect(
      workers.map((worker) => {
        return worker.name;
      }),
    ).toEqual(['{mail}', '{mail}']);
    // The queue and both workers each get a duplicate, and `close()` quits every one, so none leaks.
    expect(cluster.state.duplicates.length).toBe(3);

    await executor.close();

    expect(
      cluster.state.duplicates.map((duplicate) => {
        return duplicate.quits;
      }),
    ).toEqual([1, 1, 1]);
    expect(cluster.state.isDisconnected).toBe(false);
  });

  test('a name that already carries a hash tag is left alone on a cluster', () => {
    const cluster = buildRedisHelper({ client: { isCluster: true } });
    const { module, queues } = buildFakeBullMQ();

    new BullMQMailExecutorHelper({
      redis: cluster.helper,
      queue: { identifier: 'mail-queue', name: '{tenant-a}mail' },
      mode: BullMQExecutorModes.QUEUE_ONLY,
      module,
    });

    expect(
      queues.map((queue) => {
        return queue.name;
      }),
    ).toEqual(['{tenant-a}mail']);
  });
});

describe('BullMQMailExecutorHelper - enqueue', () => {
  test('worker-only mode refuses to enqueue', async () => {
    const { executor } = buildBullMQExecutor({ mode: BullMQExecutorModes.WORKER_ONLY });

    const error = await catchError(() => {
      return executor.enqueueVerificationEmail('a@b.com');
    });

    expect(error.message).toContain('Cannot enqueue jobs in worker-only mode');
  });

  test('both-mode without a processor throws PROCESSOR_NOT_SET', async () => {
    const { executor } = buildBullMQExecutor({ mode: BullMQExecutorModes.BOTH });

    const error = await catchError(() => {
      return executor.enqueueVerificationEmail('a@b.com');
    });

    expect(error.message).toBe(MailExecutorErrors.PROCESSOR_NOT_SET);
  });

  test('queue-only mode enqueues without a processor and bounds the attempts', async () => {
    const { executor, queueHelper } = buildBullMQExecutor({
      mode: BullMQExecutorModes.QUEUE_ONLY,
    });

    const result = await executor.enqueueVerificationEmail('a@b.com', { attempts: 2 });

    expect(result.queued).toBe(true);
    expect(result.jobId).toBe('bull-1');
    expect(queueHelper.addedJobs).toHaveLength(1);
    expect(queueHelper.addedJobs[0].payload.email).toBe('a@b.com');
    expect(queueHelper.addedJobs[0].options.attempts).toBe(2);
  });

  test('a failed job is kept for a bounded time and count, not forever', async () => {
    const { executor, queueHelper } = buildBullMQExecutor({
      mode: BullMQExecutorModes.QUEUE_ONLY,
    });

    await executor.enqueueVerificationEmail('a@b.com');

    expect(queueHelper.addedJobs[0].options.removeOnFail).toEqual(
      MailDefaults.FAILED_JOB_RETENTION,
    );
    expect(MailDefaults.FAILED_JOB_RETENTION).toEqual({ age: 7 * 24 * 60 * 60, count: 1000 });
  });

  test('delay and backoff.delay are durations, handed to BullMQ in milliseconds', async () => {
    const { executor, queueHelper } = buildBullMQExecutor({
      mode: BullMQExecutorModes.QUEUE_ONLY,
    });

    await executor.enqueueVerificationEmail('a@b.com', {
      delay: { value: 2, unit: DurationUnits.SECOND },
      backoff: { type: MailBackoffTypes.FIXED, delay: { value: 3, unit: DurationUnits.SECOND } },
    });
    await executor.enqueueVerificationEmail('c@d.com');

    expect(queueHelper.addedJobs[0].options.delay).toBe(2_000);
    expect(queueHelper.addedJobs[0].options.backoff).toEqual({ type: 'fixed', delay: 3_000 });
    expect(queueHelper.addedJobs[1].options.backoff).toEqual({ type: 'exponential', delay: 1_000 });
  });

  test('a job without explicit attempts still gets a bounded default', async () => {
    const { executor, queueHelper } = buildBullMQExecutor({
      mode: BullMQExecutorModes.QUEUE_ONLY,
    });

    await executor.enqueueVerificationEmail('a@b.com');
    expect(queueHelper.addedJobs[0].options.attempts).toBe(MailDefaults.ATTEMPTS);
  });
});

describe('BullMQMailExecutorHelper - the key prefix', () => {
  test('queue.prefix reaches the queue and every worker, so they cannot disagree', async () => {
    const { helper } = buildRedisHelper({ client: {} });
    const { module, queues, workers } = buildFakeBullMQ();
    const executor = new BullMQMailExecutorHelper({
      redis: helper,
      queue: { identifier: 'mail-queue', name: 'mail', prefix: 'bull:local:ada' },
      mode: BullMQExecutorModes.BOTH,
      module,
    });

    await executor.setProcessor(async () => {
      return {
        success: true,
        message: 'sent',
        expiresIn: { value: 5, unit: DurationUnits.MINUTE },
      };
    });

    expect(
      queues.map((queue) => {
        return queue.prefix;
      }),
    ).toEqual(['bull:local:ada']);
    expect(workers.length).toBeGreaterThan(0);
    expect(
      new Set(
        workers.map((worker) => {
          return worker.prefix;
        }),
      ),
    ).toEqual(new Set(['bull:local:ada']));

    await executor.close();
  });

  test('left out, no prefix is sent: BullMQ keeps its own', async () => {
    const { helper } = buildRedisHelper({ client: {} });
    const { module, queues } = buildFakeBullMQ();
    const executor = new BullMQMailExecutorHelper({
      redis: helper,
      queue: { identifier: 'mail-queue', name: 'mail' },
      mode: BullMQExecutorModes.QUEUE_ONLY,
      module,
    });

    expect(queues[0].prefix).toBeUndefined();

    await executor.close();
  });
});
