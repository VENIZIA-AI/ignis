import type { z } from '@hono/zod-openapi';
import type {
  IRedisHelper,
  TWebSocketAuthenticateFn,
  TWebSocketClientConnectedFn,
  TWebSocketClientDisconnectedFn,
  TWebSocketHandshakeFn,
  TWebSocketMessageHandler,
  TWebSocketOutboundTransformer,
  TWebSocketValidateRoomFn,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
import { BindingKey } from '@venizia/ignis-inversion';
import type { IServerOptions } from './types.ts';

/** Container keys of the WebSocket component: the server instance, its options, the Redis connection and the handlers an application binds. */
export class WebSocketBindingKeys {
  static readonly WEBSOCKET_INSTANCE = BindingKey.build<WebSocketServerHelper>({
    key: '@app/websocket/instance',
  });

  static readonly SERVER_OPTIONS = BindingKey.build<Partial<IServerOptions>>({
    key: '@app/websocket/server-options',
  });

  static readonly REDIS_CONNECTION = BindingKey.build<IRedisHelper | null>({
    key: '@app/websocket/redis-connection',
  });

  /** Checks the authentication data before `AUTHENTICATE_HANDLER` and `HANDSHAKE_HANDLER` receive it. Optional. */
  static readonly AUTH_SCHEMA = BindingKey.build<z.ZodType<Record<string, unknown>> | null>({
    key: '@app/websocket/auth-schema',
  });

  static readonly AUTHENTICATE_HANDLER = BindingKey.build<TWebSocketAuthenticateFn | null>({
    key: '@app/websocket/authenticate-handler',
  });

  static readonly VALIDATE_ROOM_HANDLER = BindingKey.build<TWebSocketValidateRoomFn | null>({
    key: '@app/websocket/validate-room-handler',
  });

  static readonly CLIENT_CONNECTED_HANDLER = BindingKey.build<TWebSocketClientConnectedFn | null>({
    key: '@app/websocket/client-connected-handler',
  });

  static readonly CLIENT_DISCONNECTED_HANDLER =
    BindingKey.build<TWebSocketClientDisconnectedFn | null>({
      key: '@app/websocket/client-disconnected-handler',
    });

  static readonly MESSAGE_HANDLER = BindingKey.build<TWebSocketMessageHandler | null>({
    key: '@app/websocket/message-handler',
  });

  static readonly OUTBOUND_TRANSFORMER = BindingKey.build<TWebSocketOutboundTransformer | null>({
    key: '@app/websocket/outbound-transformer',
  });

  static readonly HANDSHAKE_HANDLER = BindingKey.build<TWebSocketHandshakeFn | null>({
    key: '@app/websocket/handshake-handler',
  });
}
