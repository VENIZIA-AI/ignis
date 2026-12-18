import 'reflect-metadata';

import { BaseApplication, ServerBootSteps } from '#src/applications/index';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/index';
import { BindingNamespaces } from '@venizia/ignis-kernel';
import { RequestTrackerComponent } from '#src/components/index';
import { BindingKey, BindingScopes } from '@venizia/ignis-kernel';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

/** Records the invocation order of the seven traced lifecycle steps so their relative order is asserted as a whole rather than step by step. Does not cover the full 14-step `getBootSequence()` contract - see `BaseApplication - getBootSequence()` below for that. */
class TraceApplication extends BaseApplication {
  readonly trace: string[] = [];

  /** Rebound to an explicit instance so the trace does not depend on how the container resolves RequestTrackerComponent. */
  override async registerDefaultMiddlewares(): Promise<void> {
    await super.registerDefaultMiddlewares();

    this.bind({
      key: BindingKey.build<unknown>({
        namespace: BindingNamespaces.COMPONENT,
        key: RequestTrackerComponent.name,
      }),
    })
      .toValue(new RequestTrackerComponent(this))
      .setScope(BindingScopes.SINGLETON);
  }

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'trace-app', version: '0.0.0', description: 'Lifecycle trace app' };
  }

  staticConfigure(): void {
    this.trace.push('staticConfigure');
  }

  preConfigure(): void {
    this.trace.push('preConfigure');
  }

  override async registerDataSources(): Promise<void> {
    this.trace.push('registerDataSources');
    await super.registerDataSources();
  }

  override async registerComponents(): Promise<void> {
    this.trace.push('registerComponents');
    await super.registerComponents();
  }

  override async registerControllers(): Promise<void> {
    this.trace.push('registerControllers');
    await super.registerControllers();
  }

  postConfigure(): void {
    this.trace.push('postConfigure');
  }

  setupMiddlewares(): void {
    this.trace.push('setupMiddlewares');
  }
}

const buildConfigs = (opts?: Partial<IApplicationConfigs>): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
    ...opts,
  };
};

describe('BaseApplication - lifecycle order', () => {
  let application: TraceApplication | undefined;

  afterEach(async () => {
    await application?.stop();
    application = undefined;
  });

  test('the 7 traced steps run in order, exactly once each', async () => {
    application = new TraceApplication({ scope: 'TraceApplication', config: buildConfigs() });
    application.init();

    const hooked: string[] = [];
    application.registerPostStartHook({
      identifier: 'trace-hook',
      hook: () => {
        hooked.push('executePostStartHooks');
      },
    });

    await application.start();

    expect(application.trace).toEqual([
      'staticConfigure',
      'preConfigure',
      'registerDataSources',
      'registerComponents',
      'registerControllers',
      'postConfigure',
      'setupMiddlewares',
    ]);
    expect(hooked).toEqual(['executePostStartHooks']);
  });

  test('a throwing lifecycle step aborts start() and leaves NO server listening', async () => {
    class BrokenApplication extends TraceApplication {
      override preConfigure(): void {
        throw getError({ message: 'preConfigure exploded' });
      }
    }

    application = new BrokenApplication({ scope: 'BrokenApplication', config: buildConfigs() });
    application.init();

    let startResult: unknown;

    try {
      await application.start();
    } catch (error) {
      startResult = error;
    }

    expect(String(startResult)).toContain('preConfigure exploded');
    expect(application.getServerInstance()).toBeUndefined();
    expect(application.trace).toEqual(['staticConfigure']);
  });
});

