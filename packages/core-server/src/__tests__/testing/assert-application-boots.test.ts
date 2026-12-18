// Import order guard: see route-registration.test.ts.
import '#src/applications/index';

import { BaseApplication } from '#src/applications/index';
import { ServerBootSteps } from '#src/applications/index';
import type { IApplicationConfigs, IArtifactIndex } from '#src/applications/index';
import { BaseRESTController } from '#src/controllers/index';
import { controller, get, inject, model, repository, service } from '#src/metadata/index';
import { ApplicationBootAssertion } from '#src/testing/index';
import { z } from '@hono/zod-openapi';
import {
  BasePostgresDataSource,
  BasePostgresEntity,
  DefaultCRUDRepository,
} from '@venizia/ignis-connectors/postgres';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { ILogger } from '@venizia/ignis-helpers/core';
import {
  BaseComponent,
  BindingNamespaces,
  CoreBindings,
  type IApplicationInfo,
  OpenAPIResponse,
  BindingKey,
} from '@venizia/ignis-kernel';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import type { Context } from 'hono';
import { beforeEach, describe, expect, spyOn, test } from 'bun:test';

const okResponse = OpenAPIResponse.json({
  schema: z.object({ hit: z.string() }),
  description: 'ok',
});

const calls = {
  failing: 0,
  counting: 0,
  component: 0,
  hydrate: 0,
  rotatables: 0,
  override: 0,
  middlewares: 0,
};

beforeEach(() => {
  const callKeys = Object.keys(calls);

  for (const key of callKeys) {
    calls[key as keyof typeof calls] = 0;
  }
});

/** Stands for a database nobody can reach: its `configure()` throws. */
class FailingDataSource extends BasePostgresDataSource<{}> {
  constructor() {
    super({ name: 'FailingDataSource', config: {}, schema: {} });
  }

  configure(): void {
    calls.failing += 1;
    throw new Error('REAL INFRA: cannot reach the database');
  }

  getConnectionString(): string {
    return 'postgres://nowhere';
  }
}

/** A datasource whose `configure()` only counts. */
class CountingDataSource extends BasePostgresDataSource<{}> {
  constructor() {
    super({ name: 'CountingDataSource', config: {}, schema: {} });
  }

  configure(): void {
    calls.counting += 1;
  }

  getConnectionString(): string {
    return 'postgres://counting';
  }
}

@model({ type: 'entity' })
class Account extends BasePostgresEntity<typeof Account.schema> {
  static override schema = pgTable('boot_probe_account', {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }),
  });
}

@repository({ model: Account, dataSource: FailingDataSource })
class AccountRepository extends DefaultCRUDRepository<typeof Account.schema> {}

@service()
class AccountService {
  constructor(
    @inject({ key: BindingKey.build<unknown>({ key: 'repositories.AccountRepository' }) })
    readonly accountRepository: AccountRepository,
  ) {}
}

@controller({ path: '/accounts' })
class AccountController extends BaseRESTController {
  constructor(
    @inject({ key: BindingKey.build<unknown>({ key: 'services.AccountService' }) })
    readonly accounts: AccountService,
  ) {
    super({ scope: AccountController.name });
  }

  override binding(): TValueOrPromise<void> {}

