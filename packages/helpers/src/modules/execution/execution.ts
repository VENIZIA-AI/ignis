import { DurationMultipliers, type IDuration } from '#src/common/constants/duration';
import { type TValueOrPromise } from '#src/common/index';
import { getError } from '#src/modules/error/index';
import { LoggerFactory } from '#src/modules/logger/factory/index';
import type { ILogger } from '#src/modules/logger/index';
import { Parser } from '#src/modules/parser/index';
import type { IExecutionFrame, IExecutionRunner, TExecutionRunOptions } from './common/types.ts';

/** An async task as `Execution.withLimit` takes it. */
export type TTask<T> = (...args: never[]) => Promise<T>;

/** Running work: who it runs for (`run`, `current`), waiting, a time limit, bounded concurrency and fire-and-forget. `fireAndForget` is not a `BaseHelper` member: TS cannot emit protected members on an exported ANONYMOUS class (TS4094), which is what factory-built controllers return; a static on a separate class has no such limit. */
export class Execution {
  /** The longest delay a timer takes (a signed 32-bit integer of milliseconds); a larger one fires after 1 ms. */
  private static readonly MAX_TIMER_MS = 2_147_483_647;
  /** `HTTP.ResultCodes.RS_5.GatewayTimeout`, written out: reading it would pull the whole status-code tree into a browser bundle. */
  private static readonly GATEWAY_TIMEOUT = 504;
  /** The key `Retry` marks its own timeout error with (`retry.ts`), so `Retry.isTimeout` answers true for the error of `withTimeout` too. */
  private static readonly TIMEOUT_MARKER = Symbol.for('@venizia/ignis-helpers:retry-timeout');

  /** True for a value with a callable `then`: a promise, or anything that is awaited like one. A type guard, so it keeps its positional `value`. */
  static isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
    return Parser.isObjectLike(value) && 'then' in value && typeof value.then === 'function';
  }

  /**
   * Installs what holds the current frame. The first install wins, so that two copies of the server layer share one
   * store; a later call changes nothing.
   */
  static setRunner(opts: { runner: IExecutionRunner }): void {
    globalThis.ignisExecutionRunner ??= opts.runner;
  }

  /** The frame the caller runs in, or `undefined` outside every frame. */
  static current(): IExecutionFrame | undefined {
    return globalThis.ignisExecutionRunner?.read();
  }

  /**
   * Runs `task` in a new frame and answers what it answers: a value for a synchronous task, a promise for an
   * asynchronous one, and a synchronous throw is thrown here. A promise or an async iterator the task returns keeps
   * the frame for the work it starts, as `AsyncLocalStorage.run` does. The innermost frame wins: it takes its mode
   * from this call alone, and inherits the request, the user and the values of the frame around it unless `isRoot`
   * is set. `values` and `userId` are claims of the caller: never copy them from a request without checking them.
   * Without a runner it throws: install one with `ExecutionRunner.install()`.
   */
  static run<Result>(opts: TExecutionRunOptions<Result>): Result {
    const runner = globalThis.ignisExecutionRunner;

    if (!runner) {
      throw getError({ message: '[Execution] no runner | call ExecutionRunner.install()' });
    }

    return runner.run(opts);
  }

  static sleep(opts: {
    duration: IDuration;
    /** Renamed `duration`: the old key is refused at compile time only. */
    ms?: never;
  }): Promise<void> {
    const milliseconds = DurationMultipliers.requireMilliseconds({
      duration: opts.duration,
      name: 'Execution.sleep',
    });

    // eslint-disable-next-line @venizia/prefer-execution-sleep -- this is the implementation the rule points at
    return new Promise((resolve) => {
      return setTimeout(resolve, milliseconds);
    });
  }

  /**
   * Runs `call` and resolves with its result, or rejects with an `ApplicationError` when `timeout` passes first
   * (`message` is the error text; the default names the limit). The timer is cleared on every path - the call wins,
   * the timeout wins, the call throws - so none is left behind. The call's own rejection passes through unchanged.
   * The losing call keeps running: a promise cannot be cancelled. The timeout error carries status 504 (Gateway
   * Timeout) and the marker `Retry.isTimeout` reads. `timeout` must be a positive duration of at most `2_147_483_647` milliseconds (the most a timer takes: a larger
   * one fires at once), else this rejects without running `call`.
   */
  static async withTimeout<T>(opts: {
    call: () => TValueOrPromise<T>;
    timeout: IDuration;
    /** Renamed `timeout`: the old key is refused at compile time only. */
    timeoutMs?: never;
    message?: string;
  }): Promise<T> {
    const { call, timeout: duration, message } = opts;
    const timeoutMs = DurationMultipliers.requireMilliseconds({ duration, name: 'timeout' });

    if (timeoutMs <= 0 || timeoutMs > Execution.MAX_TIMER_MS) {
      throw getError({
        message: `[withTimeout] timeout must be positive and at most ${Execution.MAX_TIMER_MS} ms | received: ${JSON.stringify(duration)}`,
      });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = getError({
          statusCode: Execution.GATEWAY_TIMEOUT,
          message: message ?? `[withTimeout] Timed out after ${timeoutMs}ms`,
        });
        Object.defineProperty(error, Execution.TIMEOUT_MARKER, { value: true });

        reject(error);
      }, timeoutMs);
    });

    try {
      const result = await Promise.race([
        new Promise<T>((resolve) => {
          return resolve(call());
        }),
        timeout,
      ]);

      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Execute async tasks with bounded concurrency. */
  static async withLimit<T>(opts: {
    tasks: Array<TTask<T>>;
    limit: number;
    onTaskDone?: <R>(opts: { result: R }) => TValueOrPromise<void>;
  }) {
    const { tasks, limit, onTaskDone } = opts;

    if (!Number.isInteger(limit) || limit < 1) {
      throw getError({
        message: `[withLimit] limit must be a positive integer | received: ${limit}`,
      });
    }

    const results: Promise<T>[] = [];
    const executing = new Set();

    for (const task of tasks) {
      const promise = task().then((result) => {
        executing.delete(promise);

        return result;
      });

      executing.add(promise);
      results.push(promise);

      if (executing.size >= limit) {
        const done = await Promise.race(executing);
        await onTaskDone?.({ result: done });
      }
    }

    await Promise.all(executing);

    return Promise.all(results);
  }

  /** Fire-and-forget: routes rejection to `logger` (or the framework logger of `scope`), passes sync results through untouched. */
  static fireAndForget(opts: {
    logger?: ILogger;
    scope: string;
    execution: TValueOrPromise<unknown>;
  }): void {
    const { logger, scope, execution } = opts;

    if (!Execution.isPromiseLike(execution)) {
      return;
    }

    Promise.resolve(execution).catch((error: unknown) => {
      // `%s` leaves out an error's own fields. The server providers print its stack with it, the console logger its message.
      const target = logger ? logger.for(scope) : LoggerFactory.getLogger([scope]);

      target.error('Unhandled error in fire-and-forget execution | Error: %s', error);
    });
  }
}
