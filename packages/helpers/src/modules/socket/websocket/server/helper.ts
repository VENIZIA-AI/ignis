import { Parser } from '#src/modules/parser/index';
import { HTTP } from '#src/common/index';
import { DurationMultipliers } from '#src/common/constants/duration';
import { SizeMultipliers } from '#src/common/constants/size';
import { type TValueOrPromise } from '#src/common/types/index';
import { BaseHelper } from '#src/modules/base';
import { getError } from '#src/modules/error/index';
import { RedisConnection, type TRedisClient } from '#src/modules/redis/index';
import { UUIDHelper } from '#src/modules/uid/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import {
  type IBunWebSocketConfig,
  type IBunWebSocketHandler,
  type IRedisSocketMessage,
  type IWebSocket,
  type IWebSocketClient,
  type IWebSocketData,
  type IWebSocketMessage,
  type IWebSocketRecordAuthOptions,
  type IWebSocketSchemaAuthOptions,
  type IWebSocketServerBaseOptions,
  type TWebSocketAuthenticateFn,
  type TWebSocketAuthOptions,
  type TWebSocketServerOptions,
  type TWebSocketClientConnectedFn,
  type TWebSocketClientDisconnectedFn,
  type TWebSocketHandshakeFn,
  type TWebSocketMessageHandler,
  type TWebSocketValidateRoomFn,
  WebSocketChannels,
  WebSocketClientStates,
  WebSocketDefaults,
  WebSocketEvents,
  WebSocketMessageTypes,
} from '../common/index.ts';
import { WebSocketDeliveryHelper } from './delivery.ts';
import { SocketRoomPayload } from '../../room-payload.ts';

/** The hooks of one authentication, bound to its data. */
interface IAuthSession<MetadataType extends Record<string, unknown>> {
  authenticate: () => ReturnType<TWebSocketAuthenticateFn<Record<string, unknown>, MetadataType>>;
  handshake?: (context: { clientId: string; userId?: string }) => ReturnType<TWebSocketHandshakeFn>;
}

/**
 * WebSocket server for Bun with authentication, rooms, heartbeats, optional encrypted sessions, and Redis fan-out
 * across instances. Clients must authenticate through `authenticate.fn` within `authTimeout`.
 *
 * `AuthDataType` is what `authenticate.schema` answers and is inferred from it; leave it out when there is no schema,
 * where the hooks receive `Record<string, unknown>` whatever it names.
 */
export class WebSocketServerHelper<
  AuthDataType extends Record<string, unknown> = Record<string, unknown>,
  MetadataType extends Record<string, unknown> = Record<string, unknown>,
