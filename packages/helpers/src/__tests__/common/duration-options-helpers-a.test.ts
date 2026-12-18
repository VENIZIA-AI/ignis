import { describe, expect, spyOn, test } from 'bun:test';
import { Rejection } from '@venizia/dev-configs/testing';
import { DurationMultipliers, DurationUnits } from '#src/common/constants/duration';
import { URLSafetyDefaults } from '#src/modules/network/url/safety/common/constants';
import { RedisDefaults } from '#src/modules/redis/common/constants';
import { RetryBackoffStrategies, RetryDefaults, RetryJitterModes } from '#src/modules/retry/index';
import { Retry } from '#src/modules/retry/index';
import { Execution } from '#src/modules/execution/index';
import { BasePoolHelper, type IPoolOptions } from '#src/modules/pool/index';
import { NetworkTCPServer } from '#src/modules/network/index';
import { RedisConnection } from '#src/modules/redis/index';
import { NativeFetcher } from '#src/modules/network/http-request/fetcher/native-fetcher';
import type {
  IHTTPRetryOptions,
  IFetcherDefaults,
} from '#src/modules/network/http-request/fetcher/common/types';
import type { IRequestOptions } from '#src/modules/network/http-request/fetcher/base-fetcher';
import type { IRetryBackoffOptions } from '#src/modules/retry/common/types';

const toMs = (opts: Parameters<typeof DurationMultipliers.toMilliseconds>[0]) => {
  return DurationMultipliers.toMilliseconds(opts);
};

describe('the defaults keep their old real durations', () => {
  test('retry, reconnect, url guard', () => {
    expect(toMs(RetryDefaults.INITIAL_DELAY)).toBe(250);
    expect(toMs(RetryDefaults.MAX_DELAY)).toBe(30_000);
    expect(toMs(RedisDefaults.RECONNECT_BACKOFF.initialDelay)).toBe(1000);
    expect(toMs(RedisDefaults.RECONNECT_BACKOFF.maxDelay)).toBe(30_000);
    expect(toMs(URLSafetyDefaults.TIMEOUT)).toBe(10_000);
  });
});

describe('retry: a duration reaches the helper as milliseconds', () => {
  const NO_JITTER = { jitter: RetryJitterModes.NONE } as const;

  test('backoff delays convert once and name the option when refused', () => {
    expect(
      Retry.delayOf({
        attempt: 2,
        backoff: {
          strategy: RetryBackoffStrategies.FIXED,
          initialDelay: { value: 1.5, unit: DurationUnits.SECOND },
          ...NO_JITTER,
        },
      }),
    ).toBe(1500);

    expect(
      Retry.delayOf({
        attempt: 1,
        backoff: {
          initialDelay: { value: 5, unit: DurationUnits.MINUTE },
          maxDelay: { value: 2, unit: DurationUnits.SECOND },
          ...NO_JITTER,
        },
      }),
    ).toBe(2000);

    expect(() => {
      return Retry.delayOf({
        attempt: 1,
        backoff: { initialDelay: { value: -1, unit: DurationUnits.SECOND } },
      });
    }).toThrow(/backoff\.initialDelay/);
    expect(() => {
      return Retry.delayOf({
        attempt: 1,
        backoff: { maxDelay: { value: Number.NaN, unit: DurationUnits.SECOND } },
      });
    }).toThrow(/backoff\.maxDelay/);
  });

  test('getDelay, maxTotal and perAttemptTimeout take durations', async () => {
    const delays: number[] = [];
    let calls = 0;

    const result = await Retry.run({
      operation: 'units',
      maxAttempts: 2,
      maxTotal: { value: 1, unit: DurationUnits.MINUTE },
      perAttemptTimeout: { value: 5, unit: DurationUnits.SECOND },
      backoff: {
        strategy: RetryBackoffStrategies.FIXED,
        initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
        ...NO_JITTER,
      },
      getDelay: () => {
        return { value: 0.02, unit: DurationUnits.SECOND };
      },
      onRetry: ({ nextDelay }) => {
        delays.push(nextDelay.value);
      },
      execution: () => {
        calls += 1;

        if (calls === 1) {
          throw new Error('first');
        }

        return 'done';
      },
    });

    expect(result).toBe('done');
    expect(delays).toEqual([20]);
  });

  test('a refused maxTotal or perAttemptTimeout throws before the first attempt', async () => {
    let ran = false;

    const execution = () => {
      ran = true;
    };

    await Rejection.expect({
      task: Retry.run({
        operation: 'bad-total',
        maxTotal: { value: -1, unit: DurationUnits.SECOND },
        execution,
      }),
      message: /maxTotal/,
    });
    await Rejection.expect({
      task: Retry.run({
        operation: 'bad-attempt',
        perAttemptTimeout: { value: Number.NaN, unit: DurationUnits.SECOND },
        execution,
      }),
      message: /perAttemptTimeout/,
    });
    expect(ran).toBe(false);
  });

  test('the old keys are refused by the types', () => {
    // @ts-expect-error initialDelayMs was renamed initialDelay
    const initial: IRetryBackoffOptions = { initialDelayMs: 1 };
    // @ts-expect-error maxDelayMs was renamed maxDelay
    const max: IRetryBackoffOptions = { maxDelayMs: 1 };
    // @ts-expect-error scheduleMs was renamed schedule
    const schedule: IRetryBackoffOptions = { scheduleMs: [1] };
    // @ts-expect-error maxTotalMs was renamed maxTotal
    const httpRetry: IHTTPRetryOptions = { maxTotalMs: 1 };
    const run = Retry.run({
      operation: 'old-keys',
      // @ts-expect-error maxTotalMs was renamed maxTotal
      maxTotalMs: 1,
      // @ts-expect-error perAttemptTimeoutMs was renamed perAttemptTimeout
      perAttemptTimeoutMs: 1,
      // @ts-expect-error getDelayMs was renamed getDelay
      getDelayMs: () => {
        return 1;
      },
      execution: () => {
        return 1;
      },
    });

    expect([initial, max, schedule, httpRetry]).toHaveLength(4);
    expect(run).toBeInstanceOf(Promise);
  });
});

