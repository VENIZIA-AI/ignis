// The application class. `src/index.ts` starts it; the smoke test boots the same class.
import {
  ApiReferenceComponent,
  BaseApplication,
  HealthCheckComponent,
  type IApplicationInfo,
  type TValueOrPromise,
} from '@venizia/ignis';
import { WebSocketBindingKeys, WebSocketComponent } from '@venizia/ignis/websocket';
import {
  AppEnvs,
  ParseUtility,
  RedisSingleHelper,
  type TWebSocketAuthenticateFn,
} from '@venizia/ignis-helpers';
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
    this.setupWebSocket();
  }

  override postConfigure(): void {}

  override setupMiddlewares(): void {}

  private setupWebSocket(): void {
    // `autoConnect: false` - the component duplicates this connection into 2 Redis clients (pub,
    // sub) and connects them itself during `configure()`. Connecting here first would race the
    // duplicates.
    this.redisHelper = new RedisSingleHelper({
      name: 'websocket-redis',
      host: AppEnvs.get('APP_ENV_REDIS_HOST') ?? 'localhost',
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => ParseUtility.toNumber({ input: raw }),
        defaultValue: 16381,
      }),
      password: AppEnvs.get('APP_ENV_REDIS_PASSWORD') ?? '',
      autoConnect: false,
    });
    this.bind({ key: WebSocketBindingKeys.REDIS_CONNECTION }).toValue(this.redisHelper);

    // A client sends this token in its `authenticate` message before it can join a room or
    // exchange messages - the handshake IGNIS requires regardless of transport.
    const expectedToken = AppEnvs.get('APP_ENV_AUTH_TOKEN') ?? 'demo-token';

    const authenticateFn: TWebSocketAuthenticateFn = (data) => {
      const token = typeof data.token === 'string' ? data.token : undefined;

      if (token !== expectedToken) {
        return null;
      }

      const userId = typeof data.userId === 'string' ? data.userId : 'anonymous';

      return { userId };
    };

    this.bind({ key: WebSocketBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    this.component(WebSocketComponent);

    // WEBSOCKET_INSTANCE is only bound after the server starts, so it is resolved here rather than
    // captured at registration time.
    this.registerPostStopHook({
      identifier: 'websocket.shutdown',
      hook: async () => {
        const webSocketHelper = this.get({
          key: WebSocketBindingKeys.WEBSOCKET_INSTANCE,
          isOptional: true,
        });
        await webSocketHelper?.shutdown();
        await this.redisHelper?.disconnect();
      },
    });
  }
}
