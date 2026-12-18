import { describe, expect, test } from 'bun:test';
import { DurationUnits } from '#src/common/constants/duration';
import { Rejection } from '@venizia/dev-configs/testing';
import { RetryBackoffStrategies, Retry, RetryJitterModes } from '#src/modules/retry/index';

const FIXED = {
  strategy: RetryBackoffStrategies.FIXED,
  initialDelay: { value: 5, unit: DurationUnits.MILLISECOND },
  jitter: RetryJitterModes.NONE,
} as const;

describe('Retry.run - getDelay is a floor for the next wait', () => {
  test('a longer floor than the backoff is the delay that is slept and reported', async () => {
    const delays: number[] = [];
    let calls = 0;

    const result = await Retry.run({
      operation: 'floor',
      maxAttempts: 2,
      backoff: FIXED,
      getDelay: () => {
        return { value: 40, unit: DurationUnits.MILLISECOND };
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
    expect(delays).toEqual([40]);
  });

  test('a shorter floor never shortens the backoff, and undefined leaves it alone', async () => {
    const delays: number[] = [];
    let calls = 0;

    await Retry.run({
      operation: 'shorter',
      maxAttempts: 3,
      backoff: FIXED,
      getDelay: ({ attempt }) => {
        return attempt === 1 ? { value: 1, unit: DurationUnits.MILLISECOND } : undefined;
      },
      onRetry: ({ nextDelay }) => {
        delays.push(nextDelay.value);
      },
      execution: () => {
        calls += 1;

        if (calls < 3) {
          throw new Error('again');
        }

        return 'ok';
      },
    });

    expect(delays).toEqual([5, 5]);
  });

  test('a floor that does not fit the total budget ends the retries and rethrows the error', async () => {
    let calls = 0;

    const failure = await Rejection.of({
      task: Retry.run({
        operation: 'budget',
        maxAttempts: 5,
        maxTotal: { value: 50, unit: DurationUnits.MILLISECOND },
        backoff: FIXED,
        getDelay: () => {
          return { value: 10, unit: DurationUnits.SECOND };
        },
        execution: () => {
          calls += 1;

          throw new Error('always');
        },
      }),
    });

    expect((failure as Error).message).toBe('always');
    expect(calls).toBe(1);
  });

  test('getDelay receives the attempt and the error', async () => {
    const seen: Array<{ attempt: number; message: string }> = [];
    let calls = 0;

    await Retry.run({
      operation: 'context',
      maxAttempts: 2,
      backoff: FIXED,
      getDelay: ({ attempt, error }) => {
        seen.push({ attempt, message: (error as Error).message });

        return undefined;
      },
      execution: () => {
        calls += 1;

        if (calls === 1) {
          throw new Error('boom');
        }

        return 1;
      },
    });

    expect(seen).toEqual([{ attempt: 1, message: 'boom' }]);
  });
});