> extends BaseHelper {
  private path: string;

  private serverId: string;

  private clients: Map<string, IWebSocketClient<MetadataType>> = new Map();
  private users: Map<string, Set<string>> = new Map(); // userId -> Set<clientId>
  private rooms: Map<string, Set<string>> = new Map(); // room -> Set<clientId>

  private delivery: WebSocketDeliveryHelper<MetadataType>;

  private redisPub: TRedisClient;
  private redisSub: TRedisClient;

  /** Checks authentication data and binds the hooks to it; `undefined` refuses the client. */
  private openAuthSession: (payload: unknown) => Promise<IAuthSession<MetadataType> | undefined>;
  private validateRoomFn?: TWebSocketValidateRoomFn;
  private onClientConnected?: TWebSocketClientConnectedFn<MetadataType>;
  private onClientDisconnected?: TWebSocketClientDisconnectedFn;
  private messageHandler?: TWebSocketMessageHandler;

  private defaultRooms: string[];
  private serverOptions: IBunWebSocketConfig;
  /** Milliseconds. */
  private authTimeout: number;
  /** Milliseconds. */
  private heartbeatInterval: number;
  /** Milliseconds. */
  private heartbeatTimeout: number;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private requireEncryption: boolean;

  /** TypeScript narrows a union by its own properties only, and the schema is one level down. */
  private static hasNoSchema<
    AuthDataType extends Record<string, unknown>,
    MetadataType extends Record<string, unknown>,
  >(
    opts: TWebSocketAuthOptions<AuthDataType, MetadataType>,
  ): opts is IWebSocketRecordAuthOptions<MetadataType> {
    return opts.authenticate.schema === undefined;
  }

  /** Checks authentication data, then binds the hooks to it: with a schema to what it answers, without one to the object as it came. */
  private static authSessionOf<
    AuthDataType extends Record<string, unknown>,
    MetadataType extends Record<string, unknown>,
  >(opts: TWebSocketAuthOptions<AuthDataType, MetadataType>) {
    return async (payload: unknown): Promise<IAuthSession<MetadataType> | undefined> => {
      if (!Parser.isPlainRecord(payload)) {
        return undefined;
      }

      if (WebSocketServerHelper.hasNoSchema(opts)) {
        const { authenticate, handshake } = opts;

        return {
          authenticate: () => {
            return authenticate.fn(payload);
          },
          handshake:
            handshake &&
            ((context) => {
              return handshake.fn({ ...context, data: payload });
            }),
        };
      }

      const { authenticate, handshake } = opts;
      const parsed = await authenticate.schema.safeParseAsync(payload);

      if (!parsed.success) {
        return undefined;
      }

      return {
        authenticate: () => {
          return authenticate.fn(parsed.data);
        },
        handshake:
          handshake &&
          ((context) => {
            return handshake.fn({ ...context, data: parsed.data });
          }),
      };
    };
  }

  /** With `authenticate.schema`, the hooks receive what it answers, typed from it. */
  constructor(
    opts: IWebSocketServerBaseOptions<MetadataType> &
      IWebSocketSchemaAuthOptions<AuthDataType, MetadataType>,
  );
  /** Without a schema, the hooks receive the object as it came. */
  constructor(
    opts: IWebSocketServerBaseOptions<MetadataType> & IWebSocketRecordAuthOptions<MetadataType>,
  );
  /** For options built beforehand as `TWebSocketServerOptions`. */
  constructor(opts: TWebSocketServerOptions<AuthDataType, MetadataType>);
  constructor(opts: TWebSocketServerOptions<AuthDataType, MetadataType>) {
    super({ scope: opts.identifier });

    this.identifier = opts.identifier;
    this.path = opts.path ?? WebSocketDefaults.PATH;
    this.serverId = UUIDHelper.getInstance().v4();

    this.openAuthSession = WebSocketServerHelper.authSessionOf<AuthDataType, MetadataType>(opts);
    this.validateRoomFn = opts.validateRoomFn;
    this.onClientConnected = opts.clientConnectedFn;
    this.onClientDisconnected = opts.clientDisconnectedFn;
    this.messageHandler = opts.messageHandler;

    this.defaultRooms = opts.defaultRooms ?? [
      WebSocketDefaults.ROOM,
      WebSocketDefaults.NOTIFICATION_ROOM,
    ];
    this.serverOptions = {
      sendPings: WebSocketDefaults.SEND_PINGS,
      idleTimeout: WebSocketDefaults.IDLE_TIMEOUT,
      maxPayloadSize: WebSocketDefaults.MAX_PAYLOAD_SIZE,
      ...opts.serverOptions,
    };
    this.authTimeout = DurationMultipliers.requireMilliseconds({
      duration: opts.authTimeout ?? WebSocketDefaults.AUTH_TIMEOUT,
      name: 'authTimeout',
    });
    this.heartbeatInterval = DurationMultipliers.requireMilliseconds({
      duration: opts.heartbeatInterval ?? WebSocketDefaults.HEARTBEAT_INTERVAL,
      name: 'heartbeatInterval',
    });
    this.heartbeatTimeout = DurationMultipliers.requireMilliseconds({
      duration: opts.heartbeatTimeout ?? WebSocketDefaults.HEARTBEAT_TIMEOUT,
      name: 'heartbeatTimeout',
    });
    this.requireEncryption = opts.requireEncryption ?? false;

    this.delivery = new WebSocketDeliveryHelper<MetadataType>({
      server: opts.server,
      clients: this.clients,
      users: this.users,
      rooms: this.rooms,
      outboundTransformer: opts.outboundTransformer,
      encryptedBatchLimit: opts.encryptedBatchLimit ?? WebSocketDefaults.ENCRYPTED_BATCH_LIMIT,
    });

    this.initRedisClients(opts.redisConnection);
  }

  private initRedisClients(redisConnection: IWebSocketServerBaseOptions['redisConnection']) {
    if (!redisConnection) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[WebSocketServerHelper] Invalid redis connection!',
      });
    }

    this.redisPub = redisConnection.duplicateClient();
    this.redisSub = redisConnection.duplicateClient();
  }

  getClients(opts?: {
    id?: string;
  }): IWebSocketClient<MetadataType> | Map<string, IWebSocketClient<MetadataType>> | undefined {
    const { id } = opts ?? {};

    if (id) {
      return this.clients.get(id);
    }

    return this.clients;
  }

  getClientsByUser(opts: { userId: string }): IWebSocketClient<MetadataType>[] {
    const clientIds = this.users.get(opts.userId);

    if (!clientIds) {
      return [];
    }

    const clients: IWebSocketClient<MetadataType>[] = [];

    for (const clientId of clientIds) {
      const client = this.clients.get(clientId);

      if (client) {
        clients.push(client);
      }
    }

    return clients;
  }

  getClientsByRoom(opts: { room: string }): IWebSocketClient<MetadataType>[] {
    const clientIds = this.rooms.get(opts.room);

    if (!clientIds) {
      return [];
    }

    const clients: IWebSocketClient<MetadataType>[] = [];

    for (const clientId of clientIds) {
      const client = this.clients.get(clientId);

      if (client) {
        clients.push(client);
      }
    }

    return clients;
  }

  getPath(): string {
    return this.path;
  }

  /** Hooks run inside Bun socket handlers - a sync throw there kills the process; fireAndForget only catches promise rejections since its argument is evaluated before the try/catch runs. */
  protected invokeHook(opts: { scope: string; execution: () => TValueOrPromise<void> }) {
    const { scope, execution } = opts;

    try {
      Execution.fireAndForget({ logger: this.logger, scope, execution: execution() });
    } catch (error) {
      this.logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  async configure() {
    const logger = this.logger.for(this.configure.name);
    logger.info('Configuring WebSocket Server | id: %s', this.identifier);

    this.redisPub.on('error', (error: Error) => {
      logger.error('Redis pub error | error: %s', error);
    });
    this.redisSub.on('error', (error: Error) => {
      logger.error('Redis sub error | error: %s', error);
    });

    RedisConnection.ensureConnecting({
      clients: [this.redisPub, this.redisSub],
      logger: this.logger,
      scope: this.configure.name,
    });

    await Promise.all([
      RedisConnection.waitForReady({ client: this.redisPub }),
      RedisConnection.waitForReady({ client: this.redisSub }),
    ]);
    logger.info('All Redis connections ready');

    await this.setupRedisSubscriptions();

    this.startHeartbeatTimer();

    logger.info('WebSocket Server READY | path: %s', this.path);
  }

  private async setupRedisSubscriptions() {
    const logger = this.logger.for(this.setupRedisSubscriptions.name);

    // Subscribe to all channels - await to ensure subscriptions are active before proceeding
    await Promise.all([
      this.redisSub.subscribe(WebSocketChannels.BROADCAST),
      this.redisSub.psubscribe(WebSocketChannels.forRoomPattern()),
      this.redisSub.psubscribe(WebSocketChannels.forClientPattern()),
      this.redisSub.psubscribe(WebSocketChannels.forUserPattern()),
    ]);

    this.redisSub.on('message', (channel: string, raw: string) => {
      ExecutionFrames.root({
        task: () => {
          return this.onRedisMessage({ channel, raw });
        },
      });
    });

    this.redisSub.on('pmessage', (_pattern: string, channel: string, raw: string) => {
      ExecutionFrames.root({
        task: () => {
          return this.onRedisMessage({ channel, raw });
        },
      });
    });

    logger.info('Redis subscriptions configured');
  }

  /** A peer's message off Redis. Type guard, so it keeps its positional `value`; `data` is the application's own. */
  private static isRedisMessage(value: unknown): value is IRedisSocketMessage {
    return (
      Parser.isRecord(value) &&
      typeof value.serverId === 'string' &&
      typeof value.event === 'string' &&
      WebSocketMessageTypes.isValid(value.type) &&
      (value.target === undefined || typeof value.target === 'string') &&
      (value.exclude === undefined ||
        (Array.isArray(value.exclude) &&
          value.exclude.every((id) => {
            return typeof id === 'string';
          })))
    );
  }

  private onRedisMessage(opts: { channel: string; raw: string }) {
    const logger = this.logger.for(this.onRedisMessage.name);
    const { channel, raw } = opts;

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      logger.error('Failed to parse Redis message | channel: %s', channel);

      return;
    }

    if (!WebSocketServerHelper.isRedisMessage(parsed)) {
      logger.error('Invalid Redis message shape | channel: %s', channel);

      return;
    }

    // Skip messages from this server instance (dedup)
    if (parsed.serverId === this.serverId) {
      return;
    }

    const { type, target, event, data, exclude } = parsed;

    switch (type) {
      case WebSocketMessageTypes.BROADCAST: {
        this.broadcast({ event, data, exclude });
        break;
      }
      case WebSocketMessageTypes.ROOM: {
        if (target) {
          this.sendToRoom({ room: target, event, data, exclude });
        }

        break;
      }
      case WebSocketMessageTypes.CLIENT: {
        if (target) {
          this.sendToClient({ clientId: target, event, data });
        }

        break;
      }
      case WebSocketMessageTypes.USER: {
        if (target) {
          this.sendToUser({ userId: target, event, data });
        }

        break;
      }
      default: {
        break;
      }
    }
  }

  private publishToRedis(opts: {
    type: IRedisSocketMessage['type'];
    target?: string;
    event: string;
    data: unknown;
    exclude?: string[];
  }) {
    const { type, target, event, data, exclude } = opts;

    const message: IRedisSocketMessage = {
      serverId: this.serverId,
      type,
      target,
      event,
      data,
      exclude,
    };

    let channel: string;

    switch (type) {
      case WebSocketMessageTypes.BROADCAST: {
        channel = WebSocketChannels.BROADCAST;
        break;
      }
      case WebSocketMessageTypes.ROOM: {
        channel = WebSocketChannels.forRoom({ room: target! });
        break;
      }
      case WebSocketMessageTypes.CLIENT: {
        channel = WebSocketChannels.forClient({ clientId: target! });
        break;
      }
      case WebSocketMessageTypes.USER: {
        channel = WebSocketChannels.forUser({ userId: target! });
        break;
      }
      default: {
        return;
      }
    }

    Execution.fireAndForget({
      logger: this.logger,
      scope: this.publishToRedis.name,
      execution: this.redisPub.publish(channel, JSON.stringify(message)),
    });
  }

  getBunWebSocketHandler(): IBunWebSocketHandler {
    const config = this.serverOptions;

    // Each socket event starts from nothing but the user its client authenticated as.
    const framed = <Rest extends unknown[]>(
      handler: (socket: IWebSocket<IWebSocketData>, ...rest: Rest) => void,
    ) => {
      return (socket: IWebSocket<IWebSocketData>, ...rest: Rest) => {
        ExecutionFrames.root({
          userId: this.clients.get(socket.data.clientId)?.userId,
          task: () => {
            return handler(socket, ...rest);
          },
        });
      };
    };

    return {
      open: framed((socket) => {
        const { clientId } = socket.data;
        this.onClientConnect({ clientId, socket });
      }),
      message: framed((socket, message: string | Buffer) => {
        const { clientId } = socket.data;
        const client = this.clients.get(clientId);

        if (client) {
          client.lastActivity = Date.now();
        }

        this.onClientMessage({
          clientId,
          raw: typeof message === 'string' ? message : message.toString(),
        });
      }),
      close: framed((socket) => {
        const { clientId } = socket.data;
        this.onClientDisconnect({ clientId });
      }),
      drain: framed((socket) => {
        const { clientId } = socket.data;
        const client = this.clients.get(clientId);

        if (client) {
          client.backpressured = false;
          this.logger.for('drain').debug('Backpressure cleared | id: %s', clientId);
        }
      }),
      perMessageDeflate: config.perMessageDeflate,
      maxPayloadLength: SizeMultipliers.requireBytes({
        size: config.maxPayloadSize ?? WebSocketDefaults.MAX_PAYLOAD_SIZE,
        name: 'serverOptions.maxPayloadSize',
      }),
      idleTimeout: DurationMultipliers.requireSeconds({
        duration: config.idleTimeout ?? WebSocketDefaults.IDLE_TIMEOUT,
        name: 'serverOptions.idleTimeout',
      }),
      backpressureLimit: config.backpressureLimit
        ? SizeMultipliers.requireBytes({
            size: config.backpressureLimit,
            name: 'serverOptions.backpressureLimit',
          })
        : undefined,
      closeOnBackpressureLimit: config.closeOnBackpressureLimit,
      sendPings: config.sendPings,
      publishToSelf: config.publishToSelf,
    };
  }

  onClientConnect(opts: { clientId: string; socket: IWebSocket }) {
    const logger = this.logger.for(this.onClientConnect.name);
    const { clientId, socket } = opts;

    if (this.clients.has(clientId)) {
      logger.info('Client already existed | id: %s', clientId);

      return;
    }

    logger.info('New connection (unauthorized) | id: %s', clientId);

    const now = Date.now();

    const client: IWebSocketClient<MetadataType> = {
      id: clientId,
      socket,
      state: WebSocketClientStates.UNAUTHORIZED,
      rooms: new Set(),
      backpressured: false,
      encrypted: false,
      connectedAt: now,
      lastActivity: now,
    };
    this.clients.set(clientId, client);

    // Auto-join client's own room (same as Socket.IO: socket.id room)
    socket.subscribe(clientId);

    client.authTimer = setTimeout(
      ExecutionFrames.listener({
        handler: () => {
          const c = this.clients.get(clientId);

          if (c?.state === WebSocketClientStates.UNAUTHORIZED) {
            logger.warn('Auth timeout | id: %s', clientId);
            c.socket.close(4001, 'Authentication timeout');
          }
        },
      }),
      this.authTimeout,
    );
  }

  onClientMessage(opts: { clientId: string; raw: string }) {
    const logger = this.logger.for(this.onClientMessage.name);
    const { clientId, raw } = opts;

    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    let message: IWebSocketMessage;

    try {
      message = JSON.parse(raw);
    } catch {
      this.sendToClient({
        clientId,
        event: WebSocketEvents.ERROR,
        data: { message: 'Invalid message format' },
      });

      return;
    }

    // Any JSON parses: `null`, a number, a string or a list are not messages, and none of them has an `event` to read.
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      logger.error('Invalid message payload | Not an object | clientId: %s', clientId);

      return;
    }

    if (typeof message.event !== 'string' || !message.event) {
      logger.error(
        'Invalid message payload | Missing event | clientId: %s | length: %d',
        clientId,
        raw.length,
      );

      return;
    }

    if (message.event === WebSocketEvents.HEARTBEAT) {
      return;
    }

    if (message.event === WebSocketEvents.AUTHENTICATE) {
      this.handleAuthenticate({ clientId, payload: message.data });

      return;
    }

    if (client.state !== WebSocketClientStates.AUTHENTICATED) {
      this.sendToClient({
        clientId,
        event: WebSocketEvents.ERROR,
        data: { message: 'Not authenticated' },
      });

      return;
    }

    switch (message.event) {
      case WebSocketEvents.JOIN: {
        this.handleJoin({ clientId, payload: message.data });
        break;
      }
      case WebSocketEvents.LEAVE: {
        this.handleLeave({ clientId, payload: message.data });
        break;
      }
      default: {
        if (!this.messageHandler) {
          logger.debug('No messageHandler for extra event | raw: %s', raw);
          break;
        }

        this.invokeHook({
          scope: 'messageHandler',
          execution: () => {
            return this.messageHandler?.({
              clientId,
              userId: client.userId,
              message,
            });
          },
        });
        break;
      }
    }
  }

  onClientDisconnect(opts: { clientId: string }) {
    const logger = this.logger.for(this.onClientDisconnect.name);
    const { clientId } = opts;

    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    if (client.authTimer) {
      clearTimeout(client.authTimer);
      client.authTimer = undefined;
    }

    if (client.userId) {
      const userClients = this.users.get(client.userId);
      userClients?.delete(clientId);

      if (userClients?.size === 0) {
        this.users.delete(client.userId);
      }
    }

    for (const room of client.rooms) {
      const roomClients = this.rooms.get(room);
      roomClients?.delete(clientId);

      if (roomClients?.size === 0) {
        this.rooms.delete(room);
      }
    }

    this.clients.delete(clientId);

    logger.info(
      'Client disconnected | id: %s | userId: %s',
      clientId,
      client.userId ?? 'anonymous',
    );

    this.invokeHook({
      scope: 'clientDisconnectedFn',
      execution: () => {
        return this.onClientDisconnected?.({ clientId, userId: client.userId });
      },
    });
  }

  joinRoom(opts: { clientId: string; room: string }) {
    const { clientId, room } = opts;
    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set<string>());
    }

    this.rooms.get(room)!.add(clientId);
    client.rooms.add(room);

    // Bun native pub/sub - encrypted clients are unsubscribed (delivered manually via transformer)
    if (!client.encrypted) {
      client.socket.subscribe(room);
    }
  }

  leaveRoom(opts: { clientId: string; room: string }) {
    const { clientId, room } = opts;
    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    const roomClients = this.rooms.get(room);
    roomClients?.delete(clientId);

    if (roomClients?.size === 0) {
      this.rooms.delete(room);
    }

    client.rooms.delete(room);

    client.socket.unsubscribe(room);
  }

  /** Unsubscribes the client from Bun native topics so `server.publish()` can't reach it - encrypted clients get messages only via the outbound transformer. */
  enableClientEncryption(opts: { clientId: string }) {
    const client = this.clients.get(opts.clientId);

    if (!client || client.encrypted) {
      return;
    }

    client.encrypted = true;

    client.socket.unsubscribe(WebSocketDefaults.BROADCAST_TOPIC);

    for (const room of client.rooms) {
      client.socket.unsubscribe(room);
    }
  }

  private handleAuthenticate(opts: { clientId: string; payload: unknown }) {
    const logger = this.logger.for('handleAuthenticate');
    const { clientId, payload } = opts;

    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    if (client.state !== WebSocketClientStates.UNAUTHORIZED) {
      this.sendToClient({
        clientId,
        event: WebSocketEvents.ERROR,
        data: { message: 'Already authenticated' },
      });

      return;
    }

    client.state = WebSocketClientStates.AUTHENTICATING;

    // Replace with a longer in-progress timeout - prevents DoS via a hanging authenticate.fn
    if (client.authTimer) {
      clearTimeout(client.authTimer);
    }

    client.authTimer = setTimeout(
      ExecutionFrames.listener({
        handler: () => {
          const c = this.clients.get(clientId);

          if (c?.state === WebSocketClientStates.AUTHENTICATING) {
            logger.warn('Auth in-progress timeout | id: %s', clientId);
            c.socket.close(4001, 'Authentication timeout');
          }
        },
      }),
      this.authTimeout * 3,
    );

    this.openAuthSession(payload)
      .then(async (session) => {
        const result = await session?.authenticate();

        return { session, result };
      })
      .then(async ({ session, result }) => {
        // Re-validate client still exists (may have disconnected during async auth)
        if (!this.clients.has(clientId)) {
          logger.warn('Client disconnected during authentication | id: %s', clientId);

          return;
        }

        if (!session || !result) {
          logger.info('Authentication rejected | id: %s', clientId);
          this.sendToClient({
            clientId,
            event: WebSocketEvents.ERROR,
            data: { message: 'Authentication failed' },
          });
          client.socket.close(4003, 'Authentication failed');

          return;
        }

        client.userId = result.userId;
        client.metadata = result.metadata;

        if (this.requireEncryption) {
          if (!session.handshake) {
            logger.error(
              'requireEncryption is true but no handshake configured | id: %s',
              clientId,
            );
            client.socket.close(4004, 'Encryption required');

            return;
          }

          const handshakeResult = await session.handshake({ clientId, userId: client.userId });

          // Re-validate client still exists (may have disconnected during async handshake)
          if (!this.clients.has(clientId)) {
            logger.warn('Client disconnected during handshake | id: %s', clientId);

            return;
          }

          if (!handshakeResult) {
            logger.info('Handshake rejected | id: %s', clientId);
            this.sendToClient({
              clientId,
              event: WebSocketEvents.ERROR,
              data: { message: 'Encryption handshake failed' },
            });
            client.socket.close(4004, 'Encryption required');

            return;
          }

          this.enableClientEncryption({ clientId });
          client.serverPublicKey = handshakeResult.serverPublicKey;
          client.salt = handshakeResult.salt;
        }

        // Established only now: while an encryption handshake runs the client stays AUTHENTICATING, which refuses every message and room join.
        client.state = WebSocketClientStates.AUTHENTICATED;

        if (client.userId) {
          if (!this.users.has(client.userId)) {
            this.users.set(client.userId, new Set<string>());
          }

          this.users.get(client.userId)!.add(clientId);
        }

        // Subscribe to broadcast topic (skipped if already encrypted - enableClientEncryption handles topics)
        if (!client.encrypted) {
          client.socket.subscribe(WebSocketDefaults.BROADCAST_TOPIC);
        }

        this.joinRoom({ clientId, room: clientId });

        for (const room of this.defaultRooms) {
          this.joinRoom({ clientId, room });
        }

        const connectedData: Record<string, unknown> = {
          id: clientId,
          userId: client.userId,
          time: new Date().toISOString(),
        };

        if (client.encrypted && client.serverPublicKey) {
          connectedData.serverPublicKey = client.serverPublicKey;
          connectedData.salt = client.salt;
        }

        this.sendToClient({
          clientId,
          event: WebSocketEvents.CONNECTED,
          data: connectedData,
        });

        logger.info(
          'Authenticated | id: %s | userId: %s | encrypted: %s',
          clientId,
          client.userId ?? 'anonymous',
          client.encrypted,
        );

        this.invokeHook({
          scope: 'clientConnectedFn',
          execution: () => {
            return ExecutionFrames.root({
              userId: client.userId,
              task: () => {
                return this.onClientConnected?.({
                  clientId,
                  userId: client.userId,
                  metadata: client.metadata,
                });
              },
            });
          },
        });
      })
      .catch((error) => {
        logger.error('Authentication error | id: %s | error: %s', clientId, error);
        this.sendToClient({
          clientId,
          event: WebSocketEvents.ERROR,
          data: { message: 'Authentication error' },
        });
        client.socket.close(4003, 'Authentication failed');
      });
  }

  private handleJoin(opts: { clientId: string; payload: unknown }) {
    const logger = this.logger.for('handleJoin');
    const { clientId, payload } = opts;
    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    const rooms = SocketRoomPayload.toRoomList(payload);

    if (!rooms.length) {
      return;
    }

    const INTERNAL_PREFIX = 'ws:';
    const MAX_ROOM_NAME_LENGTH = 256;
    const sanitizedRooms = rooms.filter((r) => {
      return (
        typeof r === 'string' &&
        r.length > 0 &&
        r.length <= MAX_ROOM_NAME_LENGTH &&
        !r.startsWith(INTERNAL_PREFIX)
      );
    });

    if (!sanitizedRooms.length) {
      logger.warn(
        'Join rejected | id: %s | rooms: %j | reason: all rooms filtered out',
        clientId,
        rooms,
      );

      return;
    }

    const validateRoomFn = this.validateRoomFn;

    if (!validateRoomFn) {
      logger.warn(
        'Join rejected | id: %s | rooms: %j | reason: no validateRoomFn configured',
        clientId,
        sanitizedRooms,
      );

      return;
    }

    Promise.resolve()
      .then(() => {
        return validateRoomFn({ clientId, userId: client.userId, rooms: sanitizedRooms });
      })
      .then((allowedRooms: string[]) => {
        if (!allowedRooms?.length) {
          logger.warn(
            'Join rejected | id: %s | rooms: %j | reason: no rooms allowed',
            clientId,
            sanitizedRooms,
          );

          return;
        }

        for (const room of allowedRooms) {
          this.joinRoom({ clientId, room });
        }

        logger.info('Joined rooms | id: %s | rooms: %j', clientId, allowedRooms);
      })
      .catch((error) => {
        logger.error(
          'Failed to join rooms | id: %s | rooms: %j | error: %s',
          clientId,
          sanitizedRooms,
          error,
        );
      });
  }

  private handleLeave(opts: { clientId: string; payload: unknown }) {
    const logger = this.logger.for('handleLeave');
    const { clientId, payload } = opts;

    const client = this.clients.get(clientId);

    if (!client) {
      return;
    }

    const rooms = SocketRoomPayload.toRoomList(payload);

    if (!rooms.length) {
      return;
    }

    // Only leave rooms the client has actually joined - prevents unsubscribing from internal topics
    const validRooms = rooms.filter((r) => {
      return client.rooms.has(r);
    });

    if (!validRooms.length) {
      return;
    }

    logger.info('Leaving rooms | id: %s | rooms: %j', clientId, validRooms);

    for (const room of validRooms) {
      this.leaveRoom({ clientId, room });
    }

    logger.info('Left rooms | id: %s | rooms: %j', clientId, validRooms);
  }

  /** Local delivery and fan-out live in WebSocketDeliveryHelper - kept public here by delegation. */
  sendToClient(opts: { clientId: string; event: string; data: unknown; doLog?: boolean }) {
    this.delivery.sendToClient(opts);
  }

  sendToUser(opts: { userId: string; event: string; data: unknown }) {
    this.delivery.sendToUser(opts);
  }

  sendToRoom(opts: { room: string; event: string; data: unknown; exclude?: string[] }) {
    this.delivery.sendToRoom(opts);
  }

  broadcast(opts: { event: string; data: unknown; exclude?: string[] }) {
    this.delivery.broadcast(opts);
  }

  send<T = unknown>(opts: {
    destination?: string;
    payload: { topic: string; data: T };
    doLog?: boolean;
    callback?: () => void;
  }) {
    const logger = this.logger.for(this.send.name);
    const { destination, payload, doLog, callback } = opts;

    if (!payload) {
      return;
    }

    const { topic, data } = payload;

    if (!topic || data === undefined) {
      return;
    }

    if (!destination) {
      this.broadcast({ event: topic, data });
      this.publishToRedis({ type: WebSocketMessageTypes.BROADCAST, event: topic, data });
    } else if (this.clients.has(destination)) {
      this.sendToClient({ clientId: destination, event: topic, data, doLog });
      this.publishToRedis({
        type: WebSocketMessageTypes.CLIENT,
        target: destination,
        event: topic,
        data,
      });
    } else if (this.rooms.has(destination)) {
      this.sendToRoom({ room: destination, event: topic, data });
      this.publishToRedis({
        type: WebSocketMessageTypes.ROOM,
        target: destination,
        event: topic,
        data,
      });
    } else {
      // Could be a client or room on another instance - publish to Redis
      this.publishToRedis({
        type: WebSocketMessageTypes.ROOM,
        target: destination,
        event: topic,
        data,
      });
    }

    if (callback) {
      setTimeout(ExecutionFrames.listener({ handler: callback }), 0);
    }

    if (doLog) {
      logger.info(
        'Message emitted | destination: %s | topic: %s | data: %j',
        destination ?? 'all',
        topic,
        data,
      );
    }
  }

  private startHeartbeatTimer() {
    this.heartbeatTimer = setInterval(
      ExecutionFrames.listener({
        handler: () => {
          return this.heartbeatAll();
        },
      }),
      this.heartbeatInterval,
    );
  }

  private heartbeatAll() {
    const now = Date.now();
    const timeout = this.heartbeatTimeout;

    if (!this.clients.size) {
      return;
    }

    for (const [clientId, client] of this.clients) {
      if (client.state !== WebSocketClientStates.AUTHENTICATED) {
        continue; // Auth timeout handles unauthorized clients separately
      }

      if (now - client.lastActivity <= timeout) {
        continue;
      }

      this.logger
        .for(this.heartbeatAll.name)
        .warn(
          'Heartbeat timeout | id: %s | lastActivity: %s',
          clientId,
          new Date(client.lastActivity).toISOString(),
        );

      client.socket.close(4002, 'Heartbeat timeout');
      // Bun fires close handler → onClientDisconnect handles cleanup
    }
  }

  /**
   * Set by the first call; a later call returns it, so the sockets close and Redis quits once. A
   * failed shutdown is not retried: later calls return the same rejection.
   */
  private shutdownRun?: Promise<void>;

  shutdown(): Promise<void> {
    this.shutdownRun ??= this.runShutdown();

    return this.shutdownRun;
  }

  private async runShutdown() {
    const logger = this.logger.for(this.shutdown.name);
    logger.info('Shutting down WebSocket server...');

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    // Close all sockets first (before onClientDisconnect removes them from the map)
    for (const [clientId, client] of this.clients) {
      try {
        client.socket.close(1001, 'Server shutting down');
      } catch {
        logger.error('Client may already be disconnected | clientId: %s', clientId);
      }
    }

    // Trigger disconnect callbacks (clears auth timers, removes from indexes, invokes user callback)
    const clientIds = [...this.clients.keys()];

    for (const clientId of clientIds) {
      this.onClientDisconnect({ clientId });
    }

    this.clients.clear();
    this.users.clear();
    this.rooms.clear();

    await Promise.all([this.redisPub?.quit(), this.redisSub?.quit()]);

    logger.info('WebSocket server shutdown complete');
  }
}
