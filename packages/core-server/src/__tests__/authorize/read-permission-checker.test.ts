import { AuthorizeReadChecker } from '#src/components/auth/authorize/read-permission/index';
import { ExecutionRunner } from '#src/execution/runner';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/rbac-domain.model';
import type { FilteredAdapter, Model } from 'casbin';
import {
  Authorization,
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizeBindingKeys,
  CasbinEnforcerModelDrivers,
  Container,
  MetadataRegistry,
  ReadPermissionRegistry,
  RequestContextRegistry,
} from '@venizia/ignis-kernel';
import type { IAuthorizeOptions } from '@venizia/ignis-kernel';
import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Context } from 'hono';
import { createFreshRegistry, createMockContext, TestAuthorizationEnforcer } from './helpers.ts';

/**
 * The checker the component installs: a read that includes related models asks, once per distinct model, whether the
 * caller may read it. Rules are built once per request, whatever the number of models.
 */
const setup = (opts: { options?: Partial<IAuthorizeOptions>; withEnforcer?: boolean } = {}) => {
  const registry = createFreshRegistry();
  const container = new Container({ scope: 'read-permission' });
  const options: IAuthorizeOptions = {
    defaultDecision: AuthorizationDecisions.DENY,
    ...opts.options,
  };
  container.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue(options);

  if (opts.withEnforcer !== false) {
    registry.register({
      container,
      enforcers: [
        {
          enforcer: TestAuthorizationEnforcer,
          name: 'test',
          type: AuthorizationEnforcerTypes.CUSTOM,
        },
      ],
    });
  }

  registry.setOptions({ options });
  AuthorizeReadChecker.install();
};

let held: Context | undefined;

/**
 * A real Hono context carrying what the mock context holds, so the registry resolver is typed as it is in production.
 * Unless the mock says otherwise, the request passed an authorize middleware, as a guarded route's request does.
 */
const asRequest = (mock: ReturnType<typeof createMockContext>) => {
  const context = new Context(new Request('http://localhost/test'));
  context.set(Authorization.GUARDED, true);

  for (const [key, value] of mock._store) {
    context.set(key, value);
  }

  held = context;
  RequestContextRegistry.setResolver({
    resolver: () => {
      return held;
    },
  });
};

const rejection = async (task: () => Promise<unknown>): Promise<unknown> => {
  try {
    await task();
  } catch (error) {
    return error;
  }

  return undefined;
};

const read = (subjects: string[]) => {
  const checker = ReadPermissionRegistry.resolve();

  if (!checker) {
    throw new Error('no read-permission checker is installed');
  }

  return checker.assertRead({ subjects });
};

