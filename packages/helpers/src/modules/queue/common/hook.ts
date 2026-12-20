import { type TValueOrPromise } from '#src/common/types/index';
import { Execution } from '#src/modules/execution/index';
import type { ILogger } from '#src/modules/logger/index';

/** Runs user-supplied hooks so a throw or rejection is logged and never breaks the caller. */
export class QueueHook {
  /** Fire-and-forget a hook from inside an event listener. Takes a thunk because `Execution.fireAndForget` takes a VALUE - a synchronous throw would escape the guard and, inside an emitter callback, take the process down. Rejections still route to the logger. */
  static invoke(opts: {
    logger: ILogger;
    scope: string;
    execution: () => TValueOrPromise<unknown>;
  }): void {
    const { logger, scope, execution } = opts;

    try {
      Execution.fireAndForget({ logger, scope, execution: execution() });
    } catch (error) {
      logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  /** Await a user-supplied hook, absorbing sync throws and rejections without breaking the caller's state machine. */
  static async execute(opts: {
    logger: ILogger;
    scope: string;
    execution: () => TValueOrPromise<unknown>;
  }): Promise<void> {
    const { logger, scope, execution } = opts;

    try {
      await execution();
    } catch (error) {
      logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }
}
