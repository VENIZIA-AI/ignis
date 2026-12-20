// The application class. `src/index.ts` starts it; the smoke test boots the same class.
import {
  APIReferenceComponent,
  BaseApplication,
  HealthCheckComponent,
  type IApplicationInfo,
  type TValueOrPromise,
} from '@venizia/ignis';
import {
  AppEnvs,
  Parser,
  RedisSingleHelper,
  type TWebSocketAuthenticateFn,
} from '@venizia/ignis-helpers';
import { WebSocketBindingKeys, WebSocketComponent } from '@venizia/ignis/websocket';
import appInfo from '../package.json';

export class Application extends BaseApplication {
  private redisHelper?: RedisSingleHelper;

  override getAppInfo(): IApplicationInfo {
    return appInfo;
  }

  override staticConfigure(): void {}

  override preConfigure(): TValueOrPromise<void> {
    this.component(APIReferenceComponent);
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
      host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
      port: AppEnvs.get('APP_ENV_REDIS_PORT', {
        transform: (raw) => {
          return Parser.toNumber({ input: raw });
        },
        defaultValue: 16381,
      }),
      password: AppEnvs.get('APP_ENV_REDIS_PASSWORD', { defaultValue: '' }),
      autoConnect: false,
    });
    this.bind({ key: WebSocketBindingKeys.REDIS_CONNECTION }).toValue(this.redisHelper);

    // A client sends this token in its `authenticate` message before it can join a room or
    // exchange messages - the handshake IGNIS requires regardless of transport.
    const expectedToken = AppEnvs.get('APP_ENV_AUTH_TOKEN', { defaultValue: 'demo-token' });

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

    this.registerPostStopHook({
      identifier: 'redis.disconnect',
      hook: async () => {
        await this.redisHelper?.disconnect();
      },
    });
  }
}
