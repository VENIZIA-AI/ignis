import { ObjectUtility } from '@venizia/ignis-inversion';
import { RedactUtility } from '@/common/redact';
import { BaseHelper } from '@/modules/base';
import { type TValueOrPromise } from '@/common';
import {
  type TcpSocketConnectOpts as PlainConnectionOptions,
  type Socket as PlainSocketClient,
} from 'node:net';
import {
  type ConnectionOptions as TlsConnectionOptions,
  type TLSSocket as TlsSocketClient,
} from 'node:tls';
import { ExecutionFrames } from '@/modules/execution';

const DEFAULT_MAX_RETRY = 5;

/** Options of a TCP client. `createClientFn` opens the socket, so one client type serves plain and TLS. */
export interface INetworkTcpClientProps<
  SocketClientOptions extends PlainConnectionOptions | TlsConnectionOptions,
  SocketClientType extends PlainSocketClient | TlsSocketClient,
> {
  identifier: string;
  scope?: string;

  options: SocketClientOptions;
  /**
   * Retries after a close, up to `maxRetry` times.
   * @default false
   */
  reconnect?: boolean;
  /**
   * How many reconnects `reconnect` attempts.
   * @default 5
   */
  maxRetry?: number;
  /** When set, `onData` receives strings in this encoding instead of buffers. */
  encoding?: BufferEncoding;

  createClientFn: (
    options: SocketClientOptions,
    connectionListener?: () => void,
  ) => SocketClientType;

  onConnected?: (opts: { client: SocketClientType }) => TValueOrPromise<void>;
  onData?: (opts: { identifier: string; message: string | Buffer }) => TValueOrPromise<void>;
  onClosed?: (opts: { client: SocketClientType }) => void;
  onError?: (error: unknown) => void;
}

/** TCP or TLS client that opens its socket through `createClientFn`, reports connect, data, close and error to the `on*` callbacks, and reconnects when enabled. */
export class BaseNetworkTcpClient<
  SocketClientOptions extends PlainConnectionOptions | TlsConnectionOptions,
  SocketClientType extends PlainSocketClient | TlsSocketClient,