describe('BaseApplication - getBootSequence()', () => {
  test('ServerBootSteps validates every name the sequence uses, kernel ones included', () => {
    const application = new TraceApplication({
      scope: 'BootStepsApplication',
      config: buildConfigs(),
    });

    const stepNames = application['getBootSequence']().map((step) => {
      return step.name;
    });

    expect(ServerBootSteps.values()).toHaveLength(16);
    expect(
      stepNames.every((name) => {
        return ServerBootSteps.isValid(name);
      }),
    ).toBe(true);
    expect(ServerBootSteps.isValid('not-a-step')).toBe(false);
  });

  test('composes the documented 16-step order: kernel base + core-server splices, in order', () => {
    const application = new TraceApplication({
      scope: 'BootSequenceApplication',
      config: buildConfigs(),
    });

    const stepNames = application['getBootSequence']().map((step) => {
      return step.name;
    });

    expect(stepNames).toEqual([
      'printStartUpInfo',
      'validateEnvs',
      'registerDefaultMiddlewares',
      'staticConfigure',
      'registerArtifacts',
      'preConfigure',
      'hydrateSecrets',
      'registerConfigurations',
      'registerDataSources',
      'registerComponents',
      'registerContributedDataSources',
      'wireSecretRotatables',
      'registerControllers',
      'postConfigure',
      'verifyBindings',
      'validateScopeFilterSupport',
    ]);
  });

  /** The name list above cannot tell a live `run` from an emptied one, so this subclass traces the two core-server-only steps no lifecycle hook already covers. */
  class StepBodyApplication extends TraceApplication {
    protected override validateEnvs(): void {
      this.trace.push('validateEnvs');
      super.validateEnvs();
    }

    protected override validateScopeFilterSupport(): void {
      this.trace.push('validateScopeFilterSupport');
      super.validateScopeFilterSupport();
    }
  }

  test('initialize() RUNS validateEnvs first and validateScopeFilterSupport last, around the traced hooks', async () => {
    const application = new StepBodyApplication({
      scope: 'StepBodyApplication',
      config: buildConfigs(),
    });
    application.init();

    await application.initialize();

    expect(application.trace).toEqual([
      'validateEnvs',
      'staticConfigure',
      'preConfigure',
      'registerDataSources',
      'registerComponents',
      'registerControllers',
      'postConfigure',
      'validateScopeFilterSupport',
    ]);
  });
});

describe('BaseApplication - post-start hooks', () => {
  let application: TraceApplication | undefined;

  afterEach(async () => {
    await application?.stop();
    application = undefined;
  });

  test('one throwing hook does NOT skip the remaining hooks, and start() still reports it', async () => {
    application = new TraceApplication({ scope: 'HookApplication', config: buildConfigs() });
    application.init();

    const executed: string[] = [];
    application.registerPostStartHook({
      identifier: 'first',
      hook: () => {
        executed.push('first');
      },
    });
    application.registerPostStartHook({
      identifier: 'exploding',
      hook: () => {
        throw getError({ message: 'hook exploded' });
      },
    });
    application.registerPostStartHook({
      identifier: 'third',
      hook: async () => {
        await Promise.resolve();
        executed.push('third');
      },
    });

    let startResult: unknown;

    try {
      await application.start();
    } catch (error) {
      startResult = error;
    }

    expect(executed).toEqual(['first', 'third']);
    expect(startResult).toBeInstanceOf(Error);
    expect(String(startResult)).toContain('exploding');
    expect(application.getServerInstance()).toBeDefined();
  });
});

describe('BaseApplication - stop()', () => {
  test("stop() awaits the server's stop() instead of resolving early", async () => {
    const application = new TraceApplication({
      scope: 'StopApplication',
      config: buildConfigs(),
    });

    let isStopped = false;
    const instance = {
      stop: () => {
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            isStopped = true;
            resolve();
          }, 10);
        });
      },
    };

    Reflect.set(application, 'serverInstance', instance);

    await application.stop();

    expect(isStopped).toBe(true);
    expect(application.getServerInstance()).toBeUndefined();
  });

  test('a stop() failure rejects stop() instead of being swallowed', async () => {
    const application = new TraceApplication({
      scope: 'StopApplication',
      config: buildConfigs(),
    });

    Reflect.set(application, 'serverInstance', {
      stop: () => {
        return Promise.reject(getError({ message: 'server was not running' }));
      },
    });

    let stopResult: unknown;

    try {
      await application.stop();
    } catch (error) {
      stopResult = error;
    }

    expect(String(stopResult)).toContain('server was not running');
  });

  test('stop() on a never-started application is a no-op', async () => {
    const application = new TraceApplication({
      scope: 'StopApplication',
      config: buildConfigs(),
    });

    await application.stop();
    expect(application.getServerInstance()).toBeUndefined();
  });
});

