---
title: WebSocket Component - Usage & Examples
description: Inject WebSocketServerHelper lazily, customize hooks, publish from workers with WebSocketEmitter, and enable encrypted sessions.
difficulty: intermediate
---

# Usage & Examples

**Once `WebSocketComponent` is running, how do services and background workers push events to the right clients?** Inside the app, resolve `WebSocketServerHelper` lazily from the container; outside the app, publish through Redis with `WebSocketEmitter`.

Think of `WebSocketServerHelper` as your building's intercom and `WebSocketEmitter` as a radio dispatch channel. Services inside the server deliver directly to local sockets or fan out over Redis, while workers with no WebSocket server publish to Redis and let every app instance deliver locally.

## Inject the helper lazily in a service

`WEBSOCKET_INSTANCE` is bound inside a post-start hook, so constructor `@inject` fails at boot. Inject `CoreBindings.APPLICATION_INSTANCE` and resolve the helper on first access:

```typescript
// src/services/notification.service.ts
import { BaseApplication, BaseService, CoreBindings, inject } from '@venizia/ignis';
import { getError, HTTP, type WebSocketServerHelper } from '@venizia/ignis-helpers';
import { WebSocketBindingKeys } from '@venizia/ignis/websocket';

export class NotificationService extends BaseService {
  private wsInstance: WebSocketServerHelper | null = null;

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({ scope: NotificationService.name });
  }

  private get ws(): WebSocketServerHelper {
    if (!this.wsInstance) {
      this.wsInstance =
        this.application.get({
          key: WebSocketBindingKeys.WEBSOCKET_INSTANCE,
          isOptional: true,
        }) ?? null;
    }

    if (!this.wsInstance) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: 'WebSocket not initialized',
      });
    }

    return this.wsInstance;
  }

  notifyClient(opts: { clientId: string; message: string }) {
    this.ws.sendToClient({
      clientId: opts.clientId,
      event: 'notification',
      data: { message: opts.message },
    });
  }

  notifyUserLocal(opts: { userId: string; message: string }) {
    this.ws.sendToUser({
      userId: opts.userId,
      event: 'notification',
      data: { message: opts.message },
    });
  }

  notifyRoomAllInstances(opts: { room: string; message: string }) {
    this.ws.send({
      destination: opts.room,
      payload: { topic: 'room:update', data: { message: opts.message } },
    });
  }
}
```

`sendToClient()`, `sendToUser()`, `sendToRoom()`, and `broadcast()` reach only clients on the current process. Use `send()` for cross-instance room, client, or broadcast delivery, and `WebSocketEmitter.toUser()` to reach every session of a user across all instances (`send()` has no user target). See [WebSocket Helper Reference](/extensions/helpers/websocket/api) for the full delivery rules.

## Customize options and lifecycle hooks

Bind `SERVER_OPTIONS` and any optional handlers in `preConfigure()` before calling `this.component(WebSocketComponent)`:

```typescript
import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers';
import { WebSocketBindingKeys } from '@venizia/ignis/websocket';

// Inside Application.preConfigure()
this.bind({ key: WebSocketBindingKeys.SERVER_OPTIONS }).toValue({
  identifier: 'realtime-ws',
  path: '/realtime',
  defaultRooms: ['general', 'announcements'],
  heartbeatInterval: { value: 20, unit: DurationUnits.SECOND },
  heartbeatTimeout: { value: 60, unit: DurationUnits.SECOND },
  serverOptions: {
    maxPayloadSize: { value: 2, unit: SizeUnits.MEGABYTE },
    backpressureLimit: { value: 2, unit: SizeUnits.MEGABYTE },
  },
});

this.bind({ key: WebSocketBindingKeys.VALIDATE_ROOM_HANDLER }).toValue(({ rooms }) => {
  return rooms.filter((room) => {
    return room.startsWith('public-');
  });
});

this.bind({ key: WebSocketBindingKeys.MESSAGE_HANDLER }).toValue(({ clientId, message }) => {
  this.logger.for('onWsMessage').info('Message | clientId: %s | event: %s', clientId, message.event);
});
```

`authTimeout` and `encryptedBatchLimit` are not exposed on `IServerOptions`; construct `WebSocketServerHelper` directly if you need to override them.

## Send from a worker or separate process

Processes with no WebSocket server (workers, cron jobs, CLI scripts) publish over a single Redis pub client via `WebSocketEmitter`:

