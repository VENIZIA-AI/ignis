import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { DurationUnits, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, ExecutionModes, getError } from '@venizia/ignis-helpers/core';
import { CoreBindings, type IApplicationInfo, inject } from '@venizia/ignis-kernel';
import { heapStats } from 'bun:jsc';
import { describe, expect, test } from 'bun:test';
import { streamSSE } from 'hono/streaming';
import { setTimeout as delay } from 'node:timers/promises';
import { timed } from '../helpers/timed.ts';

/** A handler's dependency: it reads the signal by injection, with no reference to the application. */
class DrainService {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL })
    readonly shutdownSignal: AbortSignal,
  ) {}
}

class DrainApplication extends BaseApplication {
  abortedInHook?: boolean;
  constructor() {
    super({
      scope: 'DrainApplication',
      config: {
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: false },
        server: {
          idleTimeout: { value: 60, unit: DurationUnits.SECOND },
          shutdownTimeout: { value: 5_000, unit: DurationUnits.MILLISECOND },
        },
      },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'shutdown-signal', version: '0.0.0', description: 'shutdown signal' };
  }

  override staticConfigure() {}

  override preConfigure() {
    this.service(DrainService);
    this.registerPostStopHook({
      identifier: 'probe.order',
      hook: () => {
        this.abortedInHook = this.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted;
      },
    });
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/events', (context) => {
      const { shutdownSignal } = this.get({ target: DrainService });

      return streamSSE(context, async (stream) => {
        await stream.writeSSE({ event: 'ready', data: '' });
        const done = AbortSignal.any([shutdownSignal, context.req.raw.signal]);
        await new Promise<void>((resolve) => {
          return done.addEventListener('abort', () => {
            return resolve();
          });
        });

        if (shutdownSignal.aborted) {
          await stream.writeSSE({ event: 'reconnect', data: '' });
        }
      });
    });
    this.getServer().get('/ticks', (context) => {
      const { shutdownSignal } = this.get({ target: DrainService });

      return streamSSE(context, async (stream) => {
        const done = AbortSignal.any([shutdownSignal, context.req.raw.signal]);

        for (let tick = 0; tick < 3; tick += 1) {
          await stream.writeSSE({ data: String(tick) });
          await delay(1, undefined, { signal: done });
        }
      });
    });
    this.getServer().get('/slow', async (context) => {
      await Execution.sleep({ duration: { value: 300, unit: DurationUnits.MILLISECOND } });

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

const urlOf = (opts: { application: DrainApplication; path: string }) => {
  return `http://127.0.0.1:${opts.application.getServerPort()}${opts.path}`;
};

const signalOf = (application: DrainApplication) => {
  return application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL });
};

describe('the application shutdown signal', () => {
  test('an event stream sends a last event and ends, long before the limit', async () => {
    const application = await start();
    const response = await fetch(urlOf({ application, path: '/events' }));
    const body = response.text();
    await Execution.sleep({ duration: { value: 100, unit: DurationUnits.MILLISECOND } });

    const took = await timed(() => {
      return application.stop();
    });

    const text = await body;
    expect(text).toContain('event: reconnect');
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('the signal is aborted before the post-stop hooks run', async () => {
    const application = await start();

    await application.stop();

    expect(application.abortedInHook).toBe(true);
  });

  test('a stream that ends by itself keeps no signal alive until the application stops', async () => {
    const application = await start();

    const readTicks = async (count: number) => {
      for (let index = 0; index < count; index += 1) {
        const response = await fetch(urlOf({ application, path: '/ticks' }));
        await response.text();
      }
    };

    const signalsAlive = async () => {
      await Execution.sleep({ duration: { value: 50, unit: DurationUnits.MILLISECOND } });
      Bun.gc(true);

      return heapStats().objectTypeCounts.AbortSignal ?? 0;
    };

    await readTicks(50);
    const before = await signalsAlive();
    await readTicks(400);
    const after = await signalsAlive();
    await application.stop();

    expect(after - before).toBeLessThan(100);
  }, 20_000);

  for (const path of ['stop', 'stopServer'] as const) {
    test(`${path}() aborts the signal before the port begins to close`, async () => {
      const application = await start();
      const instance = application.getServerInstance();

      if (!instance) {
        throw getError({ message: 'no server' });
      }

      const order: string[] = [];
      const close = instance.stop.bind(instance);
      Reflect.set(instance, 'stop', (isForced?: boolean) => {
        order.push('port');

        return close(isForced);
      });
      signalOf(application).addEventListener('abort', () => {
        return order.push('signal');
      });

      await application[path]();

      expect(order).toEqual(['signal', 'port']);
    });
  }

  test('a request that ends in time answers, and reads the signal aborted', async () => {
    const application = await start();
    const request = fetch(urlOf({ application, path: '/slow' }));
    await Execution.sleep({ duration: { value: 100, unit: DurationUnits.MILLISECOND } });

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
      fetch: (request, server) => {
        return server.upgrade(request, { data: undefined }) ? undefined : new Response('no');
      },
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

    socket.onmessage = (event) => {
      return received.push(String(event.data));
    };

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
    expect(received).toEqual(['reconnect']);
    expect(code).toBe(1000);
    expect(took).toBeLessThan(2_000);
  }, 10_000);

  test('stop() of an application never started aborts it, once', async () => {
    const application = new DrainApplication();
    application.init();
    const signal = signalOf(application);
    let aborts = 0;
    signal.addEventListener('abort', () => {
      return (aborts += 1);
    });
    expect(signal.aborted).toBe(false);

    await application.stop();
    await application.stop();

    expect(signal.aborted).toBe(true);
    expect(aborts).toBe(1);
  });

  test('a listener does not inherit the frame stop() was called in', async () => {
    const application = await start();
    const frames: unknown[] = [];
    signalOf(application).addEventListener('abort', () => {
      return frames.push(Execution.current());
    });

    await Execution.run({
      mode: ExecutionModes.SYSTEM,
      reason: 'stop',
      task: () => {
        return application.stop();
      },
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
