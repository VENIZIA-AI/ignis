import { describe, test, expect } from 'bun:test';
import {
  Authorization,
  AuthorizationDecisions,
  AuthorizationDomainScopes,
  AuthorizationEnforcerTypes,
  AuthorizeBindingKeys,
  type TAuthorizationDecision,
} from '@venizia/ignis-kernel';
import { authorize } from '@venizia/ignis-kernel';
import { RequestDomainResolver } from '@venizia/ignis-kernel';
import { ScopedCasbinAdapter } from '#src/components/auth/authorize/adapters/scoped-casbin/index';
import type {
  IAuthorizeOptions,
  IAuthorizationSpec,
  IAuthorizationRequest,
} from '@venizia/ignis-kernel';
import { Authentication } from '@venizia/ignis-kernel';
import type { IAuthUser } from '@venizia/ignis-kernel';
import { Container } from '@venizia/ignis-kernel';
import type { TContext } from '@venizia/ignis-kernel';
import { createFreshRegistry, TestAuthorizationEnforcer, type TTestRule } from './helpers.ts';

/** Full-context stub exposing req.param/header/query (unlike helpers' createMockContext) so declarative domain sources can be read; also seeds user/rules and captures store writes. */
const createFullContext = (overrides?: {
  user?: (IAuthUser & { principalType?: string }) | undefined;
  rules?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  contextValues?: Record<string, unknown>;
}) => {
  const store = new Map<string, unknown>();

  const overridesContextValuesEntries = Object.entries(overrides?.contextValues ?? {});

  for (const [k, v] of overridesContextValuesEntries) {
    store.set(k, v);
  }

  if (overrides?.user !== undefined) {
    store.set(Authentication.CURRENT_USER, overrides.user);
  }

  if (overrides?.rules !== undefined) {
    store.set(Authorization.RULES, overrides.rules);
  }

  return {
    get: (key: string) => {
      return store.get(key);
    },
    set: (key: string, value: unknown) => {
      return store.set(key, value);
    },
    req: {
      path: '/test',
      param: (k: string) => {
        return overrides?.params?.[k];
      },
      header: (k: string) => {
        return overrides?.headers?.[k];
      },
      query: (k: string) => {
        return overrides?.query?.[k];
      },
    },
    _store: store,
  };
};

/** Enforcer that records the request it was evaluated with (to assert domain wiring). */
class CapturingEnforcer extends TestAuthorizationEnforcer {
  static capturedRequest: IAuthorizationRequest | undefined;

  override async evaluate(opts: {
    rules: TTestRule[];
    request: IAuthorizationRequest;
    context: TContext;
  }): Promise<TAuthorizationDecision> {
    CapturingEnforcer.capturedRequest = opts.request;

    return super.evaluate(opts);
  }
}

const setup = (opts: {
  spec: IAuthorizationSpec;
  options?: Partial<IAuthorizeOptions>;
  rules?: TTestRule[];
  enforcer?: typeof TestAuthorizationEnforcer;
}) => {
  const registry = createFreshRegistry();
  const container = new Container({ scope: 'provider-domain-test' });

  CapturingEnforcer.capturedRequest = undefined;

  if (opts.rules) {
    TestAuthorizationEnforcer.rules = opts.rules;
  }

  const authorizeOptions: IAuthorizeOptions = {
    defaultDecision: opts.options?.defaultDecision ?? 'deny',
    alwaysAllowRoles: opts.options?.alwaysAllowRoles,
    domainResolver: opts.options?.domainResolver,
  };
  container
    .bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS })
    .toValue(authorizeOptions);

  registry.register({
    container,
    enforcers: [
      {
        enforcer: opts.enforcer ?? TestAuthorizationEnforcer,
        name: 'test',
        type: AuthorizationEnforcerTypes.CUSTOM,
      },
    ],
  });

  const middleware = authorize({ spec: opts.spec });

  return { middleware };
};

