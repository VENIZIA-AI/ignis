import { DurationMultipliers, DurationUnits, type IDuration } from '#src/common/constants/duration';
import type { TValueOrPromise } from '#src/common/index';
import { getError } from '#src/modules/error/index';
import { Execution } from '#src/modules/execution/index';
import type { ILogger } from '#src/modules/logger/index';
import {
  RetryBackoffStrategies,
  RetryDefaults,
  RetryJitterModes,
} from '#src/modules/retry/common/constants';
import type { IRetryBackoffOptions, IRetryContext } from '#src/modules/retry/common/types';

type TRetryAttemptOutcome<T> =
  | { isResolved: true; value: T }
  | { isResolved: false; error: unknown; isRetryAllowed: boolean };

/** Marks the error a per-attempt timeout raises, so `Retry.isTimeout` tells it from an error of the task itself. */
const TIMEOUT_MARKER = Symbol.for('@venizia/ignis-helpers:retry-timeout');

const buildTimeoutError = (opts: { operation: string; timeoutMs: number }) => {
  const error = getError({
    message: `[Retry.run][${opts.operation}] Timed out after ${opts.timeoutMs}ms`,
  });
  Object.defineProperty(error, TIMEOUT_MARKER, { value: true });

  return error;
};

const throwIfAborted = (opts: { operation: string; signal?: AbortSignal }) => {
  if (opts.signal?.aborted) {
    throw getError({
      message: `[Retry.run][${opts.operation}] Aborted | Reason: ${String(opts.signal.reason ?? 'unknown')}`,
    });
  }
};

/** `sleep` that wakes up early (and rejects) when `signal` aborts mid-wait. */
const sleepWithSignal = async (opts: { ms: number; operation: string; signal?: AbortSignal }) => {
  const { ms, operation, signal } = opts;

  if (!signal) {
    await Execution.sleep({ duration: { value: ms, unit: DurationUnits.MILLISECOND } });

    return;
  }

  throwIfAborted({ operation, signal });

  // The listener is removed in `finally` rather than by the timer callback - the two would otherwise have to reference each other, and a leaked listener on a long-lived signal accumulates across retries.
  let removeAbortListener = () => {};

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, ms);

      const onAbort = () => {
        clearTimeout(timer);
        reject(
          getError({
            message: `[Retry.run][${operation}] Aborted during backoff | Reason: ${String(signal.reason ?? 'unknown')}`,
          }),
        );
      };

      removeAbortListener = () => {
        return signal.removeEventListener('abort', onAbort);
      };

      signal.addEventListener('abort', onAbort, { once: true });
    });
  } finally {
    removeAbortListener();
  }
};

/** Races `execution` against `timeoutMs` (`<= 0`/omitted = no timeout). The losing execution keeps running - JS promises cannot be cancelled - so pass `signal` through for cooperative cancellation. */
const runWithTimeout = async <T>(opts: {
  operation: string;
  timeoutMs?: number;
  execution: () => TValueOrPromise<T>;
}): Promise<T> => {
  const { operation, timeoutMs, execution } = opts;

  if (!timeoutMs || timeoutMs <= 0) {
    return execution();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(buildTimeoutError({ operation, timeoutMs }));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([Promise.resolve().then(execution), timeoutPromise]);

    return result;
  } finally {
    clearTimeout(timer);
  }
};

/** A backoff with every duration read once, so a bad one is refused when the retry starts, before any attempt runs. */
interface IResolvedBackoff {
  strategy: string;
  initialDelayMs: number;
  maxDelayMs: number;
  multiplier: number;
  scheduleMs: number[];
  jitter: string;
}

