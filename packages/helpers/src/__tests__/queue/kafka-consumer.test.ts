import { DurationUnits } from '#src/common/constants/duration';
import type { IKafkaConsumerOptions } from '#src/modules/queue/kafka/common/types/index';
import { KafkaConsumerHelper } from '#src/modules/queue/kafka/consumer/index';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { EventEmitter } from 'node:events';

type TCloseCallback = (error?: Error | null) => void;

/** Async-iterable stand-in for a `@platformatic/kafka` MessagesStream. */
class FakeMessagesStream extends EventEmitter {
  private readonly pending: unknown[] = [];
  private wakeUp: (() => void) | null = null;

  isClosed = false;
  destroyCount = 0;
  destroyedWith: Error | undefined;

  /** A real Readable's async iterator rejects on 'error' whether or not destroy() was called; with no listener the emit throws, as it does there. */
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    if (event === 'error' && args[0] instanceof Error) {
      this.destroyedWith = args[0];
      this.isClosed = true;
      this.release();
    }

    return super.emit(event, ...args);
  }

  /** Like a real Readable: `destroy(error)` rejects the pending iteration, so loop-mode tests exercise `drainStream`'s catch. */
  async *[Symbol.asyncIterator](): AsyncGenerator<unknown> {
    while (!this.isClosed) {
      const next = this.pending.shift();

      if (next !== undefined) {
        yield next;
        continue;
      }

      await new Promise<void>((resolve) => {
        this.wakeUp = resolve;
      });
    }

    if (this.destroyedWith) {
      throw this.destroyedWith;
    }
  }

  push(opts: { message: unknown }): void {
    this.pending.push(opts.message);
    this.release();
  }

  closeCount = 0;

  async close(): Promise<void> {
    this.closeCount += 1;
    this.isClosed = true;
    this.release();
  }

  /** Like a real Readable: a `destroy()` with no error still ends a pending iteration with `ERR_STREAM_PREMATURE_CLOSE`. */
  destroy(error?: Error): void {
    this.destroyCount += 1;
    this.destroyedWith =
      error ?? Object.assign(new Error('Premature close'), { code: 'ERR_STREAM_PREMATURE_CLOSE' });
    this.isClosed = true;
    this.release();
  }

  private release(): void {
    const wakeUp = this.wakeUp;
    this.wakeUp = null;
    wakeUp?.();
  }
}

/** Structural stand-in for a `@platformatic/kafka` Consumer. */
class FakeConsumerClient extends EventEmitter {
  readonly consumeCalls: unknown[] = [];
  readonly streams: FakeMessagesStream[] = [];
  readonly closeCalls: Array<{ isForce: boolean }> = [];

  /** Settles on the first `consume()`: a test waits for the loop to reach this client as an event, not by sleeping. */
  readonly firstConsume: Promise<void>;
  private resolveFirstConsume: () => void = () => {};

  isConsumeFailing = false;

  /** `consume()` stays in flight until the test settles `pendingConsume`: a driver call that dials a dead broker. */
  holdsConsume = false;
  pendingConsume: {
    resolve: (stream: FakeMessagesStream) => void;
    reject: (error: Error) => void;
  } | null = null;

  lagMonitoringStarts = 0;
  lagMonitoringStops = 0;

  constructor() {
    super();
    this.firstConsume = new Promise<void>((resolve) => {
      this.resolveFirstConsume = resolve;
    });
  }

  async consume(opts: unknown): Promise<FakeMessagesStream> {
    this.consumeCalls.push(opts);
    this.resolveFirstConsume();

    if (this.holdsConsume) {
      return new Promise<FakeMessagesStream>((resolve, reject) => {
        this.pendingConsume = { resolve, reject };
      });
    }

    if (this.isConsumeFailing) {
      throw new Error('fake broker refused consume'); // raw driver error
    }

    const stream = new FakeMessagesStream();
    this.streams.push(stream);

    return stream;
  }

  startLagMonitoring(_opts: unknown, _interval: number): void {
    this.lagMonitoringStarts += 1;
  }

