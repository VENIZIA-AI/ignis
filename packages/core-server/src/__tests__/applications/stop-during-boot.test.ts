import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  BaseComponent,
  BootSequence,
  BootSteps,
  CoreBindings,
  inject,
  type IApplicationInfo,
} from '@venizia/ignis-kernel';
import { Logger } from '@venizia/ignis-helpers/winston';
import { describe, expect, spyOn, test } from 'bun:test';

const MOMENTS = [
  'staticConfigure',
  'preConfigure',
  'custom',
  'registerDataSources',
  'component',
  'postConfigure',
] as const;

type TMoment = (typeof MOMENTS)[number];

/** What runs, in the order it can be stopped at. */
const ORDER: ReadonlyArray<string> = [...MOMENTS, 'setupMiddlewares'];

interface IVisitor {
  visit(moment: string): Promise<void>;
}

/** Reads the application by injection, and visits it from `binding()`. */
class ProbeComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE })
    private readonly application: IVisitor,
  ) {
    super({ scope: ProbeComponent.name });
  }

  override async binding() {
    await this.application.visit('component');
  }
}

class StopApplication extends BaseApplication {
  readonly trace: string[] = [];
  stopAt?: TMoment;
  isAwaited = true;

  constructor() {
    super({
      scope: 'StopApplication',
      config: { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: false } },
    });
  }

  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'stop-during-boot', version: '0.0.0', description: 'stop during boot' };
  }

  async visit(moment: string) {
    this.trace.push(moment);

    if (moment !== this.stopAt) {
      return;
    }

    const stopping = this.stop();

    if (this.isAwaited) {
      await stopping;
    }
  }

  override staticConfigure() {
    return this.visit('staticConfigure');
  }

  override async preConfigure() {
    this.component(ProbeComponent);
    await this.visit('preConfigure');
  }

  override async registerDataSources() {
    await this.visit('registerDataSources');
    await super.registerDataSources();
  }

  override postConfigure() {
    return this.visit('postConfigure');
  }

  override setupMiddlewares() {
    return this.visit('setupMiddlewares');
  }

  override async closeDataSources() {
    this.trace.push('close-datasources');
    await super.closeDataSources();
  }

  /** The order of the traced moments: `custom` comes after `preConfigure`, the component after the datasources. */
  protected override getBootSequence() {
    return BootSequence.insertAfter({
      steps: super.getBootSequence(),
      target: BootSteps.PRE_CONFIGURE,
      step: {
        name: 'custom',
        run: () => {
          return this.visit('custom');
        },
      },
    });
  }
}

const create = () => {
  const application = new StopApplication();
  application.init();

  return application;
};

describe('stop() during a boot step', () => {
  for (const moment of MOMENTS) {
    for (const isAwaited of [true, false]) {
      const title = isAwaited ? 'awaited' : 'not awaited';

      test(`in ${moment}, ${title}: no later step runs, and start() rejects`, async () => {
        const application = create();
        application.stopAt = moment;
        application.isAwaited = isAwaited;

        const [outcome] = await Promise.allSettled([application.start()]);
        const ran = application.trace.filter((entry) => {
          return ORDER.includes(entry);
        });

        expect(String(outcome.status === 'rejected' && outcome.reason)).toContain(
          '[StopApplication] stopped before start() completed',
        );
        expect(ran).toEqual(ORDER.slice(0, ORDER.indexOf(moment) + 1));
        expect(application.trace.at(-1)).toBe('close-datasources');
        expect(application.getServerInstance()).toBeUndefined();
      });
    }
  }

  test('a stop() during a step logs that the rest is skipped', async () => {
    const info = spyOn(Logger.prototype, 'info');
    const application = create();
    application.stopAt = 'preConfigure';

    await Promise.allSettled([application.start()]);
    const lines = info.mock.calls.filter(([message]) => {
      return String(message).includes(
        'Stopped during start() | the remaining steps and hooks are skipped',
      );
    });
    info.mockRestore();

    expect(lines).toHaveLength(1);
  });

  test('initialize() without a stop() runs every step', async () => {
    const application = create();

    await application.initialize();

    expect(application.trace).toEqual(ORDER.slice(0, -1));
  });

  test('initialize() after a stop() runs no step', async () => {
    const application = create();
    await application.stop();
    application.trace.length = 0;

    await application.initialize();

    expect(application.trace).toEqual([]);
  });
});
