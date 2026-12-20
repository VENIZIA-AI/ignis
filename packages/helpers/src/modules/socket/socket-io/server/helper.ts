import { DurationMultipliers, DurationUnits, type IDuration } from '#src/common/constants/duration';
import { RuntimeModules, type TRuntimeModule } from '#src/common/constants/index';
import { HTTP } from '#src/common/index';
import { type TValueOrPromise } from '#src/common/types/index';
import { BaseHelper } from '#src/modules/base';
import { getError } from '#src/modules/error/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import { RedisConnection, type TRedisClient } from '#src/modules/redis/index';
import { createAdapter } from '@socket.io/redis-adapter';
import { Emitter } from '@socket.io/redis-emitter';
import { Value } from '@venizia/ignis-inversion';
import { Server as IOServer, type ServerOptions, type Socket as IOSocket } from 'socket.io';
import { SocketRoomPayload } from '../../room-payload.ts';
import {
  type IHandshake,
  type ISocketIOClient,
  SocketIOClientStates,
  SocketIOConstants,
  type TSocketIOAuthenticateFn,
  type TSocketIOBunEngine,
  type TSocketIOClientConnectedFn,
  type TSocketIOServerOptions,
  type TSocketIOValidateRoomFn,
} from '../common/index.ts';

const CLIENT_AUTHENTICATE_TIMEOUT: IDuration = { value: 10, unit: DurationUnits.SECOND };

const CLIENT_PING_INTERVAL: IDuration = { value: 30, unit: DurationUnits.SECOND };

/** Socket.IO server over a Redis adapter. Clients must authenticate through `authenticateFn` within `authenticateTimeout` and are pinged every `pingInterval`. */
export class SocketIOServerHelper extends BaseHelper {
  private runtime: TRuntimeModule;
  private bunEngine?: TSocketIOBunEngine;
  private serverOptions: Partial<ServerOptions> = {};

  private io: IOServer;
  private emitter: Emitter;
  /** What `on` bound for each handler: the listener the server holds, per topic, so `off` can remove it. */
  private readonly boundListeners = new WeakMap<
    object,
    Array<{ topic: string; listener: NonNullable<Parameters<IOServer['off']>[1]> }>
  >();

  private clients: Map<string, ISocketIOClient> = new Map();

  private redisPub: TRedisClient;
  private redisSub: TRedisClient;
  private redisEmitter: TRedisClient;

  private authenticateFn: TSocketIOAuthenticateFn;
  private validateRoomFn?: TSocketIOValidateRoomFn;
  private onClientConnected?: TSocketIOClientConnectedFn;

  /** Milliseconds. */
  private authenticateTimeout: number;
  /** Milliseconds. */
  private pingInterval: number;
  private defaultRooms: string[];

  constructor(opts: TSocketIOServerOptions) {
    super({ scope: opts.identifier });

    this.identifier = opts.identifier;
    this.runtime = opts.runtime;
    this.serverOptions = opts?.serverOptions ?? {};

    this.authenticateFn = opts.authenticateFn;
    this.validateRoomFn = opts.validateRoomFn;
    this.onClientConnected = opts.clientConnectedFn;

    this.authenticateTimeout = DurationMultipliers.requireMilliseconds({
      duration: opts.authenticateTimeout ?? CLIENT_AUTHENTICATE_TIMEOUT,
      name: 'authenticateTimeout',
    });
    this.pingInterval = DurationMultipliers.requireMilliseconds({
      duration: opts.pingInterval ?? CLIENT_PING_INTERVAL,
      name: 'pingInterval',
    });
    this.defaultRooms = opts.defaultRooms ?? [
      SocketIOConstants.ROOM_DEFAULT,
      SocketIOConstants.ROOM_NOTIFICATION,
    ];

    this.setRuntime(opts);
    this.initRedisClients(opts.redisConnection);
  }

  private setRuntime(opts: TSocketIOServerOptions) {
    switch (opts.runtime) {
      case RuntimeModules.BUN: {
        if (!opts.engine) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message:
              '[SocketIOServerHelper] Invalid @socket.io/bun-engine instance for Bun runtime!',
          });
        }

