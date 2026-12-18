import { RESTApplication } from '#src/applications/rest';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/common/index';
import type {
  IDataSourceOpening,
  IDataSourceOpenOptions,
  TAnyDataSourceSchema,
} from '#src/datasources/index';
import { AbstractDataSource, DataSourceOpenModes, DataSourceRoot } from '#src/datasources/index';
import { datasource } from '#src/decorators/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { AbstractLogger } from '@venizia/ignis-helpers';
import { Rejection } from '@venizia/dev-configs/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { BindingKey } from '#src/helpers/inversion/index';

/**
 * `@datasource({ open: { on: 'first-use' } })`: the application starts without opening the datasource, the first
 * call that needs it opens it once (concurrent first calls share that open), a failed open rejects every waiter and
 * leaves nothing half-open, and `close()` closes only what was opened.
 */

/** What each fixture did, in order. */
class Journal {
  static entries: Array<string> = [];

  static reset(): void {
    Journal.entries = [];
  }

  static count(entry: string): number {
    return Journal.entries.filter((candidate) => {
      return candidate === entry;
    }).length;
  }
}

/** A promise the test settles by hand, so an open can be held half-way. */
const gate = () => {
  let release!: () => void;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { opened, release };
};

class OpenControl {
  /** The next opens fail while this is above zero. */
  static failures = 0;
  static hold: { opened: Promise<void>; release: () => void } | undefined;
  static seenOptions: Array<unknown> = [];
  static seenOpenings: Array<unknown> = [];
  /** Called after each clean-up, so a test can wait for the one an abandoned open ends with. */
  static onDiscard: (() => void) | undefined;

  static reset(): void {
    OpenControl.onDiscard = undefined;
    OpenControl.failures = 0;
    OpenControl.hold = undefined;
    OpenControl.seenOptions = [];
    OpenControl.seenOpenings = [];
  }
}

interface ICountingOptions {
  dataDir?: string;
}

abstract class CountingDataSource extends AbstractDataSource<
  ICountingOptions,
  TAnyDataSourceSchema,
  ICountingOptions
> {
  /** Set by the failed `configure()`: what a half-open leaves behind until `discardPartialOpen()` clears it. */
  halfBuilt = false;

  constructor() {
    super({ scope: 'CountingDataSource' });
    this.name = this.constructor.name;
    this.settings = {};
  }

  protected override supportsDeferredOpen(): boolean {
    return true;
  }

  async configure(options?: ICountingOptions, opening?: IDataSourceOpening): Promise<void> {
    Journal.entries.push(`configure:${this.name}`);
    OpenControl.seenOptions.push(options);
    OpenControl.seenOpenings.push(opening);
    this.halfBuilt = true;

    if (OpenControl.hold) {
      await OpenControl.hold.opened;
    }

    if (OpenControl.failures > 0) {
      OpenControl.failures -= 1;

      throw getError({ message: 'engine refused to start' });
    }

    this.halfBuilt = false;
  }

  protected override discardPartialOpen(): void {
    Journal.entries.push(`discard:${this.name}`);
    this.halfBuilt = false;
    OpenControl.onDiscard?.();
  }

  override async close(): Promise<void> {
    await this.settleOpening();
    Journal.entries.push(`close:${this.name}`);
  }
}

@datasource({ open: { on: 'first-use' } })
class LazyDataSource extends CountingDataSource {}

@datasource({ open: { on: 'first-use', timeout: { value: 40, unit: DurationUnits.MILLISECOND } } })
class ShortTimeoutDataSource extends CountingDataSource {}

@datasource({ open: { on: 'start' } })
class EagerDataSource extends CountingDataSource {}

@datasource()
class PlainDataSource extends CountingDataSource {}

/** A family that did not opt in: `first-use` must be refused at boot, not left half-working. */
@datasource({ open: { on: 'first-use' } })
class UnsupportedDataSource extends AbstractDataSource {
  constructor() {
    super({ scope: 'UnsupportedDataSource' });
    this.name = this.constructor.name;
    this.settings = {};
  }

  configure(): void {
    Journal.entries.push(`configure:${this.name}`);
  }
}

