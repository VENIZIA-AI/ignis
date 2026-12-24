---
title: Socket.IO Component
description: Wires SocketIOServerHelper into the Bun application lifecycle with Redis scaling and mandatory client authentication.
difficulty: intermediate
---

# Socket.IO Component

How do you push live updates from an IGNIS server to clients across multiple instances without letting unauthenticated sockets listen in? `SocketIOComponent` attaches [`SocketIOServerHelper`](/extensions/helpers/socket-io/) to your running Bun server and scales broadcasts over Redis.

Think of it as a hotel front desk wired to an intercom on every floor. Every guest must show a valid keycard before joining a room, and an announcement from any desk reaches guests on every floor.

> [!TIP]
> Need lightweight raw WebSockets on Bun without the Socket.IO protocol? Use the [WebSocket Component](../websocket/).

## Setup in one example

Bind a Redis helper and an authentication handler inside `preConfigure()`, then register `SocketIOComponent`.

```typescript
import { BaseApplication } from '@venizia/ignis';
import { AppEnvs, Parser, RedisSingleHelper, type TValueOrPromise } from '@venizia/ignis-helpers';
import type { TSocketIOAuthenticateFn } from '@venizia/ignis-helpers/socket-io';
import { SocketIOBindingKeys, SocketIOComponent } from '@venizia/ignis/socket-io';

const verifyToken = async (opts: { header?: string }): Promise<boolean> => {
  const { header } = opts;

  if (!header?.startsWith('Bearer ')) {
    return false;
  }

  const token = header.slice('Bearer '.length);
  const expected = AppEnvs.getRequired('APP_ENV_SOCKET_TOKEN');

  return token === expected;
};

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.bind({ key: SocketIOBindingKeys.REDIS_CONNECTION }).toValue(
      new RedisSingleHelper({
        name: 'socket-io-redis',
        host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
        port: AppEnvs.get('APP_ENV_REDIS_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 6379,
        }),
        password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
        autoConnect: false,
      }),
    );

    const authenticateFn: TSocketIOAuthenticateFn = async (handshake) => {
      return verifyToken({ header: handshake.headers.authorization });
    };
    this.bind({ key: SocketIOBindingKeys.AUTHENTICATE_HANDLER }).toValue(authenticateFn);

    this.component(SocketIOComponent);
  }
}
```

Import `SocketIOComponent`, `SocketIOBindingKeys`, and `IServerOptions` from `@venizia/ignis/socket-io` (not `@venizia/ignis`). Helper classes and callback types come from `@venizia/ignis-helpers/socket-io`.

> [!WARNING] Set autoConnect to false on the Redis helper
> `SocketIOServerHelper` duplicates your bound Redis helper into three independent clients (adapter pub, adapter sub, emitter) and connects them during `configure()`. Leaving `autoConnect: true` lets the parent connect first and can race the duplicates.

Two defaults need attention before deploying:

- **Open CORS by default.** `SERVER_OPTIONS` defaults to `cors.origin: '*'`. Override `cors` (including `methods` and `credentials`, because `SERVER_OPTIONS` is shallow-merged) before deploying. See [Full setup](./usage#full-setup).
- **Custom room joins are denied by default.** Without `VALIDATE_ROOM_HANDLER`, every custom `join` request is rejected; authenticated clients still join the default rooms.

## How it works

Components initialize before the HTTP server exists, while Socket.IO needs a live Bun server:

- **Lifecycle hooks.** `binding()` validates required bindings and registers post-start hook `'socket-io-initialize'`. After `start()`, the hook loads `@socket.io/bun-engine`, runs `configure()`, binds `SOCKET_IO_INSTANCE`, reloads Bun's `fetch` and `websocket` handlers, and registers post-stop hook `'socket-io-shutdown'` to disconnect clients and quit the three Redis duplicates on `stop()`.
- **Mandatory authentication.** Sockets connect as `unauthorized` and must emit `authenticate` within 10 seconds or get disconnected.
- **Authenticated-only broadcasts.** Calling `send()` without `destination` emits only to `io-authenticated`, never to unauthenticated sockets.

## Send a message from a service

`SOCKET_IO_INSTANCE` is bound after `start()`, so never `@inject` it in a constructor. Inject `CoreBindings.APPLICATION_INSTANCE`, resolve `SOCKET_IO_INSTANCE` lazily inside a getter (`this.io`), and emit:

```typescript
const payload = { topic: 'notification', data: { message: 'Order shipped' } };
this.io.send({ destination: `user:${opts.userId}`, payload });
```

`destination` is a socket id or a room, never a user id by itself: [join each socket to a room of its user](./usage#reach-one-user) first.

See [Inject the helper in a service or controller](./usage#inject-the-helper-in-a-service-or-controller) for the complete `NotificationService` class with the lazy getter.

## See also

- [Usage & Examples](./usage) - peer installation, production CORS, Redis Cluster, and service injection
- [Component Reference](./api) - binding keys, default options, lifecycle hooks, and Bun integration
- [Socket.IO Helper](/extensions/helpers/socket-io/) - standalone server and client helpers
