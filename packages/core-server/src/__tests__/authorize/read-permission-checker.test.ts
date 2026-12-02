import { AuthorizeReadChecker } from '@/components/auth/authorize/read-permission.checker';
import { ExecutionRunner } from '@/base/execution/runner';
import {
  Authentication,
  Authorization,
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizeBindingKeys,
  Container,
  ReadPermissionRegistry,
  RequestContextRegistry,
} from '@venizia/ignis-kernel';
import type { IAuthorizeOptions } from '@venizia/ignis-kernel';
import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createFreshRegistry, createMockContext, TestAuthorizationEnforcer } from './helpers';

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

const asRequest = (context: ReturnType<typeof createMockContext>) => {
  Reflect.set(globalThis, '__rp_context', context);
  RequestContextRegistry.setResolver({
    resolver: () => Reflect.get(globalThis, '__rp_context'),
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

const read = (subjects: string[]) => ReadPermissionRegistry.resolve()!.assertRead({ subjects });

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

    const error = await rejection(() => read(['order', 'invoice']));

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

    const result = await rejection(() => read(['invoice']));
    expect(result).toMatchObject({ statusCode: 401 });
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

    const result2 = await rejection(() => read(['invoice']));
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
      task: () => rejection(() => read(['invoice'])),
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
      task: () => read(['invoice']),
    });

    expect(builds).toBe(0);
  });

  test('the skip-authorization constant is the one the route middleware reads', () => {
    expect(Authorization.SKIP_AUTHORIZATION).toBeDefined();
    expect(Authentication.CURRENT_USER).toBeDefined();
  });
});
