import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { DurationUnits, type IDuration, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, getError } from '@venizia/ignis-helpers/core';
import { Logger } from '@venizia/ignis-helpers/winston';
import { GRPCBindingKeys } from '#src/components/controller/grpc/index';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { timed } from '../helpers/timed.ts';
import { describe, expect, spyOn, test } from 'bun:test';

const ms = (value: number): IDuration => {
  return { value, unit: DurationUnits.MILLISECOND };
};

/** A REST application with a request that never ends. */
class RESTApplicationProbe extends BaseApplication {
  readonly events: string[] = [];
  hook: () => Promise<void> = async () => {};

  constructor(shutdownTimeout?: number, extra: { dataSourceCloseTimeoutMs?: number } = {}) {
    super({
      scope: 'RESTApplicationProbe',
      config: {
        ...(extra.dataSourceCloseTimeoutMs === undefined
          ? {}
          : { dataSourceCloseTimeout: ms(extra.dataSourceCloseTimeoutMs) }),
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: false },
        server: {
          idleTimeout: { value: 60, unit: DurationUnits.SECOND },
          ...(shutdownTimeout === undefined ? {} : { shutdownTimeout: ms(shutdownTimeout) }),
        },
      },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'shutdown-timeout', version: '0.0.0', description: 'shutdown timeout' };
  }

  override staticConfigure() {}

  override preConfigure() {
    this.registerPostStopHook({
      identifier: 'probe.hook',
      hook: () => {
        return this.hook();
      },
    });
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/stuck', () => {
      return new Promise<Response>(() => {});
    });
    this.getServer().get('/ping', (context) => {
      return context.text('pong');
    });
  }

  protected override async closeDataSources() {
    this.events.push('datasources closed');
    await super.closeDataSources();
  }
}

const start = async (shutdownTimeout?: number) => {
  const application = new RESTApplicationProbe(shutdownTimeout);
  application.init();
  await application.start();

  return application;
};

const urlOf = (opts: { application: RESTApplicationProbe; path: string }) => {
  return `http://127.0.0.1:${opts.application.getServerPort()}${opts.path}`;
};

