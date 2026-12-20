import type { IApplicationInfo } from '#src/applications/common/index';
import { RESTApplication } from '#src/applications/rest';
import { BaseComponent } from '#src/components/index';
import { BaseConfiguration } from '#src/configurations/index';
import { configuration, provide, service } from '#src/decorators/index';
import { BindingKey } from '#src/helpers/inversion/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { ArtifactIsolation } from '../support/artifact-isolation.ts';

class TestApplication extends RESTApplication {
  readonly executionLog: string[] = [];

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'config-test-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

const buildApp = () => {
  return new TestApplication({
    scope: TestApplication.name,
    config: { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: false } },
  });
};

ArtifactIsolation.install();

describe('@configuration ordering and topological sort', () => {
  test('executes diamond dependencies in topological order with name tie-breaking', async () => {
    const app = buildApp();

    @configuration()
    class ConfigA extends BaseConfiguration {
      override setup() {
        app.executionLog.push('ConfigA');
      }
    }

    @configuration({ after: [ConfigA] })
    class ConfigC extends BaseConfiguration {
      override setup() {
        app.executionLog.push('ConfigC');
      }
    }

    @configuration({ after: [ConfigA] })
    class ConfigB extends BaseConfiguration {
      override setup() {
        app.executionLog.push('ConfigB');
      }
    }

    @configuration({ after: [ConfigB, ConfigC] })
    class ConfigD extends BaseConfiguration {
      override setup() {
        app.executionLog.push('ConfigD');
      }
    }

    // Pass shuffled order in artifacts
    await app.registerArtifacts({
      configurations: [ConfigD, ConfigC, ConfigA, ConfigB],
    });

    await app.initialize();

    // ConfigA must run first. ConfigB and ConfigC both depend on ConfigA.
    // Sibling tie-breaker: 'ConfigB'.localeCompare('ConfigC') < 0, so ConfigB before ConfigC.
    // ConfigD depends on both, so ConfigD must be last.
    expect(app.executionLog).toEqual(['ConfigA', 'ConfigB', 'ConfigC', 'ConfigD']);
  });

  test('detects dependency cycles and throws', async () => {
    const app = buildApp();

    class CycleA extends BaseConfiguration {}
    class CycleB extends BaseConfiguration {}

    // Attach metadata with circular dependencies
    configuration({ after: [CycleB] })(CycleA);
    configuration({ after: [CycleA] })(CycleB);

    return expect(
      app.registerArtifacts({
        configurations: [CycleA, CycleB],
      }),
    ).rejects.toThrow(/Dependency cycle detected in configurations: CycleA, CycleB/);
  });

  test('throws when an unregistered configuration is declared in after', async () => {
    const app = buildApp();

    class GhostConfig extends BaseConfiguration {}

    @configuration({ after: [GhostConfig] })
    class DependentConfig extends BaseConfiguration {}

    return expect(
      app.registerArtifacts({
        configurations: [DependentConfig],
      }),
    ).rejects.toThrow(/Declared 'after' dependency 'GhostConfig' is not registered/);
  });
});

