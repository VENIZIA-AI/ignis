import type { TValueOrPromise } from '#src/common/index';
import { getError } from '#src/modules/error/index';
import type { ILogger } from '#src/modules/logger/index';
import { Execution } from '#src/modules/execution/index';
import { RetryBackoffStrategies, RetryJitterModes } from '#src/modules/retry/common/constants';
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
    await Execution.sleep({ ms });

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

/** The pre-jitter delay for `attempt` (1-based, i.e. the delay AFTER attempt N failed). */
const delayOf = (opts: { attempt: number; backoff?: IRetryBackoffOptions }): number => {
  const { attempt } = opts;
  const {
    strategy = RetryBackoffStrategies.EXPONENTIAL,
    initialDelayMs = 250,
    multiplier = 2,
    maxDelayMs = 30_000,
    scheduleMs,
    jitter = RetryJitterModes.FULL,
  } = opts.backoff ?? {};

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
    case RetryBackoffStrategies.SCHEDULE: {
      if (!scheduleMs?.length) {
        throw getError({
          message: '[Retry.delayOf] strategy SCHEDULE requires a non-empty backoff.scheduleMs',
        });
      }

      delayMs = scheduleMs[Math.min(attempt - 1, scheduleMs.length - 1)];
      break;
    }
    default: {
      throw getError({
        message: `[Retry.delayOf] Unknown backoff strategy '${strategy}' | Expected one of: ${RetryBackoffStrategies.values().join(', ')}`,
      });
    }
  }

  delayMs = Math.min(delayMs, maxDelayMs);

  // `NaN` (a delay that is not a number, or 0 times a power past the number range) is no delay.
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
    case RetryJitterModes.EQUAL: {
      const half = delayMs / 2;

      return Math.floor(half + Math.random() * half);
    }
    default: {
      throw getError({
        message: `[Retry.delayOf] Unknown jitter mode '${jitter}' | Expected one of: ${RetryJitterModes.values().join(', ')}`,
      });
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
  backoff?: IRetryBackoffOptions;
  execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;
  shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;
  getDelayMs?: (context: IRetryContext) => number | undefined;
  onRetry?: (context: IRetryContext & { nextDelayMs: number }) => TValueOrPromise<void>;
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
    backoff,
    execution,
    shouldRetry,
    getDelayMs,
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
    const elapsedMs = Date.now() - startedAt;

    const verdict = shouldRetry ? shouldRetry({ attempt, error, elapsedMs }) : true;
    const isRetryAllowed = await verdict;

    if (!isRetryAllowed) {
      throw error;
    }

    if (attempt >= maxAttempts) {
      return { isResolved: false, error, isRetryAllowed: false };
    }

    // `getDelayMs` is a FLOOR (a server's Retry-After): the backoff never shortens it, and the deadline check below sees the longer wait.
    const nextDelayMs = Math.max(
      delayOf({ attempt, backoff }),
      getDelayMs?.({ attempt, error, elapsedMs }) ?? 0,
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

    await onRetry?.({ attempt, error, elapsedMs, nextDelayMs });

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
    return delayOf(opts);
  }

  /** True when `error` is a per-attempt timeout raised by `run`. */
  static isTimeout(error: unknown): boolean {
    return typeof error === 'object' && error !== null && TIMEOUT_MARKER in error;
  }

  /** Retries `execution` with backoff, bounded by `maxAttempts`/`maxTotalMs`. JS cannot cancel a running promise - `signal` only stops between attempts/sleeps, so a timed-out execution keeps running unless it honors the signal itself. */
  static async run<T>(opts: {
    signal?: AbortSignal;
    logger?: ILogger;
    operation: string;

    /** @default 3 */
    maxAttempts?: number;

    /** Total budget across attempts AND sleeps. Unlimited when omitted. */
    maxTotalMs?: number;

    /** Per-attempt race. No per-attempt timeout when omitted. */
    perAttemptTimeoutMs?: number;

    backoff?: IRetryBackoffOptions;

    execution: (context: { attempt: number; signal?: AbortSignal }) => TValueOrPromise<T>;

    /** Return `false` to stop retrying and rethrow `context.error` immediately. */
    shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;

    /** The least wait before the next attempt, in milliseconds (a server's `Retry-After`); the backoff delay applies when it is longer. `undefined` leaves the backoff alone. */
    getDelayMs?: (context: IRetryContext) => number | undefined;

    /** Observability hook, awaited before the backoff sleep. */
    onRetry?: (context: IRetryContext & { nextDelayMs: number }) => TValueOrPromise<void>;
  }): Promise<T> {
    const {
      operation,
      execution,
      maxAttempts = 3,
      maxTotalMs,
      perAttemptTimeoutMs,
      backoff,
      shouldRetry,
      getDelayMs,
      onRetry,
      signal,
      logger,
    } = opts;

    if (maxAttempts < 1) {
      throw getError({
        message: `[Retry.run][${operation}] maxAttempts must be >= 1 | Got: ${maxAttempts}`,
      });
    }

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
        backoff,
        execution,
        shouldRetry,
        getDelayMs,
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

    // The budget can run out BEFORE the first attempt (an expired `maxTotalMs`), leaving no error to rethrow; `throw undefined` would detonate inside the caller's own handler on `error.message`.
    if (lastError === undefined) {
      throw getError({
        message: `[Retry.run][${operation}] Time budget exhausted before any attempt ran | maxTotalMs: ${maxTotalMs}`,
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
    maxTotalMs?: number;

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
      maxTotalMs,
      backoff,
      execution,
      until,
    } = opts;

    // Not `< 1`: that lets `NaN` through, and the loop below ends on the attempt count.
    if (!(maxAttempts >= 1)) {
      throw getError({
        message: `[Retry.until][${operation}] maxAttempts must be >= 1 | Got: ${maxAttempts}`,
      });
    }

    // Surfaced before the first execution - a misconfigured backoff discovered mid-loop would discard an already-fetched result.
    delayOf({ attempt: 1, backoff });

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

      const nextDelayMs = delayOf({ attempt, backoff });

      if (nextDelayMs > 0) {
        await sleepWithSignal({ ms: nextDelayMs, operation, signal });
      }
    }
  }
}