```typescript
import { AppEnvs, RedisSingleHelper, WebSocketEmitter } from '@venizia/ignis-helpers';

const redis = new RedisSingleHelper({
  name: 'worker-ws-emitter',
  host: AppEnvs.getRequired('APP_ENV_REDIS_HOST'),
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
  autoConnect: false,
});

const emitter = new WebSocketEmitter({
  identifier: 'report-worker',
  redisConnection: redis,
});

await emitter.configure();

await emitter.toUser({
  userId: 'user-456',
  event: 'notification',
  data: { message: 'Your report is ready' },
});

await emitter.toRoom({
  room: 'dashboard-viewers',
  event: 'data:update',
  data: { metric: 'cpu', value: 42.5 },
  exclude: ['client-id-to-skip'],
});

await emitter.shutdown();
```

`WebSocketEmitter` stamps every message with `serverId: 'emitter'`, which never matches a server's UUID, so every subscribed instance delivers it locally. Always call `configure()` before publishing and `shutdown()` on exit.

## Connect and authenticate from a client

```mermaid
sequenceDiagram
  participant C as "Client"
  participant S as "WebSocket Server"
  C->>S: "HTTP Upgrade /ws"
  S-->>C: "101 Switching Protocols (start authTimeout)"
  C->>S: "{ event: 'authenticate', data: { token } }"
  Note over S: "Extend timer to authTimeout * 3; run authenticate.fn"
  S-->>C: "{ event: 'connected', data: { id, userId, time } }"
  C->>S: "{ event: 'heartbeat' } (periodic)"
  C->>S: "{ event: 'join', data: { rooms: ['public-news'] } }"
```

Send `authenticate` inside `onopen`, then send `heartbeat` faster than `heartbeatTimeout`:

```typescript
const ws = new WebSocket('wss://example.com/ws');
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

ws.onopen = () => {
  ws.send(JSON.stringify({ event: 'authenticate', data: { token: 'your-token' } }));
};

ws.onmessage = (event) => {
  const message = JSON.parse(String(event.data));

  if (message.event === 'connected') {
    ws.send(JSON.stringify({ event: 'join', data: { rooms: ['public-news'] } }));
    heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: 'heartbeat' }));
      }
    }, 30_000);
  }
};

ws.onclose = () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
  }
};
```

For wire types and constants, see [WebSocket Helper Reference](/extensions/helpers/websocket/api). For close codes (`4001`-`4004`, `1001`), see [Errors](./errors).

## Require encrypted sessions

IGNIS runs the handshake and calls your transformer; **the encryption itself is your code**. The sample shows where it goes and encrypts nothing. Set `requireEncryption: true` and bind both `HANDSHAKE_HANDLER` and `OUTBOUND_TRANSFORMER`:

```typescript
import {
  type TWebSocketHandshakeFn,
  type TWebSocketOutboundTransformer,
  WebSocketEvents,
} from '@venizia/ignis-helpers';
import { WebSocketBindingKeys } from '@venizia/ignis/websocket';

const handshakeFn: TWebSocketHandshakeFn = async ({ data }) => {
  if (typeof data.publicKey !== 'string') {
    return null;
  }

  return { serverPublicKey: 'base64-server-public-key', salt: 'base64-salt' };
};

const outboundTransformer: TWebSocketOutboundTransformer = async ({ event, data }) => {
  // Pass CONNECTED through in plaintext so the client receives serverPublicKey and salt
  if (event === WebSocketEvents.CONNECTED) {
    return null;
  }

  // Encrypt here. As written, `data` still leaves as plain text.
  return { event: WebSocketEvents.ENCRYPTED, data: { originalEvent: event, payload: data } };
};

this.bind({ key: WebSocketBindingKeys.SERVER_OPTIONS }).toValue({ requireEncryption: true });
this.bind({ key: WebSocketBindingKeys.HANDSHAKE_HANDLER }).toValue(handshakeFn);
this.bind({ key: WebSocketBindingKeys.OUTBOUND_TRANSFORMER }).toValue(outboundTransformer);
```

> [!WARNING] Outbound transformer disables native fan-out for all sends
> Binding `OUTBOUND_TRANSFORMER` stops `sendToRoom()` and `broadcast()` from using Bun's O(1) `server.publish()` fast path for every send, even for non-encrypted clients. Return `null` for `WebSocketEvents.CONNECTED` so the client receives `serverPublicKey` and `salt` before encryption begins.

## See also

- [Overview](./) - minimal setup and default limits
- [Reference](./api) - binding keys, `IServerOptions`, and boot lifecycle
- [Errors](./errors) - error messages, close codes, and troubleshooting