/** A client family on the DI-free root (an HTTP client): it never reads `@datasource` metadata itself, and the boot must still refuse `first-use`. */
@datasource({ open: { on: 'first-use' } })
class RootOnlyDataSource extends DataSourceRoot {
  constructor() {
    super({ scope: 'RootOnlyDataSource' });
    this.name = this.constructor.name;
    this.settings = {};
  }

  configure(): void {
    Journal.entries.push(`configure:${this.name}`);
  }
}

class TestApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'open-first-use-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}

  stop(): Promise<void> {
    return this.closeDataSources();
  }
}

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: false },
};

const boot = async (...classes: Array<new () => DataSourceRoot>) => {
  const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });

  for (const dataSourceClass of classes) {
    application.dataSource(dataSourceClass);
  }

  await application.registerDataSources();

  return application;
};

const lazyOf = (application: TestApplication) => {
  return application.get({
    key: BindingKey.build<LazyDataSource>({ key: 'datasources.LazyDataSource' }),
  });
};

beforeEach(() => {
  Journal.reset();
  OpenControl.reset();
});

describe('the application starts without opening a datasource that opens on first use', () => {
  test('configure() does not run at boot, and the datasource says it is not open', async () => {
    const application = await boot(LazyDataSource);

    expect(Journal.count('configure:LazyDataSource')).toBe(0);
    expect(lazyOf(application).isOpenDeferred()).toBe(true);
    expect(lazyOf(application).isOpen()).toBe(false);
    expect(lazyOf(application).getOpenMode()).toBe(DataSourceOpenModes.FIRST_USE);
  });

  test('the default, and an explicit start, are configured at boot as before', async () => {
    await boot(PlainDataSource, EagerDataSource);

    expect(Journal.entries).toEqual(['configure:PlainDataSource', 'configure:EagerDataSource']);
  });

  test('ensureOpen() of a datasource that opens at start resolves at once and opens nothing more', async () => {
    const application = await boot(EagerDataSource);
    const eager = application.get({
      key: BindingKey.build<EagerDataSource>({ key: 'datasources.EagerDataSource' }),
    });

    await eager.ensureOpen();
    await eager.ensureOpen();

    expect(Journal.count('configure:EagerDataSource')).toBe(1);
  });

  test('a family that cannot honour first-use refuses it at boot, naming the datasource', async () => {
    await Rejection.expect({
      task: boot(UnsupportedDataSource),
      message: /UnsupportedDataSource.*first-use.*not supported/,
    });
    expect(Journal.entries).toEqual([]);
  });

  test('a DataSourceRoot family that declares first-use is refused at boot too, not started and ignored', async () => {
    await Rejection.expect({
      task: boot(RootOnlyDataSource),
      message: /RootOnlyDataSource.*first-use.*not supported/,
    });
    expect(Journal.entries).toEqual([]);
  });

  test("an unknown 'open.on' is refused where @datasource is written", () => {
    expect(() => {
      @datasource({ open: { on: 'later' as never } })
      class Misspelt extends CountingDataSource {}

      return Misspelt;
    }).toThrow(/Unknown 'open.on': later/);
  });
});

describe('the first use opens the datasource once', () => {
  test('ensureOpen() runs configure() with the options the boot would have given, and the datasource is open', async () => {
    const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });
    const options: ICountingOptions = { dataDir: 'memory://x' };
    application.dataSource(LazyDataSource, { options });
    await application.registerDataSources();

    await lazyOf(application).ensureOpen();

    expect(Journal.count('configure:LazyDataSource')).toBe(1);
    expect(OpenControl.seenOptions).toEqual([{ dataDir: 'memory://x' }]);
    expect(lazyOf(application).isOpen()).toBe(true);
  });

  test('a second call, after the open, does not open again', async () => {
    const application = await boot(LazyDataSource);

    await lazyOf(application).ensureOpen();
    await lazyOf(application).ensureOpen();

    expect(Journal.count('configure:LazyDataSource')).toBe(1);
  });

  test('concurrent first calls share the one open, and none returns before it ends', async () => {
    const application = await boot(LazyDataSource);
    OpenControl.hold = gate();

    const dataSource = lazyOf(application);
    const settled: Array<number> = [];
    const calls = Array.from({ length: 12 }, async (_unused, index) => {
      await dataSource.ensureOpen();

      return settled.push(index);
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(settled).toEqual([]);
    expect(Journal.count('configure:LazyDataSource')).toBe(1);

    OpenControl.hold.release();
    await Promise.all(calls);

    expect(settled).toHaveLength(12);
    expect(Journal.count('configure:LazyDataSource')).toBe(1);
    expect(dataSource.isOpen()).toBe(true);
  });
});

