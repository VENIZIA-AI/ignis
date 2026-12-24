---
title: Socket.IO
description: Standalone Socket.IO server and client helpers with mandatory authentication, room validation, and Redis scaling.
difficulty: intermediate
---

# Socket.IO

Running Socket.IO outside an IGNIS application, or wiring a Bun relay or browser bundle to an existing Socket.IO server? `SocketIOServerHelper` and `SocketIOClientHelper` give you the raw classes with post-connect authentication, room validation, and Redis fan-out built in.

Think of them as the radio transmitter and receiver without the dashboard: you decide when to start the Bun server, connect Redis, and shut down. Inside an IGNIS application, use [`SocketIOComponent`](/extensions/components/socket-io/) to wire the server helper into dependency injection and lifecycle hooks automatically.

## Standalone server

Create a `@socket.io/bun-engine` instance and a Redis helper with `autoConnect: false`, pass them to `SocketIOServerHelper`, await `configure()`, and attach the engine to `Bun.serve()`.

```typescript
import { Server as BunEngine } from '@socket.io/bun-engine';
import {
  AppEnvs,
  HTTP,
  Parser,
  RedisSingleHelper,
  RuntimeModules,
} from '@venizia/ignis-helpers';
import { SocketIOServerHelper } from '@venizia/ignis-helpers/socket-io';

const engine = new BunEngine({
  path: '/socket.io/',
  cors: {
    origin: ['https://myapp.example.com'],
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

const redisHelper = new RedisSingleHelper({
  name: 'socket-redis',
  host: AppEnvs.get('APP_ENV_REDIS_HOST', { defaultValue: 'localhost' }),
  port: AppEnvs.get('APP_ENV_REDIS_PORT', {
    transform: (raw) => {
      return Parser.toNumber({ input: raw });
    },
    defaultValue: 6379,
  }),
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
  autoConnect: false,
});

const socketServer = new SocketIOServerHelper({
  identifier: 'my-socket-server',
  runtime: RuntimeModules.BUN,
  engine,
  redisConnection: redisHelper,
  serverOptions: { path: '/socket.io/' },
  authenticateFn: async (handshake) => {
    const token = handshake.auth.token;
    const expected = AppEnvs.getRequired('APP_ENV_SOCKET_TOKEN');

    return typeof token === 'string' && token === expected;
  },
  validateRoomFn: async (opts) => {
    return opts.rooms.filter((room) => {
      return room.startsWith('public-');
    });
  },
});

await socketServer.configure();

Bun.serve({
  port: 3000,
  fetch: (req, server) => {
    return (
      engine.handleRequest(req, server) ??
      new Response(null, { status: HTTP.ResultCodes.RS_4.NotFound })
    );
  },
  websocket: engine.handler().websocket,
});
```

Three defaults matter when deploying:

- **Configure `cors` on `BunEngine` explicitly.** Restrict `origin` to your own domains; never use `'*'` in production.
- **Custom room joins are rejected when `validateRoomFn` is omitted.** Authenticated clients still join `io-authenticated` and `defaultRooms` (`['io-default', 'io-notification']`).
- **Heartbeat has no pong check.** After authentication, the server sends `ping` every 30 seconds by default (`pingInterval`), and dead sockets close only when the underlying transport notices.

## Standalone client

A client connects at the transport level, then must emit `authenticate` within `authenticateTimeout` (default 10 seconds) or get disconnected. `SocketIOClientHelper` connects on construction and wraps every subscribed handler so sync throws and async rejections never crash the process.

```typescript
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';
import { SocketIOClientHelper } from '@venizia/ignis-helpers/socket-io';

const logger = LoggerFactory.getLogger(['SocketClient']);

const client = new SocketIOClientHelper({
  identifier: 'app-client',
  host: 'http://localhost:3000',
  options: {
    path: '/socket.io',
    extraHeaders: {},
    auth: {
      token: AppEnvs.getRequired('APP_ENV_SOCKET_TOKEN'),
    },
  },
  onConnected: () => {
    client.authenticate();
  },
  onAuthenticated: () => {
    client.joinRooms({ rooms: ['public-chat'] });
    client.emit({ topic: 'ready', data: { source: 'relay' } });
  },
  onUnauthenticated: (message) => {
    logger.warn('Authentication rejected | message: %s', message);
  },
});

client.subscribe({
  event: 'notification',
  handler: (data) => {
    logger.info('Notification received | data: %j', data);
  },
});
```

### Browser and compiled-binary entry

For browser bundles, import `SocketIOClientHelper` from `@venizia/ignis-helpers/socket-io/client` (zero Node dependencies) and pass `socket.io-client` via `module`. Passing `module` also works on `@venizia/ignis-helpers/socket-io` for `bun build --compile` binaries:

```typescript
import * as socketIo from 'socket.io-client';
import { SocketIOClientHelper } from '@venizia/ignis-helpers/socket-io/client';

const browserClient = new SocketIOClientHelper({
  identifier: 'browser-client',
  host: 'https://api.example.com',
  options: { path: '/io', extraHeaders: {} },
  module: socketIo,
});
```

## How it works

- **Two independent helpers.** `SocketIOServerHelper` runs on Bun (`>=1.5`), and `SocketIOClientHelper` can talk to any Socket.IO server.
- **Redis duplication and fast boot failure.** The server constructor duplicates `redisConnection` into three clients (`redisPub`, `redisSub`, `redisEmitter`) without consuming the parent. `configure()` connects lazy duplicates and rejects if any client fails to reach `ready` within 30 seconds.
- **Authenticated-only broadcasts.** Calling `send()` without `destination` emits only to `io-authenticated`, never to sockets waiting to authenticate.

## Common tasks

### Send from the server and manage listeners

`send()` emits through the Redis emitter so messages reach clients on any instance. Omit `destination` to broadcast to all authenticated sockets. Use `on()` and `off()` for server-level events.

```typescript
socketServer.send({
  destination: 'public-chat',
  payload: { topic: 'notification', data: { message: 'Hello' } },
});

const onCustomEvent = (data: unknown): void => {
  logger.info('Server event | data: %j', data);
};

socketServer.on({ topic: 'custom-event', handler: onCustomEvent });
socketServer.off({ topic: 'custom-event', handler: onCustomEvent });
```

### Leave rooms and shut down cleanly

```typescript
client.leaveRooms({ rooms: ['public-chat'] });
client.shutdown();
await socketServer.shutdown();
```

`socketServer.shutdown()` is idempotent: it clears client timers, disconnects clients, closes the IO server, and quits all three duplicated Redis clients (even if `io.close()` fails). `client.shutdown()` removes listeners, disconnects if connected, clears wrapped handlers, and resets state to `unauthorized`.

## See also

- [Helper Reference](./api) - full options, methods, constants, auth protocol, types, and errors
- [Socket.IO Component](/extensions/components/socket-io/) - DI-managed lifecycle wrapper for IGNIS apps
- [WebSocket Helper](../websocket/) - Bun-native alternative without Socket.IO
