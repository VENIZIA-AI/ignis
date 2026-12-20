import type { IDuration } from '#src/common/constants/duration';
import type { TRetryBackoffStrategy, TRetryJitterMode } from './constants.ts';

/** Retry delay settings; every field is optional. */
export interface IRetryBackoffOptions {
  /** @default RetryBackoffStrategies.EXPONENTIAL */
  strategy?: TRetryBackoffStrategy;

  /**
   * First delay. LINEAR adds it per attempt; EXPONENTIAL multiplies from it.
   *
   * @default { value: 250, unit: DurationUnits.MILLISECOND }
   */
  initialDelay?: IDuration;

  /** Renamed `initialDelay`: the old key is refused at compile time only. */
  initialDelayMs?: never;

  /**
   * EXPONENTIAL growth factor. Ignored by other strategies.
   *
   * @default 2
   */
  multiplier?: number;

  /**
   * Upper cap, applied BEFORE jitter.
   *
   * @default { value: 30, unit: DurationUnits.SECOND }
   */
  maxDelay?: IDuration;

  /** Renamed `maxDelay`: the old key is refused at compile time only. */
  maxDelayMs?: never;

  /** Required when strategy is SCHEDULE; the last entry repeats for later attempts. */
  schedule?: readonly IDuration[];

  /** Renamed `schedule`: the old key is refused at compile time only. */
  scheduleMs?: never;

  /** @default RetryJitterModes.FULL */
  jitter?: TRetryJitterMode;
}

/** State passed to retry callbacks: the attempt number, the error that triggered the retry and the time elapsed since the call began. */
export interface IRetryContext {
  attempt: number;
  error: unknown;
  elapsed: IDuration;
}