describe('a failed open', () => {
  test('rejects every waiting call with the same error, undoes the half-open and leaves the datasource closed', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.failures = 1;
    OpenControl.hold = gate();

    const waiting = Array.from({ length: 5 }, () => {
      return dataSource.ensureOpen();
    });
    const outcomes = waiting.map(async (call) => {
      try {
        await call;

        return 'opened';
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    });

    OpenControl.hold.release();

    const results = await Promise.all(outcomes);

    expect(results).toEqual(Array(5).fill('engine refused to start'));
    expect(Journal.count('configure:LazyDataSource')).toBe(1);
    expect(Journal.count('discard:LazyDataSource')).toBe(1);
    expect(dataSource.halfBuilt).toBe(false);
    expect(dataSource.isOpen()).toBe(false);
  });

  test('the next call opens afresh and succeeds', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.failures = 1;

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /engine refused to start/,
    });
    await dataSource.ensureOpen();

    expect(Journal.count('configure:LazyDataSource')).toBe(2);
    expect(dataSource.isOpen()).toBe(true);
  });

  test('two failures in a row are two opens, each undone', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.failures = 2;

    await Rejection.expect({ task: dataSource.ensureOpen(), message: /refused/ });
    await Rejection.expect({ task: dataSource.ensureOpen(), message: /refused/ });
    await dataSource.ensureOpen();

    expect(Journal.count('configure:LazyDataSource')).toBe(3);
    expect(Journal.count('discard:LazyDataSource')).toBe(2);
  });

  test('a clean-up that also fails is logged and never replaces the open error', async () => {
    @datasource({ open: { on: 'first-use' } })
    class BrokenCleanupDataSource extends CountingDataSource {
      protected override discardPartialOpen(): void {
        throw getError({ message: 'clean-up exploded' });
      }
    }

    const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });
    application.dataSource(BrokenCleanupDataSource);
    await application.registerDataSources();
    OpenControl.failures = 1;

    const dataSource = application.get({
      key: BindingKey.build<BrokenCleanupDataSource>({
        key: 'datasources.BrokenCleanupDataSource',
      }),
    });

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /engine refused to start/,
    });
  });
});

describe('stopping', () => {
  test('a datasource that was never opened is closed without opening anything', async () => {
    const application = await boot(LazyDataSource);

    await application.stop();

    expect(Journal.entries).toEqual(['close:LazyDataSource']);
    expect(Journal.count('configure:LazyDataSource')).toBe(0);
  });

  test('a stop during the first use waits for that open, then closes what it built', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.hold = gate();

    const opening = dataSource.ensureOpen();
    const stopping = application.stop();

    await Promise.resolve();
    expect(Journal.count('close:LazyDataSource')).toBe(0);

    OpenControl.hold.release();
    await opening;
    await stopping;

    expect(Journal.entries).toEqual(['configure:LazyDataSource', 'close:LazyDataSource']);
  });

  test('a stop during an open that fails closes nothing it did not build, and does not throw', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.hold = gate();
    OpenControl.failures = 1;

    const opening = dataSource.ensureOpen().catch((error: Error) => {
      return error.message;
    });
    const stopping = application.stop();

    OpenControl.hold.release();

    const message = await opening;
    await stopping;

    expect(message).toBe('engine refused to start');
    expect(Journal.count('discard:LazyDataSource')).toBe(1);
  });

  test('after the stop, a first use is refused instead of reopening the datasource', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);

    await application.stop();

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /The datasource is closed/,
    });
    expect(Journal.count('configure:LazyDataSource')).toBe(0);
    expect(dataSource.isOpen()).toBe(false);
  });

  test('a datasource that was opened reports closed after the stop', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);

    await dataSource.ensureOpen();
    expect(dataSource.isOpen()).toBe(true);

    await application.stop();

    expect(dataSource.isOpen()).toBe(false);
  });
});

