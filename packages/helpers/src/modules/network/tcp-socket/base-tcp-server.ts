import type { TConstValue } from '#src/common/types/index';
import { type TValueOrPromise } from '#src/common/types/index';
import { BaseHelper } from '#src/modules/base';
import { DurationMultipliers, type IDuration } from '#src/common/constants/duration';
import { getError } from '#src/modules/error/index';
import { UUIDHelper } from '#src/modules/uid/uuid/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import {
  type ListenOptions,
  type ServerOpts,
  type Socket as SocketClient,
  type Server as SocketServer,
} from 'node:net';

/** Where a TCP client is in the authentication handshake. */
export class TCPClientStates {
  static readonly UNAUTHORIZED = 'unauthorized';
  static readonly AUTHENTICATING = 'authenticating';
  static readonly AUTHENTICATED = 'authenticated';
}

/** Valid TCP client state values. */
export type TTCPClientState = TConstValue<typeof TCPClientStates>;

/** A client connected to `BaseNetworkTCPServer`: its `id`, `socket`, authentication `state`, `subscriptions` and `storage` (connect and authenticate times, the pending authenticate timer). */
export interface ITCPSocketClient<SocketClientType> {
  id: string;
  socket: SocketClientType;
  state: TTCPClientState;
  subscriptions: Set<string>;
  storage: {
    connectedAt: Date;
    authenticatedAt: Date | null;
    authenticateTimeout?: ReturnType<typeof setTimeout> | null;
    [additionField: symbol | string]: unknown;
  };
}

/** Options of `BaseNetworkTCPServer`. With `authenticateOptions.required`, `duration` (greater than 0) is how long a client has to authenticate before its socket is ended; the constructor throws without it. `createServerFn` builds the server, so one class serves plain and TLS. */
export interface ITCPSocketServerOptions<
  SocketServerOptions extends ServerOpts = ServerOpts,
  SocketServerType extends SocketServer = SocketServer,
  SocketClientType extends SocketClient = SocketClient,
> {
  scope?: string;
  identifier: string;

  serverOptions: Partial<SocketServerOptions>;
  listenOptions: Partial<ListenOptions>;
  authenticateOptions: { required: boolean; duration?: IDuration };

  extraEvents?: Record<
    string,
    (opts: { id: string; socket: SocketClientType; args: unknown }) => TValueOrPromise<void>
  >;

  createServerFn: (
    options: Partial<SocketServerOptions>,
    connectionListener: (socket: SocketClientType) => void,
  ) => SocketServerType;

  onServerReady?: (opts: { server: SocketServerType }) => void;
  onClientConnected?: (opts: { id: string; socket: SocketClientType }) => void;
  onClientData?: (opts: { id: string; socket: SocketClientType; data: Buffer | string }) => void;
  onClientClose?: (opts: { id: string; socket: SocketClientType }) => void;
  onClientError?: (opts: { id: string; socket: SocketClientType; error: Error }) => void;
  onServerError?: (opts: { server: SocketServerType; error: Error }) => void;
}

/** TCP or TLS server that tracks connected clients by id, with an optional authentication window, and reports connection events to the `onClient*` and `onServer*` callbacks. */
export class BaseNetworkTCPServer<
  SocketServerOptions extends ServerOpts = ServerOpts,
  SocketServerType extends SocketServer = SocketServer,
  SocketClientType extends SocketClient = SocketClient,
