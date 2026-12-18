import { Parser } from '#src/modules/parser/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import { Worker, type WorkerOptions } from 'node:worker_threads';

import { type TValueOrPromise } from '#src/common/types/index';
import { getError } from '#src/modules/error/index';
import { type IWorker } from '../common/index.ts';
import { AbstractWorkerHelper } from './abstract.ts';

/** Starts a `Worker` from `path` and routes its events to `eventHandlers`, or logs them when no handler is given. A throwing handler is logged, not rethrown. */
export class BaseWorkerHelper<MessageType> extends AbstractWorkerHelper<MessageType> {
  protected eventHandlers?: Partial<
    Pick<IWorker<MessageType>, 'onOnline' | 'onExit' | 'onError' | 'onMessage' | 'onMessageError'>
  >;

  constructor(opts: {
    scope?: string;
    identifier: string;
    path: string | URL;
    options: WorkerOptions;
    eventHandlers?: Partial<
      Pick<IWorker<MessageType>, 'onOnline' | 'onExit' | 'onError' | 'onMessage' | 'onMessageError'>
    >;
  }) {
    super({ scope: BaseWorkerHelper.name, identifier: opts.identifier });
    this.worker = new Worker(opts.path, opts.options);
    this.eventHandlers = opts.eventHandlers;

    this.binding();
  }

  /** User handlers run inside worker listeners; a sync throw there is uncaught and kills the process, so wrap it - fireAndForget alone can't catch a throw evaluated before it's called. */
  protected invokeHook(opts: { scope: string; execution: () => TValueOrPromise<void> }) {
    const { scope, execution } = opts;

    try {
      Execution.fireAndForget({ logger: this.logger, scope, execution: execution() });
    } catch (error) {
      this.logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  override onOnline(): TValueOrPromise<void> {
    if (this.eventHandlers?.onOnline) {
      this.invokeHook({
        scope: this.onOnline.name,
        execution: () => {
          return this.eventHandlers?.onOnline?.();
        },
      });

      return;
    }

    this.logger.for(this.onOnline.name).info('Worker ONLINE');
  }

  override onExit(opts: { code: string | number }): TValueOrPromise<void> {
    if (this.eventHandlers?.onExit) {
      this.invokeHook({
        scope: this.onExit.name,
        execution: () => {
          return this.eventHandlers?.onExit?.({ code: opts.code });
        },
      });

      return;
    }

    this.logger.for(this.onExit.name).warn('Worker EXIT | Code: %s', opts.code);
  }

  override onError(opts: { error: Error }): TValueOrPromise<void> {
    if (this.eventHandlers?.onError) {
      this.invokeHook({
        scope: this.onError.name,
        execution: () => {
          return this.eventHandlers?.onError?.({ error: opts.error });
        },
      });

      return;
    }

    this.logger.for(this.onError.name).error('Worker ERROR | Error: %s', opts.error);
  }

  override onMessage(opts: { message: MessageType }): TValueOrPromise<void> {
    if (this.eventHandlers?.onMessage) {
      this.invokeHook({
        scope: this.onMessage.name,
        execution: () => {
          return this.eventHandlers?.onMessage?.({ message: opts.message });
        },
      });

      return;
    }

    this.logger.for(this.onMessage.name).error('Worker MESSAGE | message: %j', opts.message);
  }

  override onMessageError(opts: { error: Error }): TValueOrPromise<void> {
    if (this.eventHandlers?.onMessageError) {
      this.invokeHook({
        scope: this.onMessageError.name,
        execution: () => {
          return this.eventHandlers?.onMessageError?.({ error: opts.error });
        },
      });

      return;
    }

    this.logger.for(this.onMessageError.name).error('Worker MESSAGE_ERROR | Error: %s', opts.error);
  }

  binding() {
    if (!this.worker) {
      throw getError({ message: '[binding] Invalid worker instance to bind event handlers' });
    }

    this.worker.on(
      'online',
      ExecutionFrames.listener({
        handler: () => {
          this.invokeHook({
            scope: this.binding.name,
            execution: () => {
              return this.onOnline();
            },
          });
        },
      }),
    );

    this.worker.on(
      'exit',
      ExecutionFrames.listener({
        handler: (code) => {
          this.invokeHook({
            scope: this.binding.name,
            execution: () => {
              return this.onExit({ code });
            },
          });
        },
      }),
    );

    this.worker.on(
      'error',
      ExecutionFrames.listener({
        handler: (error) => {
          this.invokeHook({
            scope: this.binding.name,
            execution: () => {
              return this.onError({ error: Parser.toError({ error }) });
            },
          });
        },
      }),
    );

    this.worker.on(
      'message',
      ExecutionFrames.listener({
        handler: (message) => {
          this.invokeHook({
            scope: this.binding.name,
            execution: () => {
              return this.onMessage({ message });
            },
          });
        },
      }),
    );

    this.worker.on(
      'messageerror',
      ExecutionFrames.listener({
        handler: (error) => {
          this.invokeHook({
            scope: this.binding.name,
            execution: () => {
              return this.onMessageError({ error });
            },
          });
        },
      }),
    );
  }
}
