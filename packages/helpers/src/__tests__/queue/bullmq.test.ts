import { DurationUnits } from '#src/common/constants/duration';
import { getError } from '#src/modules/error/index';
import { BullMQHelper } from '#src/modules/queue/bullmq/index';
import type { IRedisHelper } from '#src/modules/redis/index';
import type { Job, Processor, Queue, QueueOptions, Worker, WorkerOptions } from 'bullmq';
import { Cluster } from 'ioredis';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

type TProcessor = Processor<unknown, unknown>;

/** Structural stand-in for a bullmq Queue/Worker - EventEmitter + close(). */
class FakeBullClient extends EventEmitter {
  closeCount = 0;
  closeError: Error | null = null;

  constructor(readonly queueName: string) {
    super();
  }

  async close(): Promise<void> {
    this.closeCount += 1;

    if (this.closeError) {
      throw this.closeError;
    }
  }
}

class FakeBullWorker extends FakeBullClient {
  constructor(
    queueName: string,
    readonly processor: TProcessor,
  ) {
    super(queueName);
  }
}

/** The fakes stand in for bullmq's `Queue`/`Worker`: these guards are what lets one be handed over without a cast. */
const isQueue = (value: unknown): value is Queue => {
  return value instanceof FakeBullClient;
};

const asQueue = (client: FakeBullClient): Queue => {
  if (!isQueue(client)) {
    throw getError({ message: 'Expected the fake to stand in for a bullmq Queue' });
  }

  return client;
};

const isWorker = (value: unknown): value is Worker => {
  return value instanceof FakeBullWorker;
};

const isJob = (value: unknown): value is Job => {
  return typeof value === 'object' && value !== null && 'id' in value && 'data' in value;
};

/** Reads a helper's `queue`/`worker` back as the fake it really is. */
const readFakeClient = (value: unknown): FakeBullClient => {
  if (!(value instanceof FakeBullClient)) {
    throw getError({ message: 'Expected the helper client to be a FakeBullClient' });
  }

  return value;
};

const readFakeWorker = (value: unknown): FakeBullWorker => {
  if (!(value instanceof FakeBullWorker)) {
    throw getError({ message: 'Expected the helper worker to be a FakeBullWorker' });
  }

  return value;
};

class TestBullMQHelper extends BullMQHelper {
  protected override buildQueue(opts: { queueName: string }): Queue {
    return asQueue(new FakeBullClient(opts.queueName));
  }

  protected override buildWorker(opts: { queueName: string; processor: TProcessor }): Worker {
    const worker = new FakeBullWorker(opts.queueName, opts.processor);

    if (!isWorker(worker)) {
      throw getError({ message: 'Expected the fake to stand in for a bullmq Worker' });
    }

    return worker;
  }

  /** Test-only seam: exposes the protected options builders without a live Queue/Worker. */
  exposeQueueOptions(opts: { queueName: string }): QueueOptions {
    return this.queueOptionsFor(opts);
  }

  exposeWorkerOptions(opts: { queueName: string; processor: TProcessor }): WorkerOptions {
    return this.workerOptionsFor(opts);
  }
}

/** Structural stand-in for an ioredis client a helper hands to BullMQ: a status, `quit()` and `disconnect()`. */
class FakeRedisClient extends EventEmitter {
  status = 'ready';
  quits = 0;
  quitError: Error | null = null;
  disconnects = 0;

  async quit(): Promise<string> {
    this.quits += 1;

    if (this.quitError) {
      throw this.quitError;
    }

    this.status = 'end';
    this.emit('end');

    return 'OK';
  }

  disconnect(): void {
    this.disconnects += 1;
    this.status = 'end';
  }
}

/** The helper only reads `getClient()` and `duplicateClient()` off its redis connection. */
const isRedisHelperFake = (value: unknown): value is IRedisHelper => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getClient' in value &&
    'duplicateClient' in value
  );
};

const buildRedisConnection = (opts?: {
  client?: unknown;
  duplicateClient?: () => unknown;
}): IRedisHelper => {
  const client = opts?.client ?? new FakeRedisClient();
  const connection = {
    getClient: () => {
      return client;
    },
    duplicateClient:
      opts?.duplicateClient ??
      (() => {
        return client;
      }),
  };

  if (!isRedisHelperFake(connection)) {
    throw getError({ message: 'Expected the fake to stand in for a redis helper' });
  }

  return connection;
};

const buildJob = (opts?: { id?: string }): Job => {
  const job = { id: opts?.id ?? 'job-1', name: 'default', data: { value: 1 } };

  if (!isJob(job)) {
    throw getError({ message: 'Expected the fake to stand in for a bullmq Job' });
  }

  return job;
};

