import { RESTApplication } from '#src/applications/rest';
import { Rejection } from '@venizia/dev-configs/testing';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/common/index';
import { AbstractDataSource, DataSourceCloseDefaults } from '#src/datasources/index';
import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { beforeEach, describe, expect, test } from 'bun:test';
import { ProbeDataSource } from '../support/artifact-fixtures.ts';
import { RecordingLogger } from '../support/recording-logger.ts';

/** What each fixture did, in order, across the whole application. */
class DataSourceJournal {
  static entries: string[] = [];

  static reset(): void {
    DataSourceJournal.entries = [];
  }
}

class StoppableApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'close-datasources-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}

  /** `closeDataSources` is protected - each host calls it from its own `stop()`, as this one does. */
  stop(): Promise<void> {
    return this.closeDataSources();
  }
}

abstract class JournalDataSource extends AbstractDataSource {
  constructor() {
    super({ scope: 'JournalDataSource' });
    this.name = this.constructor.name;
    this.settings = {};
    DataSourceJournal.entries.push(`construct:${this.name}`);
  }

  configure(): void {
    DataSourceJournal.entries.push(`configure:${this.name}`);
  }
}

class OrdersDataSource extends JournalDataSource {
  override async close(): Promise<void> {
    DataSourceJournal.entries.push(`close:${this.name}`);
  }
}

class BrokenDataSource extends JournalDataSource {
  override async close(): Promise<void> {
    DataSourceJournal.entries.push(`close:${this.name}`);
    throw getError({ message: 'pool refused to end' });
  }
}

/** Keeps the root `close()`. */
class PlainDataSource extends JournalDataSource {}

class AuditDataSource extends JournalDataSource {
  override async close(): Promise<void> {
    DataSourceJournal.entries.push(`close:${this.name}`);
  }
}

/** A pool whose checked-out client is never released: its `end()` never settles. */
class HangingDataSource extends JournalDataSource {
  override close(): Promise<void> {
    DataSourceJournal.entries.push(`close:${this.name}`);

    return new Promise<void>(() => {});
  }
}

const buildConfigs = (opts?: { dataSourceCloseTimeout?: IDuration }): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
    ...opts,
  };
};

const buildApplication = (opts?: { dataSourceCloseTimeout?: IDuration }): StoppableApplication => {
  return new StoppableApplication({
    scope: StoppableApplication.name,
    config: buildConfigs(opts),
  });
};

describe('RESTApplication.closeDataSources', () => {
  beforeEach(() => {
    DataSourceJournal.reset();
  });

  test('closes every datasource the boot configured, and one failure does not stop the rest', async () => {
    const application = buildApplication();
    application.dataSource(OrdersDataSource);
    application.dataSource(BrokenDataSource);
    application.dataSource(AuditDataSource);
    await application.registerDataSources();

    await application.stop();

    expect(
      DataSourceJournal.entries.filter((entry) => {
        return entry.startsWith('close:');
      }),
    ).toEqual(['close:OrdersDataSource', 'close:BrokenDataSource', 'close:AuditDataSource']);
  });

  test('a datasource that was registered but never configured is not even constructed', async () => {
    const application = buildApplication();
    application.dataSource(OrdersDataSource);

    await application.stop();

    expect(DataSourceJournal.entries).toEqual([]);
  });

  test('a datasource with no close() is skipped, the others still close', async () => {
    const application = buildApplication();
    application.dataSource(ProbeDataSource);
    application.dataSource(OrdersDataSource);
    await application.registerDataSources();

    await application.stop();

    expect(DataSourceJournal.entries).toContain('close:OrdersDataSource');
  });

  test('stopping twice is harmless', async () => {
    const application = buildApplication();
    application.dataSource(OrdersDataSource);
    await application.registerDataSources();

    await application.stop();
    await application.stop();

    expect(
      DataSourceJournal.entries.filter((entry) => {
        return entry.startsWith('close:');
      }).length,
    ).toBe(2);
  });

  test('the engine-neutral root has nothing to release', async () => {
    const plainDataSource = new PlainDataSource();
    const result = await plainDataSource.close();
    expect(result).toBeUndefined();
  });

  test.each([2 ** 31, 0])(
    'a timeout of %p ms waits for close() without a limit and logs no failure',
    async (value) => {
      const application = buildApplication({
        dataSourceCloseTimeout: { value, unit: DurationUnits.MILLISECOND },
      });
      const logger = new RecordingLogger();
      application.logger = logger;
      application.dataSource(OrdersDataSource);
      await application.registerDataSources();

      await application.stop();

      expect(
        logger.calls.filter((call) => {
          return call.message.startsWith('Closed datasource');
        }),
      ).toHaveLength(1);
      expect(
        logger.calls.filter((call) => {
          return (
            call.message.startsWith('Failed to close') || call.message.startsWith('Close timed out')
          );
        }),
      ).toEqual([]);
    },
  );

  test.each([-1, Infinity])(
    'a timeout of %p ms is refused when the application stops',
    async (value) => {
      const application = buildApplication({
        dataSourceCloseTimeout: { value, unit: DurationUnits.MILLISECOND },
      });
      application.dataSource(OrdersDataSource);
      await application.registerDataSources();

      await Rejection.expect({ task: application.stop(), message: /dataSourceCloseTimeout/ });
    },
  );

  test('the old dataSourceCloseTimeoutMs key is refused by the types', () => {
    // @ts-expect-error dataSourceCloseTimeoutMs was renamed dataSourceCloseTimeout
    const configs: IApplicationConfigs = { ...buildConfigs(), dataSourceCloseTimeoutMs: 50 };

    expect(configs.port).toBe(0);
  });

  test('the default close timeout is still 10 s', () => {
    expect(DurationMultipliers.toMilliseconds(DataSourceCloseDefaults.TIMEOUT)).toBe(10_000);
  });

  test('a close() that never settles is given up on, and the next datasource still closes', async () => {
    const application = buildApplication({
      dataSourceCloseTimeout: { value: 50, unit: DurationUnits.MILLISECOND },
    });
    const logger = new RecordingLogger();
    application.logger = logger;
    application.dataSource(HangingDataSource);
    application.dataSource(OrdersDataSource);
    await application.registerDataSources();

    await application.stop();

    expect(
      DataSourceJournal.entries.filter((entry) => {
        return entry.startsWith('close:');
      }),
    ).toEqual(['close:HangingDataSource', 'close:OrdersDataSource']);
    expect(
      logger.calls
        .filter((call) => {
          return call.message.startsWith('Close timed out');
        })
        .map((call) => {
          return { level: call.level, key: call.args[0], timeoutMs: call.args[1] };
        }),
    ).toEqual([{ level: 'error', key: 'datasources.HangingDataSource', timeoutMs: 50 }]);
    expect(
      logger.calls
        .filter((call) => {
          return call.message.startsWith('Closed datasource');
        })
        .map((call) => {
          return call.args[0];
        }),
    ).toEqual(['datasources.OrdersDataSource']);
  });
});
