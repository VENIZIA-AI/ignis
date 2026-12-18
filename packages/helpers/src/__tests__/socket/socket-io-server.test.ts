import { DurationUnits } from '#src/common/constants/duration';
/** SocketIOServerHelper Test Suite */

import { RuntimeModules } from '#src/common/constants/index';
import { getError } from '#src/modules/error/index';
import {
  AbstractRedisHelper,
  type IRedisHelper,
  type TRedisClient,
} from '#src/modules/redis/index';
import {
  type ISocketIOClient,
  SocketIOClientStates,
  SocketIOConstants,
  SocketIOServerHelper,
  type TSocketIOServerOptions,
} from '#src/modules/socket/socket-io/index';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { Server as IOServer, type Socket as IOSocket } from 'socket.io';
import { io as connectClient } from 'socket.io-client';

const wait = (ms: number) => {
  return new Promise<void>((resolve) => {
    return setTimeout(resolve, ms);
  });
};

const flush = () => {
  return new Promise<void>((resolve) => {
    return setImmediate(resolve);
  });
};

class MockRedisClient extends EventEmitter {
  status = 'ready';
  quit = mock(() => {
    return Promise.resolve('OK');
  });

  connect = mock(() => {
    return Promise.resolve();
  });
}

const toRedisClient = (client: MockRedisClient): TRedisClient => {
  const isRedisClient = (value: unknown): value is TRedisClient => {
    return value instanceof EventEmitter;
  };

  if (!isRedisClient(client)) {
    throw new Error('[toRedisClient] The fake is not an event emitter');
  }

  return client;
};

const createMockRedisHelper = () => {
  const clients: MockRedisClient[] = [];

  /** A real helper over a fake client that hands out, and records, a fake client per `duplicateClient()`. */
  class MockRedisHelper extends AbstractRedisHelper {
    override duplicateClient(): TRedisClient {
      const client = new MockRedisClient();
      clients.push(client);

      return toRedisClient(client);
    }
  }

  const helper: IRedisHelper = new MockRedisHelper({
    scope: 'MockRedisHelper',
    identifier: 'mock-redis',
    client: toRedisClient(new MockRedisClient()),
  });

  return { helper, clients };
};

type TMockSocket = IOSocket & {
  emitted: Array<{ topic: string; args: unknown[] }>;
  join: ReturnType<typeof mock>;
  leave: ReturnType<typeof mock>;
  disconnect: ReturnType<typeof mock>;
};

const isMockSocket = (value: unknown): value is TMockSocket => {
  return value instanceof EventEmitter && 'emitted' in value && 'handshake' in value;
};

/** Socket.IO sockets are EventEmitters; the fake records outbound emits while still dispatching inbound ones. */
const createMockSocket = (id: string): TMockSocket => {
  const emitted: Array<{ topic: string; args: unknown[] }> = [];
  const emitter = new EventEmitter();
  const originalEmit = emitter.emit.bind(emitter);

  const socket = Object.assign(emitter, {
    id,
    emitted,
    handshake: {
      headers: {},
      time: new Date().toISOString(),
      address: '127.0.0.1',
      xdomain: false,
      secure: false,
      issued: Date.now(),
      url: '/socket.io',
      query: {},
      auth: { token: 'test-token' },
    },
    join: mock(() => {
      return Promise.resolve();
    }),
    leave: mock(() => {
      return Promise.resolve();
    }),
    disconnect: mock(() => {
      return emitter;
    }),
    emit: (topic: string, ...args: unknown[]) => {
      emitted.push({ topic, args });

      return originalEmit(topic, ...args);
    },
  });

  if (!isMockSocket(socket)) {
    throw new Error('[createMockSocket] The fake lost its socket fields');
  }

  return socket;
};

/** Stand-in for the Redis-backed @socket.io/redis-emitter used by send(). */
type TEmitterEntry = { destination?: string; topic: string; data: unknown };

const createMockEmitter = () => {
  const sent: TEmitterEntry[] = [];
  const relays: Array<(entry: TEmitterEntry) => void> = [];
  let destination: string | undefined;

  const target = {
    to: (value: string) => {
      destination = value;

      return target;
    },
    emit: (topic: string, data: unknown) => {
      const entry = { destination, topic, data };
      sent.push(entry);
      destination = undefined;

      for (const relay of relays) {
        relay(entry);
      }

      return true;
    },
  };

  return {
    sent,
    relays,
    emitter: {
      compress: () => {
        return target;
      },
    },
  };
};

