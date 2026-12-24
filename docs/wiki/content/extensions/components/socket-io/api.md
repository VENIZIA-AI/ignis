---
title: Socket.IO Component - Reference
description: Subpath exports, binding keys, default server options, lifecycle hooks, and Bun runtime integration for SocketIOComponent.
difficulty: intermediate
---

# Socket.IO Component Reference

Component-level reference for `SocketIOComponent`. For `SocketIOServerHelper`, `SocketIOClientHelper`, event constants, client states, and callback signatures, see the [Socket.IO Helper Reference](/extensions/helpers/socket-io/api).

## Exports and peers

`@venizia/ignis/socket-io` is a subpath export; its symbols are not re-exported from `@venizia/ignis`.

| Export | Kind | Description |
|---|---|---|
| `SocketIOComponent` | Class | Registers the Bun Socket.IO server via post-start and post-stop hooks |
| `SocketIOBindingKeys` | Class | Static `BindingKey` definitions for options, handlers, Redis, and the helper instance |
| `IServerOptions` | Interface | Extends `socket.io` `ServerOptions` with `identifier: string` |

Peer packages required on Bun (`>=1.5`): `@socket.io/bun-engine`, `socket.io`, `@socket.io/redis-adapter`, `@socket.io/redis-emitter`, and `ioredis`.

## Binding keys

All keys live on `SocketIOBindingKeys`:

| Constant | Key | Type | Default |
|---|---|---|---|
| `SERVER_OPTIONS` | `@app/socket-io/server-options` | `Partial<IServerOptions>` | `DEFAULT_SERVER_OPTIONS` |
| `REDIS_CONNECTION` | `@app/socket-io/redis-connection` | `IRedisHelper \| null` | required (`null` until bound) |
| `AUTHENTICATE_HANDLER` | `@app/socket-io/authenticate-handler` | `TSocketIOAuthenticateFn \| null` | required (`null` until bound) |
| `VALIDATE_ROOM_HANDLER` | `@app/socket-io/validate-room-handler` | `TSocketIOValidateRoomFn \| null` | `null` (rejects all custom room joins) |
| `CLIENT_CONNECTED_HANDLER` | `@app/socket-io/client-connected-handler` | `TSocketIOClientConnectedFn \| null` | `null` |
| `SOCKET_IO_INSTANCE` | `@app/socket-io/instance` | `SocketIOServerHelper` | Set by the component after `start()` |

Do not bind `SOCKET_IO_INSTANCE` yourself, and do not `@inject` it in a constructor. Resolve it lazily from `BaseApplication` after startup; see [Usage & Examples](./usage#inject-the-helper-in-a-service-or-controller).

## Default server options

When `SERVER_OPTIONS` is unbound or partially bound, `SocketIOComponent` shallow-merges it over `DEFAULT_SERVER_OPTIONS` using `Object.assign({}, DEFAULT_SERVER_OPTIONS, extraServerOptions)`.

| Option | Type | Default | Notes |
|---|---|---|---|
| `identifier` | `string` | `'SOCKET_IO_SERVER'` | Helper logger scope; an explicit `undefined` falls back to `'SOCKET_IO_SERVER'` |
| `path` | `string` | `'/io'` | URL prefix routed to `@socket.io/bun-engine` (falls back to `'/socket.io/'` if bound as `undefined`) |
| `cors.origin` | `string \| RegExp \| (string \| RegExp)[]` | `'*'` | Open by default; restrict in production |
| `cors.methods` | `string \| string[]` | `['GET', 'POST']` | Forwarded to `@socket.io/bun-engine` |
| `cors.credentials` | `boolean` | `true` | Forwarded to `@socket.io/bun-engine` |
| `cors.allowedHeaders` | `string \| string[]` | `undefined` | Forwarded to `@socket.io/bun-engine` when set |
| `cors.exposedHeaders` | `string \| string[]` | `undefined` | Forwarded to `@socket.io/bun-engine` when set |
| `cors.maxAge` | `number` | `undefined` | Forwarded to `@socket.io/bun-engine` when set |

> [!WARNING] Shallow merge replaces the entire cors object
> Because `SERVER_OPTIONS` is shallow-merged, binding `{ cors: { origin: ['https://myapp.example.com'] } }` drops `cors.methods` and `cors.credentials` unless you include them in the bound object.

**Every other Socket.IO option is ignored**, without a warning: the component forwards only `path` and the six `cors` fields above to `@socket.io/bun-engine`. Setting `maxHttpBufferSize`, `pingTimeout` or `perMessageDeflate` here changes nothing.

## Lifecycle and Bun integration

```mermaid
flowchart TD
    Pre["preConfigure: bind Redis and handlers, register SocketIOComponent"] --> Bind["binding: validate bindings, register post-start hook"]
    Bind --> Start["start: Bun server starts"]
    Start --> PostStart["socket-io-initialize hook: load bun-engine, configure helper, bind SOCKET_IO_INSTANCE"]
    PostStart --> Reload["server.reload with wrapped fetch and websocket handlers"]
    Reload --> Stop["stop: socket-io-shutdown hook runs socketIOHelper.shutdown"]
```

- **Binding validation.** `binding()` verifies that `REDIS_CONNECTION` passes `AbstractRedisHelper.isRedisHelper()` and `AUTHENTICATE_HANDLER` is truthy, then registers the post-start hook `'socket-io-initialize'`.
- **Startup cleanup on failure or abort.** If `socketIOHelper.configure()` rejects, the hook calls `socketIOHelper.shutdown()` so duplicated Redis clients do not leak, then rethrows to fail `start()`. If `APPLICATION_SHUTDOWN_SIGNAL` aborts while the hook awaits, it stops and shuts down cleanly without reloading the server.
- **Request and WebSocket routing.** The hook calls `serverInstance.reload({ fetch, websocket })`. Requests whose pathname starts with `path` run inside `ExecutionFrames.root` and delegate to `engine.handleRequest(req, server)` (returning `404` if unhandled); all other requests go to Hono. The `open`, `message`, and `close` WebSocket callbacks run inside `ExecutionFrames.listener`, preserving any additional settings from the engine.
- **Automatic shutdown.** Once ready, the component registers post-stop hook `'socket-io-shutdown'`, which calls `socketIOHelper.shutdown()` during `stop()`. Connected clients disconnect with reason `io server disconnect` and the three duplicated Redis clients quit. Because `shutdown()` is idempotent, calling it manually in an existing app is harmless.

## Component types

```typescript
import type { ServerOptions } from 'socket.io';

export interface IServerOptions extends ServerOptions {
  identifier: string;
}
```

For `SocketIOServerHelper`, `SocketIOClientHelper`, `TSocketIOAuthenticateFn`, `TSocketIOValidateRoomFn`, `TSocketIOClientConnectedFn`, `SocketIOConstants`, and `SocketIOClientStates`, see the [Socket.IO Helper Reference](/extensions/helpers/socket-io/api).

## See also

- [Usage & Examples](./usage) - full app setup and lazy service injection
- [Error Reference](./errors) - component error messages and troubleshooting
- [Socket.IO Helper Reference](/extensions/helpers/socket-io/api) - server helper, client helper, constants, and helper errors
