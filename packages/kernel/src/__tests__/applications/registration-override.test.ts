import { RESTApplication } from '#src/applications/rest';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/common/index';
import { BaseComponent } from '#src/components/index';
import { service } from '#src/decorators/index';
import type { TMixinOpts } from '#src/mixins/common/index';
import { BindingNamespaces } from '#src/common/bindings';
import { BindingScopes, BindingValueTypes } from '#src/helpers/inversion/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { ProbeDataSource, ProbeRepository } from '../support/artifact-fixtures.ts';
import { BindingKey } from '#src/helpers/inversion/index';

class ConcreteRESTApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'registration-override-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
  override async initialize(): Promise<void> {}
}

class ProbeComponent extends BaseComponent {
  override binding(): TValueOrPromise<void> {}
}

class OtherProbeComponent extends BaseComponent {
  override binding(): TValueOrPromise<void> {}
}

/** The guard reads only the derived key, so one bare class stands in for controller and service; repository and datasource use the typed fixtures. */
class Probe {}

class OtherProbe {}

const buildConfigs = (): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
  };
};

const buildApplication = (): ConcreteRESTApplication => {
  return new ConcreteRESTApplication({
    scope: ConcreteRESTApplication.name,
    config: buildConfigs(),
  });
};

interface IRegistrationMethodCase {
  caller: string;
  key: string;
  register: (opts: { application: ConcreteRESTApplication; options?: TMixinOpts }) => unknown;
}

/** One row per registration method. The guard is a per-method call, so a row per method is the only shape that notices when ONE of them drops it. */
const REGISTRATION_METHODS: IRegistrationMethodCase[] = [
  {
    caller: 'component',
    key: `${BindingNamespaces.COMPONENT}.${ProbeComponent.name}`,
    register: ({ application, options }) => {
      return application.component(ProbeComponent, options);
    },
  },
  {
    caller: 'controller',
    key: `${BindingNamespaces.CONTROLLER}.${Probe.name}`,
    register: ({ application, options }) => {
      return application.controller(Probe, options);
    },
  },
  {
    caller: 'service',
    key: `${BindingNamespaces.SERVICE}.${Probe.name}`,
    register: ({ application, options }) => {
      return application.service(Probe, options);
    },
  },
  {
    caller: 'repository',
    key: `${BindingNamespaces.REPOSITORY}.${ProbeRepository.name}`,
    register: ({ application, options }) => {
      return application.repository(ProbeRepository, options);
    },
  },
  {
    caller: 'dataSource',
    key: `${BindingNamespaces.DATASOURCE}.${ProbeDataSource.name}`,
    register: ({ application, options }) => {
      return application.dataSource(ProbeDataSource, options);
    },
  },
];

describe('registration collision guard - allowOverride, on every registration method', () => {
  for (const { caller, key, register } of REGISTRATION_METHODS) {
    describe(`${caller}()`, () => {
      test('registering the same class twice does not throw by default (matches bind() overwrite behavior)', () => {
        const application = buildApplication();

        expect(() => {
          return register({ application });
        }).not.toThrow();
        expect(() => {
          return register({ application });
        }).not.toThrow();
      });

      test('a genuine collision under allowOverride: false throws, and the message names the method', () => {
        const application = buildApplication();
        register({ application });

        expect(() => {
          return register({ application, options: { allowOverride: false } });
        }).toThrow(`[${caller}] Binding key already registered: '${key}'`);
      });

      test('allowOverride: false does not throw when the key is not yet bound', () => {
        const application = buildApplication();

        expect(() => {
          return register({ application, options: { allowOverride: false } });
        }).not.toThrow();
      });
    });
  }

  test('a distinct opts.binding key avoids the collision entirely, even under allowOverride: false', () => {
    const application = buildApplication();
    application.component(ProbeComponent);

    expect(() => {
      return application.component(ProbeComponent, {
        binding: { namespace: BindingNamespaces.COMPONENT, key: 'ProbeComponentAlias' },
        allowOverride: false,
      });
    }).not.toThrow();
  });
});

describe('controller() binds one instance per application', () => {
  test('two resolutions of a registered controller are the same instance', () => {
    const application = buildApplication();
    const key = BindingKey.build<unknown>({
      namespace: BindingNamespaces.CONTROLLER,
      key: Probe.name,
    });

    application.controller(Probe);

    expect(application.get({ key })).toBe(application.get({ key }));
    expect(application.getBinding({ key })?.getScope()).toBe(BindingScopes.SINGLETON);
  });
});

