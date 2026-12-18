import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, getError } from '@venizia/ignis-helpers/core';
import { CoreBindings, type IApplicationInfo } from '@venizia/ignis-kernel';
import { describe, expect, spyOn, test } from 'bun:test';
import { streamSSE } from 'hono/streaming';
import { DurationUnits } from '@venizia/ignis-helpers/common';

class RestartApplication extends BaseApplication {
  readonly trace: string[] = [];

  duringBoot?: () => Promise<unknown>;
  failNextClose?: Error;

  constructor() {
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
    await this.duringBoot?.();
  }

  override postConfigure() {}

  override setupMiddlewares() {
    this.getServer().get('/events', (context) => {
      return streamSSE(context, async (stream) => {
        await stream.writeSSE({ event: 'ready', data: '' });
      });
    });
  }

  override startBunModule() {
    this.trace.push('serve');

    return super.startBunModule();
  }

  override async closeDataSources() {
    const failure = this.failNextClose;

    if (failure) {
      this.failNextClose = undefined;
      throw failure;
    }

    this.trace.push('close-datasources');
    await super.closeDataSources();
  }
}

const create = () => {
  const application = new RestartApplication();
  application.init();

  return application;
};

const REFUSAL = '[RestartApplication] cannot start again after stop() | create a new application';

const INTERRUPTED = '[RestartApplication] stopped before start() completed';

const rejectionOf = async (task: Promise<unknown>) => {
  const [outcome] = await Promise.allSettled([task]);

  if (outcome.status === 'fulfilled') {
    throw getError({ message: 'expected a rejection' });
  }

  return outcome.reason;
};

/** A post-stop hook that waits for the test: it reports when it starts and ends when released. */
const gate = () => {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();

  const hook = async () => {
    entered.resolve();
    await released.promise;
  };

  return {
    hook,
    entered: entered.promise,
    release: () => {
      return released.resolve();
    },
  };
};

/** Holds `preConfigure` of an application until released. */
const heldBoot = () => {
  const application = create();
  const boot = gate();
  application.duringBoot = boot.hook;

  return { application, boot };
};

const closerOf = (application: RestartApplication, name: string) => {
  application.registerPostStopHook({
    identifier: name,
    hook: () => {
      application.trace.push(name);
    },
  });
};

describe('start() after stop()', () => {
  for (const { title, arrange } of [
    {
      title: 'after a stop()',
      arrange: async (application: RestartApplication) => {
        await application.start();
        await application.stop();
      },
    },
    {
      title: 'on an application stopped before it ever started',
      arrange: (application: RestartApplication) => {
        return application.stop();
      },
    },
    {
      title: 'while stop() runs',
      arrange: async (application: RestartApplication) => {
        const held = gate();
        application.registerPostStopHook({ identifier: 'probe.held', hook: held.hook });
        await application.start();
        const stopping = application.stop();
        await held.entered;

        return () => {
          held.release();

          return stopping;
        };
      },
    },
    {
      title: 'after a stop() that failed',
      arrange: async (application: RestartApplication) => {
        await application.start();
        const instance = application.getServerInstance();

        if (!instance) {
          throw getError({ message: 'no server' });
        }

        const failing = spyOn(instance, 'stop').mockRejectedValueOnce(
          getError({ message: 'cannot stop' }),
        );
        await rejectionOf(application.stop());
        failing.mockRestore();
        await instance.stop(true);
      },
    },
  ]) {
    test(`is refused ${title}, before anything runs`, async () => {
      const application = create();
      const finish = await arrange(application);
      const before = [...application.trace];
      const serving = application.getServerInstance();

      const error = await rejectionOf(application.start());

      expect(String(error)).toContain(REFUSAL);
      expect(application.trace).toEqual(before);
      expect(application.getServerInstance()).toBe(serving);
      await (typeof finish === 'function' ? finish() : application.stop());
    });
  }

  test('a start() that fails without a stop() rejects with its own error and runs no post-stop hook', async () => {
    const application = create();
    const failure = getError({ message: 'boot broke' });

    application.duringBoot = () => {
      return Promise.reject(failure);
    };

    closerOf(application, 'closer');

    const error = await rejectionOf(application.start());

    expect(error).toBe(failure);
    expect(application.trace).toEqual(['boot']);
  });

  test('a new application in the same process serves, with a signal that is not aborted', async () => {
    const first = create();
    await first.start();
    await first.stop();
    const second = create();
    await second.start();

    const response = await fetch(`http://127.0.0.1:${second.getServerPort()}/events`);
    const body = await response.text();
    const isAborted = second.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted;
    await second.stop();

    expect(body).toContain('event: ready');
    expect(isAborted).toBe(false);
  });
});