  @get({ configs: { path: '/', responses: okResponse } })
  list(context: Context) {
    return context.json({ hit: 'list' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

/** The incident: the class lost its `@service()`, so nothing registers it. */
class DetachedService {}

@controller({ path: '/broken' })
class BrokenController extends BaseRESTController {
  constructor(
    @inject({ key: BindingKey.build<unknown>({ key: 'services.DetachedService' }) })
    readonly detached: DetachedService,
  ) {
    super({ scope: BrokenController.name });
  }

  override binding(): TValueOrPromise<void> {}
}

/** Registered, but its dependency never was; no controller references it. */
@service()
class OrphanService {
  constructor(
    @inject({ key: BindingKey.build<unknown>({ key: 'services.NeverRegistered' }) })
    readonly missing: unknown,
  ) {}
}

@controller({ path: '/dup' })
class FirstDuplicateController extends BaseRESTController {
  constructor() {
    super({ scope: FirstDuplicateController.name });
  }

  override binding(): TValueOrPromise<void> {}

  @get({ configs: { path: '/users/:id', responses: okResponse } })
  one(context: Context) {
    return context.json({ hit: 'first' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

@controller({ path: '/dup' })
class SecondDuplicateController extends BaseRESTController {
  constructor() {
    super({ scope: SecondDuplicateController.name });
  }

  override binding(): TValueOrPromise<void> {}

  @get({ configs: { path: '/users/:userId', responses: okResponse } })
  one(context: Context) {
    return context.json({ hit: 'second' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

/** A route with a validated request: Hono registers one route entry per handler, so this route has more than one entry. */
@controller({ path: '/orders' })
class ValidatedController extends BaseRESTController {
  constructor() {
    super({ scope: ValidatedController.name });
  }

  override binding(): TValueOrPromise<void> {}

  @get({
    configs: {
      path: '/:id',
      request: { params: z.object({ id: z.string() }) },
      responses: okResponse,
    },
  })
  one(context: Context) {
    return context.json({ hit: 'one' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

/** One controller that declares the same method and path twice: a real duplicate. */
@controller({ path: '/twice' })
class SelfDuplicateController extends BaseRESTController {
  constructor() {
    super({ scope: SelfDuplicateController.name });
  }

  override binding(): TValueOrPromise<void> {}

  @get({ configs: { path: '/same', responses: okResponse } })
  first(context: Context) {
    return context.json({ hit: 'first' }, HTTP.ResultCodes.RS_2.Ok);
  }

  @get({ configs: { path: '/same', responses: okResponse } })
  second(context: Context) {
    return context.json({ hit: 'second' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

/** A component that needs infrastructure: its `binding()` only counts. */
class CountingComponent extends BaseComponent {
  constructor(@inject({ key: CoreBindings.APPLICATION_INSTANCE }) application: BaseApplication) {
    super({ scope: CountingComponent.name, initDefault: { enable: true, container: application } });
  }

  override binding(): TValueOrPromise<void> {
    calls.component += 1;
  }
}

/** The error a component raises while it binds, kept so a test can tell the original rejection from a wrapped one. */
const BINDING_FAILURE = new Error('cannot reach the broker');

/** A component that needs infrastructure and fails while it binds, as one that connects to Redis or Kafka does. */
class ThrowingComponent extends BaseComponent {
  constructor(@inject({ key: CoreBindings.APPLICATION_INSTANCE }) application: BaseApplication) {
    super({ scope: ThrowingComponent.name, initDefault: { enable: true, container: application } });
  }

  override binding(): TValueOrPromise<void> {
    throw BINDING_FAILURE;
  }
}

/** Records what an application logs, so a test can read the lines of one level. */
const recordLogs = (application: BaseApplication): Array<{ level: string; message: string }> => {
  const lines: Array<{ level: string; message: string }> = [];

  const record = (level: string) => {
    return (...args: unknown[]): void => {
      lines.push({ level, message: args.map(String).join(' ') });
    };
  };

  const recorder: ILogger = {
    for: () => {
      return recorder;
    },
    log: () => {},
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    emerg: () => {},
  };

  application.logger = recorder;

  return lines;
};

/** A component that contributes a datasource while it binds. */
class ContributingComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: ContributingComponent.name,
      initDefault: { enable: true, container: application },
    });
  }

  override binding(): TValueOrPromise<void> {
    this.application.dataSource(CountingDataSource);
  }
}

interface IPlan extends Pick<
  IArtifactIndex,
  'dataSources' | 'repositories' | 'services' | 'controllers' | 'components'
> {
  config?: Partial<IApplicationConfigs>;
}

class PlannedApplication extends BaseApplication {
  constructor(readonly plan: IPlan) {
    super({
      scope: 'PlannedApplication',
      config: {
        host: '127.0.0.1',
        port: 0,
        path: { base: '/', isStrict: false },
        ...plan.config,
      } as IApplicationConfigs,
    });
  }

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'planned', version: '0.0.0', description: '' };
  }

  staticConfigure(): void {}

  preConfigure(): void {
    this.plan.dataSources?.forEach((target) => {
      return this.dataSource(target);
    });
    this.plan.repositories?.forEach((target) => {
      return this.repository(target);
    });
    this.plan.services?.forEach((target) => {
      return this.service(target);
    });
    this.plan.components?.forEach((target) => {
      return this.component(target);
    });
    this.plan.controllers?.forEach((target) => {
      return this.controller(target);
    });
  }

  postConfigure(): void {}
  setupMiddlewares(): void {
    calls.middlewares += 1;
  }

  override async hydrateSecrets(): Promise<void> {
    calls.hydrate += 1;
  }

  override async wireSecretRotatables(): Promise<void> {
    calls.rotatables += 1;
  }
}

const FULL: IPlan = {
  dataSources: [FailingDataSource],
  repositories: [AccountRepository],
  services: [AccountService],
  controllers: [AccountController],
};

describe('ApplicationBootAssertion.assert - the boot path', () => {
  test('C1/C2 an unregistered injection is rejected with the very error boot raises', async () => {
    const application = new PlannedApplication({ controllers: [BrokenController] });
    const boot = application.initialize.bind(application);
    application.init();
    let original: unknown;

    try {
      await boot();
    } catch (error) {
      original = error;
    }

    const fresh = new PlannedApplication({ controllers: [BrokenController] });
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application: fresh });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain(
      'Binding key: services.DetachedService is not bounded in context!',
    );
    expect(String(error)).toBe(String(original));
  });

  test('C2 the rejection is the original Error object, not a wrapper', async () => {
    const application = new PlannedApplication({ controllers: [BrokenController] });
    const seen: unknown[] = [];
    const original = application.initialize.bind(application);

    application.initialize = async () => {
      try {
        await original();
      } catch (error) {
        seen.push(error);
        throw error;
      }
    };

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application });
    } catch (caught) {
      error = caught;
    }

    expect(seen).toHaveLength(1);
    expect(error).toBe(seen[0]);
  });

  test('the default stack validates configs.middlewares, so an invalid CORS pattern fails the probe', async () => {
    const application = new PlannedApplication({
      config: { middlewares: { cors: { origin: 'http://*:*' } } },
    });
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('[Cors.register] configs.middlewares.cors.origin');
  });

  test('the start-time setupMiddlewares step is user code and is not run by the probe', async () => {
    await ApplicationBootAssertion.assert({ application: new PlannedApplication(FULL) });

    expect(calls.middlewares).toBe(0);
  });

  test('C3 a correct application resolves with that same application', async () => {
    const application = new PlannedApplication(FULL);

    const result = await ApplicationBootAssertion.assert({ application });
    expect(result).toBe(application);
  });

  test('C3 a factory is accepted, sync or async', async () => {
    const sync = await ApplicationBootAssertion.assert({
      application: () => {
        return new PlannedApplication(FULL);
      },
    });
    const asynchronous = await ApplicationBootAssertion.assert({
      application: async () => {
        return new PlannedApplication(FULL);
      },
    });

    expect(sync).toBeInstanceOf(PlannedApplication);
    expect(asynchronous).toBeInstanceOf(PlannedApplication);
  });

  test('C4 the routes of the controllers are mounted on the root router afterwards (start() mounts it on the server)', async () => {
    const application = await ApplicationBootAssertion.assert({
      application: new PlannedApplication(FULL),
    });

    const response = await application.getRootRouter().request('/accounts/');

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual({ hit: 'list' });
  });

  test('C5 a service injecting an unregistered key fails even though no controller references it', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication({ ...FULL, services: [AccountService, OrphanService] }),
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('services.NeverRegistered');
  });

  test('C6 verifyBindings: false lets it through, whatever the application config says', async () => {
    const application = new PlannedApplication({
      ...FULL,
      services: [AccountService, OrphanService],
      config: {
        bootChecks: { binding: { doVerify: true, allowManual: true, allowOverride: true } },
      },
    });

    const booted = await ApplicationBootAssertion.assert({
      application,
      options: { verifyBindings: false },
    });

    expect(booted).toBe(application);
  });
});

describe('ApplicationBootAssertion.assert - the shared verification core', () => {
  const ORPHANED: IPlan = { ...FULL, services: [AccountService, OrphanService] };

  test('I3 the rejection is the core error: it says what is missing and who needs it', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication(ORPHANED),
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('[verifyBindings] 1 binding(s) cannot be resolved | ');
    expect(Reflect.get(Object(error), 'extra')).toMatchObject({
      missing: { 'services.NeverRegistered': ['services.OrphanService'] },
    });
  });

  test('I4 skipBindings leaves the service out, by class, by class name and by key', async () => {
    for (const skip of [OrphanService, 'OrphanService', 'services.OrphanService']) {
      const application = new PlannedApplication(ORPHANED);

      const result = await ApplicationBootAssertion.assert({
        application,
        options: { skipBindings: [skip] },
      });
      expect(result).toBe(application);
    }
  });

  test('I5 a skipBindings name that matches nothing rejects, naming it', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication(FULL),
        options: {
          skipBindings: ['services.Typo'],
        },
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('skip matched no binding: services.Typo');
  });

  test('I6 the application own doVerify: true does not fail the boot of a skipped binding', async () => {
    const application = new PlannedApplication({
      ...ORPHANED,
      config: {
        bootChecks: { binding: { doVerify: true, allowManual: true, allowOverride: true } },
      },
    });

    const result = await ApplicationBootAssertion.assert({
      application,
      options: { skipBindings: [OrphanService] },
    });
    expect(result).toBe(application);
  });

  test('I6 verifyBindings: false skips the verification and a skipBindings name is then not checked', async () => {
    const application = new PlannedApplication(ORPHANED);

    const result = await ApplicationBootAssertion.assert({
      application,
      options: { verifyBindings: false },
    });
    expect(result).toBe(application);
  });

  test('I9 the verification runs after validateScopeFilterSupport, so its error comes first when both fail', async () => {
    class ScopeFilterFailingApplication extends PlannedApplication {
      protected override validateScopeFilterSupport(): void {
        throw new Error('SCOPE FILTER UNSUPPORTED');
      }
    }

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new ScopeFilterFailingApplication(ORPHANED),
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('SCOPE FILTER UNSUPPORTED');
  });
});

describe('ApplicationBootAssertion.assert - datasources and components', () => {
  test('C7 positive control: a plain initialize() fails at the datasource', async () => {
    const application = new PlannedApplication(FULL);
    application.init();

    let error: unknown;

    try {
      await application.initialize();
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('REAL INFRA');
  });

  test('C7 by default configure() is not called and the repository, service and controller resolve', async () => {
    const application = await ApplicationBootAssertion.assert({
      application: new PlannedApplication(FULL),
    });

    expect(calls.failing).toBe(0);
    expect(
      application.isBound({
        key: BindingKey.build<unknown>({ key: 'repositories.AccountRepository' }),
      }),
    ).toBe(true);
    expect(
      application.get({
        key: BindingKey.build<unknown>({ key: 'controllers.AccountController' }),
      }),
    ).toBeInstanceOf(AccountController);
  });

  test.each([
    [
      'its class',
      () => {
        return FailingDataSource;
      },
    ],
    [
      'its class name',
      () => {
        return 'FailingDataSource';
      },
    ],
    [
      'its binding key',
      () => {
        return 'datasources.FailingDataSource';
      },
    ],
  ])('C8 a datasource kept by %s runs its real configure()', async (_form, target) => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication(FULL),
        options: {
          keepDataSources: [target()],
        },
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('REAL INFRA');
    expect(calls.failing).toBe(1);
  });

  test('C8 keeping one datasource leaves the others skipped', async () => {
    await ApplicationBootAssertion.assert({
      application: new PlannedApplication({
        ...FULL,
        dataSources: [FailingDataSource, CountingDataSource],
      }),
      options: { keepDataSources: [CountingDataSource] },
    });

    expect(calls.counting).toBe(1);
    expect(calls.failing).toBe(0);
  });

  test('C9 a datasource a component contributes is skipped by default too', async () => {
    await ApplicationBootAssertion.assert({
      application: new PlannedApplication({ ...FULL, components: [ContributingComponent] }),
    });

    expect(calls.counting).toBe(0);
  });

  test('C10 a component named in skipComponents is not configured', async () => {
    await ApplicationBootAssertion.assert({
      application: new PlannedApplication({ ...FULL, components: [CountingComponent] }),
      options: {
        skipComponents: [CountingComponent],
      },
    });

    expect(calls.component).toBe(0);
  });

  test('C11 a component that is not named is configured as in a real boot', async () => {
    await ApplicationBootAssertion.assert({
      application: new PlannedApplication({ ...FULL, components: [CountingComponent] }),
    });

    expect(calls.component).toBe(1);
  });

  test('C12 an application override of registerDynamicBindings still runs, and the skip still applies', async () => {
    class OverridingApplication extends PlannedApplication {
      protected override async registerDynamicBindings(
        opts: Parameters<PlannedApplication['registerDynamicBindings']>[0],
      ): Promise<void> {
        calls.override += 1;

        return super.registerDynamicBindings(opts);
      }
    }

    await ApplicationBootAssertion.assert({ application: new OverridingApplication(FULL) });

    expect(calls.override).toBeGreaterThan(0);
    expect(calls.failing).toBe(0);
  });
});

describe('ApplicationBootAssertion.assert - a failing component names the way out', () => {
  const planned = () => {
    return new PlannedApplication({ ...FULL, components: [ThrowingComponent] });
  };

  test('a boot that fails inside a component logs one line naming skipComponents, and rejects with the original error', async () => {
    const application = planned();
    const lines = recordLogs(application);

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application });
    } catch (caught) {
      error = caught;
    }

    const hints = lines.filter((line) => {
      return line.message.includes('skipComponents');
    });

    expect(error).toBe(BINDING_FAILURE);
    expect(hints).toHaveLength(1);
    expect(hints[0].message).toContain("skipComponents: ['ThrowingComponent']");
  });

  test('with a skipped component before it, the hint names the component that failed', async () => {
    const application = new PlannedApplication({
      ...FULL,
      components: [CountingComponent, ThrowingComponent],
    });
    const lines = recordLogs(application);

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application,
        options: {
          skipComponents: [CountingComponent],
        },
      });
    } catch (caught) {
      error = caught;
    }

    const hints = lines.filter((line) => {
      return line.message.includes('skipComponents');
    });

    expect(error).toBe(BINDING_FAILURE);
    expect(hints).toHaveLength(1);
    expect(hints[0].message).toContain("skipComponents: ['ThrowingComponent']");
  });

  test('a component that finished before a later failure is not blamed', async () => {
    const application = new PlannedApplication({
      controllers: [BrokenController],
      components: [CountingComponent],
    });
    const lines = recordLogs(application);

    try {
      await ApplicationBootAssertion.assert({ application });
      // eslint-disable-next-line @venizia/no-silent-catch -- the boot fails on purpose; this test checks only the logged hints, not the error
    } catch {
      // The rejection is expected.
    }

    expect(
      lines.filter((line) => {
        return line.message.includes('skipComponents');
      }),
    ).toHaveLength(0);
  });

  test('a boot that fails outside a component logs no hint', async () => {
    const application = new PlannedApplication({ controllers: [BrokenController] });
    const lines = recordLogs(application);

    try {
      await ApplicationBootAssertion.assert({ application });
      // eslint-disable-next-line @venizia/no-silent-catch -- the boot fails on purpose; this test checks only the logged hints, not the error
    } catch {
      // The rejection is expected.
    }

    expect(
      lines.filter((line) => {
        return line.message.includes('skipComponents');
      }),
    ).toHaveLength(0);
  });

  test('a component named in skipComponents is skipped, so the boot passes and nothing is hinted', async () => {
    const application = planned();
    const lines = recordLogs(application);

    const booted = await ApplicationBootAssertion.assert({
      application,
      options: {
        skipComponents: [ThrowingComponent],
      },
    });

    expect(booted).toBe(application);
    expect(
      lines.filter((line) => {
        return line.message.includes('skipComponents');
      }),
    ).toHaveLength(0);
  });
});

