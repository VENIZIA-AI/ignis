import 'reflect-metadata';

import { BaseApplication } from '@/base/applications';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution } from '@venizia/ignis-helpers/core';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { describe, expect, spyOn, test } from 'bun:test';

/** A REST application with a request that never ends. */
class RestApplicationProbe extends BaseApplication {
  readonly events: string[] = [];
  hook: () => Promise<void> = async () => {};

  constructor(shutdownTimeout?: number) {
    super({
      scope: 'RestApplicationProbe',
      config: {
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: false },
        server: {
          idleTimeout: 60,
          ...(shutdownTimeout === undefined ? {} : { shutdownTimeout }),
        },
      },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'shutdown-timeout', version: '0.0.0', description: 'shutdown timeout' };
  }

  override staticConfigure() {}

  override preConfigure() {
    this.registerPostStopHook({ identifier: 'probe.hook', hook: () => this.hook() });
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/stuck', () => new Promise<Response>(() => {}));
    this.getServer().get('/ping', (context) => context.text('pong'));
  }

  protected override async closeDataSources() {
    this.events.push('datasources closed');
    await super.closeDataSources();
  }
}

const start = async (shutdownTimeout?: number) => {
  const application = new RestApplicationProbe(shutdownTimeout);
  application.init();
  await application.start();

  return application;
};

const urlOf = (opts: { application: RestApplicationProbe; path: string }) =>
  `http://127.0.0.1:${opts.application.getServerPort()}${opts.path}`;

const timed = async (task: () => Promise<unknown>) => {
  const startedAt = performance.now();
  await task();

  return performance.now() - startedAt;
};

describe('server.shutdownTimeout', () => {
  test('a REST application sets it: a stuck request is cut a second after it', async () => {
    const application = await start(400);
    const request = Promise.allSettled([fetch(urlOf({ application, path: '/stuck' }))]);
    await Execution.sleep({ ms: 100 });

    const took = await timed(() => application.stop());

    expect(took).toBeGreaterThanOrEqual(1_300);
    expect(took).toBeLessThan(2_000);
    const [result] = await request;
    expect(result.status).toBe('rejected');
  }, 10_000);

  test('is 15 s unless set, so a stuck request is cut after 16 s', async () => {
    const application = await start();
    const request = Promise.allSettled([fetch(urlOf({ application, path: '/stuck' }))]);
    await Execution.sleep({ ms: 100 });

    const took = await timed(() => application.stop());

    expect(took).toBeGreaterThanOrEqual(15_700);
    expect(took).toBeLessThan(17_000);
    await request;
  }, 30_000);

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
      fetch: (request, server) =>
        server.upgrade(request, { data: undefined }) ? undefined : new Response('no'),
      websocket: { message: () => {} },
    });
    const socket = new WebSocket(urlOf({ application, path: '/ws' }).replace('http', 'ws'));
    const closed = new Promise<number>((resolve) => {
      socket.onclose = (event) => resolve(event.code);
    });
    await new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });

    const took = await timed(() => application.stop());

    const code = await closed;
    expect(code).toBe(1001);
    expect(took).toBeGreaterThanOrEqual(1_300);
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('a signal cuts the connections and closes the datasources before it exits', async () => {
    const application = await start(400);
    const request = Promise.allSettled([fetch(urlOf({ application, path: '/stuck' }))]);
    await Execution.sleep({ ms: 100 });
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

  for (const { shutdownTimeout, timeoutMs } of [
    { shutdownTimeout: undefined, timeoutMs: 20_000 },
    { shutdownTimeout: 60_000, timeoutMs: 65_000 },
    { shutdownTimeout: 2_147_482_647, timeoutMs: 2_147_483_647 },
  ]) {
    test(`a signal forces the exit after ${timeoutMs} ms with shutdownTimeout ${shutdownTimeout}`, async () => {
      const application = new RestApplicationProbe(shutdownTimeout);
      application.init();
      const exited = Promise.withResolvers<void>();
      const uninstall = application.installShutdownSignals({
        signals: ['SIGUSR2'],
        exit: () => exited.resolve(),
      });
      const armed = spyOn(globalThis, 'setTimeout');

      process.emit('SIGUSR2');
      const delays = armed.mock.calls.map(([, delay]) => delay);
      armed.mockRestore();
      await exited.promise;
      uninstall();

      expect(delays).toContain(timeoutMs);
    });
  }

  for (const shutdownTimeout of [0, -1, 1.5, Number.NaN, 2_147_482_648]) {
    test(`${shutdownTimeout} stops the boot`, () => {
      expect(() => new RestApplicationProbe(shutdownTimeout)).toThrow('server.shutdownTimeout');
    });
  }
});
