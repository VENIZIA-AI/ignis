import { type TConstValue } from '#src/common/types/index';
import { ConstClass } from '#src/common/const-class';
import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import { SizeUnits, type ISize } from '#src/common/constants/size';

/** Event names of the WebSocket protocol. `isValid` narrows a string to one of them. */
export class WebSocketEvents extends ConstClass {
  static readonly AUTHENTICATE = 'authenticate';
  static readonly CONNECTED = 'connected';
  static readonly DISCONNECT = 'disconnect';
  static readonly JOIN = 'join';
  static readonly LEAVE = 'leave';
  static readonly ERROR = 'error';
  static readonly HEARTBEAT = 'heartbeat';
  static readonly ENCRYPTED = 'encrypted';
}

/** One of the `WebSocketEvents` values. */
export type TWebSocketEvent = TConstValue<typeof WebSocketEvents>;

/** Redis channel names used to route WebSocket messages across server instances; the `for*` methods build a channel from an id, and the `for*Pattern` methods build the matching subscription pattern. */
export class WebSocketChannels {
  static readonly BROADCAST = 'ws:broadcast';
  static readonly ROOM_PREFIX = 'ws:room:';
  static readonly CLIENT_PREFIX = 'ws:client:';
  static readonly USER_PREFIX = 'ws:user:';

  static forRoom(opts: { room: string }): string {
    return `${this.ROOM_PREFIX}${opts.room}`;
  }

  static forClient(opts: { clientId: string }): string {
    return `${this.CLIENT_PREFIX}${opts.clientId}`;
  }

  static forUser(opts: { userId: string }): string {
    return `${this.USER_PREFIX}${opts.userId}`;
  }

  static forRoomPattern(): string {
    return `${this.ROOM_PREFIX}*`;
  }

  static forClientPattern(): string {
    return `${this.CLIENT_PREFIX}*`;
  }

  static forUserPattern(): string {
    return `${this.USER_PREFIX}*`;
  }
}

/** Default WebSocket server settings. Timeouts and intervals are `IDuration`, and payload and backpressure limits are `ISize`. */
export class WebSocketDefaults {
  static readonly PATH = '/ws';

  static readonly ROOM = 'ws-default';
  static readonly NOTIFICATION_ROOM = 'ws-notification';
  static readonly BROADCAST_TOPIC = 'ws:internal:broadcast';

  static readonly MAX_PAYLOAD_SIZE: ISize = { value: 128, unit: SizeUnits.KILOBYTE };
  static readonly IDLE_TIMEOUT: IDuration = { value: 60, unit: DurationUnits.SECOND };
  static readonly BACKPRESSURE_LIMIT: ISize = { value: 1, unit: SizeUnits.MEGABYTE }; // Bun default
  static readonly SEND_PINGS = true;
  static readonly PUBLISH_TO_SELF = false;
  static readonly AUTH_TIMEOUT: IDuration = { value: 5, unit: DurationUnits.SECOND }; // time to authenticate or get disconnected
  static readonly HEARTBEAT_INTERVAL: IDuration = { value: 30, unit: DurationUnits.SECOND };
  static readonly HEARTBEAT_TIMEOUT: IDuration = { value: 90, unit: DurationUnits.SECOND }; // 3x interval — disconnect after 3 missed heartbeats
  static readonly ENCRYPTED_BATCH_LIMIT = 10; // Max concurrent encryption operations
}

/** Delivery target types of a WebSocket message. `isValid` narrows a string to one of them. */
export class WebSocketMessageTypes extends ConstClass {
  static readonly CLIENT = 'client';
  static readonly USER = 'user';
  static readonly ROOM = 'room';
  static readonly BROADCAST = 'broadcast';
}

/** One of the `WebSocketMessageTypes` values. */
export type TWebSocketMessageType = TConstValue<typeof WebSocketMessageTypes>;

/** Connection states of a WebSocket client. `isValid` narrows a string to one of them. */
export class WebSocketClientStates extends ConstClass {
  static readonly UNAUTHORIZED = 'unauthorized';
  static readonly AUTHENTICATING = 'authenticating';
  static readonly AUTHENTICATED = 'authenticated';
  static readonly DISCONNECTED = 'disconnected';
}
