import { DurationMultipliers, type IDuration } from '#src/common/constants/duration';
import { BaseHelper } from '#src/modules/base';
import { getError } from '#src/modules/error/index';
import { Execution } from '#src/modules/execution/index';
import type { Base, BaseOptions, ConnectionPoolEventPayload } from '@platformatic/kafka';
import { QueueHook } from '../common/index.ts';
import {
  KafkaClientEvents,
  KafkaDefaults,
  KafkaHealthStatuses,
  type TKafkaHealthStatus,
} from './common/constants.ts';
import type { IKafkaConnectionOptions, TKafkaBrokerEventCallback } from './common/types/index.ts';

/** Options shared by the Kafka helpers. */
export interface IKafkaBaseOptions<TClient extends Base<BaseOptions>> {
  scope: string;
  identifier: string;
  client: TClient;
  /**
   * Time the helper waits for in-flight work on shutdown.
   * @default KafkaDefaults.SHUTDOWN_TIMEOUT
   */
  shutdownTimeout?: IDuration;
  onBrokerConnect?: TKafkaBrokerEventCallback;
  onBrokerDisconnect?: TKafkaBrokerEventCallback;
}

/**
 * Shared health tracking and broker event wiring for all Kafka helpers (producer, consumer, admin); `TClient` is the platformatic client type, passed by subclasses via `super({ client })`.
 *
 * Every member below is `protected`, not `private`, so a producer, consumer, or admin helper can extend this class instead of forking it. That visibility is not a stable contract between minor versions.
 */
export abstract class BaseKafkaHelper<TClient extends Base<BaseOptions>> extends BaseHelper {
  /** The longest delay a timer takes; a larger one fires at once. */
  private static readonly MAX_SHUTDOWN_TIMEOUT_MS = 2_147_483_647;

  protected client: TClient;
  protected readonly shutdownTimeout: IDuration;

  protected healthStatus: TKafkaHealthStatus = KafkaHealthStatuses.UNKNOWN;

  /** Per-broker connection state. Key = "host:port" */
  protected readonly connectedBrokers = new Set<string>();

  protected readonly onBrokerConnect?: TKafkaBrokerEventCallback;
  protected readonly onBrokerDisconnect?: TKafkaBrokerEventCallback;

  constructor(opts: IKafkaBaseOptions<TClient>) {
    super({ scope: opts.scope, identifier: opts.identifier });
    this.client = opts.client;
    this.shutdownTimeout = opts.shutdownTimeout ?? KafkaDefaults.SHUTDOWN_TIMEOUT;
    const shutdownTimeoutMs = DurationMultipliers.requireMilliseconds({
      duration: this.shutdownTimeout,
      name: `${opts.scope}.shutdownTimeout`,
    });
    const largest = BaseKafkaHelper.MAX_SHUTDOWN_TIMEOUT_MS;

    const isTakenByATimer =
      Number.isFinite(shutdownTimeoutMs) && shutdownTimeoutMs > 0 && shutdownTimeoutMs <= largest;

    if (!isTakenByATimer) {
      throw getError({
        message: `[${opts.scope}] shutdownTimeout must be a positive number of milliseconds, at most ${largest} | value: ${String(shutdownTimeoutMs)}`,
      });
    }

    this.onBrokerConnect = opts.onBrokerConnect;
    this.onBrokerDisconnect = opts.onBrokerDisconnect;
  }

  /** The client options every Kafka helper passes on, with the retry defaults; no other key of `opts` reaches the client. */
  protected static buildConnectionOptions(opts: IKafkaConnectionOptions) {
    return {
      clientId: opts.clientId,
      bootstrapBrokers: opts.bootstrapBrokers,
      sasl: opts.sasl,
      tls: opts.tls,
      ssl: opts.ssl,
      connectTimeout: opts.connectTimeout
        ? DurationMultipliers.requireMilliseconds({
            duration: opts.connectTimeout,
            name: 'connectTimeout',
          })
        : undefined,
      requestTimeout: opts.requestTimeout
        ? DurationMultipliers.requireMilliseconds({
            duration: opts.requestTimeout,
            name: 'requestTimeout',
          })
        : undefined,
      retries: opts.retries ?? KafkaDefaults.RETRIES,
      retryDelay: DurationMultipliers.requireMilliseconds({
        duration: opts.retryDelay ?? KafkaDefaults.RETRY_DELAY,
        name: 'retryDelay',
      }),
    };
  }

