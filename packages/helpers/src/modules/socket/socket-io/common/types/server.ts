import { type IDuration } from '#src/common/constants/duration';
import { type RuntimeModules } from '#src/common/constants/index';
import { type IRedisHelper } from '#src/modules/redis/index';
import type { ServerOptions } from 'socket.io';
import {
  type TSocketIOAuthenticateFn,
  type TSocketIOClientConnectedFn,
  type TSocketIOValidateRoomFn,
} from './hooks.ts';

/** Options shared by every Socket.IO server runtime. `authenticateTimeout` and `pingInterval` are `IDuration`. */
export interface ISocketIOServerBaseOptions {
  identifier: string;
  serverOptions: Partial<ServerOptions>;
  redisConnection: IRedisHelper;
  /** @default [SocketIOConstants.ROOM_DEFAULT, SocketIOConstants.ROOM_NOTIFICATION] */
  defaultRooms?: string[];
  /** @default { value: 10, unit: DurationUnits.SECOND } */
  authenticateTimeout?: IDuration;
  /** @default { value: 30, unit: DurationUnits.SECOND } */
  pingInterval?: IDuration;

  authenticateFn: TSocketIOAuthenticateFn;
  validateRoomFn?: TSocketIOValidateRoomFn;
  clientConnectedFn?: TSocketIOClientConnectedFn;
}

/** A `@socket.io/bun-engine` server. Socket.IO types what `io.bind` takes as `any` and the engine is an optional peer, so the helper names only that it is an object it passes on. */
export type TSocketIOBunEngine = object;

/** Socket.IO server options for the Bun runtime; `engine` is a `@socket.io/bun-engine` server instance. */
export interface ISocketIOServerBunOptions extends ISocketIOServerBaseOptions {
  runtime: typeof RuntimeModules.BUN;
  engine: TSocketIOBunEngine;
}

/** Options accepted by `SocketIOServerHelper`. */
export type TSocketIOServerOptions = ISocketIOServerBunOptions;
