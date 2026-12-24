---
title: WebSocket Component - Reference
description: Binding keys, IServerOptions, boot and shutdown lifecycle, and Bun upgrade routing for WebSocketComponent.
difficulty: intermediate
---

# WebSocket Component Reference

Reference for `WebSocketComponent`, `WebSocketBindingKeys`, `IServerOptions`, and Bun upgrade routing. For `WebSocketServerHelper`, `WebSocketEmitter`, `IBunWebSocketConfig`, callback signatures, wire types, and constants, see [WebSocket Helper Reference](/extensions/helpers/websocket/api).

## Imports

`WebSocketComponent` and `WebSocketBindingKeys` are exported only from `@venizia/ignis/websocket` (never from `@venizia/ignis`). `IServerOptions` is not exported.

```typescript
import { WebSocketBindingKeys, WebSocketComponent } from '@venizia/ignis/websocket';
```

## Binding keys

All keys live on `WebSocketBindingKeys`:

| Constant | Key | Type | Default |
|---|---|---|---|
| `SERVER_OPTIONS` | `@app/websocket/server-options` | `Partial<IServerOptions>` | `{ identifier: 'WEBSOCKET_SERVER', path: '/ws' }` |
| `REDIS_CONNECTION` | `@app/websocket/redis-connection` | `IRedisHelper \| null` | `null` (required) |
| `AUTH_SCHEMA` | `@app/websocket/auth-schema` | `z.ZodType<Record<string, unknown>> \| null` | `null` |
| `AUTHENTICATE_HANDLER` | `@app/websocket/authenticate-handler` | `TWebSocketAuthenticateFn \| null` | `null` (required) |
| `VALIDATE_ROOM_HANDLER` | `@app/websocket/validate-room-handler` | `TWebSocketValidateRoomFn \| null` | `null` |
| `CLIENT_CONNECTED_HANDLER` | `@app/websocket/client-connected-handler` | `TWebSocketClientConnectedFn \| null` | `null` |
| `CLIENT_DISCONNECTED_HANDLER` | `@app/websocket/client-disconnected-handler` | `TWebSocketClientDisconnectedFn \| null` | `null` |
| `MESSAGE_HANDLER` | `@app/websocket/message-handler` | `TWebSocketMessageHandler \| null` | `null` |
| `OUTBOUND_TRANSFORMER` | `@app/websocket/outbound-transformer` | `TWebSocketOutboundTransformer \| null` | `null` |
| `HANDSHAKE_HANDLER` | `@app/websocket/handshake-handler` | `TWebSocketHandshakeFn \| null` | `null` |
| `WEBSOCKET_INSTANCE` | `@app/websocket/instance` | `WebSocketServerHelper` | Set by component post-start |

Notes:

- `REDIS_CONNECTION` must pass `AbstractRedisHelper.isRedisHelper()` (`RedisSingleHelper`, `RedisClusterHelper`, or `RedisSentinelHelper`).
- `AUTH_SCHEMA` validates `authenticate` payloads before `AUTHENTICATE_HANDLER` and `HANDSHAKE_HANDLER` run. Bound hooks keep the `Record<string, unknown>` type; construct `WebSocketServerHelper` directly for schema-inferred hook types. See [Authentication data](/extensions/helpers/websocket/api#authentication-data).
- `HANDSHAKE_HANDLER` is required at runtime when `requireEncryption: true`; missing it closes clients with code `4004`.
- `WEBSOCKET_INSTANCE` is bound inside the post-start hook after `configure()` succeeds. Never bind it manually or `@inject` it in a constructor.

## Server options (`IServerOptions`)

`SERVER_OPTIONS` accepts a partial `IServerOptions`, merged onto `DEFAULT_SERVER_OPTIONS` via `Object.assign()`. Fields left unset fall back to `WebSocketDefaults` inside `WebSocketServerHelper`:

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | `'WEBSOCKET_SERVER'` | Instance name and logger scope |
| `path` | `string` | `'/ws'` | WebSocket upgrade pathname |
| `defaultRooms` | `string[]` | `['ws-default', 'ws-notification']` | Rooms joined automatically after authentication |
| `serverOptions` | `IBunWebSocketConfig` | Helper defaults | Bun native WebSocket config passed to `getBunWebSocketHandler()` |
| `heartbeatInterval` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | Interval between inactivity sweeps |
| `heartbeatTimeout` | `IDuration` | `{ value: 90, unit: DurationUnits.SECOND }` | Inactivity before authenticated clients close (`4002`) |
| `requireEncryption` | `boolean` | `false` | Require `HANDSHAKE_HANDLER` during authentication |

`WebSocketComponent` does not forward `authTimeout` (5 s) or `encryptedBatchLimit` (`10`); those remain at `WebSocketDefaults` unless you construct `WebSocketServerHelper` directly.

## Boot and shutdown lifecycle

```mermaid
flowchart TD
  Pre["preConfigure(): bind keys and register WebSocketComponent"]
  Init["initialize(): binding() validates REDIS_CONNECTION and AUTHENTICATE_HANDLER"]
  Hook["registerPostStartHook('websocket-initialize')"]
  Serve["start(): Bun runtime check (>= 1.5) and Bun.serve()"]
  Post["websocket-initialize: construct and configure() WebSocketServerHelper"]
  StopHook["registerPostStopHook('websocket-shutdown')"]
  Bind["Bind WEBSOCKET_INSTANCE and server.reload() with WebSocketBunHandler"]
  Pre --> Init --> Hook --> Serve --> Post --> StopHook --> Bind
```

- **Failed `configure()` cleanup.** If `wsHelper.configure()` rejects inside `websocket-initialize`, the component calls `await wsHelper.shutdown()` (logging any secondary shutdown error) and rethrows the original error.
- **Stop race guard.** If `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` aborts while `configure()` is running, the hook immediately shuts down the helper and returns without binding `WEBSOCKET_INSTANCE` or reloading the server.
- **Graceful shutdown.** `websocket-shutdown` runs automatically during `application.stop()` before open HTTP connections are cut. `wsHelper.shutdown()` is idempotent, so extra application-level calls are safe.

## Request routing (`WebSocketBunHandler`)

`WebSocketBunHandler.createFetchHandler({ wsPath, honoServer })` returns the `fetch` handler passed to `server.reload()`:

- Matches requests where `new URL(req.url).pathname === wsPath` and `req.headers.get('upgrade')?.toLowerCase() === 'websocket'`.
- Upgrades matching requests via `server.upgrade(req, { data: { clientId: UUIDHelper.getInstance().v4() } })`, returning `undefined` on success or HTTP `500` (`'WebSocket upgrade failed'`) on failure.
- Delegates every other request directly to `honoServer.fetch(req, server)`.

## See also

- [Usage & Examples](./usage) - lazy service injection, `WebSocketEmitter`, and encryption
- [Errors](./errors) - error messages, close codes, and troubleshooting
- [WebSocket Helper Reference](/extensions/helpers/websocket/api) - `WebSocketServerHelper`, `WebSocketEmitter`, wire types, and constants
