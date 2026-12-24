---
title: Socket.IO - Full Reference
description: Complete API reference for SocketIOServerHelper, SocketIOClientHelper, constants, client states, types, and errors.
difficulty: intermediate
---

# Socket.IO - Full Reference

API reference for `SocketIOServerHelper` and `SocketIOClientHelper`. For setup walkthroughs and runnable examples, see the [Socket.IO overview](./).

## Exports and peers

| Entrypoint | Exports | Notes |
|---|---|---|
| `@venizia/ignis-helpers/socket-io` | `SocketIOServerHelper`, `SocketIOClientHelper`, `SocketIOConstants`, `SocketIOClientStates`, and all server/client/hook types | Server and Bun/CLI entry; loads `socket.io-client` lazily via `Modular.loadSync` if `module` is omitted |
| `@venizia/ignis-helpers/socket-io/client` | `SocketIOClientHelper`, `SocketIOConstants`, `SocketIOClientStates`, `ISocketIOClientOptions`, `IOptions`, `TSocketIOEventHandler` | Browser-safe entry (zero Node dependencies); `module` is required |

Optional peer dependencies (Bun `>=1.5`):

- **Server:** `socket.io` (`^4.8.4`), `@socket.io/redis-adapter` (`^8.3.0`), `@socket.io/redis-emitter` (`^5.1.0`), `ioredis` (`^6.0.0`), `@socket.io/bun-engine` (`^0.1.2`).
- **Client:** `socket.io-client` (`^4.8.4`).

## Server API (`SocketIOServerHelper`)

Extends `BaseHelper`. Manages a `socket.io` `Server` over a Redis adapter and emitter with mandatory authentication, room validation, and heartbeat pings.

### Server constructor options (`TSocketIOServerOptions`)

