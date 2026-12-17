import { type ILogger } from '@/modules/logger';
import { round } from '@/modules/parser/round';

const DEFAULT_PERFORMANCE_DECIMAL = 6;
const SECONDS_DECIMAL = 9;

type TLogMethod = (message: string, ...args: unknown[]) => void;

/** Timing helpers on `performance.now()`: checkpoints, elapsed milliseconds and a measured task runner. */
export class PerformanceUtility {
  static getCheckpoint() {
    return performance.now();
  }

  static getExecuted(opts: { from: number; digit?: number }) {
    return round({
      value: performance.now() - opts.from,
      digits: opts.digit ?? DEFAULT_PERFORMANCE_DECIMAL,
    });
  }

  /** Seconds on the clock of `performance.now()`, to nine decimals: for measuring, not for dates. A worker thread has its own. */
  static getSeconds() {
    return round({ value: performance.now() / 1000, digits: SECONDS_DECIMAL });
  }

  static executeWithMeasure<R>(opts: {
    logger?: ILogger;
    level?: string;
    description?: string;
    args?: unknown;
    scope: string;
    task: () => R | Promise<R>;
  }) {
    return new Promise<R>((resolve, reject) => {
      const t = performance.now();
      const {
        logger = console,
        level = 'debug',
        scope,
        description = 'Executing',
        args,
        task,
      } = opts;

      // `level` names a method on whichever logger was passed, so it is looked up, not indexed; the call keeps `this` bound to that logger.
      const method: TLogMethod = Reflect.get(logger, level);

      const log = (message: string, ...params: unknown[]) => {
        return method.call(logger, message, ...params);
      };

      if (args) {
        log('[%s] START | %s... | Args: %j', scope, description, args);
      } else {
        log('[%s] START | %s ...', scope, description);
      }

      new Promise<R>((settle) => {
        settle(task());
      })
        .then(resolve)
        .catch(reject)
        .finally(() => {
          const took = performance.now() - t;

          if (args) {
            log('[%s] DONE | %s | Args: %j | Took: %s (ms)', scope, description, args, took);
          } else {
            log('[%s] DONE | %s | Took: %s (ms)', scope, description, took);
          }
        });
    });
  }
}