describe('stop() before start() completed', () => {
  test('during the boot: start() rejects, no server opens, and what registered late is closed once', async () => {
    const { application, boot } = heldBoot();
    const starting = rejectionOf(application.start());
    await boot.entered;
    await application.stop();
    closerOf(application, 'late');
    application.trace.length = 0;
    boot.release();

    const error = await starting;
    await application.stop();

    expect(String(error)).toContain(INTERRUPTED);
    expect(application.getServerInstance()).toBeUndefined();
    expect(application.trace).toEqual(['late', 'close-datasources', 'close-datasources']);
  });

  test('during the boot, with that stop() still running: the datasources close after its hooks', async () => {
    const { application, boot } = heldBoot();
    const held = gate();
    application.registerPostStopHook({
      identifier: 'probe.held',
      hook: async () => {
        await held.hook();
        application.trace.push('held-done');
      },
    });
    const starting = rejectionOf(application.start());
    await boot.entered;
    const stopping = application.stop();
    await held.entered;
    application.trace.length = 0;
    boot.release();
    held.release();
    await stopping;
    await starting;

    expect(application.trace.slice(0, 2)).toEqual(['held-done', 'close-datasources']);
  });

  test('during a post-start hook: the hooks not begun are skipped and start() rejects', async () => {
    const application = create();
    const first = gate();
    application.registerPostStartHook({ identifier: 'probe.first', hook: first.hook });
    application.registerPostStartHook({
      identifier: 'probe.next',
      hook: () => {
        application.trace.push('next');
      },
    });
    const starting = rejectionOf(application.start());
    await first.entered;
    await application.stop();
    first.release();

    const error = await starting;

    expect(String(error)).toContain(INTERRUPTED);
    expect(application.trace).not.toContain('next');
    expect(application.getServerInstance()).toBeUndefined();
  });

  test('awaited inside a post-start hook: it returns, then start() rejects', async () => {
    const application = create();
    application.registerPostStartHook({
      identifier: 'probe.inside',
      hook: async () => {
        await application.stop();
        application.trace.push('stop-returned');
      },
    });

    const error = await rejectionOf(application.start());

    expect(String(error)).toContain(INTERRUPTED);
    expect(application.trace).toContain('stop-returned');
  });

  test('a post-start hook that fails because of the stop is the cause', async () => {
    const application = create();
    const failure = getError({ message: 'the server is gone' });
    application.registerPostStartHook({
      identifier: 'probe.failing',
      hook: async () => {
        await application.stop();
        throw failure;
      },
    });

    const error = await rejectionOf(application.start());

    expect(String(error)).toContain(INTERRUPTED);
    expect(String(error instanceof Error && error.cause)).toContain('the server is gone');
  });

  test('a stop() that fails is the cause, and nothing is left unhandled', async () => {
    const { application, boot } = heldBoot();
    const failure = getError({ message: 'cannot close' });
    const unhandled: unknown[] = [];

    const listener = (reason: unknown) => {
      return unhandled.push(reason);
    };

    process.on('unhandledRejection', listener);
    const starting = rejectionOf(application.start());
    await boot.entered;
    application.failNextClose = failure;
    const stopped = await rejectionOf(application.stop());
    boot.release();

    const error = await starting;
    await Execution.sleep({ duration: { value: 20, unit: DurationUnits.MILLISECOND } });
    process.off('unhandledRejection', listener);

    expect(stopped).toBe(failure);
    expect(String(error)).toContain(INTERRUPTED);
    expect(error instanceof Error && error.cause).toBe(failure);
    expect(unhandled).toEqual([]);
  });
});

describe('stop() more than once', () => {
  test('called by the first post-stop hook before it awaits, it is the same stop', async () => {
    const application = create();
    const held = gate();
    const nested: Array<Promise<void>> = [];
    application.registerPostStopHook({
      identifier: 'probe.nested',
      hook: async () => {
        nested.push(application.stop());
        await held.hook();
        application.trace.push('hook-done');
      },
    });
    await application.start();
    application.trace.length = 0;
    const stopping = application.stop();
    await held.entered;
    held.release();
    await stopping;

    expect(nested[0]).toBe(stopping);
    expect(application.trace).toEqual(['hook-done', 'close-datasources']);
  });

  test('an interrupted start() does not run an override of stop() again', async () => {
    const { application, boot } = heldBoot();
    const stop = application.stop.bind(application);
    const calls = spyOn(application, 'stop').mockImplementation(stop);
    const starting = rejectionOf(application.start());
    await boot.entered;
    await application.stop();
    boot.release();
    await starting;

    expect(calls).toHaveBeenCalledTimes(1);
  });

  test('calls at the same time share one stop', async () => {
    const application = create();
    closerOf(application, 'closer');
    await application.start();
    application.trace.length = 0;

    await Promise.all([application.stop(), application.stop()]);

    expect(application.trace).toEqual(['closer', 'close-datasources']);
  });

  test('a post-stop hook runs once; one registered since runs at the next stop()', async () => {
    const application = create();
    closerOf(application, 'closer');
    await application.start();
    await application.stop();
    closerOf(application, 'since');
    application.trace.length = 0;

    await application.stop();

    expect(application.trace).toEqual(['since', 'close-datasources']);
  });

  test('a post-stop hook that fails does not stop the others, and is not run again', async () => {
    const application = create();
    application.registerPostStopHook({
      identifier: 'probe.failing',
      hook: () => {
        application.trace.push('failing');
        throw getError({ message: 'hook broke' });
      },
    });
    closerOf(application, 'closer');
    await application.start();
    application.trace.length = 0;

    await application.stop();
    await application.stop();

    expect(application.trace).toEqual([
      'failing',
      'closer',
      'close-datasources',
      'close-datasources',
    ]);
  });
});