describe('the handles configure() is given', () => {
  test('configure() gets an opening object whether the datasource opens at start or on first use', async () => {
    const application = await boot(EagerDataSource, LazyDataSource);

    await lazyOf(application).ensureOpen();

    expect(OpenControl.seenOpenings).toHaveLength(2);

    for (const opening of OpenControl.seenOpenings) {
      expect(opening).toEqual({
        getConnector: expect.any(Function),
        getClient: expect.any(Function),
        beginTransaction: expect.any(Function),
      });
    }
  });

  test('the root family has no connector, client or transaction to hand out, and says so', async () => {
    const application = await boot(LazyDataSource);

    await lazyOf(application).ensureOpen();

    const [opening] = OpenControl.seenOpenings as Array<IDataSourceOpening>;

    expect(() => {
      return opening?.getConnector();
    }).toThrow(/opening.getConnector/);
    expect(() => {
      return opening?.getClient();
    }).toThrow(/opening.getClient/);
    await Rejection.expect({
      task: opening!.beginTransaction(),
      message: /opening.beginTransaction/,
    });
  });
});

describe('the handles exist only as the argument of configure()', () => {
  /** Every string key and every symbol on the datasource and its prototype chain, up to the root class. */
  const reachableKeys = (target: object) => {
    const strings = new Set<string>();
    const symbols: Array<symbol> = [];

    for (
      let level: object | null = target;
      level && level !== Object.prototype;
      level = Object.getPrototypeOf(level)
    ) {
      const ownNames = Object.getOwnPropertyNames(level);

      for (const key of ownNames) {
        strings.add(key);
      }

      symbols.push(...Object.getOwnPropertySymbols(level));
    }

    return { strings, symbols };
  };

  test('there is no public accessor: getOpening is not on the type and not on the object', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);

    // @ts-expect-error the handles are not reachable from outside configure()
    const accessor: unknown = dataSource.getOpening;

    expect(accessor).toBeUndefined();
    expect('getOpening' in dataSource).toBe(false);
  });

  test('the factory of the handles is protected, and the boot key is a symbol nobody can name or forge', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);

    // @ts-expect-error createOpening is protected: only a datasource family reaches it
    const factory: unknown = dataSource.createOpening;

    expect(typeof factory).toBe('function');

    // The boot's key is a symbol the package does not export, made with `Symbol()` and not `Symbol.for()`: the registry cannot forge it.
    const { symbols } = reachableKeys(dataSource);

    expect(symbols.length).toBeGreaterThan(0);

    for (const symbol of symbols) {
      expect(Symbol.keyFor(symbol)).toBeUndefined();
    }
  });

  test('the handles seen by configure() are the only ones a first use ever produces: nothing yields them during the open', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);
    OpenControl.hold = gate();

    const opening = dataSource.ensureOpen();

    // While the open is in flight the public API still refuses: it is gated, never a way to the handles.
    expect(dataSource.isOpen()).toBe(false);
    expect(dataSource.isOpening()).toBe(true);
    expect(Object.keys(dataSource)).not.toContain('getConnector');

    OpenControl.hold.release();
    await opening;

    expect(OpenControl.seenOpenings).toHaveLength(1);
  });

  test('a datasource that opens at start still gets its handles from the boot', async () => {
    await boot(EagerDataSource);

    expect(OpenControl.seenOpenings).toHaveLength(1);
    expect(OpenControl.seenOpenings[0]).toEqual({
      getConnector: expect.any(Function),
      getClient: expect.any(Function),
      beginTransaction: expect.any(Function),
    });
  });
});

describe('isOpen() and the order of the checks', () => {
  test('a datasource that opens at start is open until it is closed', async () => {
    const application = await boot(EagerDataSource);
    const eager = application.get({
      key: BindingKey.build<EagerDataSource>({ key: 'datasources.EagerDataSource' }),
    });

    expect(eager.isOpen()).toBe(true);

    await application.stop();

    expect(eager.isOpen()).toBe(false);
  });

  test('after the stop, a datasource that was opened says it is closed, not "open"', async () => {
    const application = await boot(LazyDataSource);
    const dataSource = lazyOf(application);

    await dataSource.ensureOpen();
    await application.stop();

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /The datasource is closed/,
    });
  });
});

