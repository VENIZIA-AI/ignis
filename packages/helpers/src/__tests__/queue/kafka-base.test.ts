import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import { ApplicationError, getError } from '#src/modules/error/index';
import { QueueHook } from '#src/modules/queue/common/index';
import { BaseKafkaHelper } from '#src/modules/queue/kafka/base';
import { KafkaClientEvents, KafkaHealthStatuses } from '#src/modules/queue/kafka/common/constants';
import type { TKafkaBrokerEventCallback } from '#src/modules/queue/kafka/common/types/index';
import type { Base, BaseOptions } from '@platformatic/kafka';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';

type TCloseCallback = (error?: Error | null) => void;

/** Structural stand-in for a `@platformatic/kafka` client - EventEmitter + the close() overloads. */
class FakeKafkaClient extends EventEmitter {
  closeCalls: Array<{ isForce: boolean }> = [];
  closeError: Error | null = null;
  isCloseHanging = false;

  close(isForce?: boolean, callback?: TCloseCallback): Promise<void> | void {
    this.closeCalls.push({ isForce: isForce ?? false });

    if (this.isCloseHanging) {
      if (callback) {
        return;
      }

      return new Promise<void>(() => {});
    }

    if (callback) {
      callback(this.closeError);

      return;
    }

    if (this.closeError) {
      return Promise.reject(this.closeError);
    }

    return Promise.resolve();
  }
}

/** The base helper types its client as a platformatic `Base`; the fake only implements the slice the helper touches, so it is handed over through `Reflect.get` (typed `any`, assignable without a cast). */
const toBaseClient = (client: FakeKafkaClient): Base<BaseOptions> => {
  const holder: object = { client };

  return Reflect.get(holder, 'client');
};

class TestKafkaHelper extends BaseKafkaHelper<Base<BaseOptions>> {
  constructor(opts: {
    client: FakeKafkaClient;
    shutdownTimeout?: IDuration;
    onBrokerConnect?: TKafkaBrokerEventCallback;
    onBrokerDisconnect?: TKafkaBrokerEventCallback;
  }) {
    super({
      scope: TestKafkaHelper.name,
      identifier: 'kafka-base-test',
      client: toBaseClient(opts.client),
      shutdownTimeout: opts.shutdownTimeout,
      onBrokerConnect: opts.onBrokerConnect,
      onBrokerDisconnect: opts.onBrokerDisconnect,
    });

    this.configureBrokerEvents();
  }

  swapTo(opts: { client: FakeKafkaClient }) {
    this.swapClient(toBaseClient(opts.client));
  }

  closeGracefully(): Promise<void> {
    return this.gracefulCloseClient();
  }
}