describe('AuthorizeReadChecker', () => {
  let builds = 0;
  let evaluated: string[] = [];
  const originalEvaluate = TestAuthorizationEnforcer.prototype.evaluate;

  beforeEach(() => {
    builds = 0;
    evaluated = [];
    ExecutionRunner.install();
  });

  afterEach(() => {
    ReadPermissionRegistry.clear();
    RequestContextRegistry.clearResolver();
    AuthorizationEnforcerRegistry.getInstance().reset();
    TestAuthorizationEnforcer.reset();
    TestAuthorizationEnforcer.prototype.evaluate = originalEvaluate;
  });

  const countingRules = (
    rules: Array<{ action: string; resource: string; effect: 'allow' | 'deny' }>,
  ) => {
    TestAuthorizationEnforcer.rules = rules;

    TestAuthorizationEnforcer.onBuildRules = () => {
      builds += 1;
    };

    TestAuthorizationEnforcer.prototype.evaluate = async function (this: unknown, args) {
      evaluated.push(args.request.resource);

      return originalEvaluate.call(this, args);
    };
  };

  test('a subject the caller may not read is a 403 that names the subject only', async () => {
    setup();
    countingRules([{ action: 'read', resource: 'order', effect: 'allow' }]);
    asRequest(createMockContext({ user: { userId: '7' } }));

    const error = await rejection(() => {
      return read(['order', 'invoice']);
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(String(Reflect.get(Object(error), 'message'))).toContain('resource: invoice');
    expect(String(Reflect.get(Object(error), 'message'))).not.toContain('order');
  });

  test('when every subject is allowed the read goes on', async () => {
    setup();
    countingRules([
      { action: 'read', resource: 'order', effect: 'allow' },
      { action: 'read', resource: 'invoice', effect: 'allow' },
    ]);
    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['order', 'invoice']);
  });

  test('rules are built once per request and evaluate runs once per distinct model', async () => {
    setup();
    countingRules([
      { action: 'read', resource: 'order', effect: 'allow' },
      { action: 'read', resource: 'invoice', effect: 'allow' },
      { action: 'read', resource: 'payment', effect: 'allow' },
    ]);
    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['order', 'invoice']);
    await read(['invoice', 'payment']);

    expect(builds).toBe(1);
    expect(evaluated.sort()).toEqual(['invoice', 'order', 'payment']);
  });

  test('rules the route middleware already built on this request are reused', async () => {
    setup();
    countingRules([{ action: 'read', resource: 'invoice', effect: 'allow' }]);
    const context = createMockContext({
      user: { userId: '7' },
      rules: [{ action: 'read', resource: 'invoice', effect: 'allow' }],
    });
    asRequest(context);

    await read(['invoice']);

    expect(builds).toBe(0);
  });

  test('a request with no authenticated user is denied', async () => {
    setup();
    countingRules([{ action: 'read', resource: 'invoice', effect: 'allow' }]);
    asRequest(createMockContext({}));

    const result = await rejection(() => {
      return read(['invoice']);
    });
    expect(result).toMatchObject({ statusCode: 401 });
  });

  test('a request whose route runs no authorize middleware reads unchecked, with or without a user', async () => {
    setup();
    countingRules([]);

    asRequest(createMockContext({ isGuarded: false }));
    await read(['invoice']);

    asRequest(createMockContext({ user: { userId: '7' }, isGuarded: false }));
    await read(['invoice']);

    expect(builds).toBe(0);
    expect(evaluated).toEqual([]);
  });

  test('the skip flag allows without asking the enforcer', async () => {
    setup();
    countingRules([]);
    asRequest(createMockContext({ user: { userId: '7' }, isSkipAuthorize: true }));

    await read(['invoice']);
    expect(builds).toBe(0);
  });

  test('an always-allow role reads every model', async () => {
    setup({ options: { alwaysAllowRoles: ['root'] } });
    countingRules([]);
    asRequest(createMockContext({ user: { userId: '7', roles: ['root'] } }));

    await read(['invoice']);
    expect(builds).toBe(0);
  });

  test('no enforcer registered: defaultDecision allow reads, deny refuses', async () => {
    setup({ withEnforcer: false, options: { defaultDecision: AuthorizationDecisions.ALLOW } });
    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['invoice']);

    setup({ withEnforcer: false });
    asRequest(createMockContext({ user: { userId: '7' } }));

    const result2 = await rejection(() => {
      return read(['invoice']);
    });
    expect(result2).toMatchObject({ statusCode: 403 });
  });

  test('an abstain falls to defaultDecision', async () => {
    setup({ options: { defaultDecision: AuthorizationDecisions.ALLOW } });
    TestAuthorizationEnforcer.rules = [];
    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['invoice']);
  });

  test('a scoped frame with no request is denied', async () => {
    setup();
    countingRules([{ action: 'read', resource: 'invoice', effect: 'allow' }]);

    const outcome = await Execution.run({
      mode: ExecutionModes.SCOPED,
      isRoot: true,
      task: () => {
        return rejection(() => {
          return read(['invoice']);
        });
      },
    });

    expect(outcome).toMatchObject({ statusCode: 403 });
    expect(builds).toBe(0);
  });

  test('a system frame reads every model', async () => {
    setup();
    countingRules([]);

    await Execution.run({
      mode: ExecutionModes.SYSTEM,
      reason: 'nightly invoice export',
      task: () => {
        return read(['invoice']);
      },
    });

    expect(builds).toBe(0);
  });

  test('a domain resolver gives the domain the enforcer is asked in, once per request', async () => {
    let resolved = 0;
    setup({
      options: {
        domainResolver: async () => {
          resolved += 1;

          return { type: 'Shop', id: '3' };
        },
      },
    });
    const domains: Array<string | undefined> = [];
    countingRules([
      { action: 'read', resource: 'order', effect: 'allow' },
      { action: 'read', resource: 'invoice', effect: 'allow' },
    ]);
    const counted = TestAuthorizationEnforcer.prototype.evaluate;

    TestAuthorizationEnforcer.prototype.evaluate = async function (this: unknown, args) {
      domains.push(args.request.domain);

      return counted.call(this, args);
    };

    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['order', 'invoice']);

    expect(domains).toEqual(['Shop_3', 'Shop_3']);
    expect(resolved).toBe(1);
  });

  test('with no domain resolver the enforcer gets no domain', async () => {
    setup();
    const domains: Array<string | undefined> = [];
    countingRules([{ action: 'read', resource: 'invoice', effect: 'allow' }]);
    const counted = TestAuthorizationEnforcer.prototype.evaluate;

    TestAuthorizationEnforcer.prototype.evaluate = async function (this: unknown, args) {
      domains.push(args.request.domain);

      return counted.call(this, args);
    };

    asRequest(createMockContext({ user: { userId: '7' } }));

    await read(['invoice']);

    expect(domains).toEqual([undefined]);
  });

  test('two reads at the same time build the rules once', async () => {
    setup();
    countingRules([
      { action: 'read', resource: 'order', effect: 'allow' },
      { action: 'read', resource: 'invoice', effect: 'allow' },
    ]);

    TestAuthorizationEnforcer.loadRulesFn = async () => {
      await Bun.sleep(20);

      return TestAuthorizationEnforcer.rules;
    };

    asRequest(createMockContext({ user: { userId: '7' } }));

    await Promise.all([read(['order']), read(['invoice'])]);

    expect(builds).toBe(1);
  });

  test('a read on another request builds its own rules', async () => {
    setup();
    countingRules([{ action: 'read', resource: 'order', effect: 'allow' }]);

    asRequest(createMockContext({ user: { userId: '7' } }));
    await read(['order']);
    asRequest(createMockContext({ user: { userId: '7' } }));
    await read(['order']);

    expect(builds).toBe(2);
  });
});