const createMockIOServer = () => {
  const closed: Array<() => void> = [];

  return {
    closed,
    io: {
      on: mock(() => {}),
      off: mock(() => {}),
      adapter: mock(() => {}),
      close: mock((callback?: (error?: Error) => void) => {
        closed.push(() => {});
        callback?.();
      }),
    },
  };
};

const helpers: SocketIOServerHelper[] = [];

const createHelper = (opts?: Partial<TSocketIOServerOptions>) => {
  const { helper: redisConnection, clients } = createMockRedisHelper();
  const { emitter, sent, relays } = createMockEmitter();
  const { io } = createMockIOServer();

  const helper = new SocketIOServerHelper({
    identifier: 'test-io-server',
    runtime: RuntimeModules.BUN,
    engine: {},
    serverOptions: {},
    redisConnection,
    authenticateFn: () => {
      return true;
    },
    ...opts,
  } as TSocketIOServerOptions);

  Reflect.set(helper, 'io', io);
  Reflect.set(helper, 'emitter', emitter);

  helpers.push(helper);

  return { helper, io, sent, relays, redisClients: clients };
};

const authenticate = async (opts: { socket: IOSocket }) => {
  opts.socket.emit(SocketIOConstants.EVENT_AUTHENTICATE);
  await flush();
  await flush();
};

afterEach(async () => {
  while (helpers.length) {
    const helper = helpers.pop();
    await helper?.shutdown();
  }
});

describe('SocketIOServerHelper | constructor', () => {
  test('rejects the Node runtime: IGNIS runs on Bun only', () => {
    expect(() => {
      // @ts-expect-error - 'node' is not a supported runtime
      return createHelper({ runtime: 'node' });
    }).toThrow(/Unsupported runtime/);
  });

  test('rejects a BUN runtime without an engine', () => {
    expect(() => {
      return createHelper({ runtime: RuntimeModules.BUN, engine: undefined });
    }).toThrow(/Invalid @socket.io\/bun-engine/);
  });

  test('rejects an unsupported runtime', () => {
    expect(() => {
      // @ts-expect-error - 'deno' is not a supported runtime
      return createHelper({ runtime: 'deno' });
    }).toThrow(/Unsupported runtime/);
  });

  test('rejects a missing redis connection', () => {
    expect(() => {
      return createHelper({ redisConnection: undefined });
    }).toThrow(/Invalid redis connection/);
  });

  test('duplicates one redis client per adapter role (pub, sub, emitter)', () => {
    const { redisClients } = createHelper();
    expect(redisClients).toHaveLength(3);
  });

  test('applies default timeouts and rooms', () => {
    const { helper } = createHelper();

    expect(helper['authenticateTimeout']).toBe(10_000);
    expect(helper['pingInterval']).toBe(30_000);
    expect(helper['defaultRooms']).toEqual([
      SocketIOConstants.ROOM_DEFAULT,
      SocketIOConstants.ROOM_NOTIFICATION,
    ]);
  });

  test('honours custom timeouts and rooms', () => {
    const { helper } = createHelper({
      authenticateTimeout: { value: 50, unit: DurationUnits.MILLISECOND },
      pingInterval: { value: 60, unit: DurationUnits.MILLISECOND },
      defaultRooms: ['room-a'],
    });

    expect(helper['authenticateTimeout']).toBe(50);
    expect(helper['pingInterval']).toBe(60);
    expect(helper['defaultRooms']).toEqual(['room-a']);
  });

  test('getEngine() returns the @socket.io/bun-engine instance it was given', () => {
    const engine = {};
    const { helper } = createHelper({ runtime: RuntimeModules.BUN, engine });

    expect(helper.getEngine()).toBe(engine);
  });
});

