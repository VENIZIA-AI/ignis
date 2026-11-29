import 'reflect-metadata';

import { BaseApplication } from '@/base/applications';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, getError } from '@venizia/ignis-helpers/core';
import { CoreBindings, type IApplicationInfo } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { streamSSE } from 'hono/streaming';

class RestartApplication extends BaseApplication {
  readonly trace: string[] = [];

  constructor(private readonly bootMs = 0) {
    super({
      scope: 'RestartApplication',
      config: { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: false } },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'start-after-stop', version: '0.0.0', description: 'start after stop' };
  }

  override staticConfigure() {}

  override async preConfigure() {
    this.trace.push('boot');
    this.registerPostStartHook({
      identifier: 'probe.start',
      hook: () => {
        this.trace.push('post-start');
      },
    });
    await Execution.sleep({ ms: this.bootMs });
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/events', (context) =>
      streamSSE(context, async (stream) => {
        await stream.writeSSE({ event: 'ready', data: '' });
      }),
    );
  }

  override async closeDataSources() {
    this.trace.push('close-datasources');
    await super.closeDataSources();
  }
}

const create = (bootMs?: number) => {
  const application = new RestartApplication(bootMs);
  application.init();

  return application;
};

const REFUSAL = '[RestartApplication] cannot start again after stop() | create a new application';

describe('start() after stop()', () => {
  test('is refused, and nothing runs again', async () => {
    const application = create();
    await application.start();
    await application.stop();
    const before = [...application.trace];

    const [outcome] = await Promise.allSettled([application.start()]);

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(REFUSAL);
    expect(application.trace).toEqual(before);
    expect(application.getServerInstance()).toBeUndefined();
  });

  test('is refused on an application that was stopped before it ever started', async () => {
    const application = create();
    await application.stop();

    const [outcome] = await Promise.allSettled([application.start()]);

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(REFUSAL);
    expect(application.trace).toEqual(['close-datasources']);
    expect(application.getServerInstance()).toBeUndefined();
  });

  test('is refused while stop() still runs', async () => {
    const application = create();
    application.registerPostStopHook({
      identifier: 'probe.slow',
      hook: () => Execution.sleep({ ms: 100 }),
    });
    await application.start();
    const stopping = application.stop();

    const [outcome] = await Promise.allSettled([application.start()]);
    await stopping;

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(REFUSAL);
  });

  test('is refused after a stop() that failed', async () => {
    const application = create();
    await application.start();
    const instance = application.getServerInstance();

    if (!instance) {
      throw getError({ message: 'no server' });
    }

    const stop = instance.stop.bind(instance);
    Reflect.set(instance, 'stop', () => Promise.reject(getError({ message: 'cannot stop' })));
    const [first] = await Promise.allSettled([application.stop()]);

    const [outcome] = await Promise.allSettled([application.start()]);
    Reflect.set(instance, 'stop', stop);
    await application.stop();

    expect(first.status).toBe('rejected');
    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(REFUSAL);
  });

  test('stop() while start() boots: start() rejects, no server opens, the datasources close', async () => {
    const application = create(100);
    const starting = Promise.allSettled([application.start()]);
    await Execution.sleep({ ms: 20 });
    await application.stop();
    application.trace.length = 0;

    const [outcome] = await starting;
    const server = application.getServerInstance();
    await server?.stop(true);

    expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(REFUSAL);
    expect(server).toBeUndefined();
    expect(application.trace).toEqual(['close-datasources']);
  });

  test('a new application in the same process serves, with a signal that is not aborted', async () => {
    const first = create();
    await first.start();
    await first.stop();
    const second = create();
    await second.start();

    const response = await fetch(`http://127.0.0.1:${second.getServerPort()}/events`);
    const body = await response.text();
    const signal = second.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL });
    const isAborted = signal.aborted;
    await second.stop();

    expect(body).toContain('event: ready');
    expect(isAborted).toBe(false);
  });
});
