import { ArtifactApplication } from '#src/applications/artifact-application';
import { BindingNamespaces } from '#src/common/bindings';
import type { TBindingNamespace } from '#src/common/bindings';
import { BaseComponent } from '#src/components/base';
import { BaseConfiguration } from '#src/configurations/base';
import type { IDataSource, TAnyDataSourceSchema } from '#src/datasources/index';
import { configuration, provide, service } from '#src/decorators/index';
import type { Binding, TBindingScope } from '#src/helpers/inversion/index';
import { BindingKey, BindingScopes, MetadataRegistry } from '#src/helpers/inversion/index';
import type { TMixinOpts } from '#src/mixins/common/options';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { ProbeDataSource, ProbeRepository } from '../support/artifact-fixtures.ts';

/** A subclass with no Hono and no router: what a browser host extends. */
class BrowserApplication extends ArtifactApplication {
  readConfigs = () => {
    return this.configs;
  };

  closeAll = () => {
    return this.closeDataSources();
  };

  readConfiguredArtifacts = () => {
    return this.registerConfiguredArtifacts();
  };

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

const build = (opts?: {
  config?: ConstructorParameters<typeof BrowserApplication>[0]['config'];
}) => {
  return new BrowserApplication({ scope: BrowserApplication.name, config: opts?.config });
};

const scopeOf = (opts: {
  application: BrowserApplication;
  key: string;
}): TBindingScope | undefined => {
  return opts.application
    .getBinding({ key: BindingKey.build<unknown>({ key: opts.key }) })
    ?.getScope();
};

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

    expect(() => {
      return application.service(ProbeService, { allowOverride: false });
    }).toThrow(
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

    expect(() => {
      return application.service(ProbeService);
    }).toThrow('Binding key already registered');
  });

  test('a hand registration inside a hook throws when artifacts are configured and allowManual is false', async () => {
    const application = build({
      config: {
        artifacts: {},
        bootChecks: { binding: { doVerify: false, allowManual: false, allowOverride: true } },
      },
    });

    return expect(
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
        key: BindingKey.build<unknown>({
          key: `${BindingNamespaces.SERVICE}.${ProbeService.name}`,
        }),
      }),
    ).toBe(true);
  });
});

/** A component the container can build: it records what `configure()` received and may register one more while it binds. */
const configured: Array<{ name: string; options: unknown }> = [];

class SweptComponent extends BaseComponent<{ level: number }> {
  static onBinding?: () => void;

  constructor() {
    super({ scope: SweptComponent.name });
  }

  override binding(): TValueOrPromise<void> {
    configured.push({ name: SweptComponent.name, options: this.options });
    SweptComponent.onBinding?.();
  }
}

class LateComponent extends BaseComponent {
  constructor() {
    super({ scope: LateComponent.name });
  }

  override binding(): TValueOrPromise<void> {
    configured.push({ name: LateComponent.name, options: this.options });
  }
}

class SweptConfiguration extends BaseConfiguration<{ region: string }> {
  static seen: Array<unknown> = [];

  protected override setup(opts?: { region: string }): void {
    SweptConfiguration.seen.push(opts);
  }
}

class SweptDataSource implements IDataSource {
  name = SweptDataSource.name;
  settings = {};
  schema: TAnyDataSourceSchema = {};
  configureCalls: unknown[] = [];
  deferCalls: unknown[] = [];
  closeCalls = 0;
  deferred = false;
  hangOnClose = false;

  getSettings(): object {
    return this.settings;
  }

  getSchema(): TAnyDataSourceSchema {
    return this.schema;
  }

  configure(opts?: unknown): Promise<void> {
    this.configureCalls.push(opts);

    return Promise.resolve();
  }

  isOpenDeferred(): boolean {
    return this.deferred;
  }

  deferOpen(opts: { options?: unknown }): void {
    this.deferCalls.push(opts.options);
  }

  close(): Promise<void> {
    this.closeCalls += 1;

    return this.hangOnClose ? new Promise<void>(() => {}) : Promise.resolve();
  }
}

