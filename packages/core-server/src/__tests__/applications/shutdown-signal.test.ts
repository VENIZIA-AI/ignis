import 'reflect-metadata';

import { BaseApplication } from '@/base/applications';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';
import { CoreBindings, inject, type IApplicationInfo } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { streamSSE } from 'hono/streaming';

/** A handler's dependency: it reads the signal by injection, with no reference to the application. */
class DrainService {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL })
    readonly shutdownSignal: AbortSignal,
  ) {}
}

class DrainApplication extends BaseApplication {
  constructor() {
    super({
      scope: 'DrainApplication',
      config: {
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: false },
        server: { idleTimeout: 60, shutdownTimeout: 5_000 },
      },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'shutdown-signal', version: '0.0.0', description: 'shutdown signal' };
  }

  override staticConfigure() {}

  override preConfigure() {
    this.service(DrainService);
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/events', (context) => {
      const { shutdownSignal } = this.get({ target: DrainService });

      return streamSSE(context, async (stream) => {
        await stream.writeSSE({ event: 'ready', data: '' });
        const done = AbortSignal.any([shutdownSignal, context.req.raw.signal]);
        await new Promise<void>((resolve) => done.addEventListener('abort', () => resolve()));

        if (shutdownSignal.aborted) {
          await stream.writeSSE({ event: 'reconnect', data: '' });
        }
      });
    });
    this.getServer().get('/slow', async (context) => {
      await Execution.sleep({ ms: 300 });

      return context.text(String(this.get({ target: DrainService }).shutdownSignal.aborted));
    });
  }
}

const start = async () => {
  const application = new DrainApplication();
  application.init();
  await application.start();

  return application;
};

const urlOf = (opts: { application: DrainApplication; path: string }) =>
  `http://127.0.0.1:${opts.application.getServerPort()}${opts.path}`;

const signalOf = (application: DrainApplication) =>
  application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL });

const timed = async (task: () => Promise<unknown>) => {
  const startedAt = performance.now();
  await task();

  return performance.now() - startedAt;
};

describe('the application shutdown signal', () => {
  test('an event stream sends a last event and ends, long before the limit', async () => {
    const application = await start();
    const response = await fetch(urlOf({ application, path: '/events' }));
    const body = response.text();
    await Execution.sleep({ ms: 100 });

    const took = await timed(() => application.stop());

    const text = await body;
    expect(text).toContain('event: reconnect');
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('a request that ends in time answers, and reads the signal aborted', async () => {
    const application = await start();
    const request = fetch(urlOf({ application, path: '/slow' }));
    await Execution.sleep({ ms: 100 });

    await application.stop();

    const response = await request;
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toBe('true');
  });

  test('a WebSocket handler is told while its socket is still open', async () => {
    const application = await start();
    const { shutdownSignal } = application.get({ target: DrainService });
    application.getServerInstance()?.reload({
      fetch: (request, server) =>
        server.upgrade(request, { data: undefined }) ? undefined : new Response('no'),
      websocket: {
        message: () => {},
        open: (socket) => {
          shutdownSignal.addEventListener('abort', () => {
            socket.send('reconnect');
            socket.close(1000);
          });
        },
      },
    });
    const socket = new WebSocket(urlOf({ application, path: '/ws' }).replace('http', 'ws'));
    const received: string[] = [];
    socket.onmessage = (event) => received.push(String(event.data));
    const closed = new Promise<number>((resolve) => {
      socket.onclose = (event) => resolve(event.code);
    });
    await new Promise<void>((resolve) => {
      socket.onopen = () => resolve();
    });

    const took = await timed(() => application.stop());

    const code = await closed;
    expect(received).toEqual(['reconnect']);
    expect(code).toBe(1000);
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('stop() of an application never started aborts it, once', async () => {
    const application = new DrainApplication();
    application.init();
    const signal = signalOf(application);
    let aborts = 0;
    signal.addEventListener('abort', () => (aborts += 1));
    expect(signal.aborted).toBe(false);

    await application.stop();
    await application.stop();

    expect(signal.aborted).toBe(true);
    expect(aborts).toBe(1);
  });

  test('a listener does not inherit the frame stop() was called in', async () => {
    const application = await start();
    const frames: unknown[] = [];
    signalOf(application).addEventListener('abort', () => frames.push(Execution.current()));

    await Execution.run({
      mode: ExecutionModes.SYSTEM,
      reason: 'stop',
      task: () => application.stop(),
    });

    expect(frames).toEqual([{ mode: ExecutionModes.SCOPED, values: {} }]);
  });

  test('each application has its own', async () => {
    const first = await start();
    const second = await start();

    await first.stop();

    expect(signalOf(first).aborted).toBe(true);
    expect(signalOf(second).aborted).toBe(false);
    await second.stop();
  });
});
