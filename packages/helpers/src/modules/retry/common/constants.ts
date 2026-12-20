import { ConstClass } from '#src/common/const-class';
import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import type { TConstValue } from '#src/common/index';

/** How the retry delay grows between attempts. */
export class RetryBackoffStrategies extends ConstClass {
  static readonly FIXED = 'fixed';
  static readonly LINEAR = 'linear';
  static readonly EXPONENTIAL = 'exponential';

  /** An explicit per-attempt cap schedule, e.g. [{ value: 250, unit: 'millisecond' }, { value: 1, unit: 'second' }]; the last entry repeats. */
  static readonly SCHEDULE = 'schedule';
}

/** Union of the `RetryBackoffStrategies` values. */
export type TRetryBackoffStrategy = TConstValue<typeof RetryBackoffStrategies>;

/** How randomness is applied to a computed retry delay. */
export class RetryJitterModes extends ConstClass {
  /** The computed delay is used as-is. */
  static readonly NONE = 'none';

  /** Uniform random in [0, delay) - decorrelates a thundering herd hardest. */
  static readonly FULL = 'full';

  /** delay/2 + uniform random in [0, delay/2) - jittered but never less than half the delay. */
  static readonly EQUAL = 'equal';
}

/** Union of the `RetryJitterModes` values. */
export type TRetryJitterMode = TConstValue<typeof RetryJitterModes>;

/** The backoff delays used when `backoff` leaves one unset. */
export class RetryDefaults {
  static readonly INITIAL_DELAY: IDuration = { value: 250, unit: DurationUnits.MILLISECOND };
  static readonly MAX_DELAY: IDuration = { value: 30, unit: DurationUnits.SECOND };
}