`TSocketIOServerOptions` is an alias of `ISocketIOServerBunOptions` (extends `ISocketIOServerBaseOptions`).

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Instance identifier and logger scope |
| `runtime` | `typeof RuntimeModules.BUN` | required | Must be `RuntimeModules.BUN` (`'bun'`) |
| `engine` | `TSocketIOBunEngine` (`object`) | required | `@socket.io/bun-engine` `Server` instance |
| `serverOptions` | `Partial<ServerOptions>` | required | Socket.IO server options object (pass `{}` if unused) |
| `redisConnection` | `IRedisHelper` | required | Parent Redis helper (`RedisSingleHelper`, `RedisClusterHelper`, or `RedisSentinelHelper`); duplicated into 3 clients, never consumed directly |
| `authenticateFn` | `TSocketIOAuthenticateFn` | required | Validates a client handshake; resolves `true` to accept |
| `validateRoomFn` | `TSocketIOValidateRoomFn` | `undefined` | Returns allowed rooms for `join` requests; when omitted, all custom joins are rejected |
| `clientConnectedFn` | `TSocketIOClientConnectedFn` | `undefined` | Hook invoked after authentication succeeds; sync throws and async rejections are caught and logged |
| `defaultRooms` | `string[]` | `['io-default', 'io-notification']` | Rooms joined automatically after authentication (in addition to `io-authenticated`) |
| `authenticateTimeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | Deadline to emit `authenticate` before disconnect; validated by `DurationMultipliers.requireMilliseconds()` |
| `pingInterval` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | Server keep-alive `ping` interval after authentication; validated by `DurationMultipliers.requireMilliseconds()` |

The constructor validates `runtime` and `engine`, validates `authenticateTimeout` and `pingInterval`, and calls `redisConnection.duplicateClient()` three times (`redisPub`, `redisSub`, `redisEmitter`). It does not start the IO server; await `configure()` before calling `on()` or `send()`.

### Server methods

| Method | Signature | Behavior |
|---|---|---|
| `configure()` | `(): Promise<void>` | Attaches `error` listeners to all 3 Redis duplicates, connects lazy (`wait`) clients, waits up to 30 seconds for all 3 to reach `ready`, binds `IOServer` to `engine`, attaches `@socket.io/redis-adapter` and `@socket.io/redis-emitter`, and listens on `'connection'` |
| `getIOServer()` | `(): IOServer` | Returns the underlying `socket.io` `Server` |
| `getEngine()` | `(): TSocketIOBunEngine \| undefined` | Returns the `@socket.io/bun-engine` instance |
| `getClients()` | `(opts?: { id?: string }): ISocketIOClient \| Map<string, ISocketIOClient> \| undefined` | Returns the full `Map` when `id` is omitted, or the matching entry (or `undefined`) when `id` is given |
| `on()` | `<Args extends unknown[] = unknown[], Return = void>(opts: { topic: string; handler: (...args: Args) => TValueOrPromise<Return> }): void` | Registers a framed (`ExecutionFrames.listener`) handler on `IOServer`; throws if `topic` is empty, `handler` is falsy, or `configure()` has not run |
| `off()` | `<Args extends unknown[]>(opts: { topic: string; handler: (...args: Args) => unknown }): void` | Removes the most recently bound listener for `(topic, handler)`; no-op if not found |
| `onClientConnect()` | `(opts: { socket: IOSocket }): void` | Registers a new socket as `UNAUTHORIZED`, arms `authenticateTimeout`, and binds `'disconnect'` and `'authenticate'`; no-op if `socket` is falsy or already tracked |
| `onClientAuthenticated()` | `(opts: { socket: IOSocket }): void` | Sets `AUTHENTICATED`, clears `authenticateTimeout`, sends an immediate ping (`doIgnoreAuth: true`), joins `ROOM_AUTHENTICATED` plus `defaultRooms`, binds `'join'` and `'leave'`, starts `pingInterval`, emits `'authenticated'` (`{ id, time }`), and invokes `clientConnectedFn` |
| `ping()` | `(opts: { socket: IOSocket; doIgnoreAuth: boolean }): void` | Emits `'ping'` (`{ time }`); disconnects unauthenticated sockets when `doIgnoreAuth` is `false`; no-op if `socket` or client entry is missing |
| `disconnect()` | `(opts: { socket: IOSocket }): void` | Clears `interval` and `authenticateTimeout`, deletes the client entry, and calls `socket.disconnect()`; no-op if `socket` is falsy |
| `send()` | `(opts: { destination?: string; payload: { topic: string; data: unknown }; doLog?: boolean; callback?: () => void }): void` | Emits compressed (`emitter.compress(true)`) messages via the Redis emitter |
| `shutdown()` | `(): Promise<void>` | Idempotent; clears timers and disconnects all tracked clients, closes `IOServer` if initialized, and quits all 3 Redis clients in `finally` (a failed shutdown caches and returns the same rejection on later calls) |

#### `send()` parameters and behavior

| Parameter | Type | Default | Description |
|---|---|---|---|
| `destination` | `string` | `undefined` | Socket ID or room name; when omitted or empty, emits to `SocketIOConstants.ROOM_AUTHENTICATED` (`'io-authenticated'`), never to unauthenticated sockets |
| `payload.topic` | `string` | required | Event name |
| `payload.data` | `unknown` | required | Event payload; falsy values (`undefined`, `null`, `0`, `false`, `''`) cause `send()` to return silently without emitting |
| `doLog` | `boolean` | `false` | Logs destination, topic, and payload at `info` level |
| `callback` | `() => void` | `undefined` | Scheduled via `setImmediate` inside `ExecutionFrames.listener` after the emit call returns (does not wait for client delivery) |

Calling `send()` before `configure()` logs an error and returns without throwing.

### Redis 3-client architecture

The server duplicates `redisConnection` into three independent `TRedisClient` (`Redis | Cluster`) connections:

| Duplicate | Role |
|---|---|
| `redisPub` | `@socket.io/redis-adapter` publisher |
| `redisSub` | `@socket.io/redis-adapter` subscriber (subscribe mode cannot run regular commands) |
| `redisEmitter` | `@socket.io/redis-emitter` sender used by `send()` |

Create the parent Redis helper with `autoConnect: false`. Duplicates inherit `lazyConnect` and are connected together by `RedisConnection.ensureConnecting()` during `configure()`, which then awaits `RedisConnection.waitForReady()` (30-second timeout per client) on all three.

## Client API (`SocketIOClientHelper`)

Extends `BaseHelper`. Wraps `socket.io-client` with authentication state tracking, error-safe subscriptions, and room helpers.

### Client constructor options (`ISocketIOClientOptions`)

The constructor calls `configure()` immediately, opening the connection unless disabled in `options`.

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Client identifier and logger scope |
| `host` | `string` | required | Server URL (for example `'http://localhost:3000'`) |
| `options` | `IOptions` | required | Extends `socket.io-client` `SocketOptions` with required `path: string` and `extraHeaders: Record<string, string>` |
| `module` | `typeof import('socket.io-client')` | loaded via `Modular.loadSync` on main entry; required on `/client` entry | Pass `{ io }` (or `* as socketIo`) for browser bundles and `bun build --compile` binaries |
| `onConnected` | `() => TValueOrPromise<void>` | `undefined` | Fired on client `'connect'` |
| `onDisconnected` | `(reason: string) => TValueOrPromise<void>` | `undefined` | Fired on `'disconnect'` after state resets to `unauthorized` |
| `onError` | `(error: Error) => TValueOrPromise<void>` | `undefined` | Fired on `'connect_error'` |
| `onAuthenticated` | `() => TValueOrPromise<void>` | `undefined` | Fired on `'authenticated'` after state becomes `authenticated` |
| `onUnauthenticated` | `(message: string) => TValueOrPromise<void>` | `undefined` | Fired on `'unauthenticated'` after state resets to `unauthorized` |

All lifecycle callbacks run inside `Promise.resolve(...).catch(...)` so callback rejections are logged and never crash the client. Note that `socket.io-client` emits `'connect'` on the client while `socket.io` emits `'connection'` (`SocketIOConstants.EVENT_CONNECT`) on the server.

### Client methods

| Method | Signature | Behavior |
|---|---|---|
| `configure()` | `(): void` | Resolves `socket.io-client`, calls `io(host, options)`, and binds internal handlers (`connect`, `disconnect`, `connect_error`, `authenticated`, `unauthenticated`, `ping`); no-op if already configured |
| `getState()` | `(): TSocketIOClientState` | Returns `'unauthorized'`, `'authenticating'`, or `'authenticated'` |
| `getSocketClient()` | `(): Socket` | Returns the raw `socket.io-client` `Socket` |
| `authenticate()` | `(): void` | Sets state to `authenticating` and emits `'authenticate'`; no-op with warning if disconnected or not `unauthorized` |
| `subscribe()` | `<T = unknown>(opts: { event: string; handler: TSocketIOEventHandler<T>; ignoreDuplicate?: boolean }): void` | Wraps `handler` in sync `try/catch` + `Promise.resolve().catch()` and binds it; `ignoreDuplicate` defaults to `true` (skips if `socket.hasListeners(event)` is true) |
| `subscribeMany()` | `(opts: { events: Record<string, TSocketIOEventHandler>; ignoreDuplicate?: boolean }): void` | Calls `subscribe()` for each entry in `events` |
| `unsubscribe()` | `(opts: { event: string; handler?: TSocketIOEventHandler }): void` | Removes the matching wrapped handler when `handler` is provided, or all listeners for `event` when omitted; no-op if no listeners exist |
| `unsubscribeMany()` | `(opts: { events: string[] }): void` | Calls `unsubscribe()` for each event name |
| `connect()` | `(): void` | Calls `socket.connect()`; no-op if not configured |
| `disconnect()` | `(): void` | Calls `socket.disconnect()` without removing listeners; no-op if not configured |
| `emit()` | `<T = unknown>(opts: { topic: string; data: T; doLog?: boolean; callback?: () => void }): void` | Emits `topic` with `data`, optionally schedules `callback` via `setImmediate`, and logs when `doLog` is `true` (default `false`); throws `400` if disconnected or `topic` is empty |
| `joinRooms()` | `(opts: { rooms: string[] }): void` | Emits `'join'` with `{ rooms }`; no-op with warning if disconnected |
| `leaveRooms()` | `(opts: { rooms: string[] }): void` | Emits `'leave'` with `{ rooms }` (not validated server-side); no-op with warning if disconnected |
| `shutdown()` | `(): void` | Calls `removeAllListeners()`, disconnects if connected, clears tracked wrappers, and resets state to `unauthorized` |

## Authentication protocol and client states

```mermaid
flowchart TD
    Connect["Client connects"] --> Unauth["State: unauthorized - start authenticateTimeout 10s"]
    Unauth -->|"Client emits authenticate"| AuthIng["State: authenticating - run authenticateFn"]
    Unauth -->|"Timeout elapses"| Drop["Disconnect socket"]
    AuthIng -->|"Resolves true"| AuthEd["State: authenticated - join io-authenticated and defaultRooms, start pingInterval 30s, emit authenticated"]
    AuthIng -->|"Resolves false or throws"| Reject["Reset to unauthorized, emit unauthenticated on socket, disconnect"]
    AuthIng -->|"Timeout elapses while pending"| Drop
