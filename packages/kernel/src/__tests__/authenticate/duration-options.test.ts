import type {
  ICasbinEnforcerOptions,
  IJWKSVerifierOptions,
  IServiceAuthOptions,
  TServiceCallerEntry,
} from '#src/auth/index';
import { ServiceAssertion } from '#src/auth/index';
import type { IReadRetryOptions } from '#src/repositories/index';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

describe('the old duration keys are refused by the types', () => {
  test('the JWKS verifier', () => {
    // @ts-expect-error cacheTTLMs was renamed cacheTTL
    const cache: Partial<IJWKSVerifierOptions> = { cacheTTLMs: 1 };
    // @ts-expect-error cooldownMs was renamed cooldown
    const cooldown: Partial<IJWKSVerifierOptions> = { cooldownMs: 1 };

    expect([cache, cooldown]).toHaveLength(2);
  });

  test('the service authentication options and a caller entry', () => {
    // @ts-expect-error signLifetimeSeconds was renamed signLifetime
    const sign: Partial<IServiceAuthOptions> = { signLifetimeSeconds: 1 };
    // @ts-expect-error acceptMaxAgeSeconds was renamed acceptMaxAge
    const accept: Partial<IServiceAuthOptions> = { acceptMaxAgeSeconds: 1 };
    // @ts-expect-error clockToleranceSeconds was renamed clockTolerance
    const tolerance: Partial<IServiceAuthOptions> = { clockToleranceSeconds: 1 };
    // @ts-expect-error cacheMaxAgeMs was renamed cacheMaxAge
    const jwksCache: Partial<IServiceAuthOptions> = { jwks: { cacheMaxAgeMs: 1 } };
    // @ts-expect-error cooldownMs was renamed cooldown
    const jwksCooldown: Partial<IServiceAuthOptions> = { jwks: { cooldownMs: 1 } };
    const caller: TServiceCallerEntry = {
      jwksURL: 'https://a.example/certs',
      // @ts-expect-error acceptMaxAgeSeconds was renamed acceptMaxAge
      acceptMaxAgeSeconds: 1,
    };

    expect([sign, accept, tolerance, jwksCache, jwksCooldown, caller]).toHaveLength(6);
  });

  test('the Casbin enforcer pool', () => {
    // @ts-expect-error poolAcquireTimeoutMs was renamed poolAcquireTimeout
    const pool: Partial<ICasbinEnforcerOptions> = { poolAcquireTimeoutMs: 1 };

    expect(pool).toBeDefined();
  });
});

describe('the read retry', () => {
  test('the old maxTotalMs key is refused by the types', () => {
    // @ts-expect-error maxTotalMs was renamed maxTotal
    const retry: IReadRetryOptions<unknown> = { maxTotalMs: 1 };

    expect(retry).toBeDefined();
  });
});

describe('the service assertion defaults keep their old real durations', () => {
  test('in milliseconds', () => {
    const ms = (duration: Parameters<typeof DurationMultipliers.toMilliseconds>[0]) => {
      return DurationMultipliers.toMilliseconds(duration);
    };

    expect(ms(ServiceAssertion.DEFAULT_SIGN_LIFETIME)).toBe(60_000);
    expect(ms(ServiceAssertion.DEFAULT_ACCEPT_MAX_AGE)).toBe(60_000);
    expect(ms(ServiceAssertion.DEFAULT_CLOCK_TOLERANCE)).toBe(5_000);
    expect(ms(ServiceAssertion.DEFAULT_JWKS_CACHE_MAX_AGE)).toBe(600_000);
    expect(ms(ServiceAssertion.DEFAULT_JWKS_COOLDOWN)).toBe(30_000);
  });

  test('a caller override wins over the service default, which wins over the built-in', () => {
    const caller: IDuration = { value: 10, unit: DurationUnits.MINUTE };
    const service: IDuration = { value: 2, unit: DurationUnits.MINUTE };

    expect(
      ServiceAssertion.resolveAcceptMaxAge({ callerOverride: caller, serviceDefault: service }),
    ).toBe(caller);
    expect(ServiceAssertion.resolveAcceptMaxAge({ serviceDefault: service })).toBe(service);
    expect(ServiceAssertion.resolveAcceptMaxAge({})).toBe(ServiceAssertion.DEFAULT_ACCEPT_MAX_AGE);
  });
});