describe('BaseApplication - server port resolution', () => {
  let application: TraceApplication | undefined;
  const originalPort = process.env.PORT;
  const originalAppEnvPort = process.env.APP_ENV_SERVER_PORT;

  beforeEach(() => {
    delete process.env.PORT;
    delete process.env.APP_ENV_SERVER_PORT;
  });

  afterEach(async () => {
    await application?.stop();
    application = undefined;

    process.env.PORT = originalPort;
    process.env.APP_ENV_SERVER_PORT = originalAppEnvPort;

    if (originalPort === undefined) {
      delete process.env.PORT;
    }

    if (originalAppEnvPort === undefined) {
      delete process.env.APP_ENV_SERVER_PORT;
    }
  });

  test('config port 0 ("ask the OS") is honoured, not replaced by the 3000 default', () => {
    application = new TraceApplication({ scope: 'PortApplication', config: buildConfigs() });
    expect(application.getServerPort()).toBe(0);
  });

  test('PORT=0 from the environment is honoured, not replaced by the 3000 default', () => {
    process.env.PORT = '0';
    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });
    expect(application.getServerPort()).toBe(0);
  });

  test('a NaN config port (Number(undefined)) falls through to the env, then to the default', () => {
    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: Number(undefined) }),
    });
    expect(application.getServerPort()).toBe(3000);

    process.env.APP_ENV_SERVER_PORT = '4567';
    const withEnv = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: Number(undefined) }),
    });
    expect(withEnv.getServerPort()).toBe(4567);
  });

  test('a non-numeric env port is ignored rather than collapsing to 0', () => {
    process.env.PORT = 'not-a-port';
    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });
    expect(application.getServerPort()).toBe(3000);
  });

  // One variable per case above never exercises the fallback between them: an unusable PORT must
  // not shadow a usable APP_ENV_SERVER_PORT.
  test('an invalid PORT falls through to a valid APP_ENV_SERVER_PORT', () => {
    process.env.PORT = 'abc';
    process.env.APP_ENV_SERVER_PORT = '8080';

    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });

    expect(application.getServerPort()).toBe(8080);
  });

  // Docker's legacy container links export PORT as a full URL. It is truthy, it is not a port, and
  // it is the everyday shape of this bug in production.
  test('the Docker legacy-link PORT form falls through to APP_ENV_SERVER_PORT', () => {
    process.env.PORT = 'tcp://172.17.0.5:8080';
    process.env.APP_ENV_SERVER_PORT = '8080';

    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });

    expect(application.getServerPort()).toBe(8080);
  });

  test('a valid PORT still wins over APP_ENV_SERVER_PORT', () => {
    process.env.PORT = '5001';
    process.env.APP_ENV_SERVER_PORT = '8080';

    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });

    expect(application.getServerPort()).toBe(5001);
  });

  test('two unusable env ports fall through to the default', () => {
    process.env.PORT = 'abc';
    process.env.APP_ENV_SERVER_PORT = '99999';

    application = new TraceApplication({
      scope: 'PortApplication',
      config: buildConfigs({ port: undefined }),
    });

    expect(application.getServerPort()).toBe(3000);
  });

  test('after starting on port 0, getServerPort() reports the OS-assigned port', async () => {
    application = new TraceApplication({ scope: 'PortApplication', config: buildConfigs() });
    application.init();
    await application.start();

    const port = application.getServerPort();
    expect(port).toBeGreaterThan(0);
    expect(port).not.toBe(3000);
    expect(application.getServerAddress()).toBe(`127.0.0.1:${port}`);

    const response = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
  });
});

describe('BaseApplication - bootChecks.binding.allowManual', () => {
  class Stray {}

  /** The server sequence must keep the kernel's wrapped hooks, or the check silently never fires for a server application. */
  class HandRegisteringApplication extends TraceApplication {
    override preConfigure(): void {
      super.preConfigure();
      this.service(Stray);
    }
  }

  test('false: a hand registration inside preConfigure fails the server boot and names the hook', async () => {
    const application = new HandRegisteringApplication({
      scope: 'HandRegisteringApplication',
      config: buildConfigs({
        artifacts: { services: [] },
        bootChecks: { binding: { doVerify: false, allowManual: false, allowOverride: true } },
      }),
    });
    application.init();

    let failure: unknown;

    try {
      await application.initialize();
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toContain("'Stray' is registered by hand inside preConfigure()");
    expect(String(failure)).toContain("'bootChecks.binding.allowManual' is false");
  });
});