describe('execution: withTimeout', () => {
  test('arms the timer with the converted milliseconds', async () => {
    const spy = spyOn(globalThis, 'setTimeout');

    try {
      const value = await Execution.withTimeout({
        call: () => {
          return 'fast';
        },
        timeout: { value: 2, unit: DurationUnits.SECOND },
      });

      expect(value).toBe('fast');
      expect(
        spy.mock.calls.some((args) => {
          return args[1] === 2000;
        }),
      ).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  test('a refused duration rejects naming the option; the old key is refused by the types', async () => {
    await Rejection.expect({
      task: Execution.withTimeout({
        call: () => {
          return 1;
        },
        timeout: { value: -1, unit: DurationUnits.SECOND },
      }),
      message: /timeout/,
    });

    const old = Execution.withTimeout({
      call: () => {
        return 1;
      },
      timeout: { value: 1, unit: DurationUnits.SECOND },
      // @ts-expect-error timeoutMs was renamed timeout
      timeoutMs: 1,
    });

    const result = await old;
    expect(result).toBe(1);
  });
});

describe('pool: acquireTimeout', () => {
  const build = (extra: Partial<IPoolOptions<{ id: number }>>) => {
    let n = 0;

    return new BasePoolHelper<{ id: number }>({
      size: 1,
      create: () => {
        n += 1;

        return { id: n };
      },
      ...extra,
    });
  };

  test('arms the acquire timer with the converted milliseconds', async () => {
    const pool = build({ acquireTimeout: { value: 3, unit: DurationUnits.SECOND } });
    const held = await pool.acquire();
    const spy = spyOn(globalThis, 'setTimeout');

    try {
      const waiting = pool.acquire().catch((error: unknown) => {
        return error;
      });

      expect(
        spy.mock.calls.some((args) => {
          return args[1] === 3000;
        }),
      ).toBe(true);

      pool.release({ resource: held });
      const second = await waiting;

      expect(second).toEqual({ id: 1 });
    } finally {
      spy.mockRestore();
      await pool.destroy();
    }
  });

  test('a refused duration throws on construction; the old key is refused by the types', () => {
    expect(() => {
      return build({ acquireTimeout: { value: -1, unit: DurationUnits.SECOND } });
    }).toThrow(/acquireTimeout/);

    // @ts-expect-error acquireTimeoutMs was renamed acquireTimeout
    const options: Partial<IPoolOptions<number>> = { acquireTimeoutMs: 1 };

    expect(options).toBeDefined();
  });
});

describe('network: fetcher timeout, retry budget and TCP authenticate window', () => {
  test('a refused timeout or maxTotal rejects before anything is sent', async () => {
    const fetcher = new NativeFetcher({ name: 'units' });

    await Rejection.expect({
      task: fetcher.get({
        url: 'http://example.test/a',
        timeout: { value: -1, unit: DurationUnits.SECOND },
      }),
      message: /timeout/,
    });
    await Rejection.expect({
      task: fetcher.get({
        url: 'http://example.test/a',
        retry: { maxTotal: { value: Number.NaN, unit: DurationUnits.SECOND } },
      }),
      message: /maxTotal/,
    });
  });

  test('the TCP authenticate duration is validated where the server is built', () => {
    const build = (value: number) => {
      return NetworkTCPServer.newInstance({
        identifier: 'duration-units',
        serverOptions: {},
        listenOptions: { port: 0, host: '127.0.0.1' },
        authenticateOptions: { required: true, duration: { value, unit: DurationUnits.SECOND } },
      });
    };

    expect(() => {
      return build(0);
    }).toThrow('TCP Server | Invalid authenticate duration');
    expect(() => {
      return build(-1);
    }).toThrow(/authenticateOptions\.duration/);
  });

  test('the old keys are refused by the types', () => {
    // @ts-expect-error maxTotalMs was renamed maxTotal
    const request: Partial<IRequestOptions> = { retry: { maxTotalMs: 1 } };
    // @ts-expect-error a bare number is no timeout
    const defaults: IFetcherDefaults = { timeout: 50 };

    expect([request, defaults]).toHaveLength(2);
  });
});

describe('redis: waitForReady timeout', () => {
  test('the old key is refused by the types', async () => {
    const client = JSON.parse('{"status":"ready"}');
    // @ts-expect-error timeoutMs was renamed timeout
    const pending = RedisConnection.waitForReady({ client, timeoutMs: 1 });

    expect(pending).toBeInstanceOf(Promise);
    await pending;
  });
});