describe('ArtifactApplication - the sweeps that configure what was registered', () => {
  test('registerComponents configures each component once with its options, and drains one a configure() added', async () => {
    configured.length = 0;
    const application = build();

    SweptComponent.onBinding = () => {
      application.component(LateComponent);
    };

    application.component(SweptComponent, { options: { level: 3 } });

    await application.registerComponents();
    await application.registerComponents();
    SweptComponent.onBinding = undefined;

    expect(configured).toEqual([
      { name: SweptComponent.name, options: { level: 3 } },
      { name: LateComponent.name, options: undefined },
    ]);
  });

  test('registerConfigurations hands a configuration its options', async () => {
    SweptConfiguration.seen = [];
    const application = build();
    application.configuration(SweptConfiguration, { options: { region: 'eu' } });

    await application.registerConfigurations();

    expect(SweptConfiguration.seen).toEqual([{ region: 'eu' }]);
  });

  test('registerDataSources configures a datasource, or defers it when it opens on first use', async () => {
    const application = build();
    const key = `${BindingNamespaces.DATASOURCE}.${SweptDataSource.name}`;
    application.dataSource(SweptDataSource, { options: { pool: 2 } });
    const instance = application.get<SweptDataSource>({
      key: BindingKey.build<SweptDataSource>({ key }),
    });
    instance.deferred = true;

    await application.registerDataSources();

    expect(instance.deferCalls).toEqual([{ pool: 2 }]);
    expect(instance.configureCalls).toEqual([]);
  });

  test('closeDataSources closes each configured datasource, and a close that hangs is cut at dataSourceCloseTimeout', async () => {
    const application = build({
      config: { dataSourceCloseTimeout: { value: 20, unit: DurationUnits.MILLISECOND } },
    });
    const key = `${BindingNamespaces.DATASOURCE}.${SweptDataSource.name}`;
    application.dataSource(SweptDataSource);
    const instance = application.get<SweptDataSource>({
      key: BindingKey.build<SweptDataSource>({ key }),
    });
    await application.registerDataSources();

    await application.closeAll();
    instance.hangOnClose = true;
    await application.closeAll();

    expect(instance.closeCalls).toBe(2);
  });
});

@configuration()
class ProvidingConfiguration extends BaseConfiguration {
  @provide({ key: BindingKey.build<string>({ key: 'configurations.region' }) })
  region(): string {
    return 'eu';
  }
}

describe('ArtifactApplication - registration by index, with no router', () => {
  test('registerArtifacts binds a listed class and a @provide method becomes a lazy provider', async () => {
    const application = build();

    await application.registerArtifacts({ configurations: [ProvidingConfiguration] });

    expect(
      application.get<string>({ key: BindingKey.build<string>({ key: 'configurations.region' }) }),
    ).toBe('eu');
    expect(
      application.isBound({
        key: BindingKey.build<unknown>({
          key: `${BindingNamespaces.CONFIGURATION}.${ProvidingConfiguration.name}`,
        }),
      }),
    ).toBe(true);
  });

  test('registerDiscoveredArtifacts registers every decorated class, and a configs.artifacts input alone registers only what it lists', async () => {
    const discovering = build();
    await discovering.registerDiscoveredArtifacts();
    const listed = build({ config: { artifacts: { services: [SingletonService] } } });
    await listed.readConfiguredArtifacts();

    const key = (name: string) => {
      return BindingKey.build<unknown>({ key: `${BindingNamespaces.SERVICE}.${name}` });
    };

    expect(discovering.isBound({ key: key(SingletonService.name) })).toBe(true);
    expect(listed.isBound({ key: key(SingletonService.name) })).toBe(true);
    expect(listed.isBound({ key: key(ProbeService.name) })).toBe(false);
  });
});

const hotReload = (opts?: { on?: boolean }) => {
  return build({ config: { bootChecks: { allowHotReload: opts?.on ?? true } } });
};

const pin = (key: string) => {
  return { binding: { namespace: BindingNamespaces.SERVICE, key } };
};

/** What a hot reload does: the module is evaluated again, so the same declaration is a new class object. */
const declareTwice = () => {
  const declare = () => {
    class Reloaded {
      value = 1;
    }

    return Reloaded;
  };

  return [declare(), declare()] as const;
};

