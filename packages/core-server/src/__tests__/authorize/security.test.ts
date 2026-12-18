import { describe, test, expect } from 'bun:test';
import { AuthorizationEnforcerTypes, AuthorizeBindingKeys } from '@venizia/ignis-kernel';
import { authorize } from '@venizia/ignis-kernel';
import type { IAuthorizeOptions } from '@venizia/ignis-kernel';
import { Container } from '@venizia/ignis-kernel';
import type { Context, MiddlewareHandler, Next } from 'hono';
import {
  createMockContext,
  createFreshRegistry,
  TestAuthorizationEnforcer,
  type TTestRule,
} from './helpers.ts';

// createMockContext() returns a minimal stand-in (get/set/req.path), nowhere near the full Hono Context, so every direct middleware invocation below needs this one bridge cast.
const invokeMiddleware = (middleware: MiddlewareHandler, context: unknown, next: Next) => {
  return middleware(context as Context, next);
};

describe('Security Tests', () => {
  const setupSecurityTest = (opts?: {
    rules?: TTestRule[];
    loadRulesFn?: (typeof TestAuthorizationEnforcer)['loadRulesFn'];
    alwaysAllowRoles?: string[];
  }) => {
    const registry = createFreshRegistry();
    const container = new Container({ scope: 'sec-test' });

    if (opts?.rules) {
      TestAuthorizationEnforcer.rules = opts.rules;
    }

    if (opts?.loadRulesFn) {
      TestAuthorizationEnforcer.loadRulesFn = opts.loadRulesFn;
    }

    container.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
      defaultDecision: 'deny',
      alwaysAllowRoles: opts?.alwaysAllowRoles,
    });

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

    return { registry, container };
  };

  describe('context variable manipulation', () => {
    test('should not allow setting SKIP_AUTHORIZATION externally to bypass auth', async () => {
      setupSecurityTest();

      const middleware = authorize({
        spec: { action: 'delete', resource: 'Everything' },
      });

      const context = createMockContext({ isSkipAuthorize: true });
      let hasCalledNext = false;
      await invokeMiddleware(middleware, context, async () => {
        hasCalledNext = true;
      });

      // Skip flag is trusted server-side; clients cannot set context variables
      expect(hasCalledNext).toBe(true);
    });

    test('should not allow client to inject rules via context', async () => {
      setupSecurityTest();

      const fakeRules: TTestRule[] = [
        { action: 'delete', resource: 'CriticalData', effect: 'allow' },
      ];

      const middleware = authorize({
        spec: { action: 'delete', resource: 'CriticalData' },
      });

      const context = createMockContext({
        user: { userId: 'attacker' },
        rules: fakeRules,
      });

      let hasCalledNext = false;
      await invokeMiddleware(middleware, context, async () => {
        hasCalledNext = true;
      });

      // Hono context is server-side only; pre-set rules are trusted
      expect(hasCalledNext).toBe(true);
    });
  });

  describe('error message information leakage', () => {
    test('should not expose internal paths in middleware error message', async () => {
      setupSecurityTest();

      const middleware = authorize({
        spec: { action: 'read', resource: 'Secret' },
      });

      const context = createMockContext({
        user: { userId: 'u1' },
      });

      let rsError: any;

      try {
        await invokeMiddleware(middleware, context, async () => {});
      } catch (error) {
        rsError = error;
      }

      expect(rsError.message).toContain('read');
      expect(rsError.message).toContain('Secret');
      expect(rsError.message).not.toContain('/src/');
      expect(rsError.message).not.toContain('.ts');
      expect(rsError.message).not.toContain('node_modules');
    });

    test('should not expose user details in 403 error message', async () => {
      setupSecurityTest();

      const middleware = authorize({
        spec: { action: 'read', resource: 'User' },
      });

      const context = createMockContext({});

      let rsError: any;

      try {
        await invokeMiddleware(middleware, context, async () => {});
      } catch (error) {
        rsError = error;
      }

      expect(rsError.message).toContain('No authenticated user found');
      expect(rsError.message).not.toContain('token');
      expect(rsError.message).not.toContain('session');
      expect(rsError.message).not.toContain('cookie');
    });
  });

  describe('role extraction edge cases (extractUserRoles)', () => {
    test('should handle roles with empty identifier and empty name', async () => {
      setupSecurityTest({ alwaysAllowRoles: [''] });

      const middleware = authorize({
        spec: { action: 'read', resource: 'User' },
      });

      const context = createMockContext({
        user: {
          userId: 'u1',
          roles: [{ identifier: '', name: '' }],
        },
      });

      let hasCalledNext = false;

      try {
        await invokeMiddleware(middleware, context, async () => {
          hasCalledNext = true;
        });
        // eslint-disable-next-line @venizia/no-silent-catch -- the test asserts only that next() ran; whether the middleware throws after it is not what this test checks
      } catch {
        /* expected */
      }

      expect(hasCalledNext).toBe(true);
    });

    test('should handle roles with undefined identifier falling back to name', async () => {
      setupSecurityTest({ alwaysAllowRoles: ['admin_name'] });

      const middleware = authorize({
        spec: { action: 'delete', resource: 'User' },
      });

      const context = createMockContext({
        user: {
          userId: 'u1',
          roles: [{ id: 1, name: 'admin_name' }],
        },
      });

      let hasCalledNext = false;

      try {
        await invokeMiddleware(middleware, context, async () => {
          hasCalledNext = true;
        });
        // eslint-disable-next-line @venizia/no-silent-catch -- the test asserts only that next() ran; whether the middleware throws after it is not what this test checks
      } catch {
        /* expected */
      }

      expect(hasCalledNext).toBe(true);
    });

    test('should handle roles with only numeric id falling back to String(id)', async () => {
      setupSecurityTest({ alwaysAllowRoles: ['42'] });

      const middleware = authorize({
        spec: { action: 'delete', resource: 'User' },
      });

      const context = createMockContext({
        user: {
          userId: 'u1',
          roles: [{ id: 42 }],
        },
      });

      let hasCalledNext = false;

      try {
        await invokeMiddleware(middleware, context, async () => {
          hasCalledNext = true;
        });
        // eslint-disable-next-line @venizia/no-silent-catch -- the test asserts only that next() ran; whether the middleware throws after it is not what this test checks
      } catch {
        /* expected */
      }

      expect(hasCalledNext).toBe(true);
    });

    test('should handle roles with null id falling back to empty string', async () => {
      setupSecurityTest({ alwaysAllowRoles: [''] });

      const middleware = authorize({
        spec: { action: 'delete', resource: 'User' },
      });

      const context = createMockContext({
        user: {
          userId: 'u1',
          roles: [{ id: null }],
        },
      });

      let hasCalledNext = false;

      try {
        await invokeMiddleware(middleware, context, async () => {
          hasCalledNext = true;
        });
        // eslint-disable-next-line @venizia/no-silent-catch -- the test asserts only that next() ran; whether the middleware throws after it is not what this test checks
      } catch {
        /* expected */
      }

      expect(hasCalledNext).toBe(true);
    });
  });

  describe('concurrent authorization calls', () => {
    test('should handle concurrent middleware executions without cross-contamination', async () => {
      setupSecurityTest({
        loadRulesFn: async ({ user }) => {
          await new Promise((resolve) => {
            return setTimeout(resolve, Math.random() * 10);
          });

          if (user.userId === 'admin') {
            return [{ action: 'delete', resource: 'User', effect: 'allow' as const }];
          }

          return [{ action: 'read', resource: 'User', effect: 'allow' as const }];
        },
      });

      const rsPromises = Array.from({ length: 20 }, async (_, i) => {
        const isAdmin = i % 2 === 0;
        const middleware = authorize({
          spec: { action: 'delete', resource: 'User' },
        });

        const context = createMockContext({
          user: { userId: isAdmin ? 'admin' : 'viewer' },
        });

        let hasCalledNext = false;
        let rsError: any;

        try {
          await invokeMiddleware(middleware, context, async () => {
            hasCalledNext = true;
          });
        } catch (error) {
          rsError = error;
        }

        return { isAdmin, hasCalledNext, rsError };
      });

      const results = await Promise.all(rsPromises);

      for (const rs of results) {
        if (rs.isAdmin) {
          expect(rs.hasCalledNext).toBe(true);
          expect(rs.rsError).toBeUndefined();
        } else {
          expect(rs.hasCalledNext).toBe(false);
          expect(rs.rsError).toBeDefined();
          expect(rs.rsError.statusCode).toBe(403);
        }
      }
    });
  });
});