describe('a configuration class that does not extend BaseConfiguration', () => {
  test('listed by hand it starts, and its @provide value resolves', async () => {
    const app = buildApp();

    @configuration()
    class PlainConfig {
      @provide({ key: BindingKey.build<unknown>({ key: 'configurations.plainValue' }) })
      value(): string {
        return 'plain';
      }
    }

    await app.registerArtifacts({ configurations: [PlainConfig] });
    await app.initialize();

    expect(app.get({ key: BindingKey.build<string>({ key: 'configurations.plainValue' }) })).toBe(
      'plain',
    );
  });

  test('a class with neither @configuration() nor configure() is refused, naming the class', () => {
    const app = buildApp();

    class UndecoratedEmpty {}

    return expect(app.registerArtifacts({ configurations: [UndecoratedEmpty] })).rejects.toThrow(
      /'UndecoratedEmpty' is not a configuration/,
    );
  });

  test('a @service() class without configure() is refused, not bound as a configuration', () => {
    const app = buildApp();

    @service()
    class ListedService {}

    return expect(app.registerArtifacts({ configurations: [ListedService] })).rejects.toThrow(
      /'ListedService' is not a configuration/,
    );
  });

  test('an undecorated BaseConfiguration subclass still runs', async () => {
    const app = buildApp();

    class UndecoratedBase extends BaseConfiguration {
      override setup() {
        app.executionLog.push('UndecoratedBase');
      }
    }

    await app.registerArtifacts({ configurations: [UndecoratedBase] });
    await app.initialize();

    expect(app.executionLog).toEqual(['UndecoratedBase']);
  });

  test('after sorts plain classes', async () => {
    const app = buildApp();

    @configuration()
    class PlainFirst {
      configure() {
        app.executionLog.push('PlainFirst');
      }
    }

    @configuration({ after: [PlainFirst] })
    class PlainSecond {
      configure() {
        app.executionLog.push('PlainSecond');
      }
    }

    await app.registerArtifacts({ configurations: [PlainSecond, PlainFirst] });
    await app.initialize();

    expect(app.executionLog).toEqual(['PlainFirst', 'PlainSecond']);
  });
});

describe('configuration @provide and options pass-through to components', () => {
  test('@configuration binds @provide keys and can provide values for components', async () => {
    const app = buildApp();

    @configuration()
    class FeatureConfig extends BaseConfiguration {
      @provide({ key: BindingKey.build<unknown>({ key: 'configurations.apiKey' }) })
      apiKey(): string {
        return 'secret-api-key-123';
      }
    }

    await app.registerArtifacts({
      configurations: [FeatureConfig],
    });

    await app.initialize();
    expect(app.get({ key: BindingKey.build<string>({ key: 'configurations.apiKey' }) })).toBe(
      'secret-api-key-123',
    );
  });

  test('application.component receives strongly-typed options and passes them to configure()', async () => {
    const app = buildApp();
    interface IMailOptions {
      provider: string;
      apiKey: string;
    }

    let receivedOptions: IMailOptions | undefined;

    class MailComponent extends BaseComponent<IMailOptions> {
      constructor() {
        super({ scope: MailComponent.name });
      }

      override binding() {}

      override configure(opts?: IMailOptions): Promise<void> {
        receivedOptions = opts;

        return super.configure(opts);
      }
    }

    app.component(MailComponent, {
      options: {
        provider: 'amazon-ses',
        apiKey: 'ses-key-456',
      },
    });

    await app.initialize();

    expect(receivedOptions).toEqual({
      provider: 'amazon-ses',
      apiKey: 'ses-key-456',
    });
  });

  test('binding() reads the options without the component overriding configure()', async () => {
    const app = buildApp();
    interface IMailOptions {
      provider: string;
    }

    let seenInBinding: IMailOptions | undefined;

    /** No `configure` override: a component should not have to reimplement option capture. */
    class MailComponent extends BaseComponent<IMailOptions> {
      constructor() {
        super({ scope: MailComponent.name });
      }

      override binding() {
        seenInBinding = this.options;
      }
    }

    app.component(MailComponent, { options: { provider: 'amazon-ses' } });
    await app.initialize();

    expect(seenInBinding).toEqual({ provider: 'amazon-ses' });
  });

  test('component registered with no options receives undefined without error', async () => {
    const app = buildApp();
    let configured = false;

    class EmptyOptionsComponent extends BaseComponent {
      constructor() {
        super({ scope: EmptyOptionsComponent.name });
      }

      override binding() {}
      override configure(opts?: object): Promise<void> {
        expect(opts).toBeUndefined();
        configured = true;

        return super.configure(opts);
      }
    }

    app.component(EmptyOptionsComponent);
    await app.initialize();

    expect(configured).toBe(true);
  });
});
