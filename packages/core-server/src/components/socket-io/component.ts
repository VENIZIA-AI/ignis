import { type BaseApplication, type TBunServerInstance } from '#src/applications/index';
import { BaseComponent } from '@venizia/ignis-kernel';
import { inject } from '#src/metadata/index';
import { CoreBindings } from '@venizia/ignis-kernel';
import { Binding } from '@venizia/ignis-kernel';
import { getError } from '@venizia/ignis-helpers/core';
import { HTTP, RuntimeModules, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { AbstractRedisHelper } from '@venizia/ignis-helpers';
import { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';
import {
  SocketIOBindingKeys,
  DEFAULT_SERVER_IDENTIFIER,
  DEFAULT_SERVER_OPTIONS,
  type IResolvedBindings,
  type IServerOptions,
} from './common/index.ts';
import { SocketIOBunHandler } from './handlers/index.ts';

/** Starts a Socket.IO server on Bun after the application starts. Requires a Redis helper at `SocketIOBindingKeys.REDIS_CONNECTION` and an authenticate handler at `AUTHENTICATE_HANDLER`; binding throws without them. */
export class SocketIOComponent extends BaseComponent {
  protected serverOptions: Partial<IServerOptions>;

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: SocketIOComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [SocketIOBindingKeys.SERVER_OPTIONS]: Binding.bind({
          key: SocketIOBindingKeys.SERVER_OPTIONS,
        }).toValue(DEFAULT_SERVER_OPTIONS),

        [SocketIOBindingKeys.REDIS_CONNECTION]: Binding.bind({
          key: SocketIOBindingKeys.REDIS_CONNECTION,
        }).toValue(null),

        [SocketIOBindingKeys.AUTHENTICATE_HANDLER]: Binding.bind({
          key: SocketIOBindingKeys.AUTHENTICATE_HANDLER,
        }).toValue(null),

        [SocketIOBindingKeys.VALIDATE_ROOM_HANDLER]: Binding.bind({
          key: SocketIOBindingKeys.VALIDATE_ROOM_HANDLER,
        }).toValue(null),

        [SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER]: Binding.bind({
          key: SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER,
        }).toValue(null),
      },
    });
  }

  private resolveBindings(): IResolvedBindings {
    const extraServerOptions =
      this.application.get({
        key: SocketIOBindingKeys.SERVER_OPTIONS,
        isOptional: true,
      }) ?? {};
    this.serverOptions = Object.assign({}, DEFAULT_SERVER_OPTIONS, extraServerOptions);

    const redisConnection = this.application.get({
      key: SocketIOBindingKeys.REDIS_CONNECTION,
    });

    if (!AbstractRedisHelper.isRedisHelper(redisConnection)) {
      throw getError({
        message:
          '[SocketIOComponent][resolveBindings] Invalid instance of redisConnection | Please init connection with RedisSingleHelper (single), RedisClusterHelper (cluster), or RedisSentinelHelper (sentinel)!',
      });
    }

    const authenticateFn = this.application.get({
      key: SocketIOBindingKeys.AUTHENTICATE_HANDLER,
    });

    if (!authenticateFn) {
      throw getError({
        message: '[DANGER][SocketIOComponent] Invalid authenticateFn to setup io socket server!',
      });
    }

    const validateRoomFn =
      this.application.get({
        key: SocketIOBindingKeys.VALIDATE_ROOM_HANDLER,
      }) ?? undefined;

    const clientConnectedFn =
      this.application.get({
        key: SocketIOBindingKeys.CLIENT_CONNECTED_HANDLER,
      }) ?? undefined;

    return { redisConnection, authenticateFn, validateRoomFn, clientConnectedFn };
  }

  private registerBunHook(opts: IResolvedBindings) {
    const { redisConnection, authenticateFn, validateRoomFn, clientConnectedFn } = opts;
    const serverOptions = this.serverOptions;
    const logger = this.logger.for(this.registerBunHook.name);

    this.application.registerPostStartHook({
      identifier: 'socket-io-initialize',
      hook: async () => {
        // Read after each await: `stop()` may have run meanwhile, with the application's closer already over.
        const stopping = this.application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL });
        const { engine, engineHandler } = await SocketIOBunHandler.createEngine({ serverOptions });

        if (stopping.aborted) {
          return;
        }

        const socketIOHelper = new SocketIOServerHelper({
          runtime: RuntimeModules.BUN,
          identifier: serverOptions.identifier ?? DEFAULT_SERVER_IDENTIFIER,
          engine,
          serverOptions,
          redisConnection,
          authenticateFn,
          validateRoomFn,
          clientConnectedFn,
        });

        try {
          await socketIOHelper.configure();
        } catch (error) {
          try {
            await socketIOHelper.shutdown();
          } catch (shutdownError) {
            logger.error(
              'SocketIO shutdown after a failed configure also failed | error: %s',
              shutdownError,
            );
          }

          throw error;
        }

        if (stopping.aborted) {
          await socketIOHelper.shutdown();

          return;
        }

        // Registered with no await since the check above: a stop either took that path or runs this hook, never both.
        this.application.registerPostStopHook({
          identifier: 'socket-io-shutdown',
          hook: () => {
            return socketIOHelper.shutdown();
          },
        });
        this.application
          .bind({ key: SocketIOBindingKeys.SOCKET_IO_INSTANCE })
          .toValue(socketIOHelper);

        const serverInstance = this.application.getServerInstance<TBunServerInstance>();
        const honoServer = this.application.getServer();
        const enginePath = serverOptions.path ?? '/socket.io/';

        serverInstance!.reload({
          fetch: SocketIOBunHandler.createFetchHandler({ engine, enginePath, honoServer }),
          websocket: SocketIOBunHandler.createWebSocketHandler({ engineHandler }),
        });

        logger.info('SocketIO initialized for Bun runtime');
      },
    });
  }

  override binding(): TValueOrPromise<void> {
    const logger = this.logger.for(this.binding.name);

    if (!this.application) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[binding] Invalid application to bind SocketIOComponent',
      });
    }

    logger.info('Binding SocketIO for application...');

    const resolved = this.resolveBindings();
    logger.debug('Socket.IO Server Options: %j', this.serverOptions);

    this.registerBunHook(resolved);
  }
}