/** The scoped Casbin enforcer: the tenant the global resolver names is the domain a grant has to hold in. */
describe('AuthorizeReadChecker with a scoped Casbin enforcer', () => {
  const MODEL_LINES = ['g, User_1, Role_v, *', 'g2, User_1, Merchant_7'];
  let lines: string[] = [];

  class TenantAdapter implements FilteredAdapter {
    async loadPolicy(): Promise<void> {}

    async loadFilteredPolicy(casbinModel: Model): Promise<void> {
      const { Helper } = await import('casbin');

      for (const line of lines) {
        Helper.loadPolicyLine(line, casbinModel);
      }
    }

    isFiltered(): boolean {
      return true;
    }

    async savePolicy(): Promise<boolean> {
      return true;
    }

    async addPolicy(): Promise<void> {}
    async removePolicy(): Promise<void> {}
    async removeFilteredPolicy(): Promise<void> {}
  }

  const useCasbin = (opts: { policy: string[] }) => {
    lines = [...MODEL_LINES, ...opts.policy];
    const registry = createFreshRegistry();
    const container = new Container({ scope: 'read-permission-casbin' });
    const options: IAuthorizeOptions = {
      defaultDecision: AuthorizationDecisions.DENY,
      domainResolver: async () => {
        return { type: 'Merchant', id: 7 };
      },
    };
    container.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue(options);
    registry.register({
      container,
      enforcers: [
        {
          enforcer: CasbinAuthorizationEnforcer,
          name: AuthorizationEnforcerTypes.CASBIN,
          type: AuthorizationEnforcerTypes.CASBIN,
          options: {
            model: {
              driver: CasbinEnforcerModelDrivers.TEXT,
              definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
            },
            adapter: new TenantAdapter(),
            cached: { use: false },
            isScoped: true,
          },
        },
      ],
    });
    MetadataRegistry.getInstance().setInjectMetadata({
      target: CasbinAuthorizationEnforcer,
      index: 0,
      metadata: {
        key: AuthorizeBindingKeys.enforcerOptions(AuthorizationEnforcerTypes.CASBIN),
        index: 0,
        isOptional: false,
      },
    });
    registry.setOptions({ options });
    AuthorizeReadChecker.install();
    asRequest(createMockContext({ user: { userId: 1, principalType: 'User' } }));
  };

  beforeEach(() => {
    ExecutionRunner.install();
  });

  afterEach(() => {
    ReadPermissionRegistry.clear();
    RequestContextRegistry.clearResolver();
    AuthorizationEnforcerRegistry.getInstance().reset();
  });

  test('a tenant user with read on invoice in their domain may read it', async () => {
    useCasbin({ policy: ['p, Role_v, ANY_MEMBER, invoice, read, allow'] });

    await read(['invoice']);
  });

  test('without that grant the read is a 403', async () => {
    useCasbin({ policy: ['p, Role_v, ANY_MEMBER, order, read, allow'] });

    const result = await rejection(() => {
      return read(['invoice']);
    });
    expect(result).toMatchObject({ statusCode: 403 });
  });

  test('a deny scoped to the tenant is honoured over a broader grant', async () => {
    useCasbin({
      policy: [
        'p, Role_v, ANY_MEMBER, invoice, read, allow',
        'p, Role_v, Merchant_7, invoice, read, deny',
      ],
    });

    const result2 = await rejection(() => {
      return read(['invoice']);
    });
    expect(result2).toMatchObject({ statusCode: 403 });
  });
});
