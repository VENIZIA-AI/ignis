---
title: WebSocket Component
description: Wire a Bun-native WebSocket server with post-connection authentication and Redis Pub/Sub scaling into an IGNIS application.
difficulty: intermediate
---

# WebSocket Component

**How do you add real-time WebSockets to an IGNIS app without wiring Bun's server upgrade hooks and Redis fan-out by hand?** `WebSocketComponent` creates and binds a [`WebSocketServerHelper`](/extensions/helpers/websocket/) once your HTTP server is listening, then routes upgrade traffic to it automatically.

Picture a reception desk at a building entrance. Visitors walk in through the WebSocket door, present credentials with an `authenticate` message, and enter only the rooms they are cleared for. Without this component, you have to hook into Bun's `fetch` handler, reload the server post-start, and coordinate Redis shutdown yourself.

> [!IMPORTANT] Runtime and dependency requirements
> IGNIS requires Bun >= 1.5 (`ServerApplication.start()` throws on any other runtime). Install the optional `ioredis` (`^6.0.0`) peer dependency for the required Redis connection.

`WebSocketComponent` and `WebSocketBindingKeys` are exported only from `@venizia/ignis/websocket`, never from the `@venizia/ignis` root barrel.

## Minimal setup

Bind a Redis helper (`REDIS_CONNECTION`) and an authentication callback (`AUTHENTICATE_HANDLER`) in `preConfigure()`, then register `WebSocketComponent`. Binding `AUTH_SCHEMA` validates incoming auth data before your callback runs.

```typescript
// src/application.ts
import { z } from '@hono/zod-openapi';
import { BaseApplication, type TValueOrPromise } from '@venizia/ignis';
import {
  AppEnvs,
  RedisSingleHelper,
  type TWebSocketAuthenticateFn,
} from '@venizia/ignis-helpers';
import { WebSocketBindingKeys, WebSocketComponent } from '@venizia/ignis/websocket';

const AuthPayloadSchema = z.object({
  token: z.string().min(1),
});

async function verifySessionToken(opts: { token: string }): Promise<{ id: string } | null> {
  // Put your JWT or session lookup here. Until then every token is refused.
  return null;
}

export class Application extends BaseApplication {
  preConfigure(): TValueOrPromise<void> {
    this.bind({ key: WebSocketBindingKeys.REDIS_CONNECTION }).toValue(
      new RedisSingleHelper({
        name: 'websocket-redis',
        host: AppEnvs.getRequired('APP_ENV_REDIS_HOST'),
        password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
        autoConnect: false,
      }),
    );

    this.bind({ key: WebSocketBindingKeys.AUTH_SCHEMA }).toValue(AuthPayloadSchema);

    const authenticateFn: TWebSocketAuthenticateFn = async (data) => {
      if (typeof data.token !== 'string') {
        return null;
      }

      const user = await verifySessionToken({ token: data.token });
      return user ? { userId: user.id } : null;
    };
    this.bind({ key: WebSocketBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    this.component(WebSocketComponent);
  }
}
```

Defaults and open edges to watch:

- **Upgrades accept any origin and skip HTTP middleware.** Any caller can upgrade at `/ws`; access control runs post-connect in `AUTHENTICATE_HANDLER`. Clients that do not authenticate within `authTimeout` (5 s) close with code `4001`.
- **`AUTH_SCHEMA` is optional.** Omitting it passes the raw JSON object (`Record<string, unknown>`) to `AUTHENTICATE_HANDLER`. Non-object auth payloads always fail with code `4003`.
- **All client room joins are rejected by default.** Without `VALIDATE_ROOM_HANDLER`, every `{ event: 'join' }` request is silently rejected.
- **Encryption is off by default (`requireEncryption: false`).** Enabling it requires `HANDSHAKE_HANDLER`; missing it is not checked at boot and closes every client with code `4004` at runtime.
- **Default limits and timeouts.** Bun `maxPayloadSize` is 128 KB and `idleTimeout` is 60 s; app `heartbeatInterval` is 30 s and `heartbeatTimeout` is 90 s (closes with `4002`).
- **`WEBSOCKET_INSTANCE` is bound after startup.** Resolve it lazily inside services and controllers; never `@inject` it in a constructor.

## How startup and shutdown connect

- **Two-phase boot.** `binding()` validates `REDIS_CONNECTION` and `AUTHENTICATE_HANDLER` during `initialize()`, then registers the `websocket-initialize` post-start hook.
- **Live server reload.** After `Bun.serve()` starts, the post-start hook configures `WebSocketServerHelper`, binds `WEBSOCKET_INSTANCE`, and calls `server.reload()` to route upgrade requests on `path` to Bun's WebSocket handler while forwarding all other traffic to Hono.
- **Automatic shutdown.** A `websocket-shutdown` post-stop hook closes sockets with code `1001` and quits Redis during `stop()`.

## See also

- [Usage & Examples](./usage) - lazy service injection, `WebSocketEmitter`, client flow, and encryption
- [Reference](./api) - binding keys, `IServerOptions`, boot lifecycle, and upgrade routing
- [Errors](./errors) - startup errors, close codes, silent drops, and troubleshooting