describe('SocketIOServerHelper | on', () => {
  test('rejects an empty topic or a missing handler', () => {
    const { helper } = createHelper();

    expect(() => {
      return helper.on({ topic: '', handler: () => {} });
    }).toThrow(/Invalid topic/);
    expect(() => {
      // @ts-expect-error - a handler is required
      return helper.on({ topic: 'a-topic' });
    }).toThrow(/Invalid event handler/);
  });

  test('rejects binding before the IO server is initialized', () => {
    const { helper } = createHelper();
    Reflect.set(helper, 'io', undefined);

    expect(() => {
      return helper.on({ topic: 'a-topic', handler: () => {} });
    }).toThrow(/IOServer is not initialized/);
  });

  test('binds the handler on the IO server', () => {
    const { helper, io } = createHelper();

    const received: unknown[] = [];

    const handler = (value: unknown) => {
      return received.push(value);
    };

    helper.on({ topic: 'a-topic', handler });

    // The bound listener is the handler in a frame of its own.
    const call: unknown[] = io.on.mock.calls.at(-1) ?? [];
    const [topic, listener] = call;
    expect(topic).toBe('a-topic');

    if (typeof listener !== 'function') {
      throw getError({ message: 'no listener was bound' });
    }

    listener('payload');
    helper.off({ topic: 'a-topic', handler });

    expect(io.off).toHaveBeenCalledWith('a-topic', listener);
    expect(received).toEqual(['payload']);
  });
});

