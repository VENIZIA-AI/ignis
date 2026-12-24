---
title: WebSocket
description: Standalone Bun-native WebSocket server helper and Redis-backed emitter for real-time messaging across instances.
difficulty: intermediate
---

# WebSocket

**Running a standalone Bun server without `WebSocketComponent`, or pushing WebSocket events from a worker process?** `@venizia/ignis-helpers` exports `WebSocketServerHelper` for Bun-native WebSockets with post-connection auth, rooms, heartbeats, and Redis Pub/Sub scaling, plus `WebSocketEmitter` for Redis-only publishing from processes with no server of their own.

Think of `WebSocketServerHelper` as a switchboard wired directly into `Bun.serve()`, and `WebSocketEmitter` as a walkie-talkie calling into that switchboard over Redis from any worker or cron job. Inside a full IGNIS app, use [`WebSocketComponent`](/extensions/components/websocket/) instead to automate DI binding, post-start reload, and graceful shutdown.

> [!IMPORTANT] Runtime and dependency requirements
> `WebSocketServerHelper` requires Bun >= 1.5. Both classes require the optional `ioredis` (`^6.0.0`) peer dependency via an `IRedisHelper` instance.

## Quick start

Construct `WebSocketServerHelper`, await `configure()`, and attach `getBunWebSocketHandler()` to your `Bun.serve()` server:

```typescript
import {
  AppEnvs,
  type IWebSocketData,
  RedisSingleHelper,
  UUIDHelper,
  WebSocketDefaults,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
import { z } from 'zod';

const AuthDataSchema = z.object({
  token: z.string().min(1),
});

async function verifySessionToken(opts: { token: string }): Promise<{ id: string } | null> {
  // Put your JWT or session lookup here. Until then every token is refused.
  return null;
}

const redis = new RedisSingleHelper({
  name: 'ws-redis',
  host: AppEnvs.getRequired('APP_ENV_REDIS_HOST'),
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
  autoConnect: false,
});

const fetchHandler = (req: Request, server: Bun.Server<IWebSocketData>) => {
  const url = new URL(req.url);
  const isUpgrade = req.headers.get('upgrade')?.toLowerCase() === 'websocket';

  if (isUpgrade && url.pathname === WebSocketDefaults.PATH) {
    const upgraded = server.upgrade(req, {
      data: { clientId: UUIDHelper.getInstance().v4() },
    });
    return upgraded ? undefined : new Response('WebSocket upgrade failed', { status: 500 });
  }

  return new Response('Not found', { status: 404 });
};

const bunServer = Bun.serve<IWebSocketData>({
  port: 3000,
  fetch: fetchHandler,
  websocket: {
    message() {},
  },
});

const helper = new WebSocketServerHelper({
  identifier: 'my-ws-server',
  server: bunServer,
  redisConnection: redis,
  authenticate: {
    schema: AuthDataSchema,
    fn: async (data) => {
      const user = await verifySessionToken({ token: data.token });
      return user ? { userId: user.id } : null;
    },
  },
});

await helper.configure();

bunServer.reload({
  fetch: fetchHandler,
  websocket: helper.getBunWebSocketHandler(),
});
```

Defaults and open edges to watch:

- **Upgrade always succeeds; auth runs post-connect.** Clients start `unauthorized` and close with `4001` if they do not send `{ event: 'authenticate', data: { ... } }` within `authTimeout` (5 s). `authenticate.schema` is optional (omitting it passes the raw object as `Record<string, unknown>`); non-object payloads fail with `4003`.
- **All client room joins are rejected without `validateRoomFn`.** Supply `validateRoomFn` to allow `{ event: 'join' }`.
- **Default rooms, payload limit, and heartbeats.** Authenticated clients auto-join `['ws-default', 'ws-notification']` plus their own `clientId` room. Bun `maxPayloadSize` is 128 KB, `idleTimeout` is 60 s, and `sendPings` is `true`; app `heartbeatInterval` is 30 s and `heartbeatTimeout` is 90 s (Bun transport pings do not satisfy app heartbeats).
- **Local vs cross-instance delivery:**

| Tier | Methods | Reach |
|---|---|---|
| Local only | `sendToClient`, `sendToUser`, `sendToRoom`, `broadcast` | Current process (uses Bun O(1) `server.publish()` when possible) |
| Cross-instance | `send()`, `WebSocketEmitter` | All server instances via Redis Pub/Sub |

- **Setting `outboundTransformer` disables native fan-out for everyone.** `sendToRoom()` and `broadcast()` iterate clients in JavaScript (capped at `encryptedBatchLimit`, default `10`) even for non-encrypted clients.

## Common tasks

### Allow room joins and lifecycle callbacks

```typescript
import { LoggerFactory, WebSocketServerHelper } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['WebSocketEvents']);

const helperWithHooks = new WebSocketServerHelper({
  identifier: 'rooms-ws',
  server: bunServer,
  redisConnection: redis,
  authenticate: {
    schema: AuthDataSchema,
    fn: async (data) => {
      const user = await verifySessionToken({ token: data.token });
      return user ? { userId: user.id } : null;
    },
  },
  validateRoomFn: ({ rooms }) => {
    return rooms.filter((room) => {
      return room.startsWith('public-');
    });
  },
  clientConnectedFn: ({ clientId, userId }) => {
    logger.for('onConnect').info('Connected | clientId: %s | userId: %s', clientId, userId);
  },
  clientDisconnectedFn: ({ clientId, userId }) => {
    logger.for('onDisconnect').info('Disconnected | clientId: %s | userId: %s', clientId, userId);
  },
});
```

### Publish from a worker with `WebSocketEmitter`

```typescript
import { WebSocketEmitter } from '@venizia/ignis-helpers';

const emitter = new WebSocketEmitter({
  identifier: 'cron-emitter',
  redisConnection: redis,
});

await emitter.configure();
await emitter.toUser({ userId: 'user-1', event: 'alert', data: { level: 'info' } });
await emitter.toRoom({ room: 'ws-notification', event: 'alert', data: { level: 'critical' } });
await emitter.shutdown();
```

## See also

- [Full Reference](./api) - options, methods, wire protocol, types, and constants
- [WebSocket Component](/extensions/components/websocket/) - IGNIS component integration
- [WebSocket Errors](/extensions/components/websocket/errors) - close codes, errors, and troubleshooting
