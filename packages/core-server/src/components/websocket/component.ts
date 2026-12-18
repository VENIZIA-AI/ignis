import { type BaseApplication } from '#src/applications/index';
import { BaseComponent } from '@venizia/ignis-kernel';
import { inject } from '#src/metadata/index';
import { CoreBindings } from '@venizia/ignis-kernel';
import { Binding } from '@venizia/ignis-kernel';
import { getError } from '@venizia/ignis-helpers/core';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  AbstractRedisHelper,
  type TWebSocketAuthOptions,
  type TWebSocketValidateRoomFn,
  WebSocketDefaults,
  type IWebSocketData,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
import {
  WebSocketBindingKeys,
  DEFAULT_SERVER_OPTIONS,
  type IResolvedBindings,
  type IServerOptions,
} from './common/index.ts';
import { WebSocketBunHandler } from './handlers/index.ts';

/** Starts a WebSocket server on Bun after the application starts. Requires a Redis helper at `WebSocketBindingKeys.REDIS_CONNECTION` and an authenticate handler at `AUTHENTICATE_HANDLER`; binding throws without them. */
export class WebSocketComponent extends BaseComponent {
  protected serverOptions: IServerOptions;

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: WebSocketComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [WebSocketBindingKeys.SERVER_OPTIONS]: Binding.bind({
          key: WebSocketBindingKeys.SERVER_OPTIONS,
        }).toValue(DEFAULT_SERVER_OPTIONS),

        [WebSocketBindingKeys.REDIS_CONNECTION]: Binding.bind({
          key: WebSocketBindingKeys.REDIS_CONNECTION,
        }).toValue(null),

        [WebSocketBindingKeys.AUTH_SCHEMA]: Binding.bind({
          key: WebSocketBindingKeys.AUTH_SCHEMA,
        }).toValue(null),

        [WebSocketBindingKeys.AUTHENTICATE_HANDLER]: Binding.bind({
          key: WebSocketBindingKeys.AUTHENTICATE_HANDLER,
        }).toValue(null),

        [WebSocketBindingKeys.VALIDATE_ROOM_HANDLER]: Binding.bind<TWebSocketValidateRoomFn | null>(
          {
            key: WebSocketBindingKeys.VALIDATE_ROOM_HANDLER,
          },
        ).toValue(null),

        [WebSocketBindingKeys.CLIENT_CONNECTED_HANDLER]: Binding.bind({
          key: WebSocketBindingKeys.CLIENT_CONNECTED_HANDLER,
        }).toValue(null),

        [WebSocketBindingKeys.CLIENT_DISCONNECTED_HANDLER]: Binding.bind({
          key: WebSocketBindingKeys.CLIENT_DISCONNECTED_HANDLER,
        }).toValue(null),

        [WebSocketBindingKeys.MESSAGE_HANDLER]: Binding.bind({
          key: WebSocketBindingKeys.MESSAGE_HANDLER,
        }).toValue(null),

        [WebSocketBindingKeys.OUTBOUND_TRANSFORMER]: Binding.bind({
          key: WebSocketBindingKeys.OUTBOUND_TRANSFORMER,
        }).toValue(null),

