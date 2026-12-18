import { AbstractApplication, ArtifactApplication, RESTApplication } from '#src/applications/index';
import type { IApplicationConfigs, IApplicationInfo } from '#src/applications/index';
import { CoreBindings } from '#src/common/bindings';
import { Container } from '#src/helpers/inversion/container';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

/** What `AbstractApplication` is allowed to own: container, config and lifecycle-hook plumbing, and nothing that needs a router, a server or a host. */
const ABSTRACT_APPLICATION_MEMBERS = [
  'constructor',
  'executePostStartHooks',
  'executePostStopHooks',
  'getProjectConfigs',
  'getProjectRoot',
  'init',
  'registerCoreBindings',
  'registerPostStartHook',
  'registerPostStopHook',
];

/** What `ArtifactApplication` owns: the registration flow of the six kinds, with no router and no Hono. */
const ARTIFACT_APPLICATION_MEMBERS = [
  'assertNoBindingCollision',
  'bindProvidedKeys',
  'closeDataSources',
  'component',
  'configuration',
  'constructor',
  'controller',
  'dataSource',
  'drainByTag',
  'getDefaultScope',
  'registerArtifact',
  'registerArtifacts',
  'registerComponents',
  'registerConfigurations',
  'registerConfiguredArtifacts',
  'registerContributedDataSources',
  'registerDataSources',
  'registerDiscoveredArtifacts',
  'registerDynamicBindings',
  'repository',
  'runApplicationHook',
  'service',
  'trackHotReload',
];

/** What moved DOWN onto `RESTApplication` when the kernel was carved out - the router surface, every artifact registration, and the default middleware stack every host shares. */
const REST_APPLICATION_MEMBERS = [
  'assertBodyLimitUnchanged',
  'buildErrorMiddleware',
  'constructor',
  'createRouter',
  'generateRequestId',
  'getBootSequence',
  'getRootRouter',
  'getServer',
  'getUnresolvedBindings',
  'initialize',
  'inspectRoutes',
  'isSameBodyLimit',
  'registerControllers',
  'registerCoreBindings',
  'registerDefaultMiddlewares',
  'resolveBodyLimit',
  'runBootSequence',
  'toInstalledBodyLimit',
  'verifyBindings',
];

/** Members `@venizia/ignis`'s `ServerApplication` owns. A browser Worker extends `RESTApplication`, so neither kernel layer may carry any of them - inherited counts as carrying. */
const SERVER_ONLY_MEMBERS = ['start', 'stop', 'getServerHost', 'getServerPort', 'getServerAddress'];

const ownMembersOf = (target: object): Array<string> => {
  return Object.getOwnPropertyNames(target).sort();
};

class ConcreteRESTApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'kernel-rest-app', version: '0.0.0', description: 'Router-only kernel app' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
  override async initialize(): Promise<void> {}
}

const buildConfigs = (opts?: Partial<IApplicationConfigs>): IApplicationConfigs => {
  return { host: '127.0.0.1', port: 0, path: { base: '/', isStrict: false }, ...opts };
};

/** A member-PRESENT assertion cannot tell inherited from redeclared; only the exact own-member list catches the router surface being copied back onto `AbstractApplication`. */
describe('the kernel application layering - what left, not only what arrived', () => {
  test('RESTApplication -> AbstractApplication -> ArtifactApplication -> Container, in that order', () => {
    expect(Object.getPrototypeOf(RESTApplication)).toBe(AbstractApplication);
    expect(Object.getPrototypeOf(AbstractApplication)).toBe(ArtifactApplication);
    expect(Object.getPrototypeOf(ArtifactApplication)).toBe(Container);
  });

  test('ArtifactApplication owns exactly the registration flow', () => {
    expect(ownMembersOf(ArtifactApplication.prototype)).toEqual(ARTIFACT_APPLICATION_MEMBERS);
  });

  test('AbstractApplication owns exactly the container, config and hook plumbing', () => {
    expect(ownMembersOf(AbstractApplication.prototype)).toEqual(ABSTRACT_APPLICATION_MEMBERS);
  });

  test('RESTApplication owns exactly the router surface and the artifact registrations', () => {
    expect(ownMembersOf(RESTApplication.prototype)).toEqual(REST_APPLICATION_MEMBERS);
  });

  test('the two sets overlap only where an override is the point', () => {
    const shared = ABSTRACT_APPLICATION_MEMBERS.filter((member) => {
      return REST_APPLICATION_MEMBERS.includes(member);
    });

    // `registerCoreBindings` is redeclared deliberately - RESTApplication calls `super` and adds the
    // server and root-router bindings on top. Any other name appearing here is a member that was
    // copied down instead of moved.
    expect(shared).toEqual(['constructor', 'registerCoreBindings']);
  });

  test('neither kernel layer carries a server member, inherited or own', () => {
    for (const member of SERVER_ONLY_MEMBERS) {
      expect(member in AbstractApplication.prototype).toBe(false);
      expect(member in RESTApplication.prototype).toBe(false);
    }
  });

  test('AbstractApplication carries no router accessor at all', () => {
    expect('getServer' in AbstractApplication.prototype).toBe(false);
    expect('getRootRouter' in AbstractApplication.prototype).toBe(false);
  });

  test('a concrete RESTApplication still INHERITS everything AbstractApplication kept', () => {
    const application = new ConcreteRESTApplication({
      scope: ConcreteRESTApplication.name,
      config: buildConfigs(),
    });

    const members = ABSTRACT_APPLICATION_MEMBERS.filter((name) => {
      return name !== 'constructor';
    });

    for (const member of members) {
      expect(typeof (application as unknown as Record<string, unknown>)[member]).toBe('function');
    }

    // Two routers, never one: the root router is mounted under the base path, the server is not.
    expect(application.getServer()).not.toBe(application.getRootRouter());
  });

  test('RESTApplication binds the server and the root router; AbstractApplication binds neither', () => {
    const application = new ConcreteRESTApplication({
      scope: ConcreteRESTApplication.name,
      config: buildConfigs(),
    });
    application.init();

    expect(application.get<unknown>({ key: CoreBindings.APPLICATION_SERVER })).toBeDefined();
    expect(application.get<unknown>({ key: CoreBindings.APPLICATION_ROOT_ROUTER })).toBe(
      application.getRootRouter(),
    );
    expect(application.get<unknown>({ key: CoreBindings.APPLICATION_INSTANCE })).toBe(application);
  });
});
