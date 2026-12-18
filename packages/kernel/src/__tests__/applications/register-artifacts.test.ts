import { RESTApplication } from '#src/applications/rest';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/common/index';
import { BaseComponent } from '#src/components/index';
import type { IDataSource } from '#src/datasources/index';
import { component, provide, service } from '#src/decorators/index';
import type { IBaseRepository } from '#src/repositories/index';
import type { IService } from '#src/services/index';
import { BindingNamespaces } from '#src/common/bindings';
import { BindingScopes } from '#src/helpers/inversion/index';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { ProbeDataSource, ProbeRepository } from '../support/artifact-fixtures.ts';
import { BindingKey } from '#src/helpers/inversion/index';

class RecordingApplication extends RESTApplication {
  readonly calls: string[] = [];
  runMode = 'startup';

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'register-artifacts-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
  override async initialize(): Promise<void> {}

  override dataSource<Base extends IDataSource>(target: TClass<Base>) {
    this.calls.push(`dataSource:${target.name}`);

    return super.dataSource(target);
  }

  override component<Base extends BaseComponent>(target: TClass<Base>) {
    this.calls.push(`component:${target.name}`);

    return super.component(target);
  }

  override repository<Base extends IBaseRepository>(target: TClass<Base>) {
    this.calls.push(`repository:${target.name}`);

    return super.repository(target);
  }

  override service<Base extends IService>(target: TClass<Base>) {
    this.calls.push(`service:${target.name}`);

    return super.service(target);
  }

  override controller<Base>(target: TClass<Base>) {
    this.calls.push(`controller:${target.name}`);

    return super.controller(target);
  }
}

const buildConfigs = (): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
  };
};

const buildApplication = () => {
  return new RecordingApplication({ scope: RecordingApplication.name, config: buildConfigs() });
};

class Cmp extends BaseComponent {
  constructor() {
    super({ scope: Cmp.name });
  }

  override binding(): TValueOrPromise<void> {}
}

class Svc {}

class Ctl {}

describe('RESTApplication.registerArtifacts', () => {
  test('registers every kind in dependency order regardless of the order the index lists them', async () => {
    const application = buildApplication();

    await application.registerArtifacts({
      controllers: [Ctl],
      services: [Svc],
      repositories: [ProbeRepository],
      components: [Cmp],
      dataSources: [ProbeDataSource],
    });

    expect(application.calls).toEqual([
      'dataSource:ProbeDataSource',
      'component:Cmp',
      'repository:ProbeRepository',
      'service:Svc',
      'controller:Ctl',
    ]);
  });

  test('accepts nested arrays of indexes and registers them as one, in dependency order', async () => {
    const application = buildApplication();

    await application.registerArtifacts([
      [{ services: [Svc] }],
      { dataSources: [ProbeDataSource] },
      [{ controllers: [Ctl] }],
    ]);

    expect(application.calls).toEqual([
      'dataSource:ProbeDataSource',
      'service:Svc',
      'controller:Ctl',
    ]);
  });

  test('when: false skips the class; when reads the live application and may be async', async () => {
    @service<RecordingApplication>({
      when: ({ application }) => {
        return application.runMode !== 'migrate';
      },
    })
    class OnlyOutsideMigrate {}
    @service<RecordingApplication>({
      when: async ({ application }) => {
        return application.runMode === 'migrate';
      },
    })
    class OnlyInMigrate {}
    const application = buildApplication();
    application.runMode = 'migrate';

    await application.registerArtifacts({ services: [OnlyOutsideMigrate, OnlyInMigrate, Svc] });

    expect(application.calls).toEqual(['service:OnlyInMigrate', 'service:Svc']);
  });

  test('order sorts within a kind; ties keep index order', async () => {
    @service({ order: -1 })
    class First {}
    @service({ order: 10 })
    class Last {}
    class Middle {}
    class AlsoMiddle {}
    const application = buildApplication();

    await application.registerArtifacts({ services: [Last, Middle, AlsoMiddle, First] });

    expect(application.calls).toEqual([
      'service:First',
      'service:Middle',
      'service:AlsoMiddle',
      'service:Last',
    ]);
  });

  test('@provide methods on a component bind lazy providers before the next kind registers', async () => {
    @component()
    class OptionsComponent extends BaseComponent {
      static built = 0;

      constructor() {
        super({ scope: OptionsComponent.name });
      }

      @provide({ key: BindingKey.build<unknown>({ key: 'options.greeting' }) })
      greeting(): { text: string } {
        OptionsComponent.built += 1;

        return { text: 'hello' };
      }

      @provide({
        key: BindingKey.build<unknown>({ key: 'options.stamp' }),
        scope: BindingScopes.TRANSIENT,
      })
      stamp(): { at: number } {
        return { at: performance.now() };
      }

      override binding(): TValueOrPromise<void> {}
    }
    const application = buildApplication();

    await application.registerArtifacts({ components: [OptionsComponent] });

    expect(OptionsComponent.built).toBe(0);
    expect(
      application.get({ key: BindingKey.build<{ text: string }>({ key: 'options.greeting' }) }),
    ).toEqual({
      text: 'hello',
    });
    expect(
      application.get({ key: BindingKey.build<{ text: string }>({ key: 'options.greeting' }) }),
    ).toBe(
      application.get({ key: BindingKey.build<{ text: string }>({ key: 'options.greeting' }) }),
    );
    expect(OptionsComponent.built).toBe(1);
    expect(
      application.get({ key: BindingKey.build<{ at: number }>({ key: 'options.stamp' }) }),
    ).not.toBe(
      application.get({ key: BindingKey.build<{ at: number }>({ key: 'options.stamp' }) }),
    );
  });

  test('a manual registration made before the index keeps its position', async () => {
    const application = buildApplication();
    class First {}
    class Second {}

    application.controller(First);
    await application.registerArtifacts({ controllers: [Second, First] });

    expect(
      application.findByTag({ tag: BindingNamespaces.CONTROLLER }).map((binding) => {
        return String(binding.key);
      }),
    ).toEqual([`${BindingNamespaces.CONTROLLER}.First`, `${BindingNamespaces.CONTROLLER}.Second`]);
  });
});