describe('the timeout of the open', () => {
  test('the default is 60 s and a value is read from the decorator', () => {
    expect(new LazyDataSource().getOpenTimeoutMs()).toBe(60_000);
    expect(new ShortTimeoutDataSource().getOpenTimeoutMs()).toBe(40);
  });

  test.each([
    [{ value: -1, unit: DurationUnits.MILLISECOND }],
    [{ value: Number.NaN, unit: DurationUnits.MILLISECOND }],
    [JSON.parse('{ "value": 40, "unit": "fortnight" }')],
    [JSON.parse('"40"')],
  ])('a timeout of %p is refused where @datasource is written', (timeout) => {
    expect(() => {
      @datasource({ open: { on: 'first-use', timeout } })
      class BadTimeout extends CountingDataSource {}

      return BadTimeout;
    }).toThrow(/open.timeout/);
  });

  test('the old timeoutMs key is refused by the types, and the unit is converted', () => {
    // @ts-expect-error timeoutMs was renamed timeout
    const open: IDataSourceOpenOptions = { on: 'first-use', timeoutMs: 40 };

    expect(open.on).toBe('first-use');

    @datasource({ open: { on: 'first-use', timeout: { value: 2, unit: DurationUnits.SECOND } } })
    class TwoSecondTimeout extends CountingDataSource {}

    expect(new TwoSecondTimeout().getOpenTimeoutMs()).toBe(2000);
  });

  test('an open that does not finish rejects every waiter with a named error, and the datasource stays closed', async () => {
    const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });
    application.dataSource(ShortTimeoutDataSource);
    await application.registerDataSources();

    const dataSource = application.get({
      key: BindingKey.build<ShortTimeoutDataSource>({ key: 'datasources.ShortTimeoutDataSource' }),
    });
    OpenControl.hold = gate();

    const outcomes = Array.from({ length: 3 }, async () => {
      try {
        await dataSource.ensureOpen();

        return 'opened';
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    });
    const results = await Promise.all(outcomes);

    for (const message of results) {
      expect(message).toMatch(/did not finish within 40 ms/);
      expect(message).toMatch(/opening argument/);
    }

    expect(dataSource.isOpen()).toBe(false);
    expect(Journal.count('configure:ShortTimeoutDataSource')).toBe(1);

    OpenControl.hold.release();
  });

  test('while the abandoned configure still runs, no second one starts; once it ends, what it built is discarded and the next call opens afresh', async () => {
    const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });
    application.dataSource(ShortTimeoutDataSource);
    await application.registerDataSources();

    const dataSource = application.get({
      key: BindingKey.build<ShortTimeoutDataSource>({ key: 'datasources.ShortTimeoutDataSource' }),
    });
    const hold = gate();
    OpenControl.hold = hold;

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /did not finish/,
    });
    expect(Journal.count('discard:ShortTimeoutDataSource')).toBe(1);

    // The first configure() is still waiting: a second call is refused, and no second configure() starts.
    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /previous open is still running/,
    });
    expect(Journal.count('configure:ShortTimeoutDataSource')).toBe(1);

    // It ends late and succeeds: what it built is discarded, never published.
    hold.release();
    await new Promise((resolve) => {
      return setTimeout(resolve, 20);
    });

    expect(Journal.count('discard:ShortTimeoutDataSource')).toBe(2);
    expect(dataSource.isOpen()).toBe(false);
    expect(dataSource.halfBuilt).toBe(false);

    OpenControl.hold = undefined;
    await dataSource.ensureOpen();

    expect(Journal.count('configure:ShortTimeoutDataSource')).toBe(2);
    expect(dataSource.isOpen()).toBe(true);
  });

  test('a stop during an abandoned open does not wait for it', async () => {
    const application = new TestApplication({ scope: TestApplication.name, config: CONFIGS });
    application.dataSource(ShortTimeoutDataSource);
    await application.registerDataSources();

    const dataSource = application.get({
      key: BindingKey.build<ShortTimeoutDataSource>({ key: 'datasources.ShortTimeoutDataSource' }),
    });
    OpenControl.hold = gate();

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /did not finish/,
    });
    await application.stop();

    expect(Journal.count('close:ShortTimeoutDataSource')).toBe(1);

    OpenControl.hold.release();
  });
});