const run = async (
  middleware: ReturnType<typeof authorize>,
  context: ReturnType<typeof createFullContext>,
): Promise<{ hasCalledNext: boolean; error?: { statusCode?: number; message?: string } }> => {
  let hasCalledNext = false;

  const next = async () => {
    hasCalledNext = true;
  };

  try {
    // The partial fake is cast to the real Hono Context the middleware expects rather than loosening middleware's own call signature.
    await middleware(context as any, next);

    return { hasCalledNext };
  } catch (error) {
    return { hasCalledNext, error: error as { statusCode?: number; message?: string } };
  }
};

describe('AuthorizationProvider — domain resolution block (lines 116-121, 149)', () => {
  test('declarative spec.domain from param → context.DOMAIN set and reaches enforcer', async () => {
    const { middleware } = setup({
      spec: {
        action: 'read',
        resource: 'Order',
        domain: { from: 'param', key: 'merchantId', type: 'Merchant' },
      },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
      enforcer: CapturingEnforcer,
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
      params: { merchantId: '7' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(error).toBeUndefined();
    expect(hasCalledNext).toBe(true);
    expect(context._store.get(Authorization.DOMAIN)).toBe('Merchant_7');
    expect(CapturingEnforcer.capturedRequest?.domain).toBe('Merchant_7');
  });

  test('method spec.domain → resolved domain stashed and passed to enforcer', async () => {
    const { middleware } = setup({
      spec: {
        action: 'read',
        resource: 'Order',
        domain: () => {
          return { type: 'Organizer', id: '3' };
        },
      },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
      enforcer: CapturingEnforcer,
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(error).toBeUndefined();
    expect(hasCalledNext).toBe(true);
    expect(context._store.get(Authorization.DOMAIN)).toBe('Organizer_3');
    expect(CapturingEnforcer.capturedRequest?.domain).toBe('Organizer_3');
  });

  test('global options.domainResolver (no spec.domain) → resolved and used', async () => {
    const { middleware } = setup({
      spec: { action: 'read', resource: 'Order' },
      options: {
        domainResolver: () => {
          return { type: 'Merchant', id: '9' };
        },
      },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
      enforcer: CapturingEnforcer,
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(error).toBeUndefined();
    expect(hasCalledNext).toBe(true);
    expect(context._store.get(Authorization.DOMAIN)).toBe('Merchant_9');
    expect(CapturingEnforcer.capturedRequest?.domain).toBe('Merchant_9');
  });

  test('no spec.domain and no global resolver → block SKIPPED (DOMAIN unset, legacy path works)', async () => {
    const { middleware } = setup({
      spec: { action: 'read', resource: 'Order' },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
      enforcer: CapturingEnforcer,
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(error).toBeUndefined();
    expect(hasCalledNext).toBe(true);
    // Block skipped: DOMAIN stays unset, enforcer sees an undefined domain.
    expect(context._store.get(Authorization.DOMAIN)).toBeUndefined();
    expect(CapturingEnforcer.capturedRequest?.domain).toBeUndefined();
  });

  test('declarative spec.domain with missing param → SYSTEM_WIDE reaches enforcer', async () => {
    const { middleware } = setup({
      spec: {
        action: 'read',
        resource: 'Order',
        domain: { from: 'param', key: 'merchantId', type: 'Merchant' },
      },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
      enforcer: CapturingEnforcer,
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
    });

    const { error } = await run(middleware, context);

    expect(error).toBeUndefined();
    expect(context._store.get(Authorization.DOMAIN)).toBe(AuthorizationDomainScopes.SYSTEM_WIDE);
    expect(CapturingEnforcer.capturedRequest?.domain).toBe(AuthorizationDomainScopes.SYSTEM_WIDE);
  });
});

describe('AuthorizationProvider — principalType guard (lines 128-132)', () => {
  test('throws 400 when user has no principalType and rules must be built', async () => {
    const { middleware } = setup({
      spec: { action: 'read', resource: 'Order' },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
    });

    // user WITHOUT principalType, and no cached rules → enforcer.buildRules path is reached.
    const context = createFullContext({
      user: { userId: 'u1' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(hasCalledNext).toBe(false);
    expect(error).toBeDefined();
    expect(error?.statusCode).toBe(400);
    expect(error?.message).toContain('principalType is required');
  });

  test('throws 400 when principalType is not a string', async () => {
    const { middleware } = setup({
      spec: { action: 'read', resource: 'Order' },
      rules: [{ action: 'read', resource: 'Order', effect: 'allow' }],
    });

    // As an authentication strategy can hand it: `IAuthUser` leaves extra fields untyped.
    const user: IAuthUser = { userId: 'u1', principalType: 7 };
    const context = createFullContext();
    context._store.set(Authentication.CURRENT_USER, user);

    const { hasCalledNext, error } = await run(middleware, context);

    expect(hasCalledNext).toBe(false);
    expect(error?.statusCode).toBe(400);
    expect(error?.message).toContain('principalType is required');
  });
});

describe('AuthorizationProvider — ABSTAIN → defaultDecision (line 155)', () => {
  test('enforcer ABSTAIN resolves to defaultDecision=deny → 403', async () => {
    // No rules → evaluate() returns options.defaultDecision; set it to ABSTAIN here.
    const { middleware } = setup({
      spec: { action: 'read', resource: 'Order' },
      options: { defaultDecision: AuthorizationDecisions.ABSTAIN },
      rules: [],
    });

    const context = createFullContext({
      user: { userId: 'u1', principalType: 'user' },
    });

    const { hasCalledNext, error } = await run(middleware, context);

    expect(hasCalledNext).toBe(false);
    expect(error).toBeDefined();
    expect(error?.statusCode).toBe(403);
  });
});

describe('RequestDomainResolver.resolveRequestDomain — unknown `from` hits default branch (lines 27-28)', () => {
  test('unrecognized declarative `from` → null → SYSTEM_WIDE', async () => {
    const dom = await RequestDomainResolver.resolveRequestDomain({
      spec: {
        action: 'read',
        resource: 'Order',
        domain: {
          // @ts-expect-error `from` outside the known union exercises the switch default.
          from: 'cookie',
          key: 'merchantId',
          type: 'Merchant',
        },
      },
      context: {
        req: {
          param: () => {
            return undefined;
          },
          header: () => {
            return undefined;
          },
          query: () => {
            return undefined;
          },
        },
        get: () => {
          return undefined;
        },
        // Stub only implements the accessors RequestDomainResolver.resolveRequestDomain reads, not the full Hono Context shape.
      } as any,
      options: undefined,
    });
    expect(dom).toBe(AuthorizationDomainScopes.SYSTEM_WIDE);
  });
});

describe('ScopedCasbinAdapter — no-op write methods (lines 43-48)', () => {
  test('loadPolicy/savePolicy/addPolicy/removePolicy/removeFilteredPolicy are no-ops', async () => {
    // Cast required: ICasbinPolicySource.connector is the full drizzle node-postgres type, which a fixture implementing only `execute` cannot satisfy.
    const dataSource = {
      connector: {
        execute: async () => {
          return { rows: [] };
        },
      },
    } as any;
    const adapter = new ScopedCasbinAdapter({
      dataSource,
      entities: {
        policyDefinition: { tableName: 'PolicyDefinition' },
        permission: { tableName: 'Permission' },
        principals: { user: 'User', role: 'Role' },
        domainTypes: ['Merchant'],
      },
    });

    const result = await adapter.loadPolicy();
    expect(result).toBeUndefined();
    const result2 = await adapter.savePolicy();
    expect(result2).toBe(true);
    const result3 = await adapter.addPolicy();
    expect(result3).toBeUndefined();
    const result4 = await adapter.removePolicy();
    expect(result4).toBeUndefined();
    const result5 = await adapter.removeFilteredPolicy();
    expect(result5).toBeUndefined();
  });
});