  stopLagMonitoring(): void {
    this.lagMonitoringStops += 1;
  }

  isActive(): boolean {
    return true;
  }

  close(isForce?: boolean, callback?: TCloseCallback): Promise<void> | void {
    this.closeCalls.push({ isForce: isForce ?? false });

    // The real client closes every stream it handed out.
    const closing = Promise.all(
      this.streams.map((stream) => {
        return stream.close();
      }),
    ).then(() => {});

    if (callback) {
      closing.then(() => {
        callback(null);
      }, callback);

      return;
    }

    return closing;
  }
}

/** The fakes `FakeClientHelper` built, in order; `buildHelper` clears the one its constructor makes. */
const builtClients: FakeConsumerClient[] = [];

/** While set, the clients `FakeClientHelper` builds keep their first `consume()` in flight. */
let holdRebuiltConsume = false;

const builtListeners: Array<(client: FakeConsumerClient) => void> = [];

/** Settles with the next fake `FakeClientHelper` builds: the rebuild as an event. */
const nextBuiltClient = (): Promise<FakeConsumerClient> => {
  return new Promise<FakeConsumerClient>((resolve) => {
    builtListeners.push(resolve);
  });
};

/** A reconnect that rebuilds the client gets another fake, never a real `Consumer`: a real one dials 127.0.0.1:9092 and `close()` waits for that dial, so a test that closes after the reconnect delay timed out on a slow machine. */
class FakeClientHelper extends KafkaConsumerHelper {
  protected override buildClient(): ReturnType<KafkaConsumerHelper['getConsumer']> {
    const replacement = new FakeConsumerClient();
    replacement.holdsConsume = holdRebuiltConsume;
    builtClients.push(replacement);
    builtListeners.splice(0).forEach((listener) => {
      listener(replacement);
    });
    const holder: object = { replacement };

    return Reflect.get(holder, 'replacement');
  }
}

const buildHelper = (opts: {
  client: FakeConsumerClient;
  hooks?: Partial<IKafkaConsumerOptions<string, string, string, string>>;
}): KafkaConsumerHelper => {
  const helper = new FakeClientHelper({
    bootstrapBrokers: ['127.0.0.1:9092'],
    clientId: 'ignis-consumer-test',
    groupId: 'ignis-test-group',
    identifier: 'consumer-under-test',
    ...(opts.hooks ?? {}),
  });

  builtClients.length = 0;
  holdRebuiltConsume = false;

  // The Consumer is built inside the constructor; swapClient is the supported seam for replacing it (it is what the reconnect path itself uses), so the fake gets the exact production wiring.
  Reflect.apply(helper['swapClient'], helper, [opts.client]);

  return helper;
};

