import { type TValueOrPromise } from '#src/common/types/index';
import { BaseHelper } from '#src/modules/base';
import { type MessagePort, type Transferable } from 'node:worker_threads';
import { type IWorkerBus, type IWorkerMessageBusHandler } from '../common/index.ts';

/** Base for a bus over a `MessagePort`: incoming messages go to `handler`, outgoing ones through `postMessage`. */
export abstract class AbstractWorkerBusHelper<IConsumePayload, IPublishPayload>
  extends BaseHelper
  implements IWorkerBus<IConsumePayload, IPublishPayload>
{
  port: MessagePort;
  handler: IWorkerMessageBusHandler<IConsumePayload>;

  abstract onBeforePostMessage?(opts: { message: IPublishPayload }): TValueOrPromise<void>;
  abstract onAfterPostMessage?(opts: { message: IPublishPayload }): TValueOrPromise<void>;
  abstract postMessage(opts: {
    message: IPublishPayload;
    transferList: readonly Transferable[] | undefined;
  }): TValueOrPromise<void>;
}