describe('ApplicationBootAssertion.assert - steps and secrets', () => {
  test('C13 without skipSteps the two secrets steps do not run', async () => {
    await ApplicationBootAssertion.assert({ application: new PlannedApplication(FULL) });

    expect(calls.hydrate).toBe(0);
    expect(calls.rotatables).toBe(0);
  });

  test('C14 skipSteps replaces the default: only the named step is skipped', async () => {
    await ApplicationBootAssertion.assert({
      application: new PlannedApplication(FULL),
      options: {
        skipSteps: [ServerBootSteps.WIRE_SECRET_ROTATABLES],
      },
    });

    expect(calls.hydrate).toBe(1);
    expect(calls.rotatables).toBe(0);
  });

  test('C15 an unknown step name rejects before anything boots', async () => {
    const application = new PlannedApplication(FULL);

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application,
        options: {
          skipSteps: ['notAStep' as never],
        },
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain("Unknown boot step in skipSteps: 'notAStep'");
    expect(application.isBound({ key: CoreBindings.APPLICATION_INSTANCE })).toBe(false);
  });
});

describe('ApplicationBootAssertion.assert - guards', () => {
  test('C16 the same instance a second time is refused, also after a failed first call', async () => {
    const good = new PlannedApplication(FULL);
    await ApplicationBootAssertion.assert({ application: good });
    const bad = new PlannedApplication({ controllers: [BrokenController] });

    try {
      await ApplicationBootAssertion.assert({ application: bad });
      // eslint-disable-next-line @venizia/no-silent-catch -- the first call fails on purpose; the test asserts the second call, not this error
    } catch {
      // The rejection is expected.
    }

    for (const application of [good, bad]) {
      let error: unknown;

      try {
        await ApplicationBootAssertion.assert({ application });
      } catch (caught) {
        error = caught;
      }

      expect(String(error)).toContain('already booted');
    }
  });

  test('C17 an application booted outside the helper is refused too', async () => {
    const application = new PlannedApplication(FULL);
    application.init();

    try {
      await application.initialize();
      // eslint-disable-next-line @venizia/no-silent-catch -- this boot only marks the application as booted (it fails at the datasource); the test asserts the helper's refusal, not this error
    } catch {
      // The rejection is expected.
    }

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('already booted');
  });

  test('C18 an application with no controller is rejected', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication({ dataSources: [FailingDataSource] }),
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('registered no controller');
  });

  test('C19 allowNoControllers lets it through', async () => {
    const application = new PlannedApplication({ dataSources: [FailingDataSource] });

    const booted = await ApplicationBootAssertion.assert({
      application,
      options: { allowNoControllers: true },
    });

    expect(booted).toBe(application);
  });

  test('C20 everything it replaced is the original again, after a pass and after a failure', async () => {
    const original = {
      register: PlannedApplication.prototype['registerDynamicBindings' as never],
      sequence: PlannedApplication.prototype['getBootSequence' as never],
    };
    const passed = new PlannedApplication(FULL);
    const failed = new PlannedApplication({ controllers: [BrokenController] });
    const configureBefore = FailingDataSource.prototype.configure;

    await ApplicationBootAssertion.assert({ application: passed });

    try {
      await ApplicationBootAssertion.assert({ application: failed });
      // eslint-disable-next-line @venizia/no-silent-catch -- the failing call is on purpose; the test asserts what is restored afterwards, not this error
    } catch {
      // The rejection is expected.
    }

    for (const application of [passed, failed]) {
      expect(Object.hasOwn(application, 'registerDynamicBindings')).toBe(false);
      expect(Object.hasOwn(application, 'getBootSequence')).toBe(false);
      expect(application['registerDynamicBindings' as never]).toBe(original.register);
      expect(application['getBootSequence' as never]).toBe(original.sequence);
      expect(application['configs'].bootChecks).toBeUndefined();
    }

    expect(FailingDataSource.prototype.configure).toBe(configureBefore);
    const dataSource = passed.get({
      key: BindingKey.build<FailingDataSource>({ key: 'datasources.FailingDataSource' }),
    });
    expect(Object.hasOwn(dataSource, 'configure')).toBe(false);
  });

  test('C21 a kernel method that is missing makes it refuse instead of booting', async () => {
    const application = new PlannedApplication(FULL);
    Object.defineProperty(application, 'registerDynamicBindings', { value: undefined });

    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({ application });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain("kernel method 'registerDynamicBindings' is missing");
    expect(calls.failing).toBe(0);
  });
});