const flush = async (): Promise<void> => {
  for (let index = 0; index < 4; index += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
};

describe('KafkaConsumerHelper — lifecycle, hooks, shutdown', () => {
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

  test('start() consumes, delivers messages to onMessage/onMessageDone, and close() resolves', async () => {
    const client = new FakeConsumerClient();
    const received: Array<{ key: string }> = [];
    const done: Array<{ key: string }> = [];

    const helper = buildHelper({
      client,
      hooks: {
        onMessage: ({ message }) => {
          received.push(message);
        },
        onMessageDone: ({ message }) => {
          done.push(message);
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    expect(client.consumeCalls.length).toBe(1);
    expect(helper.getStream()).not.toBeNull();

    client.streams[0].push({ message: { key: 'k1' } });
    await flush();

    expect(received).toEqual([{ key: 'k1' }]);
    expect(done).toEqual([{ key: 'k1' }]);

    await helper.start({ topics: ['orders'] }); // duplicate start is ignored
    expect(client.consumeCalls.length).toBe(1);

    await helper.close();
    expect(client.closeCalls).toEqual([{ isForce: true }]);
    expect(helper.getStream()).toBeNull();
    expect(helper.isHealthy()).toBe(false);
  });

  test('closeOldClient() force-closes, and passes the error of the driver through', async () => {
    const helper = buildHelper({ client: new FakeConsumerClient() });
    const old = new FakeConsumerClient();

    await Reflect.apply(helper['closeOldClient'], helper, [{ client: old }]);
    const refusing = new FakeConsumerClient();

    refusing.close = () => {
      return Promise.reject(new Error('old client refused'));
    }; // raw driver error

    const [outcome] = await Promise.allSettled([
      Reflect.apply(helper['closeOldClient'], helper, [{ client: refusing }]),
    ]);

    expect(old.closeCalls).toEqual([{ isForce: true }]);
    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain('old client refused');
  });

  test('closeOldClient() rejects when the old client never closes', async () => {
    const helper = buildHelper({
      client: new FakeConsumerClient(),
      hooks: { shutdownTimeout: { value: 20, unit: DurationUnits.MILLISECOND } },
    });
    const hanging = new FakeConsumerClient();

    hanging.close = () => {
      return new Promise<void>(() => {});
    };

    const [outcome] = await Promise.allSettled([
      Reflect.apply(helper['closeOldClient'], helper, [{ client: hanging }]),
    ]);

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(
      '[closeOldClient] Timed out',
    );
  });

  test('a rebuild force-closes the client it replaced, and not the new one', async () => {
    const old = new FakeConsumerClient();
    const next = new FakeConsumerClient();
    const helper = buildHelper({ client: old });
    Reflect.set(helper, 'buildClient', () => {
      return next;
    });

    await helper['rebuildClient']();
    await flush();

    expect(old.closeCalls).toEqual([{ isForce: true }]);
    expect(next.closeCalls).toEqual([]);
  });

  test('a rebuild warns when the client it replaced does not close', async () => {
    const old = new FakeConsumerClient();

    old.close = () => {
      return Promise.reject(new Error('old client refused'));
    }; // raw driver error

    const helper = buildHelper({ client: old });
    Reflect.set(helper, 'buildClient', () => {
      return new FakeConsumerClient();
    });
    const warn = spyOn(helper['logger'], 'warn');

    await helper['rebuildClient']();
    await flush();
    const warnings = warn.mock.calls.filter(([message]) => {
      return String(message).includes('close of old client failed');
    });
    warn.mockRestore();

    expect(warnings).toHaveLength(1);
  });

  test('a throwing message handler is reported through onMessageError and the loop keeps consuming', async () => {
    const client = new FakeConsumerClient();
    const received: Array<{ key: string }> = [];
    const errors: unknown[] = [];

    const helper = buildHelper({
      client,
      hooks: {
        onMessage: ({ message }) => {
          received.push(message);

          if (message.key === 'bad') {
            throw new Error('handler boom'); // foreign handler failure
          }
        },
        onMessageError: ({ error }) => {
          errors.push(error);
        },
      },
    });

    await helper.start({ topics: ['orders'] });

    client.streams[0].push({ message: { key: 'bad' } });
    client.streams[0].push({ message: { key: 'good' } });
    await flush();

    expect(
      received.map((message) => {
        return message.key;
      }),
    ).toEqual(['bad', 'good']);
    expect(errors.length).toBe(1);

    await helper.close();
    expect(unhandledRejections).toEqual([]);
  });

  test('BUG: a SYNC-throwing onStreamError must not escape the stream error listener', async () => {
    const client = new FakeConsumerClient();

    const helper = buildHelper({
      client,
      hooks: {
        onMessage: () => {},
        onStreamError: () => {
          throw new Error('stream-error-hook-boom');
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    const stream = client.streams[0];

    expect(() => {
      stream.emit('error', new Error('stream blew up')); // raw driver error
    }).not.toThrow();

    await helper.close();
  });

  test('a stream error is routed to onStreamError when set, and onMessageError is NOT called', async () => {
    const client = new FakeConsumerClient();
    const streamErrors: unknown[] = [];
    const messageErrors: unknown[] = [];

    const helper = buildHelper({
      client,
      hooks: {
        onMessage: () => {},
        onStreamError: ({ error }) => {
          streamErrors.push(error);
        },
        onMessageError: ({ error }) => {
          messageErrors.push(error);
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    client.streams[0].emit('error', new Error('stream blew up')); // raw driver error
    await flush();

    expect(streamErrors.length).toBe(1);
    expect(messageErrors.length).toBe(0);

    await helper.close();
  });

  test('a stream error falls back to onMessageError when onStreamError is not set (fallback positive control)', async () => {
    const client = new FakeConsumerClient();
    const messageErrors: unknown[] = [];

    const helper = buildHelper({
      client,
      hooks: {
        onMessage: () => {},
        onMessageError: ({ error }) => {
          messageErrors.push(error);
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    client.streams[0].emit('error', new Error('stream blew up')); // raw driver error
    await flush();

    expect(messageErrors.length).toBe(1);

    await helper.close();
  });

  test('BUG: SYNC-throwing consumer group/heartbeat/lag hooks must not escape the client emitter', async () => {
    const client = new FakeConsumerClient();

    const helper = buildHelper({
      client,
      hooks: {
        onGroupJoin: () => {
          throw new Error('group-join-hook-boom');
        },
        onGroupLeave: () => {
          throw new Error('group-leave-hook-boom');
        },
        onGroupRebalance: () => {
          throw new Error('group-rebalance-hook-boom');
        },
        onHeartbeatError: () => {
          throw new Error('heartbeat-hook-boom');
        },
        onLag: () => {
          throw new Error('lag-hook-boom');
        },
        onLagError: () => {
          throw new Error('lag-error-hook-boom');
        },
      },
    });

    expect(() => {
      client.emit('consumer:group:join', { groupId: 'g', memberId: 'm', generationId: 1 });
    }).not.toThrow();
    expect(() => {
      client.emit('consumer:group:leave', { groupId: 'g', memberId: 'm' });
    }).not.toThrow();
    expect(() => {
      client.emit('consumer:group:rebalance', { groupId: 'g' });
    }).not.toThrow();
    expect(() => {
      client.emit('consumer:heartbeat:error', {
        groupId: 'g',
        memberId: 'm',
        error: new Error('heartbeat failed'),
      });
    }).not.toThrow();
    expect(() => {
      client.emit('consumer:lag', {});
    }).not.toThrow();
    expect(() => {
      client.emit('consumer:lag:error', new Error('lag failed'));
    }).not.toThrow();

    await helper.close();
    expect(unhandledRejections).toEqual([]);
  });

  test('lag monitoring starts once, stops on close, and is not restarted afterwards', async () => {
    const client = new FakeConsumerClient();
    const helper = buildHelper({ client, hooks: { onMessage: () => {} } });

    helper.startLagMonitoring({ topics: ['orders'] });
    helper.startLagMonitoring({ topics: ['orders'] }); // duplicate is ignored
    expect(client.lagMonitoringStarts).toBe(1);

    await helper.start({ topics: ['orders'] });
    await helper.close();

    expect(client.lagMonitoringStops).toBe(1);

    helper.stopLagMonitoring(); // already stopped → no extra driver call
    expect(client.lagMonitoringStops).toBe(1);
  });

  test('all brokers disconnecting destroys the stream, and the consume loop reconnects', async () => {
    const client = new FakeConsumerClient();
    const helper = buildHelper({ client, hooks: { onMessage: () => {} } });

    await helper.start({
      topics: ['orders'],
      reconnectDelay: { value: 5, unit: DurationUnits.MILLISECOND },
      maxReconnectAttempts: 3,
    });
    client.emit('client:broker:connect', { broker: { host: 'a', port: 9092 } });

    const firstStream = client.streams[0];
    const rebuilt = nextBuiltClient();
    client.emit('client:broker:disconnect', { broker: { host: 'a', port: 9092 } });

    expect(firstStream.destroyCount).toBeGreaterThanOrEqual(1);

    // The stale session makes the loop rebuild the client, then consume from the new one.
    const replacement = await rebuilt;
    await replacement.firstConsume;
    await flush(); // only microtasks are left: the loop adopts the stream the fake just returned
    expect(replacement.consumeCalls.length).toBe(1);
    expect<unknown>(helper.getStream()).toBe(replacement.streams[0]);

    await helper.close();
    expect(unhandledRejections).toEqual([]);
  });

  test('close() resolves while the consume loop is sleeping between reconnect attempts', async () => {
    const client = new FakeConsumerClient();
    const helper = buildHelper({
      client,
      hooks: { onMessage: () => {}, onReconnectError: () => {} },
    });

    await helper.start({
      topics: ['orders'],
      reconnectDelay: { value: 10, unit: DurationUnits.MILLISECOND },
      maxReconnectAttempts: 5,
    });

    client.isConsumeFailing = true;
    client.streams[0].destroy(); // kill the stream → loop enters the reconnect backoff

    await helper.close();

    const consumeCallsAtClose = client.consumeCalls.length;
    await flush();

    expect(client.consumeCalls.length).toBe(consumeCallsAtClose); // no reconnect after shutdown
    expect(helper.getStream()).toBeNull();
    expect(unhandledRejections).toEqual([]);
  });
});

/** Puts the helper where a reconnect has rebuilt the client and its `consume()` is still in flight. */
const startWithConsumeInFlight = async (opts: {
  hooks?: Parameters<typeof buildHelper>[0]['hooks'];
}) => {
  const client = new FakeConsumerClient();
  const helper = buildHelper({ client, hooks: { onMessage: () => {}, ...opts.hooks } });

  await helper.start({
    topics: ['orders'],
    reconnectDelay: { value: 5, unit: DurationUnits.MILLISECOND },
    maxReconnectAttempts: 3,
  });

  holdRebuiltConsume = true;
  const rebuilt = nextBuiltClient();
  client.emit('client:broker:connect', { broker: { host: 'a', port: 9092 } });
  client.emit('client:broker:disconnect', { broker: { host: 'a', port: 9092 } });

  const replacement = await rebuilt;
  await replacement.firstConsume;

  return { helper, replacement };
};

describe('KafkaConsumerHelper - close() with a consume call in flight', () => {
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

  test.each([{ isForce: true }, { isForce: false }])(
    'close($isForce) returns within the shutdownTimeout bounds when the client never closes',
    async ({ isForce }) => {
      const client = new FakeConsumerClient();

      client.close = () => {
        return new Promise<void>(() => {});
      };

      const helper = buildHelper({
        client,
        hooks: { shutdownTimeout: { value: 20, unit: DurationUnits.MILLISECOND } },
      });

      await helper.start({ topics: ['orders'] });
      await helper.close({ isForce });

      expect(helper.getStream()).toBeNull();
    },
    1000,
  );

  test('a forced close rejects when the client close itself fails', async () => {
    const client = new FakeConsumerClient();

    client.close = () => {
      return Promise.reject(new Error('close refused'));
    };

    const helper = buildHelper({ client, hooks: {} });

    await helper.start({ topics: ['orders'] });

    const [outcome] = await Promise.allSettled([helper.close({ isForce: true })]);

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain('close refused');
  });

  test('a forced close of a healthy stream reports no error to the hooks', async () => {
    const reported: Error[] = [];
    const client = new FakeConsumerClient();
    const helper = buildHelper({
      client,
      hooks: {
        onMessage: () => {},
        onStreamError: ({ error }) => {
          reported.push(error);
        },
        onMessageError: ({ error }) => {
          reported.push(error);
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    await helper.close({ isForce: true });
    await flush();

    expect(reported).toEqual([]);
    expect(client.streams[0].isClosed).toBe(true);
    // Closed once, by the client: a second stream.close() would cut the driver's offset commit short.
    expect(client.streams[0].closeCount).toBe(1);
    expect(unhandledRejections).toEqual([]);
  });

  test('a stream error after close() reaches no hook', async () => {
    const reported: Error[] = [];
    const client = new FakeConsumerClient();
    const helper = buildHelper({
      client,
      hooks: {
        onMessage: () => {},
        onStreamError: ({ error }) => {
          reported.push(error);
        },
      },
    });

    await helper.start({ topics: ['orders'] });
    await helper.close({ isForce: true });
    client.streams[0].emit('error', new Error('after close'));
    await flush();

    expect(reported).toEqual([]);
    expect(unhandledRejections).toEqual([]);
  });

  test('a close() during the first start() leaves no stream and no loop, and closes the late stream', async () => {
    const client = new FakeConsumerClient();
    client.holdsConsume = true;
    const helper = buildHelper({ client, hooks: { onMessage: () => {} } });

    const starting = helper.start({ topics: ['orders'] });
    await client.firstConsume;
    await helper.close({ isForce: true });

    const late = new FakeMessagesStream();
    client.pendingConsume?.resolve(late);
    await starting;
    await flush();

    expect(late.isClosed).toBe(true);
    expect(helper.getStream()).toBeNull();
    expect(() => {
      return late.emit('error', new Error('late'));
    }).not.toThrow();
    expect(unhandledRejections).toEqual([]);
  });

  test('a forced close does not wait for it, and closes the stream it hands over late', async () => {
    const { helper, replacement } = await startWithConsumeInFlight({});

    await helper.close({ isForce: true }); // waits forever if it waits for the call

    expect(replacement.closeCalls).toEqual([{ isForce: true }]);

    const late = new FakeMessagesStream();
    replacement.pendingConsume?.resolve(late);
    await flush();

    expect(late.isClosed).toBe(true);
    expect(helper.getStream()).toBeNull();
    expect(unhandledRejections).toEqual([]);
    // The driver's close() of an ended stream attaches no listener, so a late failure would throw here.
    expect(() => {
      return late.emit('error', new Error('late'));
    }).not.toThrow();
  });

  test('a forced close catches the late failure of that call', async () => {
    const reported: Error[] = [];
    const { helper, replacement } = await startWithConsumeInFlight({
      hooks: {
        onReconnectError: ({ error }) => {
          reported.push(error);
        },
      },
    });

    await helper.close({ isForce: true });

    replacement.pendingConsume?.reject(new Error('dial failed')); // raw driver error
    await flush();

    expect(reported).toEqual([]); // the consumer is closed: the log line is the report
    expect(helper.getStream()).toBeNull();
    expect(unhandledRejections).toEqual([]);
  });

  test('a graceful close ends after one shutdownTimeout, forces the client, and still catches the late end', async () => {
    const { helper, replacement } = await startWithConsumeInFlight({
      hooks: { shutdownTimeout: { value: 20, unit: DurationUnits.MILLISECOND } },
    });

    await helper.close(); // the loop never ends: only the timeout does

    expect(replacement.closeCalls.length).toBeGreaterThanOrEqual(1);
    expect(
      replacement.closeCalls.every((call) => {
        return call.isForce;
      }),
    ).toBe(true);

    const late = new FakeMessagesStream();
    replacement.pendingConsume?.resolve(late);
    await flush();

    expect(late.isClosed).toBe(true);
    expect(unhandledRejections).toEqual([]);
  });
});

describe('KafkaConsumerHelper - buildClient is the rebuild seam', () => {
  test('a subclass override of buildClient supplies the consumer that rebuildClient swaps in', async () => {
    const replacement = new FakeConsumerClient();
    class SeamHelper extends KafkaConsumerHelper {
      protected override buildClient(): ReturnType<KafkaConsumerHelper['getConsumer']> {
        const holder: object = { replacement };

        return Reflect.get(holder, 'replacement');
      }
    }

    const helper = new SeamHelper({
      clientId: 'ignis-test-seam',
      bootstrapBrokers: ['127.0.0.1:9092'],
      groupId: 'ignis-test-seam-group',
    });
    const original = helper.getConsumer();

    await helper['rebuildClient']();

    const current: unknown = helper.getConsumer();
    expect(current).toBe(replacement);
    expect(helper.getConsumer()).not.toBe(original);
  });
});
