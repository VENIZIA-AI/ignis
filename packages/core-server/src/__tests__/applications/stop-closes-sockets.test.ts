import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { SocketIOBindingKeys, SocketIOComponent } from '#src/components/socket-io/index';
import { WebSocketBindingKeys, WebSocketComponent } from '#src/components/websocket/index';
import {
  AbstractRedisHelper,
  type TRedisClient,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
import { type TValueOrPromise, DurationUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { io as connectClient } from 'socket.io-client';

/** Far above what a stop that closes its sockets takes: a stop this long means they were cut, not closed. */
const SHUTDOWN_TIMEOUT_MS = 5_000;

/** What the helpers and the Socket.IO Redis adapter call on a client, answered at once. */
class FakeRedisClient extends EventEmitter {
  status = 'ready';
  connect = () => {
    return Promise.resolve();
  };

  duplicate = () => {
    return new FakeRedisClient();
  };

  subscribe = () => {
    return Promise.resolve();
  };

  psubscribe = () => {
    return Promise.resolve();
  };

  unsubscribe = () => {
    return Promise.resolve();
  };

  punsubscribe = () => {
    return Promise.resolve();
  };

  publish = () => {
    return Promise.resolve(0);
  };

  quitCalls = 0;
  quit = () => {
    this.quitCalls += 1;

    return Promise.resolve('OK');
  };
}

/** Every client a helper duplicated, so a test can see each one quit. */
const duplicatedClients: FakeRedisClient[] = [];

const toRedisClient = (client: FakeRedisClient): TRedisClient => {
  const isRedisClient = (value: unknown): value is TRedisClient => {
    return value instanceof EventEmitter;
  };

  if (!isRedisClient(client)) {
    throw getError({ message: '[toRedisClient] The fake is not an event emitter' });
  }

  return client;
};

class FakeRedisHelper extends AbstractRedisHelper {
  constructor() {
    super({ scope: 'FakeRedis', identifier: 'fake', client: toRedisClient(new FakeRedisClient()) });
  }

  override duplicateClient(): TRedisClient {
    const client = new FakeRedisClient();
    duplicatedClients.push(client);

    return toRedisClient(client);
  }
}

/** Resolved by the server once a Socket.IO client authenticated: its reply goes over the Redis emitter, which the fake does not relay. */
let ioClientConnected = Promise.withResolvers<void>();

class SocketApplication extends BaseApplication {
  constructor(private readonly transport: 'websocket' | 'socket-io') {
    super({
      scope: 'SocketApplication',
      config: {
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: true },
        server: {
          shutdownTimeout: { value: SHUTDOWN_TIMEOUT_MS, unit: DurationUnits.MILLISECOND },
        },
      },
    });
  }

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'socket-app', version: '0.0.0', description: 'stop closes sockets' };
  }

  staticConfigure(): void {}

  preConfigure(): void {
    if (this.transport === 'websocket') {
      this.bind({ key: WebSocketBindingKeys.REDIS_CONNECTION }).toValue(new FakeRedisHelper());
      this.bind({ key: WebSocketBindingKeys.AUTHENTICATE_HANDLER }).toValue(() => {
        return {
          userId: 'u',
        };
      });
      this.component(WebSocketComponent);

      return;
    }

    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(new FakeRedisHelper());
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(() => {
      return true;
    });
    this.bind({ key: SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER }).toValue(() => {
      ioClientConnected.resolve();
    });
    this.component(SocketIOComponent);
  }

  postConfigure(): void {}

  setupMiddlewares(): void {}

  port() {
    const instance = this.getServerInstance<Bun.Server<unknown>>();

    if (!instance) {
      throw getError({ message: '[SocketApplication] not started' });
    }

    return instance.port;
  }
}

const restores: Array<() => void> = [];

afterEach(() => {
  const pendingRestores = restores.splice(0);

  for (const restore of pendingRestores) {
    restore();
  }
});

const boot = async (transport: 'websocket' | 'socket-io') => {
  const application = new SocketApplication(transport);
  application.init();
  await application.start();

  return application;
};

/** Far below `SHUTDOWN_TIMEOUT_MS`, so a close by the server's cut cannot pass for one by the component. */
const CLOSED_WITHIN_MS = 1_000;