```

- Re-emitting `'authenticate'` while `authenticating` or `authenticated` logs a warning and is ignored.
- On rejection, the server emits `'unauthenticated'` directly on the client socket (not through Redis) before calling `disconnect()`, so the client receives the notice before the connection closes:
  - `authenticateFn` resolved `false`: `"Invalid token to authenticate! Please login again!"`
  - `authenticateFn` threw or rejected: `"Failed to authenticate connection! Please login again!"`
- Both `'join'` and `'leave'` payloads are validated by `SocketRoomPayload.toRoomList()`; non-object payloads or non-string entries are ignored.

### `SocketIOClientStates`

Extends `ConstClass` (`SocketIOClientStates.isValid(input)` narrows a string to `TSocketIOClientState`).

| Constant | Value | Meaning |
|---|---|---|
| `UNAUTHORIZED` | `'unauthorized'` | Connected, awaiting `authenticate` |
| `AUTHENTICATING` | `'authenticating'` | `authenticateFn` is running |
| `AUTHENTICATED` | `'authenticated'` | Authenticated; allowed to exchange events and join rooms |

## Constants (`SocketIOConstants`)

| Constant | Value | Description |
|---|---|---|
| `EVENT_PING` | `'ping'` | Server keep-alive ping event |
| `EVENT_CONNECT` | `'connection'` | Server-side connection event |
| `EVENT_DISCONNECT` | `'disconnect'` | Disconnect event (server and client) |
| `EVENT_JOIN` | `'join'` | Client room join request |
| `EVENT_LEAVE` | `'leave'` | Client room leave request |
| `EVENT_AUTHENTICATE` | `'authenticate'` | Client authentication request |
| `EVENT_AUTHENTICATED` | `'authenticated'` | Server authentication success response |
| `EVENT_UNAUTHENTICATE` | `'unauthenticated'` | Server authentication failure response |
| `ROOM_AUTHENTICATED` | `'io-authenticated'` | Always joined by authenticated clients; target of broadcasts when `send()` omits `destination` |
| `ROOM_DEFAULT` | `'io-default'` | Default room joined after authentication |
| `ROOM_NOTIFICATION` | `'io-notification'` | Default notification room joined after authentication |

## Types

```typescript
import type { IncomingHttpHeaders } from 'node:http';
import type { ParsedUrlQuery } from 'node:querystring';
import type { Socket as IOSocket } from 'socket.io';
import type { SocketOptions } from 'socket.io-client';
import type { TConstValue, TValueOrPromise } from '@venizia/ignis-helpers';
import type { SocketIOClientStates } from '@venizia/ignis-helpers/socket-io';

