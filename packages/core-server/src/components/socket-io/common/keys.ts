import type { IRedisHelper } from '@venizia/ignis-helpers';
import type {
  SocketIOServerHelper,
  TSocketIOAuthenticateFn,
  TSocketIOClientConnectedFn,
  TSocketIOValidateRoomFn,
} from '@venizia/ignis-helpers/socket-io';
import { BindingKey } from '@venizia/ignis-inversion';
import type { IServerOptions } from './types.ts';

/** Container keys of the Socket.IO component: the server instance, its options, the Redis connection and the handlers an application binds. */
export class SocketIOBindingKeys {
  static readonly SOCKET_IO_INSTANCE = BindingKey.build<SocketIOServerHelper>({
    key: '@app/socket-io/instance',
  });

  static readonly SERVER_OPTIONS = BindingKey.build<Partial<IServerOptions>>({
    key: '@app/socket-io/server-options',
  });

  static readonly REDIS_CONNECTION = BindingKey.build<IRedisHelper | null>({
    key: '@app/socket-io/redis-connection',
  });

  static readonly AUTHENTICATE_HANDLER = BindingKey.build<TSocketIOAuthenticateFn | null>({
    key: '@app/socket-io/authenticate-handler',
  });

  static readonly VALIDATE_ROOM_HANDLER = BindingKey.build<TSocketIOValidateRoomFn | null>({
    key: '@app/socket-io/validate-room-handler',
  });

  static readonly CLIENT_CONNECTED_HANDLER = BindingKey.build<TSocketIOClientConnectedFn | null>({
    key: '@app/socket-io/client-connected-handler',
  });
}
