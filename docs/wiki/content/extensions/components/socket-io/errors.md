---
title: Socket.IO Component - Error Reference
description: Error messages and troubleshooting for SocketIOComponent setup, bindings, and Bun runtime integration.
difficulty: intermediate
---

# Error Reference

Errors thrown by `SocketIOComponent` and fixes for common integration issues. For `SocketIOServerHelper` and `SocketIOClientHelper` errors and silent drops, see [Helper errors and silent failures](/extensions/helpers/socket-io/api#errors-and-silent-failures).

## Component errors

| Method | Status | Condition | Error message |
|---|---|---|---|
| `binding()` | `500` | `application` is falsy | `[binding] Invalid application to bind SocketIOComponent` |
| `resolveBindings()` | `400` | `REDIS_CONNECTION` fails `AbstractRedisHelper.isRedisHelper()` | `[SocketIOComponent][resolveBindings] Invalid instance of redisConnection \| Please init connection with RedisSingleHelper (single), RedisClusterHelper (cluster), or RedisSentinelHelper (sentinel)!` |
| `resolveBindings()` | `400` | `AUTHENTICATE_HANDLER` is falsy | `[DANGER][SocketIOComponent] Invalid authenticateFn to setup io socket server!` |

## Troubleshooting

### SocketIO instance is undefined during service construction

- **Cause:** A service or controller used `@inject({ key: SocketIOBindingKeys.SOCKET_IO_INSTANCE })` in its constructor. `SOCKET_IO_INSTANCE` is bound inside the post-start hook after `start()` runs.
- **Fix:** Inject `CoreBindings.APPLICATION_INSTANCE` and resolve `SOCKET_IO_INSTANCE` lazily inside a getter. See [Inject the helper in a service or controller](./usage#inject-the-helper-in-a-service-or-controller).

### Invalid instance of redisConnection

- **Cause:** A raw `ioredis` client or `null` was bound to `SocketIOBindingKeys.REDIS_CONNECTION`.
- **Fix:** Bind a `RedisSingleHelper`, `RedisClusterHelper`, or `RedisSentinelHelper` instance with `autoConnect: false`.

### Cannot find module @socket.io/bun-engine

- **Cause:** The optional peer dependency `@socket.io/bun-engine` is not installed.
- **Fix:** Run `bun add @socket.io/bun-engine`.

### Clients connect but receive no events and disconnect after 10 seconds

- **Cause:** The client connected at the transport level but never emitted `authenticate` within `authenticateTimeout` (10 seconds by default).
- **Fix:** Emit `authenticate` inside the client's `connect` handler (or call `client.authenticate()` inside `SocketIOClientHelper`'s `onConnected` callback) and wait for the `authenticated` event before expecting room broadcasts.

### Room join requests are rejected

- **Cause:** `SocketIOBindingKeys.VALIDATE_ROOM_HANDLER` is not bound, or the handler returned an empty array. All custom room joins are denied when no handler is bound.
- **Fix:** Bind a `VALIDATE_ROOM_HANDLER` that verifies permissions and returns the allowed room names.

### CORS methods or credentials stop working after setting cors.origin

- **Cause:** `SERVER_OPTIONS` is shallow-merged with `DEFAULT_SERVER_OPTIONS`, so passing `{ cors: { origin: ['https://myapp.example.com'] } }` replaces the default `cors` object.
- **Fix:** Specify `methods` and `credentials` alongside `origin` in `SERVER_OPTIONS.cors`.

## See also

- [Overview](./) - minimal setup and core concepts
- [Component Reference](./api) - binding keys and default options
- [Helper errors and silent failures](/extensions/helpers/socket-io/api#errors-and-silent-failures) - server and client helper errors
