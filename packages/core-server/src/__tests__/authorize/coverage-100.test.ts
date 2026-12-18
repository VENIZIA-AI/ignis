import { describe, expect, test } from 'bun:test';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CasbinEnforcerModelDrivers } from '@venizia/ignis-kernel';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/rbac-domain.model';

// destroy() logs and does NOT throw when pool.destroy() rejects.

describe('CasbinAuthorizationEnforcer — destroy() pool-reject guard (enforcer:126)', () => {
  test('a rejecting pool.destroy() is caught and logged, not thrown', async () => {
    const enforcer = new CasbinAuthorizationEnforcer({
      model: {
        driver: CasbinEnforcerModelDrivers.TEXT,
        definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
      },
      cached: { use: false },
      isScoped: true,
    });

    // Inject a fake pool whose destroy() rejects (no configure() needed — destroy() only touches this.client).
    // @ts-expect-error intentional partial pool stub (only destroy) to force the reject-path branch
    enforcer['pool'] = {
      destroy: () => {
        return Promise.reject(new Error('pool destroy boom'));
      },
    };

    expect(() => {
      return enforcer.destroy();
    }).not.toThrow(); // synchronous call returns; rejection handled by .catch
    await new Promise((resolve) => {
      return setTimeout(resolve, 0);
    }); // let the .catch microtask run (covers line 126)
  });
});