describe('SocketIOServerHelper | connection lifecycle', () => {
  test('registers a new client as UNAUTHORIZED', () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });

    const client = helper.getClients({ id: 'client-a' }) as ISocketIOClient;
    expect(client.state).toBe(SocketIOClientStates.UNAUTHORIZED);
    expect(client.authenticateTimeout).toBeDefined();
  });

  test('ignores a duplicate connection for the same socket id', () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    helper.onClientConnect({ socket });

    expect((helper.getClients() as Map<string, ISocketIOClient>).size).toBe(1);
  });

  test('disconnects the client when the authenticate timeout elapses', async () => {
    const { helper } = createHelper({
      authenticateTimeout: { value: 20, unit: DurationUnits.MILLISECOND },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await wait(50);

    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(helper.getClients({ id: 'client-a' })).toBeUndefined();
  });

  test('disconnect() clears the registry entry and the armed timers', () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    helper.disconnect({ socket });

    expect(helper.getClients({ id: 'client-a' })).toBeUndefined();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  test('a client dropping mid-authentication does not leave the auth timer armed', async () => {
    const { helper } = createHelper({
      authenticateTimeout: { value: 20, unit: DurationUnits.MILLISECOND },
      authenticateFn: () => {
        return new Promise<boolean>(() => {});
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    socket.emit(SocketIOConstants.EVENT_AUTHENTICATE);
    socket.emit(SocketIOConstants.EVENT_DISCONNECT);

    expect(helper.getClients({ id: 'client-a' })).toBeUndefined();

    socket.disconnect.mockClear();
    await wait(50);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  test('repeated connect/disconnect cycles do not grow the client registry', () => {
    const { helper } = createHelper();

    for (let index = 0; index < 25; index++) {
      const socket = createMockSocket(`client-${index}`);
      helper.onClientConnect({ socket });
      socket.emit(SocketIOConstants.EVENT_DISCONNECT);
    }

    expect((helper.getClients() as Map<string, ISocketIOClient>).size).toBe(0);
  });
});

describe('SocketIOServerHelper | authentication', () => {
  test('authenticates a client, joins the default rooms and emits AUTHENTICATED', async () => {
    const { helper, sent } = createHelper({
      pingInterval: { value: 10, unit: DurationUnits.SECOND },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    const client = helper.getClients({ id: 'client-a' }) as ISocketIOClient;
    expect(client.state).toBe(SocketIOClientStates.AUTHENTICATED);
    expect(socket.join).toHaveBeenCalledTimes(3);
    expect(socket.join).toHaveBeenCalledWith(SocketIOConstants.ROOM_AUTHENTICATED);
    expect(
      sent.map((entry) => {
        return entry.topic;
      }),
    ).toContain(SocketIOConstants.EVENT_AUTHENTICATED);
  });

  test('passes the handshake to authenticateFn', async () => {
    const authenticateFn = mock(() => {
      return true;
    });
    const { helper } = createHelper({ authenticateFn });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    expect(authenticateFn).toHaveBeenCalledWith(socket.handshake);
  });

  test('clears the authenticate timeout once the client is authenticated', async () => {
    const { helper } = createHelper({
      authenticateTimeout: { value: 20, unit: DurationUnits.MILLISECOND },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    const client = helper.getClients({ id: 'client-a' }) as ISocketIOClient;
    expect(client.authenticateTimeout).toBeUndefined();

    await wait(50);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(helper.getClients({ id: 'client-a' })).toBeDefined();
  });

  test('starts the ping interval after authentication and clears it on disconnect', async () => {
    const { helper } = createHelper({
      pingInterval: { value: 20, unit: DurationUnits.MILLISECOND },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await wait(50);

    const pings = socket.emitted.filter((entry) => {
      return entry.topic === SocketIOConstants.EVENT_PING;
    });
    expect(pings.length).toBeGreaterThanOrEqual(2);

    helper.disconnect({ socket });
    const pingsAfterDisconnect = socket.emitted.filter((entry) => {
      return entry.topic === SocketIOConstants.EVENT_PING;
    }).length;

    await wait(50);
    expect(
      socket.emitted.filter((entry) => {
        return entry.topic === SocketIOConstants.EVENT_PING;
      }).length,
    ).toBe(pingsAfterDisconnect);
  });

  test('rejects the client when authenticateFn resolves false', async () => {
    const { helper } = createHelper({
      authenticateFn: () => {
        return false;
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await flush();

    expect(
      socket.emitted.map((entry) => {
        return entry.topic;
      }),
    ).toContain(SocketIOConstants.EVENT_UNAUTHENTICATE);
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(helper.getClients({ id: 'client-a' })).toBeUndefined();
  });

  test('rejects the client when authenticateFn rejects', async () => {
    const { helper } = createHelper({
      authenticateFn: () => {
        return Promise.reject(getError({ message: 'async auth boom' }));
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await flush();

    expect(
      socket.emitted.map((entry) => {
        return entry.topic;
      }),
    ).toContain(SocketIOConstants.EVENT_UNAUTHENTICATE);
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  test('a synchronously throwing authenticateFn does not escape the socket listener', async () => {
    const { helper } = createHelper({
      authenticateFn: () => {
        throw getError({ message: 'sync auth boom' });
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });

    expect(() => {
      return socket.emit(SocketIOConstants.EVENT_AUTHENTICATE);
    }).not.toThrow();

    await flush();
    await flush();
    expect(
      socket.emitted.map((entry) => {
        return entry.topic;
      }),
    ).toContain(SocketIOConstants.EVENT_UNAUTHENTICATE);
    expect(helper.getClients({ id: 'client-a' })).toBeUndefined();
  });

  test('ignores an authenticate request from an already authenticated client', async () => {
    const authenticateFn = mock(() => {
      return true;
    });
    const { helper } = createHelper({ authenticateFn });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await authenticate({ socket });

    expect(authenticateFn).toHaveBeenCalledTimes(1);
  });

  test('invokes clientConnectedFn after authentication', async () => {
    const clientConnectedFn = mock(() => {});
    const { helper } = createHelper({ clientConnectedFn });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    expect(clientConnectedFn).toHaveBeenCalledTimes(1);
  });

  test('a synchronously throwing clientConnectedFn does not drop the authenticated client', async () => {
    const { helper, sent } = createHelper({
      clientConnectedFn: () => {
        throw getError({ message: 'sync clientConnectedFn boom' });
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await flush();

    const client = helper.getClients({ id: 'client-a' }) as ISocketIOClient;
    expect(client?.state).toBe(SocketIOClientStates.AUTHENTICATED);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(
      sent.map((entry) => {
        return entry.topic;
      }),
    ).not.toContain(SocketIOConstants.EVENT_UNAUTHENTICATE);
    expect(
      socket.emitted.map((entry) => {
        return entry.topic;
      }),
    ).not.toContain(SocketIOConstants.EVENT_UNAUTHENTICATE);
  });

  test('a rejecting clientConnectedFn does not drop the authenticated client', async () => {
    const { helper } = createHelper({
      clientConnectedFn: () => {
        return Promise.reject(getError({ message: 'async clientConnectedFn boom' }));
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    await flush();

    const client = helper.getClients({ id: 'client-a' }) as ISocketIOClient;
    expect(client?.state).toBe(SocketIOClientStates.AUTHENTICATED);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });
});

/** The Redis emitter reaches a socket only after a pub/sub round trip; the relay reproduces that delay. */
const REDIS_ROUND_TRIP_MS = 5;

const startHTTPServer = async () => {
  const httpServer = createServer();
  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = httpServer.address();

  if (!address || typeof address === 'string') {
    throw getError({ message: 'HTTP server has no TCP address' });
  }

  return { httpServer, host: `http://127.0.0.1:${address.port}` };
};

describe('SocketIOServerHelper | rejection over a real transport', () => {
  test('the rejected client receives the unauthenticated notice before the disconnect', async () => {
    const { helper, relays } = createHelper({
      authenticateFn: () => {
        return false;
      },
    });
    const { httpServer, host } = await startHTTPServer();
    const ioServer = new IOServer(httpServer);

    helper['io'] = ioServer;
    relays.push((entry) => {
      setTimeout(() => {
        if (entry.destination) {
          ioServer.to(entry.destination).emit(entry.topic, entry.data);

          return;
        }

        ioServer.emit(entry.topic, entry.data);
      }, REDIS_ROUND_TRIP_MS);
    });
    ioServer.on(SocketIOConstants.EVENT_CONNECT, (socket: IOSocket) => {
      helper.onClientConnect({ socket });
    });

    const events: string[] = [];
    const client = connectClient(host, { transports: ['polling'], reconnection: false });

    client.on('connect', () => {
      client.emit(SocketIOConstants.EVENT_AUTHENTICATE);
    });
    client.on(SocketIOConstants.EVENT_UNAUTHENTICATE, () => {
      events.push(SocketIOConstants.EVENT_UNAUTHENTICATE);
    });

    const reason = await new Promise<string>((resolve) => {
      client.on(SocketIOConstants.EVENT_DISCONNECT, (disconnectReason: string) => {
        events.push(SocketIOConstants.EVENT_DISCONNECT);
        resolve(disconnectReason);
      });
    });
    client.close();

    expect(reason).toBe('io server disconnect');
    expect(events).toEqual([
      SocketIOConstants.EVENT_UNAUTHENTICATE,
      SocketIOConstants.EVENT_DISCONNECT,
    ]);
  });
});

describe('SocketIOServerHelper | rooms', () => {
  test('joins the rooms returned by validateRoomFn', async () => {
    const validateRoomFn = mock(() => {
      return ['room-a'];
    });
    const { helper } = createHelper({ validateRoomFn });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    socket.join.mockClear();

    socket.emit(SocketIOConstants.EVENT_JOIN, { rooms: ['room-a', 'room-b'] });
    await flush();

    expect(validateRoomFn).toHaveBeenCalledTimes(1);
    expect(socket.join).toHaveBeenCalledWith('room-a');
    expect(socket.join).toHaveBeenCalledTimes(1);
  });

  test('rejects a join when no validateRoomFn is configured', async () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    socket.join.mockClear();

    socket.emit(SocketIOConstants.EVENT_JOIN, { rooms: ['room-a'] });
    await flush();

    expect(socket.join).not.toHaveBeenCalled();
  });

  test('ignores a join with no rooms', async () => {
    const validateRoomFn = mock(() => {
      return ['room-a'];
    });
    const { helper } = createHelper({ validateRoomFn });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    socket.emit(SocketIOConstants.EVENT_JOIN, { rooms: [] });
    await flush();

    expect(validateRoomFn).not.toHaveBeenCalled();
  });

  test('a synchronously throwing validateRoomFn does not escape the socket listener', async () => {
    const { helper } = createHelper({
      validateRoomFn: () => {
        throw getError({ message: 'sync validateRoomFn boom' });
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    expect(() => {
      return socket.emit(SocketIOConstants.EVENT_JOIN, { rooms: ['room-a'] });
    }).not.toThrow();
  });

  test('a rejecting validateRoomFn does not escape the socket listener', async () => {
    const { helper } = createHelper({
      validateRoomFn: () => {
        return Promise.reject(getError({ message: 'async validateRoomFn boom' }));
      },
    });
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });
    socket.join.mockClear();

    expect(() => {
      return socket.emit(SocketIOConstants.EVENT_JOIN, { rooms: ['room-a'] });
    }).not.toThrow();
    await flush();
    expect(socket.join).not.toHaveBeenCalled();
  });

  test('leaves the requested rooms', async () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    socket.emit(SocketIOConstants.EVENT_LEAVE, { rooms: ['room-a'] });
    await flush();

    expect(socket.leave).toHaveBeenCalledWith('room-a');
  });
});

describe('SocketIOServerHelper | ping', () => {
  test('disconnects an unauthenticated client when auth is enforced', () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');
    helper.onClientConnect({ socket });

    helper.ping({ socket, doIgnoreAuth: false });

    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  test('is a no-op for an unknown client', () => {
    const { helper } = createHelper();
    const socket = createMockSocket('client-a');

    helper.ping({ socket, doIgnoreAuth: true });

    expect(socket.emitted).toHaveLength(0);
  });
});

describe('SocketIOServerHelper | send', () => {
  test('emits to a destination through the redis emitter', () => {
    const { helper, sent } = createHelper();

    helper.send({ destination: 'client-a', payload: { topic: 'a-topic', data: { value: 1 } } });

    expect(sent).toEqual([{ destination: 'client-a', topic: 'a-topic', data: { value: 1 } }]);
  });

  test('with no destination, goes to the authenticated room and not to every socket', () => {
    const { helper, sent } = createHelper();

    helper.send({ payload: { topic: 'a-topic', data: { value: 1 } } });

    expect(sent).toEqual([
      { destination: SocketIOConstants.ROOM_AUTHENTICATED, topic: 'a-topic', data: { value: 1 } },
    ]);
  });

  test('an empty destination is the same as none', () => {
    const { helper, sent } = createHelper();

    helper.send({ destination: '', payload: { topic: 'a-topic', data: { value: 1 } } });

    expect(sent[0].destination).toBe(SocketIOConstants.ROOM_AUTHENTICATED);
  });

  test('ignores an empty payload', () => {
    const { helper, sent } = createHelper();

    // @ts-expect-error - a payload is required
    helper.send({});
    helper.send({ payload: { topic: '', data: { value: 1 } } });

    expect(sent).toHaveLength(0);
  });

  test('invokes the callback after emitting', async () => {
    const { helper } = createHelper();
    const callback = mock(() => {});

    helper.send({ payload: { topic: 'a-topic', data: { value: 1 } }, callback: callback });
    await flush();

    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('does not throw when the emitter is not configured yet', () => {
    const { helper } = createHelper();
    // @ts-expect-error - the emitter is unset on purpose
    helper['emitter'] = undefined;

    expect(() => {
      return helper.send({
        destination: 'client-a',
        payload: { topic: 'a-topic', data: { value: 1 } },
      });
    }).not.toThrow();
  });
});

describe('SocketIOServerHelper | shutdown', () => {
  test('disconnects every client, clears the registry and quits redis', async () => {
    const { helper, io, redisClients } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    await helper.shutdown();
    helpers.pop();

    expect(socket.disconnect).toHaveBeenCalled();
    expect((helper.getClients() as Map<string, ISocketIOClient>).size).toBe(0);
    expect(io.close).toHaveBeenCalledTimes(1);

    for (const client of redisClients) {
      expect(client.quit).toHaveBeenCalledTimes(1);
    }
  });

  test('a second call resolves and closes and quits nothing again', async () => {
    const { helper, io, redisClients } = createHelper();
    const socket = createMockSocket('client-a');

    helper.onClientConnect({ socket });
    await authenticate({ socket });

    await Promise.all([helper.shutdown(), helper.shutdown()]);
    await helper.shutdown();
    helpers.pop();

    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(io.close).toHaveBeenCalledTimes(1);

    for (const client of redisClients) {
      expect(client.quit).toHaveBeenCalledTimes(1);
    }
  });

  test('still quits redis when configure() never ran', async () => {
    const { helper, redisClients } = createHelper();
    Reflect.set(helper, 'io', undefined);

    await helper.shutdown();
    helpers.pop();

    for (const client of redisClients) {
      expect(client.quit).toHaveBeenCalledTimes(1);
    }
  });
});