> extends BaseHelper {
  protected client?: SocketClientType | null;

  protected options: SocketClientOptions;
  protected reconnect?: boolean;
  protected retry: { maxReconnect: number; currentReconnect: number } = {
    maxReconnect: DEFAULT_MAX_RETRY,
    currentReconnect: 0,
  };

  protected reconnectTimeout?: ReturnType<typeof setTimeout> | null;
  protected encoding?: BufferEncoding;

  protected createClientFn: (
    options: SocketClientOptions,
    connectionListener?: () => void,
  ) => SocketClientType;

  protected onConnected: (opts: { client: SocketClientType }) => void;
  protected onData: (opts: { identifier: string; message: string | Buffer }) => void;
  protected onClosed?: (opts: { client: SocketClientType }) => void;
  protected onError?: (error: unknown) => void;

  constructor(opts: INetworkTcpClientProps<SocketClientOptions, SocketClientType>) {
    super({
      scope: opts.scope ?? opts.identifier ?? BaseNetworkTcpClient.name,
      identifier: opts.identifier,
    });
    this.options = opts.options;

    this.retry = {
      maxReconnect: opts.maxRetry ?? DEFAULT_MAX_RETRY,
      currentReconnect: 0,
    };

    this.createClientFn = opts.createClientFn;

    this.onConnected = opts?.onConnected ?? this.handleConnected;
    this.onData = opts?.onData ?? this.handleData;
    this.onClosed = opts?.onClosed ?? this.handleClosed;
    this.onError = opts?.onError ?? this.handleError;
    this.reconnect = opts?.reconnect ?? false;
    this.encoding = opts?.encoding;
  }

  getClient() {
    return this.client;
  }

  /** Redacts before logging - a TLS client's options ARE its private key (`key`/`cert`/`passphrase`). */
  protected getLoggableOptions(): unknown {
    return RedactUtility.redactSecrets({ value: this.options });
  }

  handleConnected() {
    this.logger
      .for(this.handleConnected.name)
      .info(
        '[%s] Connected to TCP Server | Options: %j',
        this.identifier,
        this.getLoggableOptions(),
      );
    this.retry.currentReconnect = 0;
  }

  handleData(_opts: { identifier: string; message: string | Buffer }) {}

  handleClosed() {
    this.logger
      .for(this.handleClosed.name)
      .info(
        '[%s] Closed connection TCP Server | Options: %j',
        this.identifier,
        this.getLoggableOptions(),
      );
  }

  handleError(error: unknown) {
    this.logger
      .for(this.handleError.name)
      .error(
        '[%s] Connection error | Options: %j | Error: %s',
        this.identifier,
        this.getLoggableOptions(),
        error,
      );

    if (!this.reconnect || this.retry.currentReconnect >= this.retry.maxReconnect) {
      return;
    }

    const { currentReconnect, maxReconnect } = this.retry;

    if (maxReconnect > -1 && currentReconnect >= maxReconnect) {
      this.logger
        .for(this.handleData.name)
        .info(
          'Exceeded max retry to reconnect! Max: %d | Current: %d',
          maxReconnect,
          currentReconnect,
        );

      return;
    }

    this.reconnectTimeout = setTimeout(
      ExecutionFrames.listener({
        handler: () => {
          this.client?.destroy();
          this.client = null;

          this.logger
            .for(this.handleClosed.name)
            .info(
              '[%s] Retrying to establish TCP Connection | Options: %j',
              this.identifier,
              this.getLoggableOptions(),
            );

          this.connect({ resetReconnectCounter: false });
          this.retry.currentReconnect++;
        },
      }),
      5000,
    );
  }

  connect(opts: { resetReconnectCounter: boolean }) {
    if (this.isConnected()) {
      this.logger
        .for(this.connect.name)
        .info('[%s] NetworkTcpClient is already initialized!', this.identifier);

      return;
    }

    if (ObjectUtility.isEmpty({ value: this.options })) {
      this.logger
        .for(this.connect.name)
        .info('[%s] Cannot init TCP Client with null options', this.identifier);

      return;
    }

    this.logger
      .for(this.connect.name)
      .info(
        '[%s] New network tcp client | Options: %j',
        this.identifier,
        this.getLoggableOptions(),
      );

    if (opts?.resetReconnectCounter) {
      this.retry.currentReconnect = 0;
    }

    if (this.client !== null && this.client !== undefined) {
      this.client?.destroy();
      this.client = null;
    }

    // The listeners close over THIS socket: `this.client` is nulled by disconnect() and swapped by a reconnect, so reading it back would drop the close hook - or hand it the wrong socket.
    const client = this.createClientFn(this.options, () => {
      ExecutionFrames.root({
        task: () => {
          return this.onConnected?.({ client });
        },
      });
    });

    this.client = client;

    if (this.encoding) {
      client.setEncoding(this.encoding);
    }

    client.on(
      'data',
      ExecutionFrames.listener({
        handler: (message: string | Buffer) => {
          this.onData({ identifier: this.identifier, message });
        },
      }),
    );

    client.on(
      'close',
      ExecutionFrames.listener({
        handler: () => {
          this.onClosed?.({ client });
        },
      }),
    );

    client.on(
      'error',
      ExecutionFrames.listener({
        handler: (error) => {
          this.onError?.(error);
        },
      }),
    );
  }

  disconnect() {
    if (!this.client) {
      this.logger
        .for(this.disconnect.name)
        .info('[%s] NetworkTcpClient is not initialized yet!', this.identifier);

      return;
    }

    this.client?.destroy();
    this.client = null;

    clearTimeout(this.reconnectTimeout ?? undefined);
    this.reconnectTimeout = null;
    this.logger
      .for(this.disconnect.name)
      .info('[%s] NetworkTcpClient is destroyed!', this.identifier);
  }

  forceReconnect() {
    this.disconnect();
    this.connect({ resetReconnectCounter: true });
  }

  isConnected() {
    return this.client && this.client.readyState !== 'closed';
  }

  emit(opts: { payload: Buffer | string }) {
    if (!this.client) {
      this.logger
        .for(this.emit.name)
        .info('[%s] TPC Client is not configured yet!', this.identifier);

      return;
    }

    const { payload } = opts;

    if (!payload?.length) {
      this.logger
        .for(this.emit.name)
        .info('[%s] Invalid payload to write to TCP Socket!', this.identifier);

      return;
    }

    this.client.write(payload);
  }
}