const resolveBackoff = (backoff?: IRetryBackoffOptions): IResolvedBackoff => {
  const {
    strategy = RetryBackoffStrategies.EXPONENTIAL,
    initialDelay = RetryDefaults.INITIAL_DELAY,
    multiplier = 2,
    maxDelay = RetryDefaults.MAX_DELAY,
    schedule = [],
    jitter = RetryJitterModes.FULL,
  } = backoff ?? {};

  if (!RetryBackoffStrategies.isValid(strategy)) {
    throw getError({
      message: `[Retry.delayOf] Unknown backoff strategy '${strategy}' | Expected one of: ${RetryBackoffStrategies.values().join(', ')}`,
    });
  }

  if (!RetryJitterModes.isValid(jitter)) {
    throw getError({
      message: `[Retry.delayOf] Unknown jitter mode '${jitter}' | Expected one of: ${RetryJitterModes.values().join(', ')}`,
    });
  }

  if (strategy === RetryBackoffStrategies.SCHEDULE && schedule.length === 0) {
    throw getError({
      message: '[Retry.delayOf] strategy SCHEDULE requires a non-empty backoff.schedule',
    });
  }

  return {
    strategy,
    jitter,
    multiplier,
    initialDelayMs: DurationMultipliers.requireMilliseconds({
      duration: initialDelay,
      name: 'backoff.initialDelay',
    }),
    maxDelayMs: DurationMultipliers.requireMilliseconds({
      duration: maxDelay,
      name: 'backoff.maxDelay',
    }),
    scheduleMs: schedule.map((duration, index) => {
      return DurationMultipliers.requireMilliseconds({
        duration,
        name: `backoff.schedule[${index}]`,
      });
    }),
  };
};

/** The pre-jitter delay for `attempt` (1-based, i.e. the delay AFTER attempt N failed), then jittered. */
const delayOf = (opts: { attempt: number; resolved: IResolvedBackoff }): number => {
  const { attempt, resolved } = opts;
  const { strategy, initialDelayMs, maxDelayMs, multiplier, scheduleMs, jitter } = resolved;

  let delayMs: number;

  switch (strategy) {
    case RetryBackoffStrategies.FIXED: {
      delayMs = initialDelayMs;
      break;
    }
    case RetryBackoffStrategies.LINEAR: {
      delayMs = initialDelayMs * attempt;
      break;
    }
    case RetryBackoffStrategies.EXPONENTIAL: {
      delayMs = initialDelayMs * Math.pow(multiplier, attempt - 1);
      break;
    }
    default: {
      delayMs = scheduleMs[Math.min(attempt - 1, scheduleMs.length - 1)];
      break;
    }
  }

  delayMs = Math.min(delayMs, maxDelayMs);

  // `NaN` (0 times a power past the number range) is no delay.
  if (Number.isNaN(delayMs) || delayMs <= 0) {
    return 0;
  }

  switch (jitter) {
    case RetryJitterModes.NONE: {
      return delayMs;
    }
    case RetryJitterModes.FULL: {
      return Math.floor(Math.random() * delayMs);
    }
    default: {
      const half = delayMs / 2;

      return Math.floor(half + Math.random() * half);
    }
  }
};

