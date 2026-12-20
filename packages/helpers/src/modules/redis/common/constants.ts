import { DurationUnits } from '#src/common/constants/duration';
import {
  type IRetryBackoffOptions,
  RetryBackoffStrategies,
  RetryJitterModes,
} from '#src/modules/retry/index';

/** Reconnect defaults of a Redis helper. */
export class RedisDefaults {
  /** The port of a data node when none is given. */
  static readonly PORT = 6379;
  /** Reconnect attempts before the helper gives up: `0` never reconnects, `RETRY_FOREVER` never stops. */
  static readonly MAX_RETRY = 5;
  static readonly RETRY_FOREVER = -1;

  /** The wait before reconnect attempt N, computed by `Retry.delayOf`. */
  static readonly RECONNECT_BACKOFF = {
    strategy: RetryBackoffStrategies.EXPONENTIAL,
    initialDelay: { value: 1, unit: DurationUnits.SECOND },
    multiplier: 2,
    maxDelay: { value: 30, unit: DurationUnits.SECOND },
    jitter: RetryJitterModes.EQUAL,
  } satisfies IRetryBackoffOptions;
}

/** Ceiling on a caller-sized fan-out over one connection; a burst larger than this queues rather than piles up. */
export class RedisConcurrency {
  static readonly PUBLISH_LIMIT = 32;
}
