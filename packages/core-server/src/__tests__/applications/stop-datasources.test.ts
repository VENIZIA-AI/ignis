import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { PGlite } from '@electric-sql/pglite';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import { DurationUnits, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import {
  AbstractDataSource,
  BindingKey,
  BindingNamespaces,
  datasource,
  type IApplicationConfigs,
  type IApplicationInfo,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test';

// A PGlite instance starts a Postgres in WebAssembly. Set only on the files whose tests CI logs showed over the
// threshold: up to 7.9 s here, in a parallel run on a small runner.
setDefaultTimeout(30_000);

@datasource({ driver: PGliteDriver, autoDiscovery: false })
class StopProbeDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor() {
    super({ name: StopProbeDataSource.name, config: {}, schema: {} });
  }

  override async configure(): Promise<void> {
    const client = new PGlite();
    await client.query('SELECT 1');
    this.client = client;
  }

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }
}

class StopApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'stop-app', version: '0.0.0', description: 'Datasource shutdown probe' };
  }

  staticConfigure(): void {}

  preConfigure(): void {
    this.dataSource(StopProbeDataSource);
  }

  postConfigure(): void {}
  setupMiddlewares(): void {}

  getProbeClient(): PGlite {
    return this.get({
      key: BindingKey.build<StopProbeDataSource>({
        namespace: BindingNamespaces.DATASOURCE,
        key: StopProbeDataSource.name,
      }),
    }).getClient();
  }
}

/** A pool whose checked-out client is never released: its `close()` never settles. */
@datasource({ autoDiscovery: false })
class HangingDataSource extends AbstractDataSource {
  constructor() {
    super({ scope: HangingDataSource.name });
    this.name = HangingDataSource.name;
    this.settings = {};
  }

  configure(): void {}

  override close(): Promise<void> {
    return new Promise<void>(() => {});
  }
}

/** The hanging datasource is configured first, so it is also the first one `stop()` closes. */
class HangingFirstApplication extends StopApplication {
  override preConfigure(): void {
    this.dataSource(HangingDataSource);
    super.preConfigure();
  }
}

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: false },
};

const buildApplication = (): StopApplication => {
  const application = new StopApplication({ scope: StopApplication.name, config: CONFIGS });
  application.init();

  return application;
};

describe('stop() closes the datasources the application configured', () => {
  afterEach(() => {
    // PGlite may plant 99 on the host; the runner must never inherit it.
    globalThis.process.exitCode = 0;
  });

  test('after stop() a PGlite datasource client is closed, and the exit status it planted is cleared', async () => {
    const application = buildApplication();
    await application.start();

    const client = application.getProbeClient();
    expect(client.closed).toBe(false);

    globalThis.process.exitCode = 99;
    await application.stop();

    expect(client.closed).toBe(true);
    expect(globalThis.process.exitCode).toBe(0);
  });

  test('a second stop() is harmless', async () => {
    const application = buildApplication();
    await application.start();
    const client = application.getProbeClient();

    await application.stop();
    await application.stop();

    expect(client.closed).toBe(true);
  });

  test('an application that booted without a socket still closes its datasources', async () => {
    const application = buildApplication();
    await application.initialize();
    const client = application.getProbeClient();

    await application.stop();

    expect(client.closed).toBe(true);
  });

  test('a server that fails to close still has its datasources closed, and stop() reports it', async () => {
    const application = buildApplication();
    await application.initialize();
    const client = application.getProbeClient();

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
    expect(client.closed).toBe(true);
  });

  test('a close() that never settles does not hold stop(), and the next datasource still closes', async () => {
    const application = new HangingFirstApplication({
      scope: HangingFirstApplication.name,
      config: {
        ...CONFIGS,
        dataSourceCloseTimeout: { value: 50, unit: DurationUnits.MILLISECOND },
      },
    });
    application.init();
    await application.start();
    const client = application.getProbeClient();

    await application.stop();

    expect(client.closed).toBe(true);
  });

  test.each([-1, Infinity])(
    'a dataSourceCloseTimeout of %p is refused when the application is built, so start() and stop() never meet it',
    (value) => {
      expect(() => {
        return new StopApplication({
          scope: StopApplication.name,
          config: {
            ...CONFIGS,
            dataSourceCloseTimeout: { value, unit: DurationUnits.MILLISECOND },
          },
        });
      }).toThrow(/configs\.dataSourceCloseTimeout/);
    },
  );
});
