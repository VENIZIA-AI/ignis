---
title: WebSocket - Full Reference
description: Reference for WebSocketServerHelper, WebSocketEmitter, options, methods, authentication data, wire protocol, types, and constants.
difficulty: intermediate
---

# WebSocket - Full Reference

Complete API reference for `WebSocketServerHelper` and `WebSocketEmitter`. For error messages, close codes, silent drops, and troubleshooting, see [WebSocket Errors](/extensions/components/websocket/errors).

## Imports

All runtime classes, constants, and types (`TWebSocket*`, `IWebSocket*`, `IRedisSocketMessage`, `IBun*`) come from `@venizia/ignis-helpers`:

```typescript
import {
  WebSocketChannels,
  WebSocketClientStates,
  WebSocketDefaults,
  WebSocketEmitter,
  WebSocketEvents,
  WebSocketMessageTypes,
  WebSocketServerHelper,
} from '@venizia/ignis-helpers';
```

## `WebSocketServerHelper`

Extends `BaseHelper`. Generic parameters:

- `AuthDataType extends Record<string, unknown> = Record<string, unknown>` - payload passed to `authenticate.fn` and `handshake.fn`, inferred from `authenticate.schema`.
- `MetadataType extends Record<string, unknown> = Record<string, unknown>` - `metadata` returned by `authenticate.fn` and stored on `IWebSocketClient`.

Constructor: `new WebSocketServerHelper(opts: TWebSocketServerOptions<AuthDataType, MetadataType>)`.

- Generates a UUID `serverId` for Redis self-deduplication.
- Duplicates `redisConnection` twice (`redisPub`, `redisSub`), keeping the parent helper independent; throws `500` (`[WebSocketServerHelper] Invalid redis connection!`) if falsy. Supports single-node and Cluster `ioredis` clients via `IRedisHelper`.

## Authentication data

The server passes the `data` field of the `authenticate` message to `authenticate.fn` and `handshake.fn` only when it is a plain object. Any other value (string, number, array, `null`, or `undefined`) fails authentication with an `error` event and close code `4003`.

When `authenticate.schema` is provided, the server parses the object with `safeParseAsync()`. Refused payloads fail with `4003`; accepted payloads pass the parsed output to both `authenticate.fn` and `handshake.fn`, and inline hooks infer `AuthDataType` directly from the schema.

### `TWebSocketServerOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Instance name and `BaseHelper` logger scope |
| `server` | `IBunServer` | required | Bun server providing `publish()` for native pub/sub |
| `redisConnection` | `IRedisHelper` | required | Redis helper duplicated twice for cross-instance Pub/Sub |
| `authenticate.fn` | `TWebSocketAuthenticateFn` | required | Returns `{ userId?, metadata? }` to accept or `null`/`false` to reject |
| `authenticate.schema` | `z.ZodType<AuthDataType>` | none | Optional Zod schema for `authenticate` data |
| `handshake.fn` | `TWebSocketHandshakeFn` | none | Required when `requireEncryption: true`; returns `{ serverPublicKey, salt }` or `null`/`false` |
| `path` | `string` | `'/ws'` | WebSocket upgrade path |
| `defaultRooms` | `string[]` | `['ws-default', 'ws-notification']` | Rooms joined automatically after authentication |
| `serverOptions` | `IBunWebSocketConfig` | See below | Bun native WebSocket handler config |
| `authTimeout` | `IDuration` | `{ value: 5, unit: DurationUnits.SECOND }` | Unauthenticated disconnect timeout (`4001`); extended to `authTimeout * 3` while auth/handshake runs |
| `heartbeatInterval` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | Interval between inactivity sweeps |
| `heartbeatTimeout` | `IDuration` | `{ value: 90, unit: DurationUnits.SECOND }` | Inactivity before closing authenticated clients (`4002`) |
| `encryptedBatchLimit` | `number` | `10` | Max concurrent `outboundTransformer` calls on non-excluding room/broadcast sends |
| `requireEncryption` | `boolean` | `false` | Require `handshake.fn` during authentication or close (`4004`) |
| `validateRoomFn` | `TWebSocketValidateRoomFn` | none | Returns allowed subset of requested rooms; without it, all client joins are rejected |
| `clientConnectedFn` | `TWebSocketClientConnectedFn` | none | Called after authentication completes |
| `clientDisconnectedFn` | `TWebSocketClientDisconnectedFn` | none | Called after disconnect cleanup |
| `messageHandler` | `TWebSocketMessageHandler` | none | Receives all events from authenticated clients except `authenticate`, `heartbeat`, `join`, and `leave` |
| `outboundTransformer` | `TWebSocketOutboundTransformer` | none | Rewrites `{ event, data }` for encrypted clients before `socket.send()`; `null`/`undefined` sends original |

