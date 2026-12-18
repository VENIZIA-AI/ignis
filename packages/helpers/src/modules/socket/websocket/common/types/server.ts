import { type IDuration } from '#src/common/constants/duration';
import { type ISize } from '#src/common/constants/size';
import type { WebSocketHandler } from 'bun';
import { type IRedisHelper } from '#src/modules/redis/index';
import { type IWebSocket, type IWebSocketData } from './client.ts';
import {
  type TWebSocketAuthOptions,
  type TWebSocketClientConnectedFn,
  type TWebSocketClientDisconnectedFn,
  type TWebSocketMessageHandler,
  type TWebSocketOutboundTransformer,
  type TWebSocketValidateRoomFn,
} from './hooks.ts';

/** The subset of a Bun server the WebSocket helper uses to publish to topics. */
export interface IBunServer {
  readonly pendingWebSockets: number;
  publish(
    topic: string,
    data: string | ArrayBuffer | SharedArrayBuffer | Uint8Array | DataView,
    compress?: boolean,
  ): number;
}

/** Bun WebSocket native configuration options */
export interface IBunWebSocketConfig {
  perMessageDeflate?: boolean;
  maxPayloadSize?: ISize;
  /** Renamed `maxPayloadSize`: the old key is refused instead of dropping the setting. */
  maxPayloadLength?: never;
  /** Time without traffic before Bun closes the socket. */
  idleTimeout?: IDuration;
  backpressureLimit?: ISize;
  closeOnBackpressureLimit?: boolean;
  sendPings?: boolean;
  publishToSelf?: boolean;
}

/** Return type for getBunWebSocketHandler - handlers + config spread for server.reload() */
export interface IBunWebSocketHandler extends Omit<
  IBunWebSocketConfig,
  'maxPayloadSize' | 'maxPayloadLength' | 'backpressureLimit' | 'idleTimeout'
> {
  /** Seconds: Bun's own field, converted from the `IDuration` option with `requireSeconds`. */
  idleTimeout?: WebSocketHandler<IWebSocketData>['idleTimeout'];
  /** Bytes, as Bun takes it. */
  maxPayloadLength?: number;
  /** Bytes, as Bun takes it. */
  backpressureLimit?: number;
  open: (socket: IWebSocket<IWebSocketData>) => void;
  message: (socket: IWebSocket<IWebSocketData>, message: string | Buffer) => void;
  close: (socket: IWebSocket<IWebSocketData>, code: number, reason: string) => void;
  drain: (socket: IWebSocket<IWebSocketData>) => void;
}

/** The options of `WebSocketServerHelper` that do not concern authentication. Timeouts and intervals are `IDuration`. */
export interface IWebSocketServerBaseOptions<
  MetadataType extends Record<string, unknown> = Record<string, unknown>,
> {
  identifier: string;
  /** @default '/ws' */
  path?: string;
  redisConnection: IRedisHelper;
  server: IBunServer;
  /** @default [WebSocketDefaults.ROOM, WebSocketDefaults.NOTIFICATION_ROOM] */
  defaultRooms?: string[];
  serverOptions?: IBunWebSocketConfig;
  /**
   * Time a client has to authenticate before it is disconnected.
   *
   * @default WebSocketDefaults.AUTH_TIMEOUT
   */
  authTimeout?: IDuration;
  /**
   * Time between heartbeats.
   *
   * @default WebSocketDefaults.HEARTBEAT_INTERVAL
   */
  heartbeatInterval?: IDuration;
  /**
   * Time without a heartbeat before the client is disconnected (3 missed heartbeats at the default interval).
   *
   * @default WebSocketDefaults.HEARTBEAT_TIMEOUT
   */
  heartbeatTimeout?: IDuration;
  /**
   * Maximum concurrent encryption operations.
   *
   * @default 10
   */
  encryptedBatchLimit?: number;
  /**
   * When true, clients must complete the handshake during authentication or are rejected (4004).
   *
   * @default false
   */
  requireEncryption?: boolean;

  validateRoomFn?: TWebSocketValidateRoomFn;
  clientConnectedFn?: TWebSocketClientConnectedFn<MetadataType>;
  clientDisconnectedFn?: TWebSocketClientDisconnectedFn;
  messageHandler?: TWebSocketMessageHandler;
  outboundTransformer?: TWebSocketOutboundTransformer<unknown, MetadataType>;
}

/** Options for `WebSocketServerHelper`. `handshake` is required when `requireEncryption` is true. */
export type TWebSocketServerOptions<
  AuthDataType extends Record<string, unknown> = Record<string, unknown>,
  MetadataType extends Record<string, unknown> = Record<string, unknown>,
> = IWebSocketServerBaseOptions<MetadataType> & TWebSocketAuthOptions<AuthDataType, MetadataType>;

/** Options for `WebSocketEmitter`. */
export interface IWebSocketEmitterOptions {
  identifier?: string;
  redisConnection: IRedisHelper;
}