        [WebSocketBindingKeys.HANDSHAKE_HANDLER]: Binding.bind({
          key: WebSocketBindingKeys.HANDSHAKE_HANDLER,
        }).toValue(null),
      },
    });
  }

  private resolveBindings(): IResolvedBindings {
    const extraServerOptions =
      this.application.get({
        key: WebSocketBindingKeys.SERVER_OPTIONS,
        isOptional: true,
      }) ?? {};
    this.serverOptions = Object.assign({}, DEFAULT_SERVER_OPTIONS, extraServerOptions);

    const redisConnection = this.application.get({
      key: WebSocketBindingKeys.REDIS_CONNECTION,
    });

    if (!AbstractRedisHelper.isRedisHelper(redisConnection)) {
      throw getError({
        message:
          '[WebSocketComponent][resolveBindings] Invalid instance of redisConnection | Please init connection with RedisSingleHelper (single), RedisClusterHelper (cluster), or RedisSentinelHelper (sentinel)!',
      });
    }

    const authenticateFn = this.application.get({
      key: WebSocketBindingKeys.AUTHENTICATE_HANDLER,
    });

    if (!authenticateFn) {
      throw getError({
        message: '[WebSocketComponent] Invalid authenticateFn to setup WebSocket server!',
      });
    }

    const authSchema =
      this.application.get({
        key: WebSocketBindingKeys.AUTH_SCHEMA,
      }) ?? undefined;
    const validateRoomFn =
      this.application.get({
        key: WebSocketBindingKeys.VALIDATE_ROOM_HANDLER,
      }) ?? undefined;
    const clientConnectedFn =
      this.application.get({
        key: WebSocketBindingKeys.CLIENT_CONNECTED_HANDLER,
      }) ?? undefined;
    const clientDisconnectedFn =
      this.application.get({
        key: WebSocketBindingKeys.CLIENT_DISCONNECTED_HANDLER,
      }) ?? undefined;
    const messageHandler =
      this.application.get({
        key: WebSocketBindingKeys.MESSAGE_HANDLER,
      }) ?? undefined;
    const outboundTransformer =
      this.application.get({
        key: WebSocketBindingKeys.OUTBOUND_TRANSFORMER,
      }) ?? undefined;
    const handshakeFn =
      this.application.get({
        key: WebSocketBindingKeys.HANDSHAKE_HANDLER,
      }) ?? undefined;

    return {
      redisConnection,
      authSchema,
      authenticateFn,
      validateRoomFn,
      clientConnectedFn,
      clientDisconnectedFn,
      messageHandler,
      outboundTransformer,
      handshakeFn,
    };
  }

  private registerBunHook(opts: IResolvedBindings) {
    const {
      redisConnection,
      authSchema,
      authenticateFn,
      validateRoomFn,
      clientConnectedFn,
      clientDisconnectedFn,
      messageHandler,
      outboundTransformer,
      handshakeFn,
    } = opts;
    const serverOptions = this.serverOptions;

    const logger = this.logger.for(this.registerBunHook.name);

    this.application.registerPostStartHook({
      identifier: 'websocket-initialize',
      hook: async () => {
        const serverInstance = this.application.getServerInstance<Bun.Server<IWebSocketData>>();
        const honoServer = this.application.getServer();

        if (!serverInstance) {
          throw getError({
            message: '[WebSocketComponent] Bun server instance not available!',
          });
        }

        const handshake = handshakeFn && { fn: handshakeFn };
        const auth: TWebSocketAuthOptions = authSchema
          ? { authenticate: { schema: authSchema, fn: authenticateFn }, handshake }
          : { authenticate: { fn: authenticateFn }, handshake };

        const wsHelper = new WebSocketServerHelper({
          identifier: serverOptions.identifier,
          path: serverOptions.path,
          defaultRooms: serverOptions.defaultRooms,
          serverOptions: serverOptions.serverOptions,
          heartbeatInterval: serverOptions.heartbeatInterval,
          heartbeatTimeout: serverOptions.heartbeatTimeout,
          server: serverInstance,
          redisConnection,
          ...auth,
          validateRoomFn,
          clientConnectedFn,
          clientDisconnectedFn,
          messageHandler,
          outboundTransformer,
          requireEncryption: serverOptions.requireEncryption,
        });

        try {
          await wsHelper.configure();
        } catch (error) {
          try {
            await wsHelper.shutdown();
          } catch (shutdownError) {
            logger.error(
              'WebSocket shutdown after a failed configure also failed | error: %s',
              shutdownError,
            );
          }

          throw error;
        }

        // `stop()` may have run while the server opened, with the application's closer already over.
        if (this.application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted) {
          await wsHelper.shutdown();

          return;
        }

        // Registered with no await since the check above: a stop either took that path or runs this hook, never both.
        this.application.registerPostStopHook({
          identifier: 'websocket-shutdown',
          hook: () => {
            return wsHelper.shutdown();
          },
        });
        this.application.bind({ key: WebSocketBindingKeys.WEBSOCKET_INSTANCE }).toValue(wsHelper);

        const wsPath = serverOptions.path ?? WebSocketDefaults.PATH;

        serverInstance.reload({
          fetch: WebSocketBunHandler.createFetchHandler({ wsPath, honoServer }),
          websocket: wsHelper.getBunWebSocketHandler(),
        });

        logger.info('WebSocket initialized for Bun runtime');
      },
    });
  }

  override binding(): TValueOrPromise<void> {
    const logger = this.logger.for(this.binding.name);

    if (!this.application) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[binding] Invalid application to bind WebSocketComponent',
      });
    }

    logger.info('Binding WebSocket for application...');

    const resolved = this.resolveBindings();
    logger.debug('WebSocket Server Options: %j', this.serverOptions);

    this.registerBunHook(resolved);
  }
}