### `IBunWebSocketConfig` (`serverOptions`)

`WebSocketServerHelper` sets defaults only for `sendPings`, `idleTimeout`, and `maxPayloadSize`; unset fields pass `undefined` through to Bun. `getBunWebSocketHandler()` converts `maxPayloadSize` and `backpressureLimit` to bytes (`maxPayloadLength` and `backpressureLimit`) and `idleTimeout` to whole seconds. The old `maxPayloadLength` key is rejected at compile time (`maxPayloadLength?: never`).

| Option | Type | Default | Description |
|---|---|---|---|
| `sendPings` | `boolean` | `true` | Bun transport-level pings (separate from app heartbeats) |
| `idleTimeout` | `IDuration` | `{ value: 60, unit: DurationUnits.SECOND }` | Bun transport idle timeout |
| `maxPayloadSize` | `ISize` | `{ value: 128, unit: SizeUnits.KILOBYTE }` | Max incoming frame size |
| `perMessageDeflate` | `boolean` | Bun default | Per-message compression |
| `backpressureLimit` | `ISize` | Bun default | Backpressure threshold (`WebSocketDefaults.BACKPRESSURE_LIMIT` documents Bun's 1 MB default but is not applied automatically) |
| `closeOnBackpressureLimit` | `boolean` | Bun default | Close socket when backpressure limit is exceeded |
| `publishToSelf` | `boolean` | Bun default | Whether `server.publish()` delivers to the publishing socket |

### Methods

| Method | Signature | Behavior |
|---|---|---|
| `configure()` | `(): Promise<void>` | Attaches Redis `error` listeners, connects lazy clients, waits up to 30 s for `ready`, subscribes to `ws:broadcast` and patterns (`ws:room:*`, `ws:client:*`, `ws:user:*`), and starts the heartbeat timer. Call before accepting connections. |
| `getBunWebSocketHandler()` | `(): IBunWebSocketHandler` | Returns `{ open, message, close, drain }` plus converted Bun config for `server.reload()`. `message` refreshes `lastActivity` and converts `Buffer` frames to string; `drain` clears `client.backpressured`. |
| `getPath()` | `(): string` | Returns the configured `path`. |
| `getClients()` | `(opts?: { id?: string }): IWebSocketClient \| Map<string, IWebSocketClient> \| undefined` | Returns the full clients `Map` when `id` is omitted, or one entry. Only clients of this process: with several replicas, each sees its own. |
| `getClientsByUser()` | `(opts: { userId: string }): IWebSocketClient[]` | Returns all active local sessions for `userId` (or `[]`). |
| `getClientsByRoom()` | `(opts: { room: string }): IWebSocketClient[]` | Returns all local clients in `room` (or `[]`). |
| `onClientConnect()` | `(opts: { clientId: string; socket: IWebSocket }): void` | Registers a client in state `unauthorized`, subscribes to its `clientId` topic, and starts `authTimeout`. Ignores duplicate `clientId`. |
| `onClientMessage()` | `(opts: { clientId: string; raw: string }): void` | Parses JSON and routes `heartbeat`, `authenticate`, `join`, `leave`, or `messageHandler`. |
| `onClientDisconnect()` | `(opts: { clientId: string }): void` | Clears auth timer, removes client from `users`, `rooms`, and `clients`, and invokes `clientDisconnectedFn`. |
| `joinRoom()` | `(opts: { clientId: string; room: string }): void` | Adds client to `room` and subscribes to Bun's topic unless `client.encrypted` is `true`. Bypasses sanitization and `validateRoomFn`. |
| `leaveRoom()` | `(opts: { clientId: string; room: string }): void` | Removes client from `room` and unsubscribes from Bun's topic. |
| `enableClientEncryption()` | `(opts: { clientId: string }): void` | Sets `client.encrypted = true` and unsubscribes from `BROADCAST_TOPIC` and all joined rooms. Irreversible for the connection lifetime. |
| `sendToClient()` | `(opts: { clientId: string; event: string; data: unknown; doLog?: boolean }): void` | Local delivery to one client; runs `outboundTransformer` asynchronously when set and `client.encrypted` is `true`. |
| `sendToUser()` | `(opts: { userId: string; event: string; data: unknown }): void` | Local delivery to every session of `userId`. |
| `sendToRoom()` | `(opts: { room: string; event: string; data: unknown; exclude?: string[] }): void` | Local delivery to a room (see delivery rules below). |
| `broadcast()` | `(opts: { event: string; data: unknown; exclude?: string[] }): void` | Local delivery to all `authenticated` clients (see delivery rules below). |
| `send()` | `<T = unknown>(opts: { destination?: string; payload: { topic: string; data: T }; doLog?: boolean; callback?: () => void }): void` | Cross-instance delivery: delivers locally and publishes to Redis. Runs optional `callback` via `setTimeout(callback, 0)`. |
| `shutdown()` | `(): Promise<void>` | Idempotent (caches the first promise; a failed shutdown is not retried). Clears heartbeat timer, closes sockets with `1001`, runs `onClientDisconnect()` for each client, clears maps, and quits `redisPub` and `redisSub`. |

### Lifecycle, delivery, and runtime rules

- **Authentication and handshake window.** On `authenticate`, state moves from `unauthorized` to `authenticating` and the timer extends to `authTimeout * 3`. When `requireEncryption: true`, the client stays `authenticating` until `handshake.fn` completes (refusing messages and joins). On success, state becomes `authenticated`, the client indexes by `userId`, subscribes to `BROADCAST_TOPIC` (unless encrypted), joins its own `clientId` room plus `defaultRooms`, receives `connected` (`{ id, userId, time, serverPublicKey?, salt? }`), and triggers `clientConnectedFn`.
- **Delivery strategy for `sendToRoom()` and `broadcast()`:**

| Condition | Mechanism |
|---|---|
| No `outboundTransformer`, no `exclude` | Bun native `server.publish()` (O(1) C++ fan-out) |
| `outboundTransformer` set, no `exclude` | Per-client async iteration via `Execution.withLimit({ limit: encryptedBatchLimit })` |
| `exclude` provided | Per-client iteration skipping excluded IDs |

- **`send()` destination resolution:**

| `destination` | Local delivery | Redis channel |
|---|---|---|
| Omitted | `broadcast()` | `ws:broadcast` |
| Matches local `clientId` | `sendToClient()` | `ws:client:{clientId}` |
| Matches local room | `sendToRoom()` | `ws:room:{room}` |
| Unknown locally | None | `ws:room:{destination}` (reaches remote rooms and remote clients via their `clientId` room) |

  `send()` has no `user` target; use `sendToUser()` (local) or `WebSocketEmitter.toUser()` (cross-instance). Servers skip incoming Redis messages carrying their own `serverId`.
- **Backpressure.** `socket.send()` returning `0` logs a dropped frame; returning `-1` sets `client.backpressured = true` until Bun's `drain` clears it.
- **Room sanitization.** Client `{ event: 'join' }` filters names to non-empty strings up to 256 characters that do not start with `ws:` before calling `validateRoomFn`. Client `{ event: 'leave' }` only leaves rooms in `client.rooms`.
- **Hook error isolation.** `clientConnectedFn`, `clientDisconnectedFn`, and `messageHandler` run via `Execution.fireAndForget()` inside a `try/catch`, so throws and rejections are logged without crashing the process.

## `WebSocketEmitter`

Extends `BaseHelper`. Standalone Redis-only publisher for processes without a WebSocket server. Duplicates one Redis pub client and stamps every message with `serverId: 'emitter'` so every server instance delivers it.

### `IWebSocketEmitterOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `redisConnection` | `IRedisHelper` | required | Redis helper shared with WebSocket servers (duplicated once) |
| `identifier` | `string` | `'WebSocketEmitter'` | Instance name and logger scope |

### Methods

| Method | Signature | Behavior |
|---|---|---|
| `configure()` | `(): Promise<void>` | Attaches Redis `error` listener, connects lazy client, waits up to 30 s for `ready` |
| `toClient()` | `(opts: { clientId: string; event: string; data: unknown }): Promise<void>` | Publishes to `ws:client:{clientId}` |
| `toUser()` | `(opts: { userId: string; event: string; data: unknown }): Promise<void>` | Publishes to `ws:user:{userId}` |
| `toRoom()` | `(opts: { room: string; event: string; data: unknown; exclude?: string[] }): Promise<void>` | Publishes to `ws:room:{room}` |
| `broadcast()` | `(opts: { event: string; data: unknown }): Promise<void>` | Publishes to `ws:broadcast` |
| `shutdown()` | `(): Promise<void>` | Quits the duplicated Redis pub client |

## Types and wire protocol

`IWebSocket` and `IBunServer` define the minimal Bun socket (`send`, `subscribe`, `unsubscribe`, `isSubscribed`, `close`, `cork`) and server (`pendingWebSockets`, `publish`) surfaces used by the helper.

```typescript
interface IWebSocketMessage<DataType = unknown> {
  event: string;
  data?: DataType;
  id?: string;
}

interface IRedisSocketMessage<DataType = unknown> {
  serverId: string;
  type: TWebSocketMessageType;
  target?: string;
  event: string;
  data: DataType;
  exclude?: string[];
}

interface IWebSocketData<MetadataType extends Record<string, unknown> = Record<string, unknown>> {
  clientId: string;
  userId?: string;
  metadata?: MetadataType;
}

interface IWebSocketClient<MetadataType extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  userId?: string;
  socket: IWebSocket;
  state: TWebSocketClientState;
  rooms: Set<string>;
  backpressured: boolean;
  encrypted: boolean;
  connectedAt: number;
  lastActivity: number;
  metadata?: MetadataType;
  serverPublicKey?: string;
  salt?: string;
  authTimer?: ReturnType<typeof setTimeout>;
}
```

### Callback signatures

```typescript
type TWebSocketAuthenticateFn<
  AuthDataType extends Record<string, unknown> = Record<string, unknown>,
  MetadataType extends Record<string, unknown> = Record<string, unknown>,
> = (opts: AuthDataType) => TValueOrPromise<{ userId?: string; metadata?: MetadataType } | null | false>;

type TWebSocketHandshakeFn<AuthDataType extends Record<string, unknown> = Record<string, unknown>> = (opts: {
  clientId: string;
  userId?: string;
  data: AuthDataType;
}) => TValueOrPromise<{ serverPublicKey: string; salt: string } | null | false>;

type TWebSocketValidateRoomFn = (opts: {
  clientId: string;
  userId?: string;
  rooms: string[];
}) => TValueOrPromise<string[]>;

type TWebSocketClientConnectedFn<MetadataType extends Record<string, unknown> = Record<string, unknown>> = (opts: {
  clientId: string;
  userId?: string;
  metadata?: MetadataType;
}) => TValueOrPromise<void>;

type TWebSocketClientDisconnectedFn = (opts: { clientId: string; userId?: string }) => TValueOrPromise<void>;

type TWebSocketMessageHandler = (opts: {
  clientId: string;
  userId?: string;
  message: IWebSocketMessage;
}) => TValueOrPromise<void>;

type TWebSocketOutboundTransformer<
  DataType = unknown,
  MetadataType extends Record<string, unknown> = Record<string, unknown>,
> = (opts: {
  client: IWebSocketClient<MetadataType>;
  event: string;
  data: DataType;
}) => TValueOrPromise<TNullable<{ event: string; data: DataType }>>;
```

## Constants

`WebSocketEvents`, `WebSocketMessageTypes`, and `WebSocketClientStates` extend `ConstClass` and expose `isValid(value)` and `values()`.

### `WebSocketEvents`

| Constant | Value | Direction | Notes |
|---|---|---|---|
| `AUTHENTICATE` | `'authenticate'` | Client -> Server | Intercepted internally; `data` must be a plain object |
| `CONNECTED` | `'connected'` | Server -> Client | `{ id, userId, time, serverPublicKey?, salt? }` |
| `DISCONNECT` | `'disconnect'` | Both | Convention constant |
| `JOIN` | `'join'` | Client -> Server | Intercepted internally; `{ rooms: string[] }` |
| `LEAVE` | `'leave'` | Client -> Server | Intercepted internally; `{ rooms: string[] }` |
| `ERROR` | `'error'` | Server -> Client | `{ message: string }` |
| `HEARTBEAT` | `'heartbeat'` | Client -> Server | Intercepted internally; refreshes `lastActivity` |
| `ENCRYPTED` | `'encrypted'` | Both | Convention constant for encrypted frames |

### `WebSocketChannels`

| Member | Result |
|---|---|
| `BROADCAST` | `'ws:broadcast'` |
| `ROOM_PREFIX` / `CLIENT_PREFIX` / `USER_PREFIX` | `'ws:room:'` / `'ws:client:'` / `'ws:user:'` |
| `forRoom({ room })` / `forClient({ clientId })` / `forUser({ userId })` | `'ws:room:{room}'` / `'ws:client:{clientId}'` / `'ws:user:{userId}'` |
| `forRoomPattern()` / `forClientPattern()` / `forUserPattern()` | `'ws:room:*'` / `'ws:client:*'` / `'ws:user:*'` |

### `WebSocketDefaults`

| Constant | Value |
|---|---|
| `PATH` | `'/ws'` |
| `ROOM` | `'ws-default'` |
| `NOTIFICATION_ROOM` | `'ws-notification'` |
| `BROADCAST_TOPIC` | `'ws:internal:broadcast'` |
| `MAX_PAYLOAD_SIZE` | `{ value: 128, unit: SizeUnits.KILOBYTE }` |
| `IDLE_TIMEOUT` | `{ value: 60, unit: DurationUnits.SECOND }` |
| `BACKPRESSURE_LIMIT` | `{ value: 1, unit: SizeUnits.MEGABYTE }` |
| `SEND_PINGS` | `true` |
| `PUBLISH_TO_SELF` | `false` |
| `AUTH_TIMEOUT` | `{ value: 5, unit: DurationUnits.SECOND }` |
| `HEARTBEAT_INTERVAL` | `{ value: 30, unit: DurationUnits.SECOND }` |
| `HEARTBEAT_TIMEOUT` | `{ value: 90, unit: DurationUnits.SECOND }` |
| `ENCRYPTED_BATCH_LIMIT` | `10` |

### `WebSocketMessageTypes` and `WebSocketClientStates`

- **`WebSocketMessageTypes`**: `CLIENT` (`'client'`), `USER` (`'user'`), `ROOM` (`'room'`), `BROADCAST` (`'broadcast'`).
- **`WebSocketClientStates`**: `UNAUTHORIZED` (`'unauthorized'`), `AUTHENTICATING` (`'authenticating'`), `AUTHENTICATED` (`'authenticated'`), `DISCONNECTED` (`'disconnected'`).

## See also

- [WebSocket Overview](./) - standalone setup and common tasks
- [WebSocket Component Reference](/extensions/components/websocket/api) - DI binding keys and boot lifecycle
- [WebSocket Errors](/extensions/components/websocket/errors) - close codes, errors, and troubleshooting