/** `allowOverride: true` (the default) promises that the LATER registration wins. Binding identity is what pins that: a container that handed back the first binding would still let `.toClass()` re-point it, so a value-only assertion cannot tell replace from reuse. */
describe('registration override - the second registration replaces the first', () => {
  test('service(): the key resolves to the later class, on a fresh binding with default scope', () => {
    const application = buildApplication();
    const key = BindingKey.build<unknown>({
      namespace: BindingNamespaces.SERVICE,
      key: Probe.name,
    });

    const first = application.service(Probe).setScope(BindingScopes.SINGLETON);
    const second = application.service(OtherProbe, {
      binding: { namespace: BindingNamespaces.SERVICE, key: Probe.name },
    });

    expect(second).not.toBe(first);
    expect(application.getBinding({ key })).toBe(second);
    expect(application.get({ key })).toBeInstanceOf(OtherProbe);
    // A fresh binding is TRANSIENT again - the first one's SINGLETON scope does not carry over.
    expect(application.get({ key })).not.toBe(application.get({ key }));
  });

  test('component(): the key points at the later class', () => {
    const application = buildApplication();
    const key = BindingKey.build<unknown>({
      namespace: BindingNamespaces.COMPONENT,
      key: ProbeComponent.name,
    });

    const first = application.component(ProbeComponent);
    const second = application.component(OtherProbeComponent, {
      binding: { namespace: BindingNamespaces.COMPONENT, key: ProbeComponent.name },
    });

    expect(second).not.toBe(first);
    expect(application.getBinding({ key })).toBe(second);
    expect(second.getBindingMeta({ type: BindingValueTypes.CLASS })).toBe(OtherProbeComponent);
  });
});

describe('registration reads the class decorator as its defaults', () => {
  test('@service({ scope: SINGLETON }) makes service() bind a singleton', () => {
    @service({ scope: BindingScopes.SINGLETON })
    class Cached {}
    const application = buildApplication();

    application.service(Cached);

    const key = BindingKey.build<unknown>({
      namespace: BindingNamespaces.SERVICE,
      key: Cached.name,
    });
    expect(application.getBinding({ key })?.getScope()).toBe(BindingScopes.SINGLETON);
    expect(application.get({ key })).toBe(application.get({ key }));
  });

  test('a decorator binding is the key when the call passes none; an explicit call-site binding wins', () => {
    @service({ binding: { namespace: BindingNamespaces.SERVICE, key: 'Aliased' } })
    class Named {}
    const application = buildApplication();

    application.service(Named);
    expect(
      application.isBound({
        key: BindingKey.build<unknown>({ namespace: BindingNamespaces.SERVICE, key: 'Aliased' }),
      }),
    ).toBe(true);

    application.service(Named, {
      binding: { namespace: BindingNamespaces.SERVICE, key: 'Explicit' },
    });
    expect(
      application.isBound({
        key: BindingKey.build<unknown>({ namespace: BindingNamespaces.SERVICE, key: 'Explicit' }),
      }),
    ).toBe(true);
  });

  test('allowOverride: false on the decorator makes a second registration throw; the call site can relax it', () => {
    @service({ allowOverride: false })
    class Strict {}
    const application = buildApplication();

    application.service(Strict);

    expect(() => {
      return application.service(Strict);
    }).toThrow(
      `[service] Binding key already registered: '${BindingNamespaces.SERVICE}.${Strict.name}'`,
    );
    expect(() => {
      return application.service(Strict, { allowOverride: true });
    }).not.toThrow();
  });

  test('a direct call ignores when - only registerArtifacts consults it', () => {
    @service({
      when: () => {
        return false;
      },
    })
    class Conditional {}
    const application = buildApplication();

    application.service(Conditional);

    expect(
      application.isBound({
        key: BindingKey.build<unknown>({
          namespace: BindingNamespaces.SERVICE,
          key: Conditional.name,
        }),
      }),
    ).toBe(true);
  });

  test('an undecorated class keeps the defaults: derived key, TRANSIENT service, overwrite allowed', () => {
    const application = buildApplication();
    application.service(Probe);
    application.service(Probe);

    expect(
      application
        .getBinding({
          key: BindingKey.build<unknown>({
            namespace: BindingNamespaces.SERVICE,
            key: Probe.name,
          }),
        })
        ?.getScope(),
    ).toBe(BindingScopes.TRANSIENT);
  });
});