/** Awaits a rejection explicitly: bun's `expect(...).rejects` is typed as non-thenable in this repo. */
const captureRejection = async (opts: { promise: Promise<unknown> }): Promise<Error> => {
  let outcome: Error | null = null;

  try {
    await opts.promise;
  } catch (error) {
    outcome = error as Error;
  }

  if (!outcome) {
    throw getError({ message: 'Expected the promise to REJECT, but it resolved' });
  }

  return outcome;
};

describe('BullMQHelper — role dispatch, worker hooks, close', () => {
  const unhandledRejections: unknown[] = [];

  const onUnhandledRejection = (reason: unknown) => {
    unhandledRejections.push(reason);
  };

  beforeEach(() => {
    unhandledRejections.length = 0;
    process.on('unhandledRejection', onUnhandledRejection);
  });

  afterEach(() => {
    process.off('unhandledRejection', onUnhandledRejection);
  });

  test('role dispatch builds exactly one client', () => {
    const producer = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'producer',
      role: 'queue',
      redisConnection: buildRedisConnection(),
    });

    expect(producer.queue).toBeDefined();
    expect(producer.worker).toBeUndefined();

    const consumer = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'consumer',
      role: 'worker',
      redisConnection: buildRedisConnection(),
    });

    expect(consumer.worker).toBeDefined();
    expect(consumer.queue).toBeUndefined();
  });

  test('queue name is hash-tagged only on a Redis Cluster connection', () => {
    const cluster = new Cluster([{ host: '127.0.0.1', port: 7000 }], { lazyConnect: true });

    try {
      const plain = new TestBullMQHelper({
        queueName: 'mail',
        identifier: 'plain',
        role: 'queue',
        redisConnection: buildRedisConnection(),
      });
      const plainQueue = readFakeClient(plain.queue);
      expect(plainQueue.queueName).toBe('mail');

      const clustered = new TestBullMQHelper({
        queueName: 'mail',
        identifier: 'clustered',
        role: 'queue',
        redisConnection: buildRedisConnection({ client: cluster }),
      });
      const clusteredQueue = readFakeClient(clustered.queue);
      expect(clusteredQueue.queueName).toBe('{mail}');

      const preTagged = new TestBullMQHelper({
        queueName: '{mail}',
        identifier: 'pre-tagged',
        role: 'queue',
        redisConnection: buildRedisConnection({ client: cluster }),
      });
      const preTaggedQueue = readFakeClient(preTagged.queue);
      expect(preTaggedQueue.queueName).toBe('{mail}');
    } finally {
      cluster.disconnect();
    }
  });

  test('queue name is hash-tagged for a plain client shaped like a Cluster (isCluster duck-typing)', () => {
    const duckTyped = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'duck-typed-iscluster',
      role: 'queue',
      redisConnection: buildRedisConnection({
        client: Object.assign(new EventEmitter(), { isCluster: true }),
      }),
    });
    const duckTypedQueue = readFakeClient(duckTyped.queue);
    expect(duckTypedQueue.queueName).toBe('{mail}');

    const plain = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'duck-typed-plain',
      role: 'queue',
      redisConnection: buildRedisConnection({ client: new EventEmitter() }),
    });
    const plainQueue = readFakeClient(plain.queue);
    expect(plainQueue.queueName).toBe('mail');
  });

  test('queue name is hash-tagged for a client shaped like a Cluster from a second ioredis copy (nodes() duck-typing)', () => {
    const duckTyped = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'duck-typed-nodes',
      role: 'queue',
      redisConnection: buildRedisConnection({
        client: Object.assign(new EventEmitter(), {
          nodes: () => {
            return [];
          },
        }),
      }),
    });
    const duckTypedQueue = readFakeClient(duckTyped.queue);
    expect(duckTypedQueue.queueName).toBe('{mail}');
  });

  test('the queue and the worker each get a duplicate of the helper client, never the shared one', () => {
    const shared = new FakeRedisClient();
    const made: FakeRedisClient[] = [];
    const helper = new TestBullMQHelper({
      queueName: 'q',
      identifier: 'q-helper',
      role: 'queue',
      redisConnection: buildRedisConnection({
        client: shared,
        duplicateClient: () => {
          const duplicate = new FakeRedisClient();
          made.push(duplicate);

          return duplicate;
        },
      }),
    });

    const queue = helper.exposeQueueOptions({ queueName: 'q' });
    const worker = helper.exposeWorkerOptions({
      queueName: 'q',
      processor: async () => {
        return 1;
      },
    });

    expect(made.length).toBe(2);
    expect(queue.connection).toBe(made[0]);
    expect(worker.connection).toBe(made[1]);
    expect(queue.connection).not.toBe(shared);
  });

  test('close() quits every duplicate it handed to BullMQ, and leaves the shared client open', async () => {
    const shared = new FakeRedisClient();
    const made: FakeRedisClient[] = [];
    const helper = new TestBullMQHelper({
      queueName: 'q',
      identifier: 'q-helper',
      role: 'worker',
      redisConnection: buildRedisConnection({
        client: shared,
        duplicateClient: () => {
          const duplicate = new FakeRedisClient();
          made.push(duplicate);

          return duplicate;
        },
      }),
    });

    helper.exposeWorkerOptions({
      queueName: 'q',
      processor: async () => {
        return 1;
      },
    });
    await helper.close();

    expect(made.length).toBe(1);
    expect(
      made.map((duplicate) => {
        return duplicate.quits;
      }),
    ).toEqual([1]);
    expect(shared.quits).toBe(0);
    expect(shared.status).toBe('ready');

    await helper.close();

    expect(made[0]?.quits).toBe(1);
  });

  test('a duplicate whose quit fails is disconnected, and one BullMQ already closed is left alone', async () => {
    const made: FakeRedisClient[] = [];
    const helper = new TestBullMQHelper({
      queueName: 'q',
      identifier: 'q-helper',
      role: 'queue',
      redisConnection: buildRedisConnection({
        client: new FakeRedisClient(),
        duplicateClient: () => {
          const duplicate = new FakeRedisClient();
          made.push(duplicate);

          return duplicate;
        },
      }),
    });

    helper.exposeQueueOptions({ queueName: 'q' });
    helper.exposeWorkerOptions({
      queueName: 'q',
      processor: async () => {
        return 1;
      },
    });
    made[0]!.quitError = new Error('boom');
    made[1]!.status = 'end';

    await helper.close();

    expect(made[0]?.disconnects).toBe(1);
    expect(made[1]?.quits).toBe(0);
  });

  test('queueOptionsFor merges framework defaults, then user queueOptions, then the owned connection', () => {
    const client = new EventEmitter();

    const withDefaults = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'queue-options-defaults',
      role: 'queue',
      redisConnection: buildRedisConnection({ client }),
    });
    expect(withDefaults.exposeQueueOptions({ queueName: 'mail' })).toEqual({
      defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
      connection: client,
    });

    const withUserOptions = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'queue-options-user',
      role: 'queue',
      redisConnection: buildRedisConnection({ client }),
      queueOptions: { defaultJobOptions: { removeOnComplete: false, attempts: 1 } },
    });
    // The user's defaultJobOptions merge key by key: their keys win, the clean-up defaults they did not name stay.
    expect(withUserOptions.exposeQueueOptions({ queueName: 'mail' })).toEqual({
      defaultJobOptions: { removeOnComplete: false, removeOnFail: true, attempts: 1 },
      connection: client,
    });

    const withRetries = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'queue-options-retries',
      role: 'queue',
      redisConnection: buildRedisConnection({ client }),
      queueOptions: {
        defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 1000 } },
      },
    });
    expect(withRetries.exposeQueueOptions({ queueName: 'mail' }).defaultJobOptions).toEqual({
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });
  });

  test('workerOptionsFor merges user workerOptions under the owned connection/concurrency/lockDuration', () => {
    const client = new EventEmitter();
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-options-user',
      role: 'worker',
      redisConnection: buildRedisConnection({ client }),
      numberOfWorker: 7,
      lockDuration: { value: 12345, unit: DurationUnits.MILLISECOND },
      workerOptions: { autorun: false },
    });

    expect(
      helper.exposeWorkerOptions({
        queueName: 'mail',
        processor: async () => {
          return undefined;
        },
      }),
    ).toEqual({
      autorun: false,
      connection: client,
      concurrency: 7,
      lockDuration: 12345,
    });
  });

  test('the worker processor delegates to onWorkerData and returns its result', async () => {
    const processed: unknown[] = [];
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-processor',
      role: 'worker',
      redisConnection: buildRedisConnection(),
      onWorkerData: async (job) => {
        processed.push(job);

        return { ok: true };
      },
    });

    const worker = readFakeWorker(helper.worker);
    const result = await worker.processor(buildJob());

    expect(processed.length).toBe(1);
    expect(result).toEqual({ ok: true });
  });

  test('the worker processor falls back to logging when no onWorkerData is registered', async () => {
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-no-processor',
      role: 'worker',
      redisConnection: buildRedisConnection(),
    });

    const worker = readFakeWorker(helper.worker);
    const result = await worker.processor(buildJob());
    expect(result).toBeUndefined();
  });

  test('completed/failed hooks receive the job and are reported on rejection', async () => {
    const completed: unknown[] = [];
    const failed: unknown[] = [];

    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-hooks',
      role: 'worker',
      redisConnection: buildRedisConnection(),
      onWorkerDataCompleted: async (job, result) => {
        completed.push({ job, result });
      },
      onWorkerDataFail: async (job, error) => {
        failed.push({ job, error });
        throw new Error('fail-hook rejected'); // rejection must be logged, never unhandled
      },
    });

    const worker = readFakeWorker(helper.worker);
    worker.emit('completed', buildJob(), { ok: true });
    worker.emit('failed', buildJob({ id: 'job-2' }), new Error('job blew up'));

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    expect(completed.length).toBe(1);
    expect(failed.length).toBe(1);
    expect(unhandledRejections).toEqual([]);
  });

  test('BUG: SYNC-throwing completed/failed hooks must not escape the worker emitter', () => {
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-throwing-hooks',
      role: 'worker',
      redisConnection: buildRedisConnection(),
      onWorkerDataCompleted: () => {
        throw new Error('completed-hook-boom');
      },
      onWorkerDataFail: () => {
        throw new Error('failed-hook-boom');
      },
    });

    const worker = readFakeWorker(helper.worker);

    expect(() => {
      return worker.emit('completed', buildJob(), { ok: true });
    }).not.toThrow();
    expect(() => {
      return worker.emit('failed', buildJob(), new Error('job blew up'));
    }).not.toThrow();
  });

  test('BUG: a worker/queue driver error event must be handled, not crash the process', () => {
    const worker = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'worker-error-event',
      role: 'worker',
      redisConnection: buildRedisConnection(),
    });
    const queue = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'queue-error-event',
      role: 'queue',
      redisConnection: buildRedisConnection(),
    });

    const workerClient = readFakeClient(worker.worker);
    const queueClient = readFakeClient(queue.queue);

    // An 'error' event with no listener is re-thrown by EventEmitter - an uncaught exception that takes the whole process down whenever the driver's Redis link hiccups.
    expect(() => {
      workerClient.emit('error', new Error('redis link lost'));
    }).not.toThrow();
    expect(() => {
      queueClient.emit('error', new Error('redis link lost'));
    }).not.toThrow();
  });

  test('BUG: close() must close the queue even when the worker close fails, and still report', async () => {
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'close-both',
      role: 'worker',
      redisConnection: buildRedisConnection(),
    });

    // A worker-role helper only owns a worker; wire a queue in as well to pin the close ORDER contract.
    const worker = readFakeClient(helper.worker);
    const queue = new FakeBullClient('mail');
    helper.queue = asQueue(queue);

    worker.closeError = new Error('worker refused to close'); // raw driver error

    const rejection = await captureRejection({ promise: helper.close() });
    expect(rejection.message).toContain('worker refused to close');

    expect(worker.closeCount).toBe(1);
    expect(queue.closeCount).toBe(1); // the queue connection must NOT be leaked behind a failed worker close
  });

  test('close() closes both clients on the happy path', async () => {
    const helper = new TestBullMQHelper({
      queueName: 'mail',
      identifier: 'close-happy',
      role: 'worker',
      redisConnection: buildRedisConnection(),
    });

    const worker = readFakeClient(helper.worker);
    const queue = new FakeBullClient('mail');
    helper.queue = asQueue(queue);

    await helper.close();

    expect(worker.closeCount).toBe(1);
    expect(queue.closeCount).toBe(1);
  });
});

describe('BullMQHelper says when its shared client ended', () => {
  class EndedHelper extends TestBullMQHelper {
    reports = 0;

    protected override reportClientEnded() {
      this.reports += 1;
    }
  }

  const build = () => {
    const client = new FakeRedisClient();
    const helper = new EndedHelper({
      queueName: 'ended-queue',
      identifier: 'ended-helper',
      role: 'worker',
      redisConnection: buildRedisConnection({ client }),
    });

    helper.exposeWorkerOptions({
      queueName: 'ended-queue',
      processor: async () => {
        return 1;
      },
    });

    return { client, helper };
  };

  test('an ended client is reported once', () => {
    const { client, helper } = build();

    client.emit('end');
    client.emit('end');

    expect(helper.reports).toBe(1);
  });

  test('a client closed by the helper itself is not reported', async () => {
    const { client, helper } = build();

    await helper.close();
    client.emit('end');

    expect(helper.reports).toBe(0);
  });
});