describe("ApplicationBootAssertion.assert - duplicate routes (the helper's own check)", () => {
  const DUPLICATES: IPlan = { controllers: [FirstDuplicateController, SecondDuplicateController] };

  test('C27 the same method and path mounted twice rejects, naming both controllers', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication(DUPLICATES),
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).toContain('GET /dup/users/:param');
    expect(String(error)).toContain('controllers.FirstDuplicateController');
    expect(String(error)).toContain('controllers.SecondDuplicateController');
    expect(String(error)).toContain('pass { routes: false }');
  });

  test('C27 routes: false turns the check off', async () => {
    const application = new PlannedApplication(DUPLICATES);

    const booted = await ApplicationBootAssertion.assert({
      application,
      options: { routes: false },
    });

    expect(booted).toBe(application);
  });

  test('a route with a validated request chain is one route, not a duplicate of itself', async () => {
    const application = new PlannedApplication({ controllers: [ValidatedController] });

    const result = await ApplicationBootAssertion.assert({ application });
    expect(result).toBe(application);
  });

  test('one controller declaring the same method and path twice is a duplicate, reported once', async () => {
    let error: unknown;

    try {
      await ApplicationBootAssertion.assert({
        application: new PlannedApplication({ controllers: [SelfDuplicateController] }),
      });
    } catch (caught) {
      error = caught;
    }

    const message = String(error);

    expect(message).toContain('1 route(s) are mounted more than once');
    expect(message).toContain('GET /twice/same');
    expect(message.split('GET /twice/same').length - 1).toBe(1);
  });

  test('C27 distinct paths on one controller are not duplicates', async () => {
    const booted = await ApplicationBootAssertion.assert({
      application: new PlannedApplication(FULL),
    });

    expect(booted).toBeInstanceOf(PlannedApplication);
  });
});

describe('ApplicationBootAssertion.assert - what it never does', () => {
  test('A1 it never calls start(), never listens and never configures what is skipped', async () => {
    const application = new PlannedApplication({ ...FULL, components: [CountingComponent] });
    const start = spyOn(application, 'start');
    const serve = spyOn(Bun, 'serve');

    await ApplicationBootAssertion.assert({
      application,
      options: { skipComponents: [CountingComponent] },
    });

    expect(start).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
    expect(application.getServerInstance()).toBeUndefined();
    expect(calls.failing).toBe(0);
    expect(calls.component).toBe(0);
    serve.mockRestore();
  });

  test('A1 BindingNamespaces are the tags the helper reads: controllers exist after a boot', async () => {
    const application = await ApplicationBootAssertion.assert({
      application: new PlannedApplication(FULL),
    });

    expect(application.findByTag({ tag: BindingNamespaces.CONTROLLER }).length).toBeGreaterThan(0);
  });
});
