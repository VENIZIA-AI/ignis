import { type TValueOrPromise } from '#src/common/types/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import { type MessagePort, type Transferable } from 'node:worker_threads';
import { type IWorkerMessageBusHandler } from '../common/index.ts';
import { AbstractWorkerBusHelper } from './abstract.ts';

/** A `MessagePort` bus that forwards the port's message, error, exit and close events to a handler. A throwing hook is logged, not rethrown. */
export class BaseWorkerBusHelper<IConsumePayload, IPublishPayload> extends AbstractWorkerBusHelper<
  IConsumePayload,
  IPublishPayload
> {
  constructor(opts: {
    scope: string;
    port: MessagePort;
    busHandler: IWorkerMessageBusHandler<IConsumePayload>;
  }) {
    super({ scope: opts.scope, identifier: opts.scope });

    this.port = opts.port;
    this.handler = opts.busHandler;

    this.port.on(
      'message',
      ExecutionFrames.listener({
        handler: (message) => {
          this.invokeHook({
            scope: 'onMessage',
            execution: () => {
              return this.handler.onMessage({ message });
            },
          });
        },
      }),
    );

    this.port.on(
      'error',
      ExecutionFrames.listener({
        handler: (error) => {
          this.invokeHook({
            scope: 'onError',
            execution: () => {
              return this.handler.onError({ error });
            },
          });
        },
      }),
    );

    this.port.on(
      'messageerror',
      ExecutionFrames.listener({
        handler: (error) => {
          this.invokeHook({
            scope: 'onError',
            execution: () => {
              return this.handler.onError({ error });
            },
          });
        },
      }),
    );

    this.port.on(
      'exit',
      ExecutionFrames.listener({
        handler: (exitCode) => {
          this.invokeHook({
            scope: 'onExit',
            execution: () => {
              return this.handler.onExit({ exitCode });
            },
          });
        },
      }),
    );

    this.port.on(
      'close',
      ExecutionFrames.listener({
        handler: () => {
          this.invokeHook({
            scope: 'onClose',
            execution: () => {
              return this.handler.onClose();
            },
          });
        },
      }),
    );
  }

  /** Bus handlers run inside MessagePort listeners; a sync throw there is uncaught and kills the worker thread, so wrap it - fireAndForget alone can't catch a throw evaluated before it's called. */
  protected invokeHook(opts: { scope: string; execution: () => TValueOrPromise<void> }) {
    const { scope, execution } = opts;

    try {
      Execution.fireAndForget({ logger: this.logger, scope, execution: execution() });
    } catch (error) {
      this.logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  onBeforePostMessage?(opts: { message: IPublishPayload }): TValueOrPromise<void>;
  onAfterPostMessage?(opts: { message: IPublishPayload }): TValueOrPromise<void>;

  postMessage(opts: {
    message: IPublishPayload;
    transferList: readonly Transferable[] | undefined;
  }): TValueOrPromise<void> {
    if (!this.port) {
      this.logger
        .for(this.postMessage.name)
        .error('Failed to post message to main | Invalid parentPort!');

      return;
    }

    this.invokeHook({
      scope: this.postMessage.name,
      execution: () => {
        return this.onBeforePostMessage?.(opts);
      },
    });

    if (opts.transferList) {
      this.port.postMessage(opts.message, [...opts.transferList]);
    } else {
      this.port.postMessage(opts.message);
    }

    this.invokeHook({
      scope: this.postMessage.name,
      execution: () => {
        return this.onAfterPostMessage?.(opts);
      },
    });
  }
}