        this.bunEngine = opts.engine;
        break;
      }
      default: {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: '[SocketIOServerHelper] Unsupported runtime!',
        });
      }
    }
  }

  private initRedisClients(redisConnection: TSocketIOServerOptions['redisConnection']) {
    if (!redisConnection) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: 'Invalid redis connection to config socket.io adapter!',
      });
    }

    this.redisPub = redisConnection.duplicateClient();
    this.redisSub = redisConnection.duplicateClient();
    this.redisEmitter = redisConnection.duplicateClient();
  }

  getIOServer(): IOServer {
    return this.io;
  }

  /** Handlers run inside socket.io event listeners - a sync throw there kills the process; fireAndForget only catches promise rejections since its argument evaluates before the try/catch. */
  protected invokeHook(opts: { scope: string; execution: () => TValueOrPromise<void> }) {
    const { scope, execution } = opts;

    try {
      Execution.fireAndForget({ logger: this.logger, scope, execution: execution() });
    } catch (error) {
      this.logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  getEngine() {
    return this.bunEngine;
  }

  getClients(opts?: { id?: string }): ISocketIOClient | Map<string, ISocketIOClient> | undefined {
    const { id } = opts ?? {};

    if (id) {
      return this.clients.get(id);
    }

    return this.clients;
  }

  on<HandlerArgsType extends unknown[] = unknown[], HanderReturnType = void>(opts: {
    topic: string;
    handler: (...args: HandlerArgsType) => TValueOrPromise<HanderReturnType>;
  }) {
    const { topic, handler } = opts;

    if (!topic) {
      throw getError({ message: '[on] Invalid topic to start binding handler' });
    }

    if (!handler) {
      throw getError({ message: `[on] Invalid event handler | topic: ${topic}` });
    }

    if (!this.io) {
      throw getError({ message: '[on] IOServer is not initialized yet!' });
    }

    const listener = ExecutionFrames.listener({ handler });
    const bound = this.boundListeners.get(handler) ?? [];
    this.boundListeners.set(handler, [...bound, { topic, listener }]);
    this.io.on(topic, listener);
  }

  /** Removes a handler that `on` bound: what the server holds is its listener, not the handler itself. */
  off<Args extends unknown[]>(opts: { topic: string; handler: (...args: Args) => unknown }) {
    const { topic, handler } = opts;
    const bound = this.boundListeners.get(handler) ?? [];
    const index = bound.findLastIndex((entry) => {
      return entry.topic === topic;
    });

    if (index < 0) {
      return;
    }

    this.io?.off(topic, bound[index].listener);
    this.boundListeners.set(handler, bound.toSpliced(index, 1));
  }

  async configure() {
    const logger = this.logger.for(this.configure.name);
    logger.info('Configuring IO Server | id: %s | runtime: %s', this.identifier, this.runtime);

    this.redisPub.on('error', (error: Error) => {
      logger.error('Redis adapter pub error | error: %s', error);
    });

    this.redisSub.on('error', (error: Error) => {
      logger.error('Redis adapter sub error | error: %s', error);
    });

    this.redisEmitter.on('error', (error: Error) => {
      logger.error('Redis emitter error | error: %s', error);
    });

    RedisConnection.ensureConnecting({
      clients: [this.redisPub, this.redisSub, this.redisEmitter],
      logger: this.logger,
      scope: this.configure.name,
    });

    await Promise.all([
      RedisConnection.waitForReady({ client: this.redisPub }),
      RedisConnection.waitForReady({ client: this.redisSub }),
      RedisConnection.waitForReady({ client: this.redisEmitter }),
    ]);
    logger.info('All Redis connections ready');

    this.initIOServer();

    this.io.adapter(createAdapter(this.redisPub, this.redisSub));
    logger.info('SocketIO Server initialized Redis Adapter');

    this.emitter = new Emitter(this.redisEmitter);
    logger.info('SocketIO Server initialized Redis Emitter');

    this.io.on(
      SocketIOConstants.EVENT_CONNECT,
      ExecutionFrames.listener({
        handler: (socket: IOSocket) => {
          return this.onClientConnect({ socket });
        },
      }),
    );

    logger.info(
      'SocketIO Server READY | path: %s | runtime: %s',
      this.serverOptions?.path ?? '',
      this.runtime,
    );
  }

  private initIOServer() {
    switch (this.runtime) {
      case RuntimeModules.BUN: {
        if (!this.bunEngine) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: '[DANGER] Invalid @socket.io/bun-engine instance to init Socket.io server!',
          });
        }

        this.io = new IOServer();
        this.io.bind(this.bunEngine);
        break;
      }
      default: {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[configure] Unsupported runtime: ${this.runtime}`,
        });
      }
    }
  }

  onClientConnect(opts: { socket: IOSocket }) {
    const logger = this.logger.for(this.onClientConnect.name);
    const { socket } = opts;

    if (!socket) {
      logger.info('Invalid new socket connection!');

      return;
    }

    const { id, handshake } = socket;

    if (this.clients.has(id)) {
      logger.info('Socket client already existed | id: %s', id);

      return;
    }

    logger.info('New connection request | id: %s', id);

    const client: ISocketIOClient = {
      id,
      socket,
      state: SocketIOClientStates.UNAUTHORIZED,
      authenticateTimeout: setTimeout(
        ExecutionFrames.listener({
          handler: () => {
            const currentClient = this.clients.get(id);

            if (currentClient?.state === SocketIOClientStates.AUTHENTICATED) {
              return;
            }

            this.disconnect({ socket });
          },
        }),
        this.authenticateTimeout,
      ),
    };
    this.clients.set(id, client);

    socket.on(
      SocketIOConstants.EVENT_DISCONNECT,
      ExecutionFrames.listener({
        handler: () => {
          return this.disconnect({ socket });
        },
      }),
    );

    this.registerAuthHandler({ socket, handshake, clientId: id });
  }

  private registerAuthHandler(opts: { socket: IOSocket; handshake: IHandshake; clientId: string }) {
    const { socket, handshake, clientId: id } = opts;
    const authLogger = this.logger.for('onClientAuthenticate');

    const onAuthenticate = () => {
      const currentClient = this.clients.get(id);

      if (!currentClient) {
        authLogger.warn('Client no longer exists during auth | id: %s', id);

        return;
      }

      if (currentClient.state !== SocketIOClientStates.UNAUTHORIZED) {
        authLogger.warn(
          'Client attempted auth in invalid state | id: %s | currentState: %s',
          id,
          currentClient.state,
        );

        return;
      }

      currentClient.state = SocketIOClientStates.AUTHENTICATING;

      Promise.resolve()
        .then(() => {
          return this.authenticateFn(handshake);
        })
        .then((rs: boolean) => {
          if (!this.clients.has(id)) {
            authLogger.info('Client disconnected during authentication | id: %s', id);

            return;
          }

          authLogger.info('Authentication completed | id: %s | result: %s', id, rs);

          if (rs) {
            this.onClientAuthenticated({ socket });

            return;
          }

          const failedClient = this.clients.get(id);

          if (failedClient) {
            failedClient.state = SocketIOClientStates.UNAUTHORIZED;
          }

          this.rejectClient({
            socket,
            message: 'Invalid token to authenticate! Please login again!',
          });
        })
        .catch((error: Error) => {
          const errorClient = this.clients.get(id);

          if (errorClient) {
            errorClient.state = SocketIOClientStates.UNAUTHORIZED;
          }

          authLogger.error('Failed to authenticate | id: %s | error: %s', id, error);

          this.rejectClient({
            socket,
            message: 'Failed to authenticate connection! Please login again!',
          });
        });
    };

    socket.on(
      SocketIOConstants.EVENT_AUTHENTICATE,
      ExecutionFrames.listener({ handler: onAuthenticate }),
    );
  }

  // The socket is connected to this process, so the notice goes out on it directly: routed through the Redis emitter it arrives after the disconnect and is dropped.
  private rejectClient(opts: { socket: IOSocket; message: string }) {
    const { socket, message } = opts;

    socket.emit(SocketIOConstants.EVENT_UNAUTHENTICATE, {
      message,
      time: new Date().toISOString(),
    });
    this.disconnect({ socket });
  }

  onClientAuthenticated(opts: { socket: IOSocket }) {
    const logger = this.logger.for(this.onClientAuthenticated.name);
    const { socket } = opts;

    if (!socket) {
      logger.info('Invalid new socket connection!');

      return;
    }

    const { id } = socket;
    const client = this.clients.get(id);

    if (!client) {
      logger.info('Unknown client | id: %s', id);
      this.disconnect({ socket });

      return;
    }

    client.state = SocketIOClientStates.AUTHENTICATED;

    // The authenticate deadline is over: leaving it armed keeps a timer per client alive
    if (client.authenticateTimeout) {
      clearTimeout(client.authenticateTimeout);
      client.authenticateTimeout = undefined;
    }

    this.ping({ socket, doIgnoreAuth: true });

    logger.info(
      'Client connected | id: %s | identifier: %s | time: %s',
      id,
      this.identifier,
      new Date().toISOString(),
    );

    // The authenticated room first, and whatever `defaultRooms` the application configured: a broadcast must reach an
    // authenticated socket even when the application replaced the defaults.
    const rooms = [...new Set([SocketIOConstants.ROOM_AUTHENTICATED, ...this.defaultRooms])];

    Promise.all(
      rooms.map((room: string) => {
        return Promise.resolve(socket.join(room));
      }),
    )
      .then(() => {
        logger.info('Joined default rooms | id: %s | rooms: %s', id, rooms);
      })
      .catch((error) => {
        logger.error(
          'Failed to join default rooms | id: %s | rooms: %s | error: %s',
          id,
          rooms,
          error,
        );
      });

    this.registerRoomHandlers({ socket, clientId: id });

    client.interval = setInterval(
      ExecutionFrames.listener({
        handler: () => {
          return this.ping({ socket, doIgnoreAuth: true });
        },
      }),
      this.pingInterval,
    );

    this.send({
      destination: socket.id,
      payload: {
        topic: SocketIOConstants.EVENT_AUTHENTICATED,
        data: {
          id: socket.id,
          time: new Date().toISOString(),
        },
      },
    });

    this.invokeHook({
      scope: 'clientConnectedFn',
      execution: () => {
        return this.onClientConnected?.({ socket });
      },
    });
  }

  private registerRoomHandlers(opts: { socket: IOSocket; clientId: string }) {
    const { socket, clientId: id } = opts;

    const joinLogger = this.logger.for(SocketIOConstants.EVENT_JOIN);

    const onJoin = (payload: unknown) => {
      const rooms = SocketRoomPayload.toRoomList(payload);

      if (!rooms.length) {
        return;
      }

      const validateRoomFn = this.validateRoomFn;

      if (!validateRoomFn) {
        joinLogger.warn(
          'Join rejected | id: %s | rooms: %j | reason: no validateRoomFn configured',
          id,
          rooms,
        );

        return;
      }

      Promise.resolve()
        .then(() => {
          return validateRoomFn({ socket, rooms });
        })
        .then((allowedRooms: string[]) => {
          if (!allowedRooms?.length) {
            joinLogger.warn(
              'Join rejected | id: %s | rooms: %j | reason: no rooms allowed',
              id,
              rooms,
            );

            return;
          }

          joinLogger.info('Joining rooms | id: %s | rooms: %j', id, allowedRooms);

          for (const room of allowedRooms) {
            Execution.fireAndForget({
              logger: this.logger,
              scope: SocketIOConstants.EVENT_JOIN,
              execution: socket.join(room),
            });
          }

          joinLogger.info('Joined rooms | id: %s | rooms: %s', id, allowedRooms);
        })
        .catch((error) => {
          joinLogger.error(
            'Failed to join rooms | id: %s | rooms: %s | error: %s',
            id,
            rooms,
            error,
          );
        });
    };

    socket.on(SocketIOConstants.EVENT_JOIN, ExecutionFrames.listener({ handler: onJoin }));

    const leaveLogger = this.logger.for(SocketIOConstants.EVENT_LEAVE);

    const onLeave = (payload: unknown) => {
      const rooms = SocketRoomPayload.toRoomList(payload);

      if (!rooms.length) {
        return;
      }

      leaveLogger.info('Leaving rooms | id: %s | rooms: %j', id, rooms);

      // `Promise.resolve` per room: socket.io declares `leave(room): Promise<void> | void` - the
      // default adapter is synchronous, a clustered one is not - and `Promise.all` over a mixed
      // iterable is what the previous `any`-typed payload was hiding.
      Promise.all(
        rooms.map((room) => {
          return Promise.resolve(socket.leave(room));
        }),
      )
        .then(() => {
          leaveLogger.info('Left rooms | id: %s | rooms: %s', id, rooms);
        })
        .catch((error) => {
          leaveLogger.error(
            'Failed to leave rooms | id: %s | rooms: %s | error: %s',
            id,
            rooms,
            error,
          );
        });
    };

    socket.on(SocketIOConstants.EVENT_LEAVE, ExecutionFrames.listener({ handler: onLeave }));
  }

  ping(opts: { socket: IOSocket; doIgnoreAuth: boolean }) {
    const logger = this.logger.for(this.ping.name);
    const { socket, doIgnoreAuth } = opts;

    if (!socket) {
      logger.info('Socket is undefined to PING!');

      return;
    }

    const client = this.clients.get(socket.id);

    if (!client) {
      logger.info('Client not found | socketId: %s', socket.id);

      return;
    }

    if (!doIgnoreAuth && client.state !== SocketIOClientStates.AUTHENTICATED) {
      logger.info('Socket client is not authenticated | state: %s', client.state);
      this.disconnect({ socket });

      return;
    }

    socket.emit(SocketIOConstants.EVENT_PING, { time: new Date().toISOString() });
  }

  disconnect(opts: { socket: IOSocket }) {
    const logger = this.logger.for(this.disconnect.name);
    const { socket } = opts;

    if (!socket) {
      return;
    }

    const { id } = socket;

    if (this.clients.has(id)) {
      const client = this.clients.get(id)!;

      if (client.interval) {
        clearInterval(client.interval);
      }

      if (client.authenticateTimeout) {
        clearTimeout(client.authenticateTimeout);
      }

      this.clients.delete(id);
    }

    logger.info('Client disconnected | id: %s | time: %s', id, new Date().toISOString());
    socket.disconnect();
  }

  send(opts: {
    destination?: string;
    payload: { topic: string; data: unknown };
    doLog?: boolean;
    callback?: () => void;
  }) {
    const logger = this.logger.for(this.send.name);
    const { destination, payload, doLog, callback } = opts;

    if (!payload) {
      return;
    }

    const { topic, data } = payload;

    if (!topic || !data) {
      return;
    }

    if (!this.emitter) {
      logger.error(
        'Cannot emit | Redis emitter is not initialized | call configure() first | topic: %s',
        topic,
      );

      return;
    }

    const sender = this.emitter.compress(true);

    if (destination && !Value.isEmpty({ value: destination })) {
      sender.to(destination).emit(topic, data);
    } else {
      // Not `sender.emit`: that reaches every connected socket, the ones that have not authenticated included.
      sender.to(SocketIOConstants.ROOM_AUTHENTICATED).emit(topic, data);
    }

    if (callback) {
      setImmediate(ExecutionFrames.listener({ handler: callback }));
    }

    if (doLog) {
      logger.info(
        'Message emitted | destination: %s | topic: %s | data: %j',
        destination ?? SocketIOConstants.ROOM_AUTHENTICATED,
        topic,
        data,
      );
    }
  }

  private close() {
    return new Promise<void>((resolve, reject) => {
      // configure() may never have run (or may have failed): there is nothing to close, but the redis clients still have to be released by the caller
      if (!this.io) {
        this.logger.for('close').info('SKIP close | IOServer was never initialized');
        resolve();

        return;
      }

      Execution.fireAndForget({
        logger: this.logger,
        scope: 'close',
        execution: this.io.close((error) => {
          if (error) {
            reject(error);

            return;
          }

          resolve();
        }),
      });
    });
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
    logger.info('Shutting down SocketIO server...');

    for (const [, client] of this.clients) {
      if (client.interval) {
        clearInterval(client.interval);
      }

      if (client.authenticateTimeout) {
        clearTimeout(client.authenticateTimeout);
      }

      client.socket.disconnect();
    }

    this.clients.clear();

    try {
      await this.close();
    } finally {
      // close() rejects when io.close() reports a lingering handle. Skipping the quits there leaves three live Redis sockets holding the event loop open, and a SIGTERM handler never returns.
      await Promise.all([this.redisPub?.quit(), this.redisSub?.quit(), this.redisEmitter?.quit()]);
    }

    logger.info('SocketIO server shutdown complete');
  }
}