describe('server.shutdownTimeout', () => {
  test('a REST application sets it: a stuck request is cut a second after it', async () => {
    const application = await start(400);
    const request = Promise.allSettled([fetch(urlOf({ application, path: '/stuck' }))]);
    await Execution.sleep({ duration: { value: 100, unit: DurationUnits.MILLISECOND } });

    const took = await timed(() => {
      return application.stop();
    });

    expect(took).toBeGreaterThanOrEqual(1_300);
    expect(took).toBeLessThan(2_000);
    const [result] = await request;
    expect(result.status).toBe('rejected');
  }, 10_000);

  // The limit `stop()` arms (15 s plus a second of grace), not 16 s of waiting: cutting at it is covered above.
  test('is 15 s unless set, so requests get 16 s before they are cut', async () => {
    const application = await start();
    const armed = spyOn(globalThis, 'setTimeout');

    try {
      await application.stop();

      const limits = armed.mock.calls.map(([, delay]) => {
        return Number(delay);
      });
      expect(
        limits.filter((limit) => {
          return limit > 15_000 && limit <= 16_000;
        }).length,
      ).toBe(1);
    } finally {
      armed.mockRestore();
    }
  });

  test('a new request is refused as soon as stop() starts, while a hook still waits', async () => {
    const application = await start(2_000);
    const during: string[] = [];

    application.hook = async () => {
      const [result] = await Promise.allSettled([
        fetch(urlOf({ application, path: '/ping' }), { headers: { connection: 'close' } }),
      ]);
      during.push(result.status);
    };

    await application.stop();

    expect(during).toEqual(['rejected']);
  });

  test('a WebSocket still open at the limit is closed with 1001', async () => {
    const application = await start(400);
    application.getServerInstance()?.reload({
      fetch: (request, server) => {
        return server.upgrade(request, { data: undefined }) ? undefined : new Response('no');
      },
      websocket: { message: () => {} },
    });
    const socket = new WebSocket(urlOf({ application, path: '/ws' }).replace('http', 'ws'));
    const closed = new Promise<number>((resolve) => {
      socket.onclose = (event) => {
        return resolve(event.code);
      };
    });
    await new Promise<void>((resolve) => {
      socket.onopen = () => {
        return resolve();
      };
    });

    const took = await timed(() => {
      return application.stop();
    });

    const code = await closed;
    expect(code).toBe(1001);
    expect(took).toBeGreaterThanOrEqual(1_300);
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('a signal cuts the connections and closes the datasources before it exits', async () => {
    const application = await start(400);
    const request = Promise.allSettled([fetch(urlOf({ application, path: '/stuck' }))]);
    await Execution.sleep({ duration: { value: 100, unit: DurationUnits.MILLISECOND } });
    const exited = Promise.withResolvers<void>();
    const uninstall = application.installShutdownSignals({
      signals: ['SIGUSR2'],
      exit: (code) => {
        application.events.push(`exit ${code}`);
        exited.resolve();
      },
    });

    process.emit('SIGUSR2');
    await exited.promise;
    uninstall();
    await request;

    expect(application.events).toEqual(['datasources closed', 'exit 0']);
  }, 10_000);

  /** The delay of the forced exit a signal arms. */
  const forcedExitOf = async (application: RESTApplicationProbe) => {
    const exited = Promise.withResolvers<void>();
    const uninstall = application.installShutdownSignals({
      signals: ['SIGUSR2'],
      exit: () => {
        return exited.resolve();
      },
    });
    const armed = spyOn(globalThis, 'setTimeout');

    process.emit('SIGUSR2');
    const delays = armed.mock.calls.map(([, delay]) => {
      return delay;
    });
    armed.mockRestore();
    await exited.promise;
    uninstall();

    return delays;
  };

  for (const row of [
    { shutdownTimeout: undefined, timeoutMs: 26_000 },
    { shutdownTimeout: 60_000, timeoutMs: 71_000 },
    { shutdownTimeout: 2_147_482_647, timeoutMs: 2_147_483_647 },
    { shutdownTimeout: 400, dataSourceCloseTimeoutMs: 6_000, timeoutMs: 7_400 },
    { shutdownTimeout: 400, dataSourceCloseTimeoutMs: 0, timeoutMs: 11_400 },
    { shutdownTimeout: 400, native: 30_000, timeoutMs: 41_000 },
  ]) {
    test(`a signal forces the exit after ${row.timeoutMs} ms | ${JSON.stringify(row)}`, async () => {
      const { shutdownTimeout, dataSourceCloseTimeoutMs, native } = row;
      const application = new RESTApplicationProbe(
        shutdownTimeout,
        dataSourceCloseTimeoutMs === undefined ? {} : { dataSourceCloseTimeoutMs },
      );
      application.init();

      if (native !== undefined) {
        application.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
          native: {
            use: true,
            port: 0,
            shutdownTimeout: native === undefined ? undefined : ms(native),
          },
        });
      }

      const delays = await forcedExitOf(application);

      expect(delays).toContain(row.timeoutMs);
    });
  }

  test('installed before init(), the forced exit still counts the native timeout bound later', async () => {
    const application = new RESTApplicationProbe(400);
    const exited = Promise.withResolvers<void>();
    const uninstall = application.installShutdownSignals({
      signals: ['SIGUSR2'],
      exit: () => {
        return exited.resolve();
      },
    });
    application.init();
    application
      .bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS })
      .toValue({ native: { use: true, port: 0, shutdownTimeout: ms(30_000) } });
    const armed = spyOn(globalThis, 'setTimeout');

    process.emit('SIGUSR2');
    const delays = armed.mock.calls.map(([, delay]) => {
      return delay;
    });
    armed.mockRestore();
    await exited.promise;
    uninstall();

    expect(delays).toContain(41_000);
  });

  for (const { timeoutMs, warns } of [
    { timeoutMs: 15_000, warns: true },
    { timeoutMs: 16_000, warns: true },
    { timeoutMs: 16_001, warns: false },
  ]) {
    test(`a signal with a timeout of ${timeoutMs} ms ${warns ? 'warns' : 'does not warn'}`, async () => {
      const application = new RESTApplicationProbe();
      const exited = Promise.withResolvers<void>();
      const uninstall = application.installShutdownSignals({
        signals: ['SIGUSR2'],
        timeout: ms(timeoutMs),
        exit: () => {
          return exited.resolve();
        },
      });
      application.init();
      const warn = spyOn(Logger.prototype, 'warn');

      process.emit('SIGUSR2');
      await exited.promise;
      const warnings = warn.mock.calls.filter(([message]) => {
        return String(message).includes('timeout');
      });
      warn.mockRestore();
      uninstall();

      expect(
        warnings.map((call) => {
          return call.slice(1);
        }),
      ).toEqual(warns ? [[timeoutMs, 16_000]] : []);
    });
  }

  test('a server that failed to stop is asked again by the next stop()', async () => {
    const application = await start(400);
    const instance = application.getServerInstance();

    if (!instance) {
      throw getError({ message: 'no server' });
    }

    const stop = instance.stop.bind(instance);
    Reflect.set(instance, 'stop', () => {
      return Promise.reject(getError({ message: 'cannot stop' }));
    });
    const [first] = await Promise.allSettled([application.stop()]);
    Reflect.set(instance, 'stop', stop);

    await application.stop();

    expect(first.status).toBe('rejected');
    expect(application.getServerInstance()).toBeUndefined();
  });

  for (const shutdownTimeout of [0, -1, Number.NaN, 2_147_482_648]) {
    test(`${shutdownTimeout} stops the boot`, () => {
      expect(() => {
        return new RESTApplicationProbe(shutdownTimeout);
      }).toThrow('server.shutdownTimeout');
    });
  }
});