> extends BaseHelper {
  protected serverOptions: Partial<SocketServerOptions> = {};
  protected listenOptions: Partial<ListenOptions> = {};
  protected authenticateOptions: { required: boolean; duration?: IDuration };
  /** `authenticateOptions.duration` in milliseconds, converted once; `undefined` without one. */
  private authenticateDurationMs?: number;

  protected clients: Record<string, ITCPSocketClient<SocketClientType>>;
  protected server: SocketServerType;

  protected extraEvents: Record<
    string,
    (opts: { id: string; socket: SocketClientType; args: unknown }) => TValueOrPromise<void>
  >;

  protected createServerFn: (
    options: Partial<SocketServerOptions>,
    connectionListener: (socket: SocketClientType) => void,
  ) => SocketServerType;

  protected onServerReady?: (opts: { server: SocketServerType }) => void;
  protected onClientConnected?: (opts: { id: string; socket: SocketClientType }) => void;
  protected onClientData?: (opts: {
    id: string;
    socket: SocketClientType;
    data: Buffer | string;
  }) => void;

  protected onClientClose?: (opts: { id: string; socket: SocketClientType }) => void;
  protected onClientError?: (opts: { id: string; socket: SocketClientType; error: Error }) => void;
  protected onServerError?: (opts: { server: SocketServerType; error: Error }) => void;

  constructor(
    opts: ITCPSocketServerOptions<SocketServerOptions, SocketServerType, SocketClientType>,
  ) {
    super({
      scope: opts.scope ?? opts.identifier ?? BaseNetworkTCPServer.name,
      identifier: opts.identifier,
    });

    // No prototype: `getClient({ id: 'constructor' })` must find nothing, not `Object`.
    this.clients = Object.create(null);

    this.serverOptions = opts.serverOptions;
    this.listenOptions = opts.listenOptions;
    this.authenticateOptions = opts.authenticateOptions;

    const { required, duration } = this.authenticateOptions;

    if (duration) {
      this.authenticateDurationMs = DurationMultipliers.requireMilliseconds({
        duration,
        name: 'authenticateOptions.duration',
      });
    }

    if (required && !this.authenticateDurationMs) {
      throw getError({
        message:
          'TCP Server | Invalid authenticate duration | Required duration for authenticateOptions',
      });
    }

    this.extraEvents = opts.extraEvents ?? {};

    this.createServerFn = opts.createServerFn;

    this.onServerReady = opts.onServerReady;
    this.onClientConnected = opts.onClientConnected;
    this.onClientData = opts.onClientData;
    this.onClientClose = opts.onClientClose;
    this.onClientError = opts.onClientError;
    this.onServerError = opts.onServerError;

    this.configure();
  }

  // Hooks run inside socket event listeners: a synchronous throw there is an uncaught exception that kills the process and skips the client-registry cleanup that follows it.
  protected invokeHook(opts: { scope: string; execution: () => void }) {
    const { scope, execution } = opts;

    try {
      execution();
    } catch (error) {
      this.logger.for(scope).error('Hook execution FAILED | Error: %s', error);
    }
  }

  configure() {
    this.server = this.createServerFn(this.serverOptions, (socket) => {
      ExecutionFrames.root({
        task: () => {
          return this.onNewConnection({ socket });
        },
      });
    });

    // Without this listener a failed listen - a port already in use is the commonest boot failure there is - emits an unhandled 'error' event, which takes the whole process down with it.
    this.server.on(
      'error',
      ExecutionFrames.listener({
        handler: (error: Error) => {
          this.logger
            .for(this.configure.name)
            .error('TCP Socket Server error | Options: %j | Error: %s', this.listenOptions, error);

          this.invokeHook({
            scope: this.configure.name,
            execution: () => {
              this.onServerError?.({ server: this.server, error });
            },
          });
        },
      }),
    );

    this.server.listen(
      this.listenOptions,
      ExecutionFrames.listener({
        handler: () => {
          this.logger
            .for(this.configure.name)
            .info('TCP Socket Server is now listening | Options: %j', this.listenOptions);

          this.invokeHook({
            scope: this.configure.name,
            execution: () => {
              this.onServerReady?.({ server: this.server });
            },
          });
        },
      }),
    );
  }

  onNewConnection(opts: { socket: SocketClientType }) {
    const { socket } = opts;

    const id = UUIDHelper.getInstance().v4();

    socket.on(
      'data',
      ExecutionFrames.listener({
        handler: (data: Buffer | string) => {
          this.invokeHook({
            scope: 'onClientData',
            execution: () => {
              this.onClientData?.({ id, socket, data });
            },
          });
        },
      }),
    );

    socket.on(
      'error',
      ExecutionFrames.listener({
        handler: (error: Error) => {
          this.logger.for('onClientConnect').error('Socket Error | ID: %s | Error: %s', id, error);

          this.invokeHook({
            scope: 'onClientError',
            execution: () => {
              this.onClientError?.({ id, socket, error });
            },
          });

          socket.end();
        },
      }),
    );

    socket.on(
      'close',
      ExecutionFrames.listener({
        handler: (hasError: boolean) => {
          this.logger
            .for('onClientConnect')
            .info('Socket Closed | ID: %s | hasError: %s', id, hasError);

          this.invokeHook({
            scope: 'onClientClose',
            execution: () => {
              this.onClientClose?.({ id, socket });
            },
          });

          const authenticateTimeout = this.getClient({ id })?.storage?.authenticateTimeout;

          if (authenticateTimeout) {
            clearTimeout(authenticateTimeout);
          }

          // `delete`, not `omit`: omit rebuilds the WHOLE registry per disconnect, so a disconnect
          // storm is O(n^2) - measured at 5000 clients, 2.3s of drain with a 2.2s worst-case stall.
          delete this.clients[id];
        },
      }),
    );

    for (const extraEvent in this.extraEvents) {
      socket.on(
        extraEvent,
        ExecutionFrames.listener({
          handler: (args) => {
            Execution.fireAndForget({
              logger: this.logger,
              scope: 'onClientConnect',
              // The async wrapper turns a SYNCHRONOUS throw from the handler into a rejection; calling it bare would throw out of this listener as an uncaught exception.
              execution: (async () => {
                return this.extraEvents[extraEvent]({ id, socket, args });
              })(),
            });
          },
        }),
      );
    }

    this.clients[id] = {
      id,
      socket,
      state: this.authenticateOptions.required
        ? TCPClientStates.UNAUTHORIZED
        : TCPClientStates.AUTHENTICATED,
      subscriptions: new Set([]),
      storage: {
        connectedAt: new Date(),
        authenticatedAt: this.authenticateOptions.required ? null : new Date(),
      },
    };

    this.logger
      .for('onClientConnect')
      .info(
        'New TCP SocketClient | Client: %s | authenticateOptions: %s %s',
        `${id} - ${socket.remoteAddress} - ${socket.remotePort} - ${socket.remoteFamily}`,
        this.authenticateOptions.required,
        this.authenticateDurationMs,
      );

    this.invokeHook({
      scope: 'onClientConnected',
      execution: () => {
        this.onClientConnected?.({ id, socket });
      },
    });

    if (
      this.authenticateOptions.required &&
      this.authenticateDurationMs &&
      this.authenticateDurationMs > 0
    ) {
      const authenticateTimeout = setTimeout(
        ExecutionFrames.listener({
          handler: () => {
            const client = this.getClient({ id });

            if (!client) {
              return;
            }

            client.storage.authenticateTimeout = null;

            if (client.state === TCPClientStates.AUTHENTICATED) {
              return;
            }

            this.emit({ clientId: id, payload: 'Unauthorized Client' });
            client.socket.end();
          },
        }),
        this.authenticateDurationMs,
      );

      const client = this.getClient({ id });

      if (!client) {
        clearTimeout(authenticateTimeout);

        return;
      }

      client.storage.authenticateTimeout = authenticateTimeout;
    }
  }

  getClients() {
    return this.clients;
  }

  getClient(opts: { id: string }) {
    return this.clients?.[opts.id];
  }

  getServer() {
    return this.server;
  }

  /** Clears timers and destroys all client sockets before closing the listener - `server.close()` alone never settles while a socket stays attached. Idempotent; safe if never listened. */
  async shutdown(): Promise<void> {
    const clientsValues = Object.values(this.clients);

    for (const client of clientsValues) {
      const { authenticateTimeout } = client.storage;

      if (authenticateTimeout) {
        clearTimeout(authenticateTimeout);
        client.storage.authenticateTimeout = null;
      }

      client.socket.destroy();
    }

    this.clients = Object.create(null);

    const server = this.server;

    if (!server) {
      return;
    }

    // Not guarded on `listening`: listen() is async (DNS lookup), so a shutdown() racing startup could skip close() and leave the server bound forever; close() on a never-listened server just logs ERR_SERVER_NOT_RUNNING below.

    await new Promise<void>((resolve) => {
      server.close((error) => {
        if (error) {
          this.logger.for(this.shutdown.name).error('Failed to close server | Error: %s', error);
        }

        resolve();
      });
    });

    this.logger.for(this.shutdown.name).info('Server closed | Identifier: %s', this.identifier);
  }

  doAuthenticate(opts: { id: string; state: TTCPClientState }) {
    const { id, state } = opts;

    const client = this.getClient({ id });

    if (!client) {
      this.logger.for('authenticateClient').error('Client NOT FOUND | ID: %s', id);

      return;
    }

    client.state = state;

    switch (state) {
      case TCPClientStates.UNAUTHORIZED:
      case TCPClientStates.AUTHENTICATING: {
        client.storage.authenticatedAt = null;
        break;
      }
      case TCPClientStates.AUTHENTICATED: {
        client.storage.authenticatedAt = new Date();

        if (client.storage.authenticateTimeout) {
          clearTimeout(client.storage.authenticateTimeout);
          client.storage.authenticateTimeout = null;
        }

        break;
      }
      default: {
        break;
      }
    }
  }

  emit(opts: { clientId: string; payload: Buffer | string }) {
    const { clientId, payload } = opts;
    const client = this.getClient({ id: clientId });

    if (!client) {
      this.logger.for(this.emit.name).error('Client NOT FOUND | ID: %s', clientId);

      return;
    }

    const { socket } = client;

    if (!socket.writable) {
      this.logger.for(this.emit.name).error('Client NOT WRITABLE | ID: %s', clientId);

      return;
    }

    if (!payload?.length) {
      this.logger
        .for(this.emit.name)
        .info(
          '[%s] Client %s | Invalid payload to write to TCP Socket!',
          this.identifier,
          clientId,
        );

      return;
    }

    socket.write(payload);
  }
}