  isHealthy(): boolean {
    return this.connectedBrokers.size > 0;
  }

  isReady(): boolean {
    return this.healthStatus === KafkaHealthStatuses.CONNECTED;
  }

  getHealthStatus(): TKafkaHealthStatus {
    return this.healthStatus;
  }

  getConnectedBrokerCount(): number {
    return this.connectedBrokers.size;
  }

  protected configureBrokerConnect() {
    this.client.on(KafkaClientEvents.BROKER_CONNECT, (payload: ConnectionPoolEventPayload) => {
      const brokerKey = `${payload.broker.host}:${payload.broker.port}`;
      this.connectedBrokers.add(brokerKey);
      this.healthStatus = KafkaHealthStatuses.CONNECTED;

      this.logger.info(
        '[configureBrokerConnect] Broker CONNECTED | Host: %s | Port: %d | Connected: %d',
        payload.broker.host,
        payload.broker.port,
        this.connectedBrokers.size,
      );

      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerConnect',
        execution: () => {
          return this.onBrokerConnect?.({ broker: payload.broker });
        },
      });
    });
  }

  protected configureBrokerDisconnect() {
    this.client.on(KafkaClientEvents.BROKER_DISCONNECT, (payload: ConnectionPoolEventPayload) => {
      const brokerKey = `${payload.broker.host}:${payload.broker.port}`;
      this.connectedBrokers.delete(brokerKey);

      if (this.connectedBrokers.size === 0) {
        this.healthStatus = KafkaHealthStatuses.DISCONNECTED;
      }

      this.logger.warn(
        '[configureBrokerDisconnect] Broker DISCONNECTED | Host: %s | Port: %d | Remaining: %d',
        payload.broker.host,
        payload.broker.port,
        this.connectedBrokers.size,
      );

      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerDisconnect',
        execution: () => {
          return this.onBrokerDisconnect?.({ broker: payload.broker });
        },
      });
    });
  }

  protected configureBrokerFailed() {
    this.client.on(KafkaClientEvents.BROKER_FAILED, (payload: ConnectionPoolEventPayload) => {
      const brokerKey = `${payload.broker.host}:${payload.broker.port}`;
      this.connectedBrokers.delete(brokerKey);

      if (this.connectedBrokers.size === 0) {
        this.healthStatus = KafkaHealthStatuses.DISCONNECTED;
      }

      this.logger.error(
        '[configureBrokerFailed] Broker connection FAILED | Host: %s | Port: %d | Remaining: %d',
        payload.broker.host,
        payload.broker.port,
        this.connectedBrokers.size,
      );
    });
  }

  protected configureBrokerEvents(): void {
    this.configureBrokerConnect();
    this.configureBrokerDisconnect();
    this.configureBrokerFailed();
  }

  protected unconfigureBrokerEvents(): void {
    this.client.removeAllListeners(KafkaClientEvents.BROKER_CONNECT);
    this.client.removeAllListeners(KafkaClientEvents.BROKER_DISCONNECT);
    this.client.removeAllListeners(KafkaClientEvents.BROKER_FAILED);
  }

  protected swapClient(newClient: TClient): void {
    this.unconfigureBrokerEvents();
    this.client = newClient;
    this.resetHealthState();
    this.configureBrokerEvents();
  }

  protected resetHealthState(): void {
    this.connectedBrokers.clear();
    this.healthStatus = KafkaHealthStatuses.DISCONNECTED;
  }

  protected closeClient(): Promise<void> {
    return this.client.close();
  }

  /** Closes through `closeClient()`, and rejects when that takes longer than `shutdownTimeout`. */
  protected gracefulCloseClient(): Promise<void> {
    return Execution.withTimeout({
      call: () => {
        return this.closeClient();
      },
      timeout: this.shutdownTimeout,
      message: '[gracefulCloseClient] Shutdown timed out',
    });
  }
}
