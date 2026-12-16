import { ArtifactApplication } from '@/applications/artifact-application';
import { BindingNamespaces } from '@/common/bindings';
import { BaseComponent } from '@/components/base';
import { BaseConfiguration } from '@/configurations/base';
import { service } from '@/decorators';
import type { Binding, TBindingScope } from '@/helpers/inversion';
import { BindingKeys, BindingScopes, MetadataRegistry } from '@/helpers/inversion';
import type { TBindingNamespace } from '@/common/bindings';
import type { TMixinOpts } from '@/mixins/common/options';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { ProbeDataSource, ProbeRepository } from '../support/artifact-fixtures';

/** A subclass with no Hono and no router: what a browser host extends. */
class BrowserApplication extends ArtifactApplication {
  readConfigs = () => this.configs;

  readHooks = async (opts: { name: string; hook: () => TValueOrPromise<void> }) => {
    await this.runApplicationHook(opts);
  };
}

class ProbeComponent extends BaseComponent {
  override binding(): TValueOrPromise<void> {}
}

class ProbeConfiguration extends BaseConfiguration {}

class ProbeController {}

class ProbeService {}

@service({ scope: BindingScopes.SINGLETON })
class SingletonService {}

const build = (opts?: { config?: ConstructorParameters<typeof BrowserApplication>[0]['config'] }) =>
  new BrowserApplication({ scope: BrowserApplication.name, config: opts?.config });

const scopeOf = (opts: {
  application: BrowserApplication;
  key: string;
}): TBindingScope | undefined =>
  opts.application.getBinding({ key: BindingKeys.build<unknown>({ key: opts.key }) })?.getScope();

describe('ArtifactApplication - one registry, no router', () => {
  test('its metadata registry is the kernel one', () => {
    expect(build().getMetadataRegistry()).toBe(MetadataRegistry.getInstance());
  });

  test('constructed with a scope alone it holds empty configs', () => {
    const application = new BrowserApplication({ scope: 'alone' });

    expect(application.readConfigs()).toEqual({});
  });
});

describe('ArtifactApplication - the six kinds bind with the default scope of their kind', () => {
  test('configuration, component, controller and datasource are SINGLETON; service and repository TRANSIENT', () => {
    const application = build();
    application.configuration(ProbeConfiguration);
    application.component(ProbeComponent);
    application.controller(ProbeController);
    application.dataSource(ProbeDataSource);
    application.service(ProbeService);
    application.repository(ProbeRepository);

    const expected: Array<[string, TBindingScope]> = [
      [`${BindingNamespaces.CONFIGURATION}.${ProbeConfiguration.name}`, BindingScopes.SINGLETON],
      [`${BindingNamespaces.COMPONENT}.${ProbeComponent.name}`, BindingScopes.SINGLETON],
      [`${BindingNamespaces.CONTROLLER}.${ProbeController.name}`, BindingScopes.SINGLETON],
      [`${BindingNamespaces.DATASOURCE}.${ProbeDataSource.name}`, BindingScopes.SINGLETON],
      [`${BindingNamespaces.SERVICE}.${ProbeService.name}`, BindingScopes.TRANSIENT],
      [`${BindingNamespaces.REPOSITORY}.${ProbeRepository.name}`, BindingScopes.TRANSIENT],
    ];

    for (const [key, scope] of expected) {
      expect(scopeOf({ application, key }), key).toBe(scope);
    }
  });

  test('a stereotype scope wins over the default', () => {
    const application = build();
    application.service(SingletonService);

    expect(
      scopeOf({ application, key: `${BindingNamespaces.SERVICE}.${SingletonService.name}` }),
    ).toBe(BindingScopes.SINGLETON);
  });

  test('a subclass answers getDefaultScope once and every class with no stereotype scope takes it', () => {
    class SingletonEverywhere extends BrowserApplication {
      protected override getDefaultScope(_opts: { namespace: string }): TBindingScope {
        return BindingScopes.SINGLETON;
      }
    }
    const application = new SingletonEverywhere({ scope: 'singleton-everywhere' });
    application.service(ProbeService);
    application.repository(ProbeRepository);

    expect(scopeOf({ application, key: `${BindingNamespaces.SERVICE}.${ProbeService.name}` })).toBe(
      BindingScopes.SINGLETON,
    );
    expect(
      scopeOf({ application, key: `${BindingNamespaces.REPOSITORY}.${ProbeRepository.name}` }),
    ).toBe(BindingScopes.SINGLETON);
  });
});

describe('ArtifactApplication - the registration guards', () => {
  test('allowOverride: false on a bound key throws with the existing message', () => {
    const application = build();
    application.service(ProbeService);

    expect(() => application.service(ProbeService, { allowOverride: false })).toThrow(
      `[service] Binding key already registered: '${BindingNamespaces.SERVICE}.${ProbeService.name}'`,
    );
  });

  test('bootChecks.binding.allowOverride false throws on a bound key', () => {
    const application = build({
      config: {
        bootChecks: { binding: { doVerify: false, allowManual: true, allowOverride: false } },
      },
    });
    application.service(ProbeService);

    expect(() => application.service(ProbeService)).toThrow('Binding key already registered');
  });

  test('a hand registration inside a hook throws when artifacts are configured and allowManual is false', async () => {
    const application = build({
      config: {
        artifacts: {},
        bootChecks: { binding: { doVerify: false, allowManual: false, allowOverride: true } },
      },
    });

    expect(
      application.readHooks({
        name: 'preConfigure',
        hook: () => {
          application.service(ProbeService);
        },
      }),
    ).rejects.toThrow('registered by hand inside preConfigure()');
  });

  test('a subclass overrides registerArtifact and calls super', () => {
    const seen: string[] = [];
    class LockedApplication extends BrowserApplication {
      protected override registerArtifact<Base>(opts: {
        target: TClass<Base>;
        namespace: TBindingNamespace;
        defaultScope: TBindingScope;
        caller: string;
        opts?: TMixinOpts;
      }): Binding<Base> {
        seen.push(opts.caller);

        return super.registerArtifact(opts);
      }
    }
    const application = new LockedApplication({ scope: 'locked' });
    application.service(ProbeService);

    expect(seen).toEqual(['service']);
    expect(
      application.isBound({
        key: BindingKeys.build<unknown>({
          key: `${BindingNamespaces.SERVICE}.${ProbeService.name}`,
        }),
      }),
    ).toBe(true);
  });
});
