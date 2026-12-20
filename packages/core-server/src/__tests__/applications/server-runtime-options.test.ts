import 'reflect-metadata';

import { ServerApplication } from '#src/applications/index';
import type { IServerApplicationConfigs } from '#src/applications/index';
import { DurationUnits, SizeUnits, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

class RuntimeOptionsApplication extends ServerApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return {
      name: 'runtime-options-app',
      version: '0.0.0',
      description: 'Bun.serve options probe',
    };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
  override async initialize(): Promise<void> {}

  /** The protected resolver, exposed so the test reads exactly what `Bun.serve` receives. */
  readRuntimeOptions(): { idleTimeout?: number; maxRequestBodySize?: number } {
    return this.getServerRuntimeOptions();
  }
}

const buildApplication = (opts?: Partial<IServerApplicationConfigs>): RuntimeOptionsApplication => {
  return new RuntimeOptionsApplication({
    scope: RuntimeOptionsApplication.name,
    config: { path: { base: '/', isStrict: false }, ...opts },
  });
};

describe('ServerApplication - configs.server (Bun.serve options)', () => {
  test('absent: nothing is passed, so Bun keeps its own defaults', () => {
    expect(buildApplication().readRuntimeOptions()).toEqual({});
  });

  test('both keys set: both reach Bun.serve unchanged', () => {
    const application = buildApplication({
      server: {
        idleTimeout: { value: 60, unit: DurationUnits.SECOND },
        maxRequestBodySize: { value: 50, unit: SizeUnits.MEGABYTE },
      },
    });

    expect(application.readRuntimeOptions()).toEqual({
      idleTimeout: 60,
      maxRequestBodySize: 50 * 1024 * 1024,
    });
  });

  test('maxRequestBodySize accepts any unit and reaches Bun.serve in bytes', () => {
    const application = buildApplication({
      server: { maxRequestBodySize: { value: 1.5, unit: SizeUnits.KILOBYTE } },
    });

    expect(application.readRuntimeOptions()).toEqual({ maxRequestBodySize: 1536 });
  });

  test('a malformed maxRequestBodySize is refused, naming the option', () => {
    for (const bad of [
      50 * 1024 * 1024,
      { value: 5, unit: 'mb' },
      { value: -1, unit: SizeUnits.BYTE },
      null,
    ]) {
      const application = buildApplication({
        server: { maxRequestBodySize: Reflect.get(Object({ bad }), 'bad') },
      });

      expect(() => {
        return application.readRuntimeOptions();
      }).toThrow(/configs\.server\.maxRequestBodySize/);
    }
  });

  test('one key set: the other is omitted rather than passed as undefined', () => {
    const options = buildApplication({
      server: { idleTimeout: { value: 60, unit: DurationUnits.SECOND } },
    }).readRuntimeOptions();

    expect(options).toEqual({ idleTimeout: 60 });
    expect(Object.keys(options)).toEqual(['idleTimeout']);
  });

  test('a real Bun server starts with the option applied', async () => {
    const application = buildApplication({
      port: 0,
      server: { idleTimeout: { value: 60, unit: DurationUnits.SECOND } },
    });
    application.init();

    await application.start();
    const instance = application.getServerInstance<ReturnType<typeof Bun.serve>>();

    try {
      expect(instance).toBeDefined();
      expect(instance?.port).toBeGreaterThan(0);
    } finally {
      await application.stop();
    }
  });
});