/** One `Retry.run` attempt and everything that follows a failure: `shouldRetry` refusing rethrows, otherwise the bounds are checked and - when another attempt is allowed - the retry is logged, `onRetry` awaited and the backoff slept, all before returning. */
const runAttempt = async <T>(opts: {
  attempt: number;
  attemptTimeoutMs?: number;
  startedAt: number;
  deadline?: number;
  maxAttempts: number;
  operation: string;
  signal?: AbortSignal;
  logger?: ILogger;
  resolved: IResolvedBackoff;
  execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;
  shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;
  getDelay?: (context: IRetryContext) => IDuration | undefined;
  onRetry?: (context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>;
}): Promise<TRetryAttemptOutcome<T>> => {
  const {
    attempt,
    attemptTimeoutMs,
    startedAt,
    deadline,
    maxAttempts,
    operation,
    signal,
    logger,
    resolved,
    execution,
    shouldRetry,
    getDelay,
    onRetry,
  } = opts;

  try {
    const value = await runWithTimeout({
      operation,
      timeoutMs: attemptTimeoutMs,
      execution: () => {
        return execution({ attempt, signal });
      },
    });

    return { isResolved: true, value };
  } catch (error) {
    const elapsed: IDuration = {
      value: Date.now() - startedAt,
      unit: DurationUnits.MILLISECOND,
    };

    const verdict = shouldRetry ? shouldRetry({ attempt, error, elapsed }) : true;
    const isRetryAllowed = await verdict;

    if (!isRetryAllowed) {
      throw error;
    }

    if (attempt >= maxAttempts) {
      return { isResolved: false, error, isRetryAllowed: false };
    }

    // `getDelay` is a FLOOR (a server's Retry-After): the backoff never shortens it, and the deadline check below sees the longer wait.
    const asked = getDelay?.({ attempt, error, elapsed });
    const nextDelayMs = Math.max(
      delayOf({ attempt, resolved }),
      asked === undefined
        ? 0
        : DurationMultipliers.requireMilliseconds({ duration: asked, name: 'getDelay()' }),
    );

    if (deadline && Date.now() + nextDelayMs >= deadline) {
      return { isResolved: false, error, isRetryAllowed: false };
    }

    logger
      ?.for('Retry.run')
      .debug(
        '[%s] Attempt %d/%d failed - retrying in %dms | Error: %s',
        operation,
        attempt,
        maxAttempts,
        nextDelayMs,
        error,
      );

    await onRetry?.({
      attempt,
      error,
      elapsed,
      nextDelay: { value: nextDelayMs, unit: DurationUnits.MILLISECOND },
    });

    if (nextDelayMs > 0) {
      await sleepWithSignal({ ms: nextDelayMs, operation, signal });
    }

    return { isResolved: false, error, isRetryAllowed: true };
  }
};

/**
 * Retries a call with backoff (`run`), or until a result satisfies a condition (`until`). The helpers the two share are
 * module-private: nothing else reads them.
 */
export class Retry {
  /** The pre-jitter delay for `attempt` (1-based, i.e. the delay AFTER attempt N failed), then jittered; it is never `NaN`. */
  static delayOf(opts: { attempt: number; backoff?: IRetryBackoffOptions }): number {
    return delayOf({ attempt: opts.attempt, resolved: resolveBackoff(opts.backoff) });
  }

  /** True when `error` is a timeout raised by `run` (a per-attempt timeout) or by `Execution.withTimeout`. */
  static isTimeout(error: unknown): boolean {
    return typeof error === 'object' && error !== null && TIMEOUT_MARKER in error;
  }

  /** Retries `execution` with backoff, bounded by `maxAttempts`/`maxTotal`. JS cannot cancel a running promise - `signal` only stops between attempts/sleeps, so a timed-out execution keeps running unless it honors the signal itself. */
  static async run<T>(opts: {
    signal?: AbortSignal;
    logger?: ILogger;
    operation: string;

    /** @default 3 */
    maxAttempts?: number;

    /** Total budget across attempts AND sleeps. Unlimited when omitted. */
    maxTotal?: IDuration;

    /** Renamed `maxTotal`: the old key is refused at compile time only. */
    maxTotalMs?: never;

    /** Per-attempt race. No per-attempt timeout when omitted. */
    perAttemptTimeout?: IDuration;

    /** Renamed `perAttemptTimeout`: the old key is refused at compile time only. */
    perAttemptTimeoutMs?: never;

    backoff?: IRetryBackoffOptions;

    execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;

    /** Return `false` to stop retrying and rethrow `context.error` immediately. */
    shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;

    /** The least wait before the next attempt (a server's `Retry-After`); the backoff delay applies when it is longer. `undefined` leaves the backoff alone. */
    getDelay?: (context: IRetryContext) => IDuration | undefined;

    /** Renamed `getDelay`: the old key is refused at compile time only. */
    getDelayMs?: never;

    /** Observability hook, awaited before the backoff sleep. */
    onRetry?: (context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>;
  }): Promise<T> {
    const {
      operation,
      execution,
      maxAttempts = 3,
      maxTotal,
      perAttemptTimeout,
      backoff,
      shouldRetry,
      getDelay,
      onRetry,
      signal,
      logger,
    } = opts;

    if (maxAttempts < 1) {
      throw getError({
        message: `[Retry.run][${operation}] maxAttempts must be >= 1 | Got: ${maxAttempts}`,
      });
    }

    const resolved = resolveBackoff(backoff);

    const maxTotalMs =
      maxTotal === undefined
        ? undefined
        : DurationMultipliers.requireMilliseconds({ duration: maxTotal, name: 'maxTotal' });
    const perAttemptTimeoutMs =
      perAttemptTimeout === undefined
        ? undefined
        : DurationMultipliers.requireMilliseconds({
            duration: perAttemptTimeout,
            name: 'perAttemptTimeout',
          });

    const startedAt = Date.now();
    // `!== undefined`, never truthiness: a budget of 0 - or a negative one, which is what `deadline - Date.now()` yields under load - means NO time left, not unlimited time.
    const deadline = maxTotalMs !== undefined ? startedAt + maxTotalMs : undefined;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      throwIfAborted({ operation, signal });

      const remainingMs = deadline ? deadline - Date.now() : undefined;

      if (remainingMs !== undefined && remainingMs <= 0) {
        break;
      }

      let attemptTimeoutMs = perAttemptTimeoutMs;

      if (remainingMs !== undefined) {
        attemptTimeoutMs = attemptTimeoutMs ? Math.min(attemptTimeoutMs, remainingMs) : remainingMs;
      }

      const outcome = await runAttempt({
        attempt,
        attemptTimeoutMs,
        startedAt,
        deadline,
        maxAttempts,
        operation,
        signal,
        logger,
        resolved,
        execution,
        shouldRetry,
        getDelay,
        onRetry,
      });

      if (outcome.isResolved) {
        return outcome.value;
      }

      lastError = outcome.error;

      if (!outcome.isRetryAllowed) {
        break;
      }
    }

    const elapsedMs = Date.now() - startedAt;

    // The budget can run out BEFORE the first attempt (an expired `maxTotal`), leaving no error to rethrow; `throw undefined` would detonate inside the caller's own handler on `error.message`.
    if (lastError === undefined) {
      throw getError({
        message: `[Retry.run][${operation}] Time budget exhausted before any attempt ran | maxTotal: ${JSON.stringify(maxTotal)}`,
      });
    }

    logger
      ?.for('Retry.run')
      .warn('[%s] Exhausted retries | Elapsed: %dms | Error: %s', operation, elapsedMs, lastError);

    throw lastError;
  }

  /** Retries `execution` while `until(result)` returns false - for read-after-write staleness behind a replicated pool. Never worse than a single un-retried call: on exhaustion the LAST result is returned rather than an error, and a thrown error propagates immediately instead of being retried. Only wrap idempotent operations. */
  static async until<T>(opts: {
    signal?: AbortSignal;
    logger?: ILogger;
    operation: string;

    /** @default 3 */
    maxAttempts?: number;

    /** Bounds when a NEW attempt may start; it never interrupts an attempt already in flight, so the first execution always runs to completion - a budget of 0 just means "no retries". */
    maxTotal?: IDuration;

    /** Renamed `maxTotal`: the old key is refused at compile time only. */
    maxTotalMs?: never;

    backoff?: IRetryBackoffOptions;

    execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;

    /** Retry while this returns false. */
    until: (result: T) => boolean;
  }): Promise<T> {
    const {
      signal,
      logger,
      operation,
      maxAttempts = 3,
      maxTotal,
      backoff,
      execution,
      until,
    } = opts;

    const maxTotalMs =
      maxTotal === undefined
        ? undefined
        : DurationMultipliers.requireMilliseconds({ duration: maxTotal, name: 'maxTotal' });

    // Not `< 1`: that lets `NaN` through, and the loop below ends on the attempt count.
    if (!(maxAttempts >= 1)) {
      throw getError({
        message: `[Retry.until][${operation}] maxAttempts must be >= 1 | Got: ${maxAttempts}`,
      });
    }

    // Read before the first execution - a misconfigured backoff discovered mid-loop would discard an already-fetched result.
    const resolved = resolveBackoff(backoff);

    const startedAt = Date.now();

    for (let attempt = 1; ; attempt++) {
      throwIfAborted({ operation, signal });

      const result = await execution({ attempt, signal });

      if (until(result)) {
        return result;
      }

      const elapsedMs = Date.now() - startedAt;

      // `attempt + 1`: a fractional limit allows no attempt past its whole part.
      if (attempt + 1 > maxAttempts || (maxTotalMs !== undefined && elapsedMs >= maxTotalMs)) {
        logger
          ?.for('Retry.until')
          .warn('[%s] Exhausted retries - returning last (stale) result', operation);

        return result;
      }

      logger
        ?.for('Retry.until')
        .debug('[%s] until condition not met | Attempt: %d', operation, attempt);

      const nextDelayMs = delayOf({ attempt, resolved });

      if (nextDelayMs > 0) {
        await sleepWithSignal({ ms: nextDelayMs, operation, signal });
      }
    }
  }
}
