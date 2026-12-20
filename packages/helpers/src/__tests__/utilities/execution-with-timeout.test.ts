import { DurationUnits } from '#src/common/constants/duration';
import { ApplicationError } from '#src/modules/error/index';
import { Execution } from '#src/modules/execution/index';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

/** Counts the timers `withTimeout` arms with the given delay and how many of them were cleared. */
const trackTimers = (delay: number) => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const armed = new Set<unknown>();

  globalThis.setTimeout = ((handler: unknown, ms?: number, ...rest: unknown[]) => {
    const handle = (realSet as TAnyTimer)(handler, ms, ...rest);

    if (ms === delay) {
      armed.add(handle);
    }

    return handle;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((handle?: unknown) => {
    armed.delete(handle);

    return (realClear as TAnyTimer)(handle);
  }) as typeof clearTimeout;

  return {
    pending: () => {
      return armed.size;
    },
    restore: () => {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
};

type TAnyTimer = (...args: unknown[]) => unknown;

/** What the promise rejects with; fails the test when it resolves. */
const rejectionOf = async (execution: Promise<unknown>): Promise<unknown> => {
  try {
    await execution;
  } catch (error) {
    return error;
  }

  throw new Error('Expected the promise to reject, but it resolved');
};

const LIMIT_MS = 4321;

describe('Execution.withTimeout', () => {
  let timers: ReturnType<typeof trackTimers>;

  beforeEach(() => {
    timers = trackTimers(LIMIT_MS);
  });

  afterEach(() => {
    timers.restore();
  });

  test('the call wins: resolves with its result and leaves no timer behind', async () => {
    const result = await Execution.withTimeout({
      call: async () => {
        return 'done';
      },
      timeout: { value: LIMIT_MS, unit: DurationUnits.MILLISECOND },
    });

    expect(result).toBe('done');
    expect(timers.pending()).toBe(0);
  });

  test('a synchronous return value is accepted', async () => {
    const result2 = await Execution.withTimeout({
      call: () => {
        return 7;
      },
      timeout: { value: LIMIT_MS, unit: DurationUnits.MILLISECOND },
    });
    expect(result2).toBe(7);
    expect(timers.pending()).toBe(0);
  });

  test('the timeout wins: rejects with an ApplicationError carrying the message', async () => {
    timers.restore();

    const error = await rejectionOf(
      Execution.withTimeout({
        call: () => {
          return new Promise<never>(() => {});
        },
        timeout: { value: 5, unit: DurationUnits.MILLISECOND },
        message: 'upstream too slow',
      }),
    );

    expect(ApplicationError.isApplicationError(error)).toBe(true);
    expect((error as Error).message).toContain('upstream too slow');
  });

  test('the timeout error carries 504, the largest timer is accepted', async () => {
    const error = await rejectionOf(
      Execution.withTimeout({
        call: () => {
          return new Promise<never>(() => {});
        },
        timeout: { value: 5, unit: DurationUnits.MILLISECOND },
      }),
    );

    expect((error as { statusCode?: number }).statusCode).toBe(504);
    const result4 = await Execution.withTimeout({
      call: () => {
        return 'ok';
      },
      timeout: { value: 2_147_483_647, unit: DurationUnits.MILLISECOND },
    });
    expect(result4).toBe('ok');
  });

  test('the default message names the limit', async () => {
    const error = await rejectionOf(
      Execution.withTimeout({
        call: () => {
          return new Promise<never>(() => {});
        },
        timeout: { value: 5, unit: DurationUnits.MILLISECOND },
      }),
    );

    expect(ApplicationError.isApplicationError(error)).toBe(true);
    expect((error as Error).message).toContain('5ms');
  });

  test('the call rejects: its own error passes through and the timer is cleared', async () => {
    const failure = new Error('boom');

    const error = await rejectionOf(
      Execution.withTimeout({
        call: async () => {
          throw failure;
        },
        timeout: { value: LIMIT_MS, unit: DurationUnits.MILLISECOND },
      }),
    );

    expect(error).toBe(failure);
    expect(timers.pending()).toBe(0);
  });

  test('a call that throws synchronously rejects the same way', async () => {
    const failure = new Error('sync boom');

    const error = await rejectionOf(
      Execution.withTimeout({
        call: () => {
          throw failure;
        },
        timeout: { value: LIMIT_MS, unit: DurationUnits.MILLISECOND },
      }),
    );

    expect(error).toBe(failure);
    expect(timers.pending()).toBe(0);
  });

  test('the losing call that rejects later raises no unhandled rejection', async () => {
    const unhandled: unknown[] = [];

    const onUnhandled = (reason: unknown) => {
      return unhandled.push(reason);
    };

    process.on('unhandledRejection', onUnhandled);

    try {
      const result3 = await rejectionOf(
        Execution.withTimeout({
          call: () => {
            return new Promise<never>((_resolve, reject) => {
              return setTimeout(() => {
                return reject(new Error('late'));
              }, 20);
            });
          },
          timeout: { value: 5, unit: DurationUnits.MILLISECOND },
        }),
      );
      expect(ApplicationError.isApplicationError(result3)).toBe(true);
      await Execution.sleep({ duration: { value: 40, unit: DurationUnits.MILLISECOND } });
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    expect(unhandled).toEqual([]);
  });

  test('a non-positive, non-finite or too large timeout rejects with an ApplicationError and never runs the call', async () => {
    let ran = false;

    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, 3_000_000_000]) {
      const error = await rejectionOf(
        Execution.withTimeout({
          call: () => {
            ran = true;
          },
          timeout: { value, unit: DurationUnits.MILLISECOND },
        }),
      );

      expect(ApplicationError.isApplicationError(error)).toBe(true);
    }

    expect(ran).toBe(false);
  });
});

describe('Execution.sleep', () => {
  test('resolves with undefined', async () => {
    const value: void = await Execution.sleep({
      duration: { value: 1, unit: DurationUnits.MILLISECOND },
    });

    expect(value).toBeUndefined();
  });

  test('refuses a negative duration by name', () => {
    expect(() => {
      return Execution.sleep({ duration: { value: -1, unit: DurationUnits.SECOND } });
    }).toThrow('Execution.sleep');
  });
});
