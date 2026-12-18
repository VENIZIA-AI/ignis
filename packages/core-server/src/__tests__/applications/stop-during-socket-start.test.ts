import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { SocketIOBindingKeys, SocketIOComponent } from '#src/components/socket-io/index';
import { SocketIOBunHandler } from '#src/components/socket-io/handlers/index';
import { WebSocketBindingKeys, WebSocketComponent } from '#src/components/websocket/index';
import {
  AbstractRedisHelper,
  type TRedisClient,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { EventEmitter } from 'node:events';

/** No Redis server: each test replaces what would talk to one. */
class FakeRedisHelper extends AbstractRedisHelper {
  constructor() {
    super({ scope: 'FakeRedis', identifier: 'fake', client: FakeRedisHelper.client() });
  }

  override duplicateClient(): TRedisClient {
    return FakeRedisHelper.client();
  }

  /** Typed `any` by `Reflect.get`: the fake is only an event emitter. */
  private static client(): TRedisClient {
    const holder: object = { client: new EventEmitter() };

    return Reflect.get(holder, 'client');
  }
}

class SocketApplication extends BaseApplication {
  constructor(private readonly transport: 'websocket' | 'socket-io') {
    super({
      scope: 'SocketApplication',
      config: { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: true } },
    });
  }

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'socket-app', version: '0.0.0', description: 'stop during start' };
  }

  staticConfigure(): void {}

  preConfigure(): void {
    const authenticate = () => {
      return { userId: 'u' };
    };

    if (this.transport === 'websocket') {
      this.bind({ key: WebSocketBindingKeys.REDIS_CONNECTION }).toValue(new FakeRedisHelper());
      this.bind({ key: WebSocketBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticate);
      this.component(WebSocketComponent);

      return;
    }

    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(new FakeRedisHelper());
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(() => {
      return true;
    });
    this.component(SocketIOComponent);
  }

  postConfigure(): void {}

  setupMiddlewares(): void {}
}

const create = (transport: 'websocket' | 'socket-io') => {
  const application = new SocketApplication(transport);
  application.init();

  return application;
};

const restores: Array<() => void> = [];

afterEach(() => {
  const pendingRestores = restores.splice(0);

  for (const restore of pendingRestores) {
    restore();
  }
});

const interrupted = async (application: SocketApplication) => {
  const [outcome] = await Promise.allSettled([application.start()]);

  if (outcome.status === 'fulfilled') {
    throw getError({ message: 'expected start() to reject' });
  }

  return String(outcome.reason);
};

describe('stop() while a socket component opens its server', () => {
  test('websocket: what opened is shut down, and nothing is bound', async () => {
    const application = create('websocket');
    const configure = spyOn(WebSocketServerHelper.prototype, 'configure').mockImplementation(() => {
      return application.stop();
    });
    const shutdown = spyOn(WebSocketServerHelper.prototype, 'shutdown').mockResolvedValue();
    restores.push(
      () => {
        return configure.mockRestore();
      },
      () => {
        return shutdown.mockRestore();
      },
    );

    const error = await interrupted(application);

    expect(error).toContain('stopped before start() completed');
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(application.isBound({ key: WebSocketBindingKeys.WEBSOCKET_INSTANCE })).toBe(false);
  });

  test('socket.io: what opened is shut down, and nothing is bound', async () => {
    const application = create('socket-io');
    const configure = spyOn(SocketIOServerHelper.prototype, 'configure').mockImplementation(() => {
      return application.stop();
    });
    const shutdown = spyOn(SocketIOServerHelper.prototype, 'shutdown').mockResolvedValue();
    restores.push(
      () => {
        return configure.mockRestore();
      },
      () => {
        return shutdown.mockRestore();
      },
    );

    const error = await interrupted(application);

    expect(error).toContain('stopped before start() completed');
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(application.isBound({ key: SocketIOBindingKeys.SOCKET_IO_INSTANCE })).toBe(false);
  });

  test('socket.io: a stop while the engine is made opens no server', async () => {
    const application = create('socket-io');
    const createEngine = SocketIOBunHandler.createEngine.bind(SocketIOBunHandler);
    const engine = spyOn(SocketIOBunHandler, 'createEngine').mockImplementation(async (opts) => {
      await application.stop();

      return createEngine(opts);
    });
    const configure = spyOn(SocketIOServerHelper.prototype, 'configure').mockResolvedValue();
    restores.push(
      () => {
        return engine.mockRestore();
      },
      () => {
        return configure.mockRestore();
      },
    );

    const error = await interrupted(application);

    expect(error).toContain('stopped before start() completed');
    expect(configure).not.toHaveBeenCalled();
  });
});