/** Keeps every `warn` line; `failing` makes each of them throw after it is kept. */
class WarnRecorder extends AbstractLogger {
  readonly warnings: Array<{ message: string; args: unknown[] }> = [];

  constructor(private readonly opts: { failing: boolean } = { failing: false }) {
    super();
  }

  warn(message: string, ...args: unknown[]): void {
    this.warnings.push({ message, args });

    if (this.opts.failing) {
      throw getError({ message: 'the logger failed' });
    }
  }

  debug(): void {}
  info(): void {}
  error(): void {}
  emerg(): void {}
  log(): void {}

  for(): AbstractLogger {
    return this;
  }
}

describe('a configure() that settles after its open timed out', () => {
  const abandon = async (opts: { logger: WarnRecorder; failsLate: boolean }) => {
    const application = await boot(ShortTimeoutDataSource);
    const dataSource = application.get({
      key: BindingKey.build<ShortTimeoutDataSource>({ key: 'datasources.ShortTimeoutDataSource' }),
    });
    dataSource.logger = opts.logger;

    const hold = gate();
    OpenControl.hold = hold;
    OpenControl.failures = opts.failsLate ? 1 : 0;

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /did not finish/,
    });
    expect(opts.logger.warnings).toEqual([]);

    const cleanedUp = gate();
    OpenControl.onDiscard = cleanedUp.release;
    hold.release();
    await cleanedUp.opened;
    // One turn of the loop: the slot of the abandoned open is cleared right after its clean-up.
    await new Promise((resolve) => {
      return setImmediate(resolve);
    });
    OpenControl.hold = undefined;

    return dataSource;
  };

  const expectCleanedAndReusable = async (dataSource: ShortTimeoutDataSource) => {
    expect(Journal.count('discard:ShortTimeoutDataSource')).toBe(2);
    expect(dataSource.halfBuilt).toBe(false);

    await dataSource.ensureOpen();

    expect(dataSource.isOpen()).toBe(true);
  };

  test('a late error is warned once, with the datasource and the error, and the clean-up runs', async () => {
    const logger = new WarnRecorder();
    const dataSource = await abandon({ logger, failsLate: true });

    expect(logger.warnings).toHaveLength(1);
    expect(logger.warnings[0]?.message).toContain('after its timeout');
    expect(logger.warnings[0]?.args).toEqual([
      'ShortTimeoutDataSource',
      expect.objectContaining({ message: 'engine refused to start' }),
    ]);
    await expectCleanedAndReusable(dataSource);
  });

  test('a late success is not warned', async () => {
    const logger = new WarnRecorder();
    const dataSource = await abandon({ logger, failsLate: false });

    expect(logger.warnings).toEqual([]);
    await expectCleanedAndReusable(dataSource);
  });

  test('a logger that throws does not stop the clean-up', async () => {
    const logger = new WarnRecorder({ failing: true });
    const dataSource = await abandon({ logger, failsLate: true });

    expect(logger.warnings).toHaveLength(1);
    await expectCleanedAndReusable(dataSource);
  });

  test.each([
    ['with no timeout', LazyDataSource, 'datasources.LazyDataSource'],
    ['before its timeout', ShortTimeoutDataSource, 'datasources.ShortTimeoutDataSource'],
  ])('an open that fails %s goes to its caller and is not warned', async (_label, type, key) => {
    const application = await boot(type);
    const dataSource = application.get({ key: BindingKey.build<DataSourceRoot>({ key }) });
    const logger = new WarnRecorder();
    dataSource.logger = logger;
    OpenControl.failures = 1;

    await Rejection.expect({
      task: dataSource.ensureOpen(),
      message: /engine refused to start/,
    });

    expect(logger.warnings).toEqual([]);
  });
});
