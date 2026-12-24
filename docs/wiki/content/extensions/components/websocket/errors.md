---
title: WebSocket Errors
description: Startup errors, protocol error events, WebSocket close codes, silent drops, and troubleshooting for WebSocketComponent and WebSocketServerHelper.
difficulty: intermediate
---

# WebSocket Errors

Reference for every error, close code, and silent drop across `WebSocketComponent`, `WebSocketServerHelper`, and `WebSocketEmitter`. `getError()` defaults to status `400` unless noted.

## Startup and configuration errors

| Message | Status | Source | Fix |
|---|---|---|---|
| `IGNIS requires Bun >= 1.5 (running on <runtime>)` | 400 | `ServerApplication.start()` | Run on Bun >= 1.5 |
| `[binding] Invalid application to bind WebSocketComponent` | 500 | `WebSocketComponent.binding()` | Pass a valid application instance |
| `[WebSocketComponent][resolveBindings] Invalid instance of redisConnection \| Please init connection with RedisSingleHelper (single), RedisClusterHelper (cluster), or RedisSentinelHelper (sentinel)!` | 400 | `WebSocketComponent` | Bind a concrete Redis helper, not a raw `ioredis` client |
| `[WebSocketComponent] Invalid authenticateFn to setup WebSocket server!` | 400 | `WebSocketComponent` | Bind a function to `WebSocketBindingKeys.AUTHENTICATE_HANDLER` |
| `[WebSocketComponent] Bun server instance not available!` | 400 | `WebSocketComponent` | Ensure `start()` creates the Bun server before post-start hooks run |
| `[WebSocketServerHelper] Invalid redis connection!` | 500 | `WebSocketServerHelper` | Pass a valid `IRedisHelper` in `redisConnection` |
| `[WebSocketEmitter] Invalid redis connection!` | 500 | `WebSocketEmitter` | Pass a valid `IRedisHelper` in `redisConnection` |
| `Redis client did not become ready within <ms>ms (status: <status>)` | 500 | `configure()` | Verify Redis reachability, topology, and credentials (30 s timeout) |
| `[DurationMultipliers.requireMilliseconds] <name> must be ...` | 400 | Constructor / `getBunWebSocketHandler()` | Pass a non-negative `IDuration` for `authTimeout`, `heartbeatInterval`, `heartbeatTimeout`, or `serverOptions.idleTimeout` |
| `[SizeMultipliers.requireBytes] <name> must be ...` | 400 | `getBunWebSocketHandler()` | Pass a non-negative `ISize` for `serverOptions.maxPayloadSize` or `serverOptions.backpressureLimit` |
| `WebSocket upgrade failed` | 500 (HTTP) | `WebSocketBunHandler` | `server.upgrade()` returned `false` |

## Protocol error events and close codes

| Event or close code | Trigger | Socket action |
|---|---|---|
| `error`: `"Invalid message format"` | Non-JSON frame | Stays open |
| `error`: `"Already authenticated"` | `authenticate` received when state is not `unauthorized` | Stays open |
| `error`: `"Not authenticated"` | Any event other than `authenticate` or `heartbeat` before authentication completes | Stays open |
| `error`: `"Authentication failed"` | Auth `data` is not a plain object, `authenticate.schema` rejected it, or `authenticate.fn` returned `null`/`false` | Closes `4003` (`Authentication failed`) |
| `error`: `"Authentication error"` | `authenticate.fn` or `handshake.fn` threw or rejected | Closes `4003` (`Authentication failed`) |
| `error`: `"Encryption handshake failed"` | `handshake.fn` returned `null`/`false` | Closes `4004` (`Encryption required`) |
| Close `4004` (`Encryption required`) | `requireEncryption: true` with no `handshake.fn` | Closes `4004` (no `error` event) |
| Close `4001` (`Authentication timeout`) | No `authenticate` within `authTimeout`, or auth/handshake past `authTimeout * 3` | Closes `4001` (no `error` event) |
| Close `4002` (`Heartbeat timeout`) | Authenticated client silent past `heartbeatTimeout` | Closes `4002` (no `error` event) |
| Close `1001` (`Server shutting down`) | `wsHelper.shutdown()` | Closes `1001` (no `error` event) |

## Silent drops and non-throwing failures

- **Non-object JSON or missing `event`.** Valid JSON that is not a plain object (`null`, array, primitive) or lacks a non-empty string `event` is logged and dropped with no `error` event.
- **Rejected room joins.** Client `{ event: 'join' }` is silently rejected and logged (socket stays open) when every room fails sanitization (must be a non-empty string `<= 256` chars without a `ws:` prefix), `validateRoomFn` is unbound, `validateRoomFn` returns `[]`, or `validateRoomFn` throws.
- **Invalid room leaves.** `{ event: 'leave' }` ignores rooms not in `client.rooms`.
- **Unbound `messageHandler`.** Events other than `authenticate`, `heartbeat`, `join`, and `leave` are logged at `debug` and dropped.
- **Hook and transformer exceptions.** Throws or rejections in `clientConnectedFn`, `clientDisconnectedFn`, `messageHandler`, and `outboundTransformer` are caught and logged; a failing transformer drops that message.
- **Invalid `send()` arguments.** Falsy `payload`, empty `topic`, or `data === undefined` returns silently.

## Troubleshooting

- **`"WebSocket not initialized"` in a service:** Never `@inject` `WEBSOCKET_INSTANCE` in a constructor; use the lazy getter in [Usage & Examples](./usage#inject-the-helper-lazily-in-a-service).
- **Immediate disconnect with code `4001`:** The server sends nothing after upgrade. Send `{ event: 'authenticate', data: { ... } }` inside `onopen`, or raise `authTimeout` on `WebSocketServerHelper`.
- **Disconnect after 90 s with code `4002`:** Bun transport pings (`sendPings: true`) do not refresh app `lastActivity`. Send `{ event: 'heartbeat' }` faster than `heartbeatTimeout`.
- **`send()` delivers locally only:** Await `configure()` before serving traffic, match your Redis helper to your Redis topology, and allow `SUBSCRIBE`/`PSUBSCRIBE` in Redis ACLs.

## See also

- [Usage & Examples](./usage) - lazy injection, client flow, and encryption
- [Component Reference](./api) - binding keys and `IServerOptions`
- [WebSocket Helper Reference](/extensions/helpers/websocket/api) - full helper API and constants