describe('ArtifactApplication - bootChecks.allowHotReload', () => {
  test('off (the default): the same class registered twice with allowOverride false throws, and pinned keys are not counted', () => {
    const application = hotReload({ on: false });
    const [first, second] = declareTwice();
    application.service(first, { allowOverride: false });

    expect(() => {
      return application.service(second, { allowOverride: false });
    }).toThrow('Binding key already registered');

    class PinnedA {}
    class PinnedB {}
    application.service(PinnedA, pin('Shared'));

    expect(() => {
      return application.service(PinnedB, pin('Shared'));
    }).not.toThrow();
  });

  test('on: the same declaration again, even as a new class object and with allowOverride false, does not throw', () => {
    const application = hotReload();
    const [first, second] = declareTwice();
    application.service(first, { allowOverride: false });

    expect(() => {
      return application.service(second, { allowOverride: false });
    }).not.toThrow();
    expect(() => {
      return application.service(second, { allowOverride: false });
    }).not.toThrow();
  });

  test('on: a different class on the same key throws when at least one of the two pinned it', () => {
    class PinnedOne {}
    class PinnedTwo {}
    class DerivedOne {}
    const key = 'Shared';

    const pinnedAgainstPinned = hotReload();
    pinnedAgainstPinned.service(PinnedOne, pin(key));

    expect(() => {
      return pinnedAgainstPinned.service(PinnedTwo, pin(key));
    }).toThrow(
      `'${PinnedTwo.name}' and '${PinnedOne.name}' both end on '${BindingNamespaces.SERVICE}.${key}'`,
    );

    const derivedThenPinned = hotReload();
    derivedThenPinned.service(DerivedOne);

    expect(() => {
      return derivedThenPinned.service(PinnedTwo, pin(DerivedOne.name));
    }).toThrow('both end on');

    const pinnedThenDerived = hotReload();
    pinnedThenDerived.service(PinnedOne, pin(DerivedOne.name));

    expect(() => {
      return pinnedThenDerived.service(DerivedOne);
    }).toThrow('both end on');
  });

  test('on: a subclass pinning its parent key is the override pattern and does not throw', () => {
    class Parent {}
    class Child extends Parent {}
    const application = hotReload();
    application.service(Parent, pin('Shared'));

    expect(() => {
      return application.service(Child, pin('Shared'));
    }).not.toThrow();
  });

  test('on: the parent registering again after a child pinned its key (a reload, or a second pass) does not throw', () => {
    class Parent {}
    class Child extends Parent {}
    const application = hotReload();
    application.service(Parent, pin('Shared'));
    application.service(Child, pin('Shared'));

    expect(() => {
      return application.service(Parent, pin('Shared'));
    }).not.toThrow();
    expect(() => {
      return application.service(Child, pin('Shared'));
    }).not.toThrow();
  });

  test('on: the parent arriving after its child pinned the key is a no-op: the child stays the owner and stays bound', () => {
    class Parent {}
    class Child extends Parent {}
    const application = hotReload();
    const sharedKey = BindingKey.build<unknown>({ key: `${BindingNamespaces.SERVICE}.Shared` });
    application.service(Child, pin('Shared'));
    application.service(Parent, pin('Shared'));

    expect(application.getBinding({ key: sharedKey })?.boundClass()).toBe(Child);
  });

  test('on: a refused class is not recorded as the owner, so the holder registering again still passes', () => {
    class Holder {}
    class Intruder {}
    const application = hotReload();
    application.service(Holder, pin('Shared'));

    expect(() => {
      return application.service(Intruder, pin('Shared'));
    }).toThrow('both end on');
    expect(() => {
      return application.service(Holder, pin('Shared'));
    }).not.toThrow();
  });

  test('on: a decorated child and its decorated parent, each under its own class-name key, register together', async () => {
    @service()
    class ParentService {}

    @service()
    class ChildService extends ParentService {}

    const application = hotReload();

    await application.registerArtifacts({ services: [ParentService, ChildService] });

    expect(
      application.isBound({
        key: BindingKey.build<unknown>({
          key: `${BindingNamespaces.SERVICE}.${ChildService.name}`,
        }),
      }),
    ).toBe(true);

    class ParentRepository extends ProbeRepository {}

    class ChildRepository extends ParentRepository {}

    const repositories = hotReload();

    await repositories.registerArtifacts({ repositories: [ParentRepository, ChildRepository] });

    expect(
      repositories.isBound({
        key: BindingKey.build<unknown>({
          key: `${BindingNamespaces.REPOSITORY}.${ChildRepository.name}`,
        }),
      }),
    ).toBe(true);
  });
});