const brokerPayload = (opts: { host: string; port: number }) => {
  return { broker: { host: opts.host, port: opts.port } };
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

describe('BaseKafkaHelper — broker events, health tracking, close paths', () => {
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

  test('broker connect/disconnect/failed drive health status and the connected-broker set', () => {
    const client = new FakeKafkaClient();
    const helper = new TestKafkaHelper({ client });

    expect(helper.getHealthStatus()).toBe(KafkaHealthStatuses.UNKNOWN);
    expect(helper.isHealthy()).toBe(false);
    expect(helper.isReady()).toBe(false);

    client.emit('client:broker:connect', brokerPayload({ host: 'a', port: 9092 }));
    client.emit('client:broker:connect', brokerPayload({ host: 'b', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(2);
    expect(helper.isHealthy()).toBe(true);
    expect(helper.isReady()).toBe(true);

    client.emit('client:broker:disconnect', brokerPayload({ host: 'a', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(1);
    expect(helper.getHealthStatus()).toBe(KafkaHealthStatuses.CONNECTED);

    client.emit('client:broker:failed', brokerPayload({ host: 'b', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(0);
    expect(helper.getHealthStatus()).toBe(KafkaHealthStatuses.DISCONNECTED);
    expect(helper.isHealthy()).toBe(false);
  });

  test('BUG: a SYNC-throwing onBrokerConnect/onBrokerDisconnect must not escape the emitter', () => {
    const client = new FakeKafkaClient();
    const helper = new TestKafkaHelper({
      client,
      onBrokerConnect: () => {
        throw new Error('broker-connect-hook-boom'); // foreign hook, raw Error on purpose
      },
      onBrokerDisconnect: () => {
        throw new Error('broker-disconnect-hook-boom');
      },
    });

    expect(() => {
      client.emit('client:broker:connect', brokerPayload({ host: 'a', port: 9092 }));
    }).not.toThrow();
    expect(helper.getConnectedBrokerCount()).toBe(1);

    expect(() => {
      client.emit('client:broker:disconnect', brokerPayload({ host: 'a', port: 9092 }));
    }).not.toThrow();
    expect(helper.getConnectedBrokerCount()).toBe(0);
  });

  test('an async-rejecting broker hook is routed to the logger, never to an unhandled rejection', async () => {
    const client = new FakeKafkaClient();
    new TestKafkaHelper({
      client,
      onBrokerConnect: async () => {
        throw new Error('async-broker-hook-boom');
      },
    });

    client.emit('client:broker:connect', brokerPayload({ host: 'a', port: 9092 }));
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    expect(unhandledRejections).toEqual([]);
  });

  test('swapClient() detaches the old client and rewires events onto the new one', () => {
    const oldClient = new FakeKafkaClient();
    const newClient = new FakeKafkaClient();
    const helper = new TestKafkaHelper({ client: oldClient });

    oldClient.emit('client:broker:connect', brokerPayload({ host: 'a', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(1);

    helper.swapTo({ client: newClient });

    expect(helper.getConnectedBrokerCount()).toBe(0);
    expect(helper.getHealthStatus()).toBe(KafkaHealthStatuses.DISCONNECTED);
    expect(oldClient.listenerCount('client:broker:connect')).toBe(0);

    oldClient.emit('client:broker:connect', brokerPayload({ host: 'a', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(0); // stale client can no longer mutate health

    newClient.emit('client:broker:connect', brokerPayload({ host: 'c', port: 9092 }));
    expect(helper.getConnectedBrokerCount()).toBe(1);
  });

  test('gracefulCloseClient() passes the error of the driver through', async () => {
    const client = new FakeKafkaClient();
    client.closeError = new Error('driver refused to close'); // raw driver error
    const helper = new TestKafkaHelper({ client });

    const rejection = await captureRejection({ promise: helper.closeGracefully() });

    expect(rejection.message).toBe('driver refused to close');
  });

  /** What an untyped caller, such as a value read from the environment, can pass; typed `any` by `Reflect.get`. */
  const untyped = (value: unknown): IDuration => {
    const holder: object = { value };

    return Reflect.get(holder, 'value');
  };

  const invalidTimeouts: IDuration[] = [
    { value: 0, unit: DurationUnits.MILLISECOND },
    { value: -1, unit: DurationUnits.MILLISECOND },
    { value: Number.NaN, unit: DurationUnits.MILLISECOND },
    { value: Number.POSITIVE_INFINITY, unit: DurationUnits.MILLISECOND },
    { value: 2_147_483_648, unit: DurationUnits.MILLISECOND },
    untyped('50'),
    untyped(true),
  ];

  for (const shutdownTimeout of invalidTimeouts) {
    test(`shutdownTimeout ${JSON.stringify(shutdownTimeout)} is refused as the helper is built`, () => {
      expect(() => {
        return new TestKafkaHelper({ client: new FakeKafkaClient(), shutdownTimeout });
      }).toThrow('shutdownTimeout');
    });
  }

  test('BUG: gracefulCloseClient() must clear its timeout when close() wins the race', async () => {
    const shutdownTimeout = 987_654; // unique delay so only THIS helper timer is tracked
    const client = new FakeKafkaClient();
    const helper = new TestKafkaHelper({
      client,
      shutdownTimeout: { value: shutdownTimeout, unit: DurationUnits.MILLISECOND },
    });

    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    const armedTimers = new Set<ReturnType<typeof setTimeout>>();

    Reflect.set(globalThis, 'setTimeout', (handler: () => void, delay?: number) => {
      const timer = originalSetTimeout(handler, delay);

      if (delay === shutdownTimeout) {
        armedTimers.add(timer);
      }

      return timer;
    });

    Reflect.set(globalThis, 'clearTimeout', (timer: ReturnType<typeof setTimeout>) => {
      armedTimers.delete(timer);

      return originalClearTimeout(timer);
    });

    try {
      await helper.closeGracefully();
    } finally {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }

    // A timer left armed here keeps the event loop alive for the whole shutdownTimeout after a perfectly successful close - the process refuses to exit.
    expect(armedTimers.size).toBe(0);
  });

  test('gracefulCloseClient() rejects with an ApplicationError when the client close hangs', async () => {
    const client = new FakeKafkaClient();
    client.isCloseHanging = true;
    const helper = new TestKafkaHelper({
      client,
      shutdownTimeout: { value: 20, unit: DurationUnits.MILLISECOND },
    });

    const error = await captureRejection({ promise: helper.closeGracefully() });

    expect(ApplicationError.isApplicationError(error)).toBe(true);
    expect(error.message).toContain('Shutdown timed out');
  });
});

/**
 * Proves the extension seam directly: `connectedBrokers`, `onBrokerConnect`, and `onBrokerDisconnect`
 * were `private` on `BaseKafkaHelper` before this class could compile - overriding a broker hook and
 * reaching into that state from here was a type error, and `bun run build` type-checks this file.
 */
class ExtendingKafkaHelper extends BaseKafkaHelper<Base<BaseOptions>> {
  constructor(opts: { client: FakeKafkaClient; onBrokerConnect?: TKafkaBrokerEventCallback }) {
    super({
      scope: ExtendingKafkaHelper.name,
      identifier: 'kafka-base-extension-test',
      client: toBaseClient(opts.client),
      onBrokerConnect: opts.onBrokerConnect,
    });

    this.configureBrokerEvents();
  }

  /** Replaces the base hook entirely instead of extending it, using only what used to be private. */
  protected override configureBrokerConnect(): void {
    this.client.on(
      KafkaClientEvents.BROKER_CONNECT,
      (payload: { broker: { host: string; port: number } }) => {
        const brokerKey = `${payload.broker.host}:${payload.broker.port}`;
        this.connectedBrokers.add(brokerKey);
        QueueHook.invoke({
          logger: this.logger,
          scope: 'configureBrokerConnect',
          execution: () => {
            return this.onBrokerConnect?.({ broker: payload.broker });
          },
        });
      },
    );
  }

  exposeConnectedBrokers(): string[] {
    return [...this.connectedBrokers];
  }
}

describe('BaseKafkaHelper — the protected extension seam', () => {
  test('a subclass overriding configureBrokerConnect reads and writes connectedBrokers and onBrokerConnect directly', () => {
    const client = new FakeKafkaClient();
    const received: string[] = [];
    const helper = new ExtendingKafkaHelper({
      client,
      onBrokerConnect: ({ broker }) => {
        received.push(`${broker.host}:${broker.port}`);
      },
    });

    client.emit(KafkaClientEvents.BROKER_CONNECT, brokerPayload({ host: 'x', port: 9092 }));

    expect(helper.exposeConnectedBrokers()).toEqual(['x:9092']);
    expect(received).toEqual(['x:9092']);
  });
});