describe('stop() closes the sockets of a started socket component', () => {
  test(
    'websocket: a connected client is closed with 1001 as stop() starts, and shutdown() runs once',
    async () => {
      const shutdown = spyOn(WebSocketServerHelper.prototype, 'shutdown');
      restores.push(() => {
        return shutdown.mockRestore();
      });
      const application = await boot('websocket');

      const client = new WebSocket(`ws://127.0.0.1:${application.port()}/ws`);
      // Authenticated, so the helper's auth timeout cannot be what closes it.
      await new Promise<void>((resolve, reject) => {
        client.onopen = () => {
          client.send(JSON.stringify({ event: 'authenticate', data: {} }));
        };

        client.onmessage = (message) => {
          if (String(message.data).includes('"connected"')) {
            resolve();
          }
        };

        client.onerror = () => {
          return reject(getError({ message: 'client failed to connect' }));
        };
      });
      const closed = new Promise<{ code: number; reason: string; at: number }>((resolve) => {
        client.onclose = (event) => {
          return resolve({ code: event.code, reason: event.reason, at: performance.now() });
        };
      });

      const stopStartedAt = performance.now();
      await application.stop();
      await application.stop();
      const { code, reason, at } = await closed;

      expect(code).toBe(1001);
      // Only WebSocketServerHelper.shutdown() sends this reason; the server's cut also closes with 1001.
      expect(reason).toBe('Server shutting down');
      expect(at - stopStartedAt).toBeLessThan(CLOSED_WITHIN_MS);
      expect(shutdown).toHaveBeenCalledTimes(1);
    },
    SHUTDOWN_TIMEOUT_MS * 3,
  );

  test(
    'socket.io: a connected client is disconnected by the server as stop() starts, and shutdown() runs once',
    async () => {
      const shutdown = spyOn(SocketIOServerHelper.prototype, 'shutdown');
      restores.push(() => {
        return shutdown.mockRestore();
      });
      ioClientConnected = Promise.withResolvers<void>();
      const application = await boot('socket-io');

      const client = connectClient(`http://127.0.0.1:${application.port()}`, {
        path: '/io',
        transports: ['websocket'],
        reconnection: false,
      });
      client.on('connect', () => {
        return client.emit('authenticate');
      });
      client.on('connect_error', (error) => {
        return ioClientConnected.reject(error);
      });
      await ioClientConnected.promise;
      const disconnected = new Promise<{ reason: string; at: number }>((resolve) => {
        client.on('disconnect', (reason) => {
          return resolve({ reason, at: performance.now() });
        });
      });

      const stopStartedAt = performance.now();
      await application.stop();
      await application.stop();
      const { reason, at } = await disconnected;
      client.close();

      expect(reason).toBe('io server disconnect');
      expect(at - stopStartedAt).toBeLessThan(CLOSED_WITHIN_MS);
      expect(shutdown).toHaveBeenCalledTimes(1);
    },
    SHUTDOWN_TIMEOUT_MS * 3,
  );
});

describe('a socket component whose helper fails to configure', () => {
  test.each([
    ['websocket', WebSocketServerHelper.prototype],
    ['socket-io', SocketIOServerHelper.prototype],
  ] as const)(
    '%s: start() rejects with its error and the helper quits its Redis clients',
    async (transport, prototype) => {
      duplicatedClients.length = 0;
      const configure = spyOn(prototype, 'configure').mockRejectedValue(
        getError({ message: 'configure failed' }),
      );
      const shutdown = spyOn(prototype, 'shutdown');
      restores.push(
        () => {
          return configure.mockRestore();
        },
        () => {
          return shutdown.mockRestore();
        },
      );
      const application = new SocketApplication(transport);
      application.init();

      let failure: unknown;

      try {
        await application.start();
      } catch (error) {
        failure = error;
      }

      expect(failure).toBeInstanceOf(Error);
      expect(failure).toMatchObject({ message: expect.stringContaining('configure failed') });
      expect(shutdown).toHaveBeenCalledTimes(1);
      expect(duplicatedClients.length).toBeGreaterThan(0);
      expect(
        duplicatedClients.map((client) => {
          return client.quitCalls;
        }),
      ).toEqual(
        duplicatedClients.map(() => {
          return 1;
        }),
      );

      await application.stop();
    },
  );

  test.each([
    ['websocket', WebSocketServerHelper.prototype],
    ['socket-io', SocketIOServerHelper.prototype],
  ] as const)(
    '%s: a shutdown that also fails does not hide the configure error',
    async (transport, prototype) => {
      const configure = spyOn(prototype, 'configure').mockRejectedValue(
        getError({ message: 'configure failed' }),
      );
      const shutdown = spyOn(prototype, 'shutdown').mockRejectedValue(
        getError({ message: 'shutdown failed' }),
      );
      restores.push(
        () => {
          return configure.mockRestore();
        },
        () => {
          return shutdown.mockRestore();
        },
      );
      const application = new SocketApplication(transport);
      application.init();

      let failure: unknown;

      try {
        await application.start();
      } catch (error) {
        failure = error;
      }

      expect(failure).toMatchObject({ message: expect.stringContaining('configure failed') });
      expect(failure).not.toMatchObject({ message: expect.stringContaining('shutdown failed') });

      await application.stop();
    },
  );
});
