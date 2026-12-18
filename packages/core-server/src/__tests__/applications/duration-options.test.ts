import { describe, expect, test } from 'bun:test';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';
import { ServerShutdown } from '#src/applications/common/shutdown';
import type { IShutdownSignalsOptions } from '#src/applications/index';
import { DEFAULT_SHUTDOWN_TIMEOUT } from '#src/controllers/grpc/native/constants';
import { GRPCListenerHelper } from '#src/controllers/grpc/native/listener.helper';
import { GRPCTimeoutGuard } from '#src/controllers/grpc/timeout.guard';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { MailDefaults } from '#src/components/mail/common/constants';
import type {
  IMailProcessorResult,
  IVerificationGenerationOptions,
} from '#src/components/mail/common/index';

/**
 * A renamed option keeps its old key as `?: never`. Each `@ts-expect-error` below fails the typecheck the day its
 * `never` line is deleted, so a typed call can never drop a timeout silently.
 */
describe('the old duration keys are refused by the types', () => {
  test('installShutdownSignals, the native listener, the idle timeout guard and the mail types', () => {
    // @ts-expect-error timeoutMs was renamed timeout
    const signals: IShutdownSignalsOptions = { timeoutMs: 1 };
    const listener: Partial<ConstructorParameters<typeof GRPCListenerHelper>[0]> = {
      // @ts-expect-error idleTimeoutMs was renamed idleTimeout
      idleTimeoutMs: 1,
    };
    // @ts-expect-error seconds was renamed timeout
    const restore: Parameters<typeof GRPCTimeoutGuard.restore>[0] = { seconds: 1 };
    // @ts-expect-error expiresInMinutes was renamed expiresIn
    const result: Partial<IMailProcessorResult> = { expiresInMinutes: 1 };
    // @ts-expect-error codeExpiryMinutes was renamed codeExpiry
    const code: Partial<IVerificationGenerationOptions> = { codeExpiryMinutes: 1 };
    // @ts-expect-error tokenExpiryHours was renamed tokenExpiry
    const token: Partial<IVerificationGenerationOptions> = { tokenExpiryHours: 1 };

    expect([signals, listener, restore, result, code, token]).toHaveLength(6);
  });
});

describe('the defaults keep their old durations', () => {
  const ms = (duration: Parameters<typeof DurationMultipliers.toMilliseconds>[0]) => {
    return DurationMultipliers.toMilliseconds(duration);
  };

  test('server shutdown 15 s, native shutdown 10 s, idle timeout 10 s, mail backoff 1 s', () => {
    expect(ms(ServerShutdown.DEFAULT_TIMEOUT)).toBe(15_000);
    expect(ms(DEFAULT_SHUTDOWN_TIMEOUT)).toBe(10_000);
    expect(ms(GRPCTimeoutGuard.DEFAULT_IDLE_TIMEOUT)).toBe(10_000);
    expect(ms(MailDefaults.BACKOFF_DELAY)).toBe(1_000);
  });
});

describe('the native listener reads its durations once, in milliseconds', () => {
  const build = (opts: { shutdownTimeout?: { value: number; unit: 'second' | 'minute' } }) => {
    return new GRPCListenerHelper({
      options: { port: 0, shutdownTimeout: opts.shutdownTimeout },
      routes: new Map(),
      fetch: () => {
        return new Response();
      },
      idleTimeout: { value: 2, unit: DurationUnits.SECOND },
      shutdown: new AbortController(),
    });
  };

  test('idleTimeout and shutdownTimeout are converted at construction', () => {
    const listener = build({ shutdownTimeout: { value: 2, unit: DurationUnits.MINUTE } });

    expect(Reflect.get(listener, 'idleTimeoutMs')).toBe(2_000);
    expect(Reflect.get(listener, 'shutdownTimeoutMs')).toBe(120_000);
  });

  test('a shutdownTimeout of zero is refused', () => {
    expect(() => {
      return build({ shutdownTimeout: { value: 0, unit: DurationUnits.SECOND } });
    }).toThrow('native.shutdownTimeout');
  });
});

describe('the casbin cache lifetime', () => {
  test('cached.options.expiresIn below 10 seconds is refused, in any unit', () => {
    const enforcer = new CasbinAuthorizationEnforcer({
      model: { driver: 'text', definition: '' },
      cached: { use: false },
    });

    const check = (value: number, unit: 'second' | 'minute') => {
      return () => {
        return enforcer['validateExpiresIn']({ expiresIn: { value, unit } });
      };
    };

    expect(check(9, DurationUnits.SECOND)).toThrow('expiresIn');
    expect(check(1, DurationUnits.MINUTE)).not.toThrow();
  });
});