export interface IHandshake {
  headers: IncomingHttpHeaders;
  time: string;
  address: string;
  xdomain: boolean;
  secure: boolean;
  issued: number;
  url: string;
  query: ParsedUrlQuery;
  auth: { [key: string]: unknown };
}

export type TSocketIOClientState = TConstValue<typeof SocketIOClientStates>;

export interface ISocketIOClient {
  id: string;
  socket: IOSocket;
  state: TSocketIOClientState;
  interval?: NodeJS.Timeout;
  authenticateTimeout?: NodeJS.Timeout;
}

export interface IOptions extends SocketOptions {
  path: string;
  extraHeaders: Record<string, string>;
}

export type TSocketIOEventHandler<T = unknown> = (data: T) => TValueOrPromise<void>;
export type TSocketIOAuthenticateFn = (args: IHandshake) => TValueOrPromise<boolean>;
export type TSocketIOValidateRoomFn = (opts: {
  socket: IOSocket;
  rooms: string[];
}) => TValueOrPromise<string[]>;
export type TSocketIOClientConnectedFn = (opts: { socket: IOSocket }) => TValueOrPromise<void>;
```

## Errors and silent failures

### Thrown errors

| Source | Status | Message | Cause and fix |
|---|---|---|---|
| `SocketIOServerHelper` constructor | `500` | `[SocketIOServerHelper] Invalid @socket.io/bun-engine instance for Bun runtime!` | `runtime` is `'bun'` and `engine` is falsy; pass a `BunEngine` instance |
| `SocketIOServerHelper` constructor | `500` | `[SocketIOServerHelper] Unsupported runtime!` | `runtime` is not `RuntimeModules.BUN`; IGNIS runs on Bun only |
| `SocketIOServerHelper` constructor | `500` | `Invalid redis connection to config socket.io adapter!` | `redisConnection` is missing or falsy; pass an `IRedisHelper` |
| `SocketIOServerHelper` constructor | `400` | `[DurationMultipliers.requireMilliseconds] <name> must be ...` | `authenticateTimeout` or `pingInterval` is not a valid non-negative `IDuration` |
| `SocketIOServerHelper.configure()` | `500` | `Redis client did not become ready within 30000ms (status: <status>)` | One of the 3 Redis duplicates never reached `ready`; verify Redis host, port, credentials, and `autoConnect: false` |
| `SocketIOServerHelper.configure()` | `500` | `[DANGER] Invalid @socket.io/bun-engine instance to init Socket.io server!` | `bunEngine` missing at configure time |
| `SocketIOServerHelper.configure()` | `500` | `[configure] Unsupported runtime: <runtime>` | Unknown runtime at configure time |
| `SocketIOServerHelper.on()` | `400` | `[on] Invalid topic to start binding handler` | `topic` is empty |
| `SocketIOServerHelper.on()` | `400` | `[on] Invalid event handler \| topic: <topic>` | `handler` is falsy |
| `SocketIOServerHelper.on()` | `400` | `[on] IOServer is not initialized yet!` | Called before `await configure()` completed |
| `SocketIOClientHelper` (`/client` entry) | `500` | `[SocketIOClientHelper][<id>] option 'module' is required: pass { io } from 'socket.io-client'` | Browser entry instantiated without `module` |
| `SocketIOClientHelper` (main entry) | `400` | `[Modular.loadSync] socket.io-client is required...` | `socket.io-client` is not installed (or not passed via `module` in a compiled binary) |
| `SocketIOClientHelper.emit()` | `400` | `Invalid socket client state to emit` | Socket is not connected; wait for `onConnected` or check `getSocketClient().connected` |
| `SocketIOClientHelper.emit()` | `400` | `Topic is required to emit` | `topic` is empty |

### Silent failures and no-ops

- **`send()` with falsy `payload`, `topic`, or `data`:** returns silently without emitting or logging (this includes `0`, `false`, and `''` as `data`; wrap primitive values in an object).
- **`send()` before `configure()`:** logs an error and drops the message without throwing.
- **Custom `join` without `validateRoomFn`:** logs a warning and rejects the join; no error event is emitted to the client.
- **Malformed `join` / `leave` payload:** non-array `rooms` or non-string entries are filtered out and ignored.
- **`authenticate()` while disconnected or already authenticating/authenticated:** logs a warning and does nothing.
- **`subscribe()` with `ignoreDuplicate: true` (default):** if any listener already exists for `event`, logs an info message and skips adding the new handler.
- **`joinRooms()` / `leaveRooms()` while disconnected:** logs a warning and does nothing.

## See also

- [Socket.IO Helper Overview](./) - standalone server and client examples
- [Socket.IO Component](/extensions/components/socket-io/) - DI-managed lifecycle wrapper for IGNIS apps
- [Component Error Reference](/extensions/components/socket-io/errors) - component binding errors and troubleshooting
