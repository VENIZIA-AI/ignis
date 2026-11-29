// The application class. `src/index.ts` starts it; the smoke test boots the same class.
import {
  ApiReferenceComponent,
  BaseApplication,
  HealthCheckComponent,
  type IApplicationInfo,
  type TValueOrPromise,
} from '@venizia/ignis';
import { SocketIOBindingKeys, SocketIOComponent } from '@venizia/ignis/socket-io';
import { AppEnvs, ParseUtility, RedisSingleHelper } from '@venizia/ignis-helpers';
import type { TSocketIOAuthenticateFn } from '@venizia/ignis-helpers/socket-io';
import appInfo from '../package.json';

export class Application extends BaseApplication {
  private redisHelper?: RedisSingleHelper;

  override getAppInfo(): IApplicationInfo {
    return appInfo;
  }

  override staticConfigure(): void {}

  override preConfigure(): TValueOrPromise<void> {
    this.component(ApiReferenceComponent);
    this.component(HealthCheckComponent);
    this.setupSocketIO();
  }

  override postConfigure(): void {}

  override setupMiddlewares(): void {}

  private setupSocketIO(): void {
    // `autoConnect: false` - the component duplicates this connection into 3 Redis clients (pub,
    // sub, emitter) and connects them itself during `configure()`. Connecting here first would
    // race the duplicates.
    this.redisHelper = new RedisSingleHelper({
      name: 'socket-io-redis',
      host: AppEnvs.get('APP_ENV_REDIS_HOST') ?? 'localhost',
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => ParseUtility.toNumber({ input: raw }),
        defaultValue: 16380,
      }),
      password: AppEnvs.get('APP_ENV_REDIS_PASSWORD') ?? '',
      autoConnect: false,
    });
    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(this.redisHelper);

    // Every client must send this token as `Bearer <token>` before it can join a room or exchange
    // messages - the handshake IGNIS requires regardless of transport.
    const expectedToken = AppEnvs.get('APP_ENV_AUTH_TOKEN') ?? 'demo-token';
    const authenticateFn: TSocketIOAuthenticateFn = (handshake) =>
      handshake.headers.authorization === `Bearer ${expectedToken}`;
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    this.component(SocketIOComponent);

    // SOCKET_IO_INSTANCE is only bound after the server starts, so it is resolved here rather than
    // captured at registration time.
    this.registerPostStopHook({
      identifier: 'socket-io.shutdown',
      hook: async () => {
        const socketIOHelper = this.get({
          key: SocketIOBindingKeys.SOCKET_IO_INSTANCE,
          isOptional: true,
        });
        await socketIOHelper?.shutdown();
        await this.redisHelper?.disconnect();
      },
    });
  }
}
