import { DurationMultipliers, type IDuration } from '#src/common/constants/duration';
import { SizeMultipliers } from '#src/common/constants/size';
import { getError } from '#src/modules/error/index';
import { Parser } from '#src/modules/parser/index';
import { HTTP } from '#src/common/constants/index';
import { Execution, ExecutionFrames } from '#src/modules/execution/index';
import type {
  ConsumerGroupJoinPayload,
  ConsumerGroupLeavePayload,
  ConsumerGroupRebalancePayload,
  ConsumerHeartbeatErrorPayload,
  MessagesStream,
  Offsets,
} from '@platformatic/kafka';
import { Consumer } from '@platformatic/kafka';
import { QueueHook } from '../../common/index.ts';
import { BaseKafkaHelper } from '../base.ts';
import {
  KafkaBrokersDownReasons,
  KafkaClientEvents,
  KafkaDefaults,
  KafkaHealthStatuses,
  type TKafkaBrokersDownReason,
} from '../common/constants.ts';
import type {
  IKafkaConsumeStartOptions,
  IKafkaConsumerOptions,
  TKafkaGroupJoinCallback,
  TKafkaGroupLeaveCallback,
  TKafkaGroupRebalanceCallback,
  TKafkaHeartbeatErrorCallback,
  TKafkaLagCallback,
  TKafkaLagErrorCallback,
  TKafkaMessageCallback,
  TKafkaMessageDoneCallback,
  TKafkaMessageErrorCallback,
  TKafkaReconnectErrorCallback,
  TKafkaStreamErrorCallback,
} from '../common/types/index.ts';

/**
 * Wrapper around `@platformatic/kafka` Consumer with lifecycle management, health tracking, graceful shutdown, message callbacks, and lag monitoring.
 *
 * Every member below is `protected`, not `private`, so a consumer extends this class instead of forking it. That visibility is not a stable contract between minor versions.
 */
export class KafkaConsumerHelper<
  KeyType = string,
  ValueType = string,
  HeaderKeyType = string,
  HeaderValueType = string,
> extends BaseKafkaHelper<Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType>> {
  protected stream: MessagesStream<KeyType, ValueType, HeaderKeyType, HeaderValueType> | null =
    null;

  protected consumeLoop: Promise<void> | null = null;
  protected consumeStartOptions: IKafkaConsumeStartOptions | null = null;
  protected lagMonitoringActive = false;
  protected lagMonitoringOptions: { topics: string[]; interval: IDuration } | null = null;
  protected sessionLikelyStale = false;

  protected readonly onMessage?: TKafkaMessageCallback<
    KeyType,
    ValueType,
    HeaderKeyType,
    HeaderValueType
  >;

  protected readonly onMessageDone?: TKafkaMessageDoneCallback<
    KeyType,
    ValueType,
    HeaderKeyType,
    HeaderValueType
  >;

  protected readonly onMessageError?: TKafkaMessageErrorCallback<
    KeyType,
    ValueType,
    HeaderKeyType,
    HeaderValueType
  >;

  protected readonly onStreamError?: TKafkaStreamErrorCallback;
  protected readonly onReconnectError?: TKafkaReconnectErrorCallback;

  protected readonly onGroupJoin?: TKafkaGroupJoinCallback;
  protected readonly onGroupLeave?: TKafkaGroupLeaveCallback;
  protected readonly onGroupRebalance?: TKafkaGroupRebalanceCallback;
  protected readonly onHeartbeatError?: TKafkaHeartbeatErrorCallback;

  protected readonly onLag?: TKafkaLagCallback;
  protected readonly onLagError?: TKafkaLagErrorCallback;

  protected readonly initialOptions: IKafkaConsumerOptions<
    KeyType,
    ValueType,
    HeaderKeyType,
    HeaderValueType
  >;

  constructor(opts: IKafkaConsumerOptions<KeyType, ValueType, HeaderKeyType, HeaderValueType>) {
    super({
      scope: KafkaConsumerHelper.name,
      identifier: opts.identifier ?? 'kafka-consumer',
      shutdownTimeout: opts.shutdownTimeout,
      client: KafkaConsumerHelper.buildConsumerClient(opts),
      onBrokerConnect: opts.onBrokerConnect,
      onBrokerDisconnect: opts.onBrokerDisconnect,
    });

    this.initialOptions = opts;
    this.onMessage = opts.onMessage;
    this.onMessageDone = opts.onMessageDone;
    this.onMessageError = opts.onMessageError;
    this.onStreamError = opts.onStreamError;
    this.onReconnectError = opts.onReconnectError;
    this.onGroupJoin = opts.onGroupJoin;
    this.onGroupLeave = opts.onGroupLeave;
    this.onGroupRebalance = opts.onGroupRebalance;
    this.onHeartbeatError = opts.onHeartbeatError;
    this.onLag = opts.onLag;
    this.onLagError = opts.onLagError;

    this.configureBrokerEvents();

    this.logger.info(
      '[constructor] Kafka Consumer CREATED | ClientId: %s | GroupId: %s | Brokers: %j',
      opts.clientId,
      opts.groupId,
      opts.bootstrapBrokers,
    );
  }

  static newInstance<
    KeyType = string,
    ValueType = string,
    HeaderKeyType = string,
    HeaderValueType = string,
  >(opts: IKafkaConsumerOptions<KeyType, ValueType, HeaderKeyType, HeaderValueType>) {
    return new KafkaConsumerHelper<KeyType, ValueType, HeaderKeyType, HeaderValueType>(opts);
  }

  /** The instance seam every rebuild goes through; the constructor alone uses the static factory because no instance exists yet. Override this to hand a rebuilt consumer different options or a test double. */
  protected buildClient(opts: {
    options: IKafkaConsumerOptions<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }): Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType> {
    return KafkaConsumerHelper.buildConsumerClient(opts.options);
  }

  protected static buildConsumerClient<
    KeyType = string,
    ValueType = string,
    HeaderKeyType = string,
    HeaderValueType = string,
  >(
    opts: IKafkaConsumerOptions<KeyType, ValueType, HeaderKeyType, HeaderValueType>,
  ): Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType> {
    const sessionTimeout = opts.sessionTimeout ?? KafkaDefaults.SESSION_TIMEOUT;

    return new Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType>({
      ...BaseKafkaHelper.buildConnectionOptions(opts),
      groupId: opts.groupId,
      groupInstanceId: opts.groupInstanceId,
      groupProtocol: opts.groupProtocol ?? KafkaDefaults.GROUP_PROTOCOL,
      deserializers: opts.deserializers,
      autocommit:
        typeof opts.autocommit === 'object'
          ? DurationMultipliers.requireMilliseconds({
              duration: opts.autocommit,
              name: 'autocommit',
            })
          : (opts.autocommit ?? KafkaDefaults.AUTOCOMMIT),
      sessionTimeout: DurationMultipliers.requireMilliseconds({
        duration: sessionTimeout,
        name: 'sessionTimeout',
      }),
      heartbeatInterval: DurationMultipliers.requireMilliseconds({
        duration: opts.heartbeatInterval ?? KafkaDefaults.HEARTBEAT_INTERVAL,
        name: 'heartbeatInterval',
      }),
      rebalanceTimeout: DurationMultipliers.requireMilliseconds({
        duration: opts.rebalanceTimeout ?? sessionTimeout,
        name: 'rebalanceTimeout',
      }),
      highWaterMark: opts.highWaterMark ?? KafkaDefaults.HIGH_WATER_MARK,
      minBytes: SizeMultipliers.requireBytes({
        size: opts.minSize ?? KafkaDefaults.MIN_SIZE,
        name: 'minSize',
      }),
      maxBytes: SizeMultipliers.requireBytes({
        size: opts.maxSize ?? KafkaDefaults.MAX_SIZE,
        name: 'maxSize',
      }),
      maxWaitTime: DurationMultipliers.requireMilliseconds({
        duration: opts.maxWaitTime ?? KafkaDefaults.MAX_WAIT_TIME,
        name: 'maxWaitTime',
      }),
      metadataMaxAge: DurationMultipliers.requireMilliseconds({
        duration: opts.metadataMaxAge ?? KafkaDefaults.METADATA_MAX_AGE,
        name: 'metadataMaxAge',
      }),
      registry: opts.registry,
    });
  }

  getConsumer(): Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType> {
    return this.client;
  }

  getStream(): MessagesStream<KeyType, ValueType, HeaderKeyType, HeaderValueType> | null {
    return this.stream;
  }

  override isReady(): boolean {
    return this.healthStatus === KafkaHealthStatuses.CONNECTED && this.client.isActive();
  }

  async start(opts: IKafkaConsumeStartOptions): Promise<void> {
    if (this.stream) {
      this.logger.warn('[start] Consumer already started, ignoring duplicate start call');

      return;
    }

    this.logger.info('[start] Starting consumer | Topics: %j', opts.topics);

    this.consumeStartOptions = opts;
    const result = await this.client.consume({
      topics: opts.topics,
      mode: opts.mode ?? KafkaDefaults.CONSUME_MODE,
      fallbackMode: opts.fallbackMode ?? KafkaDefaults.CONSUME_FALLBACK_MODE,
    });

    // Closed while the first consume() was in flight: no loop starts on a closed consumer.
    if (!this.consumeStartOptions) {
      await this.discardLateStream({ stream: result });

      return;
    }

    this.stream = result;

    // Successful consume() means we're freshly joined to the group; clear any stale-session flag set during initial broker negotiation (e.g. a transient BROKER_DISCONNECT during bootstrap).
    this.sessionLikelyStale = false;

    // Always attached, hook or not: a stream 'error' with ZERO listeners is rethrown by EventEmitter as an uncaught exception, so a pull-style consumer (start() + getStream(), no onMessage/onMessageError) would take the whole process down on the first broker drop.
    const startedStream = this.stream;
    startedStream.on(KafkaClientEvents.STREAM_ERROR, (streamError: Error) => {
      this.logger.for('start').error('Kafka stream ERROR | Error: %s', streamError);
      this.reportStreamError({ error: streamError, scope: 'start', stream: startedStream });
    });

    if (this.onMessage) {
      const reconnectDelay = opts.reconnectDelay ?? KafkaDefaults.RECONNECT_DELAY;
      // Refuse a bad delay here, at start, rather than in the middle of a later reconnect.
      DurationMultipliers.requireMilliseconds({ duration: reconnectDelay, name: 'reconnectDelay' });

      const loop = this.startConsumeLoop({
        messageHandler: this.onMessage,
        doneHandler: this.onMessageDone,
        errorHandler: this.onMessageError,
        reconnectDelay,
        maxReconnectAttempts: opts.maxReconnectAttempts ?? KafkaDefaults.MAX_RECONNECT_ATTEMPTS,
      }).finally(() => {
        // A finished loop (exhausted reconnects or shutdown) no longer reports stream errors; the listeners take over.
        if (this.consumeLoop === loop) {
          this.consumeLoop = null;
        }
      });
      this.consumeLoop = loop;
    }

    this.logger.info('[start] Consumer started | Topics: %j', opts.topics);
  }

  startLagMonitoring(opts: { topics: string[]; interval?: IDuration }): void {
    if (this.lagMonitoringActive) {
      this.logger.warn(
        '[startLagMonitoring] Lag monitoring already active, ignoring duplicate call',
      );

      return;
    }

    const interval = opts.interval ?? KafkaDefaults.LAG_MONITOR_INTERVAL;
    const intervalMs = DurationMultipliers.requireMilliseconds({
      duration: interval,
      name: 'interval',
    });
    this.client.startLagMonitoring({ topics: opts.topics }, intervalMs);
    this.lagMonitoringActive = true;
    this.lagMonitoringOptions = { topics: opts.topics, interval };

    this.logger.info(
      '[startLagMonitoring] Lag monitoring STARTED | Topics: %j | Interval: %dms',
      opts.topics,
      intervalMs,
    );
  }

  stopLagMonitoring(): void {
    if (!this.lagMonitoringActive) {
      return;
    }

    this.client.stopLagMonitoring();
    this.lagMonitoringActive = false;
    this.lagMonitoringOptions = null;

    this.logger.info('[stopLagMonitoring] Lag monitoring STOPPED');
  }

  protected override closeClient(): Promise<void> {
    return this.client.close(true);
  }

  /** The client close, bounded by `shutdownTimeout`: a client that is still dialing a broker that never answers would otherwise hold `close()` for the driver's own connect timeout. Only the timeout is logged; a failure of the close itself still rejects. */
  private async closeClientWithinTimeout(): Promise<void> {
    try {
      await this.gracefulCloseClient();
    } catch (error) {
      if (
        !(
          error instanceof Error &&
          'statusCode' in error &&
          error.statusCode === HTTP.ResultCodes.RS_5.GatewayTimeout
        )
      ) {
        throw error;
      }

      this.logger.warn(
        '[close] Client close timed out, the driver finishes it in the background | Error: %s',
        error.message,
      );
    }
  }

  /**
   * Graceful: at most one `shutdownTimeout` to end the stream, the consume loop and the client; only if that runs out, at most
   * one more to force the client closed. Force: the client close, which closes its streams, waits at most one `shutdownTimeout`;
   * it does not wait for the consume loop or for a `consume()` call still in flight.
   */
  async close(opts?: { isForce?: boolean }): Promise<void> {
    const force = opts?.isForce ?? false;

    this.stopLagMonitoring();

    if (force) {
      await this.closeStream({ isForce: true });
      await this.closeClientWithinTimeout();
    } else {
      try {
        await Execution.withTimeout({
          call: async () => {
            await this.closeStream({ isForce: false });
            await this.closeClient();
          },
          timeout: this.shutdownTimeout,
          message: '[close] Shutdown timed out',
        });
      } catch (error) {
        this.logger.warn('[close] Graceful shutdown timed out, forcing close | Error: %s', error);
        await this.closeClientWithinTimeout();
      }
    }

    this.resetHealthState();
    this.logger.info('[close] Consumer closed | Force: %s', force);
  }

  protected async startConsumeLoop(opts: {
    messageHandler: TKafkaMessageCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
    doneHandler?: TKafkaMessageDoneCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
    errorHandler?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
    reconnectDelay: IDuration;
    maxReconnectAttempts: number;
  }): Promise<void> {
    const { messageHandler, doneHandler, errorHandler, reconnectDelay, maxReconnectAttempts } =
      opts;

    const messages = this.consumeMessages({
      reconnectDelay,
      maxReconnectAttempts,
      errorHandler,
    });

    const handle = async (message: Parameters<typeof messageHandler>[0]['message']) => {
      try {
        await messageHandler({ message });
        await doneHandler?.({ message });
      } catch (error) {
        const normalizedError = Parser.toError({ error });
        this.logger.error(
          '[startConsumeLoop] Message processing error: %s',
          normalizedError.message,
        );
        QueueHook.invoke({
          logger: this.logger,
          scope: 'startConsumeLoop',
          execution: () => {
            return errorHandler?.({ error: normalizedError, message });
          },
        });
      }
    };

    // The loop lives as long as the consumer, in the frame of whoever started it: each message starts from nothing.
    for await (const message of messages) {
      await ExecutionFrames.root({
        task: () => {
          return handle(message);
        },
      });
    }
  }

  protected async *consumeMessages(opts: {
    reconnectDelay: IDuration;
    maxReconnectAttempts: number;
    errorHandler?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }) {
    const { reconnectDelay, maxReconnectAttempts, errorHandler } = opts;
    let consecutiveErrors = 0;

    while (true) {
      if (this.stream) {
        yield* this.drainStream({ errorHandler });
      }

      if (!this.consumeStartOptions) {
        this.logger.info('[consumeMessages] Shutdown requested, exiting consume loop');

        return;
      }

      consecutiveErrors++;

      if (consecutiveErrors > maxReconnectAttempts) {
        this.logger.error(
          '[consumeMessages] All %d reconnect attempts exhausted | Topics: %j',
          maxReconnectAttempts,
          this.consumeStartOptions?.topics,
        );

        return;
      }

      await this.attemptReconnect({
        attempt: consecutiveErrors,
        maxAttempts: maxReconnectAttempts,
        delay: reconnectDelay,
        errorHandler,
      });

      if (!this.consumeStartOptions) {
        this.logger.info(
          '[consumeMessages] Shutdown requested during reconnect, exiting consume loop',
        );

        return;
      }

      if (this.stream) {
        consecutiveErrors = 0;
      }
    }
  }

  /** Silent only while the consume loop is alive AND the erroring stream is the one it drains - the iterator then reports the same error once. A dead or replaced stream, or pull mode, reports here. */
  protected reportStreamError(opts: { error: Error; scope: string; stream: unknown }): void {
    if (!this.consumeStartOptions || (this.consumeLoop && this.stream === opts.stream)) {
      return;
    }

    QueueHook.invoke({
      logger: this.logger,
      scope: opts.scope,
      execution: () => {
        return ExecutionFrames.root({
          task: () => {
            return this.onStreamError
              ? this.onStreamError({ error: opts.error })
              : this.onMessageError?.({ error: opts.error });
          },
        });
      },
    });
  }

  protected async *drainStream(opts: {
    errorHandler?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }) {
    this.logger.debug('[drainStream] Consuming | Topics: %j', this.consumeStartOptions?.topics);

    try {
      yield* this.stream!;
      this.logger.warn(
        '[drainStream] Stream ended normally | Topics: %j',
        this.consumeStartOptions?.topics,
      );
    } catch (error) {
      const normalizedError = Parser.toError({ error });
      this.logger.error(
        '[drainStream] Stream error: %s | Topics: %j',
        normalizedError.message,
        this.consumeStartOptions?.topics,
      );

      // After close() the error is only logged: nobody is left to hear the hook.
      if (this.consumeStartOptions) {
        QueueHook.invoke({
          logger: this.logger,
          scope: 'drainStream',
          execution: () => {
            return ExecutionFrames.root({
              task: () => {
                return this.onStreamError
                  ? this.onStreamError({ error: normalizedError })
                  : opts.errorHandler?.({ error: normalizedError });
              },
            });
          },
        });
      }
    }

    this.destroyDeadStream();
  }

  protected async attemptReconnect(opts: {
    attempt: number;
    maxAttempts: number;
    delay: IDuration;
    errorHandler?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }): Promise<void> {
    const { attempt, maxAttempts, delay, errorHandler } = opts;
    const delayMs = DurationMultipliers.requireMilliseconds({
      duration: delay,
      name: 'reconnectDelay',
    });

    this.logger.info(
      '[attemptReconnect] Reconnecting %d/%d in %dms | Topics: %j | ConnectedBrokers: %d',
      attempt,
      maxAttempts,
      delayMs,
      this.consumeStartOptions?.topics,
      this.getConnectedBrokerCount(),
    );
    await Execution.sleep({ duration: delay });

    if (!this.consumeStartOptions) {
      return;
    }

    const shouldRebuildClient = this.sessionLikelyStale;

    if (shouldRebuildClient) {
      this.logger.warn(
        '[attemptReconnect] Session stale flag is set, will rebuild client | Attempt: %d',
        attempt,
      );
    }

    if (shouldRebuildClient) {
      try {
        await this.rebuildClient();
        this.sessionLikelyStale = false;
      } catch (error) {
        const normalizedError = Parser.toError({ error });
        this.logger.error(
          '[attemptReconnect] Client rebuild failed (%d/%d): %s | Topics: %j',
          attempt,
          maxAttempts,
          normalizedError.message,
          this.consumeStartOptions?.topics,
        );
        this.reportReconnectError({ error: normalizedError, attempt, maxAttempts, errorHandler });

        return;
      }
    }

    // Shut down during the rebuild: nothing is left to reconnect.
    if (!this.consumeStartOptions) {
      return;
    }

    try {
      const result = await this.client.consume({
        topics: this.consumeStartOptions.topics,
        mode: this.consumeStartOptions.mode ?? KafkaDefaults.CONSUME_MODE,
        fallbackMode: this.consumeStartOptions.fallbackMode ?? KafkaDefaults.CONSUME_FALLBACK_MODE,
      });

      if (!this.consumeStartOptions) {
        await this.discardLateStream({ stream: result });

        return;
      }

      this.stream = result;

      // Always attached, hook or not, like the listener in start(): a stream 'error' with ZERO listeners is rethrown by EventEmitter and takes the process down.
      const reconnectedStream = this.stream;
      reconnectedStream.on(KafkaClientEvents.STREAM_ERROR, (streamError: Error) => {
        this.logger.for('attemptReconnect').error('Kafka stream ERROR | Error: %s', streamError);
        this.reportStreamError({
          error: streamError,
          scope: 'attemptReconnect',
          stream: reconnectedStream,
        });
      });

      this.sessionLikelyStale = false;

      this.logger.info(
        '[attemptReconnect] Reconnected successfully | Topics: %j | Attempt: %d | Rebuilt: %s',
        this.consumeStartOptions.topics,
        attempt,
        shouldRebuildClient,
      );
    } catch (error) {
      const normalizedError = Parser.toError({ error });
      this.logger.error(
        '[attemptReconnect] Failed (%d/%d): %s | Topics: %j | ConnectedBrokers: %d',
        attempt,
        maxAttempts,
        normalizedError.message,
        this.consumeStartOptions?.topics,
        this.getConnectedBrokerCount(),
      );
      this.reportReconnectError({ error: normalizedError, attempt, maxAttempts, errorHandler });
    }
  }

  /** A stream `consume()` handed over after `close()`: nobody owns it, so it is closed here. The error listener goes on first, because the driver's `close()` of an already ended stream attaches none and a late failure would take the process down. */
  private async discardLateStream(opts: {
    stream: MessagesStream<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }): Promise<void> {
    const { stream } = opts;
    stream.on(KafkaClientEvents.STREAM_ERROR, (error: Error) => {
      this.logger.warn('[discardLateStream] Late stream error: %s', error.message);
    });

    try {
      await stream.close();
    } catch (error) {
      this.logger.warn(
        '[discardLateStream] Error closing late stream: %s',
        Parser.toError({ error }).message,
      );
    }
  }

  /** Tells the user's hook that a reconnect failed. After `close()` nobody is left to tell: the log line is the report. */
  private reportReconnectError(opts: {
    error: Error;
    attempt: number;
    maxAttempts: number;
    errorHandler?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }): void {
    const { error, attempt, maxAttempts, errorHandler } = opts;

    if (!this.consumeStartOptions) {
      return;
    }

    QueueHook.invoke({
      logger: this.logger,
      scope: 'attemptReconnect',
      execution: () => {
        return ExecutionFrames.root({
          task: () => {
            return this.onReconnectError
              ? this.onReconnectError({ error, attempt, maxAttempts })
              : errorHandler?.({ error });
          },
        });
      },
    });
  }

  protected async rebuildClient(): Promise<void> {
    this.logger.warn(
      '[rebuildClient] All brokers were disconnected; rebuilding @platformatic/kafka ' +
        'Consumer to force a clean group rejoin (cached session state is stale)',
    );

    const oldClient = this.client;
    const newClient = this.buildClient({ options: this.initialOptions });

    this.swapClient(newClient);

    if (this.lagMonitoringOptions) {
      const opts = this.lagMonitoringOptions;
      this.lagMonitoringActive = false; // reset so startLagMonitoring won't refuse

      try {
        this.startLagMonitoring(opts);
        this.logger.info(
          '[rebuildClient] Lag monitoring re-armed on new client | Topics: %j',
          opts.topics,
        );
      } catch (error) {
        this.logger.warn(
          '[rebuildClient] Failed to restart lag monitoring on new client | Error: %s',
          Parser.toError({ error }).message,
        );
      }
    }

    this.closeOldClient({ client: oldClient }).catch((error) => {
      this.logger.warn(
        '[rebuildClient] background close of old client failed (ignored) | Error: %s',
        Parser.toError({ error }).message,
      );
    });
  }

  /** Force-closes the client a rebuild replaced, and rejects when that takes longer than `shutdownTimeout`. */
  protected closeOldClient(opts: {
    client: Consumer<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  }): Promise<void> {
    return Execution.withTimeout({
      call: () => {
        return opts.client.close(true);
      },
      timeout: this.shutdownTimeout,
      message: '[closeOldClient] Timed out',
    });
  }

  protected handleAllBrokersDown(reason: TKafkaBrokersDownReason): void {
    if (this.getConnectedBrokerCount() !== 0) {
      return;
    }

    this.sessionLikelyStale = true;

    if (this.stream) {
      this.logger.warn(
        '[configureBrokerEvents] All brokers %s, destroying stream to trigger reconnect',
        reason,
      );
      this.destroyDeadStream();
    }
  }

  protected destroyDeadStream(): void {
    this.stream?.destroy(getError({ message: '[destroyDeadStream] All brokers disconnected' }));
    this.stream = null;
  }

  /** Ends the stream and the loop. Graceful waits for the loop; force does not. The loop's late end is caught either way. */
  protected async closeStream(opts: { isForce: boolean }): Promise<void> {
    const stream = this.stream;
    const loop = this.consumeLoop;
    this.stream = null;
    this.consumeStartOptions = null;
    this.consumeLoop = null;

    const ended = loop?.catch((error) => {
      this.logger.warn(
        '[closeStream] Consume loop ended with an error | Error: %s',
        Parser.toError({ error }).message,
      );
    });

    // Force leaves the stream to `client.close(true)`, which closes every stream of the client once: a second `stream.close()` here
    // would take the driver's "already closing" path and shut the connections before pending offsets are committed.
    if (opts.isForce) {
      return;
    }

    // `close()` commits pending offsets and ends the iteration without an error, so no hook reports it.
    try {
      await stream?.close();
    } catch (error) {
      this.logger.warn('[closeStream] Error closing stream: %s', Parser.toError({ error }).message);
    }

    await ended;
  }

  protected override unconfigureBrokerEvents(): void {
    super.unconfigureBrokerEvents();
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_GROUP_JOIN);
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_GROUP_LEAVE);
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_GROUP_REBALANCE);
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_HEARTBEAT_ERROR);
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_LAG);
    this.client.removeAllListeners(KafkaClientEvents.CONSUMER_LAG_ERROR);
  }

  protected override configureBrokerEvents(): void {
    super.configureBrokerEvents();

    this.client.on(KafkaClientEvents.BROKER_DISCONNECT, () => {
      this.handleAllBrokersDown(KafkaBrokersDownReasons.DISCONNECTED);
    });
    this.client.on(KafkaClientEvents.BROKER_FAILED, () => {
      this.handleAllBrokersDown(KafkaBrokersDownReasons.FAILED);
    });

    this.client.on(KafkaClientEvents.CONSUMER_GROUP_JOIN, (payload: ConsumerGroupJoinPayload) => {
      this.logger.info(
        '[configureConsumerEvents] Group JOINED | GroupId: %s | MemberId: %s | GenerationId: %d',
        payload.groupId,
        payload.memberId,
        payload.generationId,
      );
      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerEvents',
        execution: () => {
          return this.onGroupJoin?.({
            groupId: payload.groupId,
            memberId: payload.memberId,
            generationId: payload.generationId,
          });
        },
      });
    });

    this.client.on(KafkaClientEvents.CONSUMER_GROUP_LEAVE, (payload: ConsumerGroupLeavePayload) => {
      this.logger.info(
        '[configureConsumerEvents] Group LEFT | GroupId: %s | MemberId: %s',
        payload.groupId,
        payload.memberId,
      );
      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerEvents',
        execution: () => {
          return this.onGroupLeave?.({
            groupId: payload.groupId,
            memberId: payload.memberId,
          });
        },
      });
    });

    this.client.on(
      KafkaClientEvents.CONSUMER_GROUP_REBALANCE,
      (payload: ConsumerGroupRebalancePayload) => {
        this.logger.info(
          '[configureConsumerEvents] Group REBALANCE | GroupId: %s',
          payload.groupId,
        );
        QueueHook.invoke({
          logger: this.logger,
          scope: 'configureBrokerEvents',
          execution: () => {
            return this.onGroupRebalance?.({ groupId: payload.groupId });
          },
        });
      },
    );

    this.client.on(
      KafkaClientEvents.CONSUMER_HEARTBEAT_ERROR,
      (payload: ConsumerHeartbeatErrorPayload) => {
        this.logger.error(
          '[configureConsumerEvents] Heartbeat ERROR | GroupId: %s | MemberId: %s | Error: %s',
          payload.groupId,
          payload.memberId,
          payload.error,
        );
        QueueHook.invoke({
          logger: this.logger,
          scope: 'configureBrokerEvents',
          execution: () => {
            return this.onHeartbeatError?.({
              error: payload.error,
              groupId: payload.groupId,
              memberId: payload.memberId,
            });
          },
        });
      },
    );

    this.client.on(KafkaClientEvents.CONSUMER_LAG, (lag: Offsets) => {
      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerEvents',
        execution: () => {
          return this.onLag?.({ lag });
        },
      });
    });

    this.client.on(KafkaClientEvents.CONSUMER_LAG_ERROR, (error: Error) => {
      this.logger.error('[configureConsumerEvents] Lag monitoring ERROR: %s', error);
      QueueHook.invoke({
        logger: this.logger,
        scope: 'configureBrokerEvents',
        execution: () => {
          return this.onLagError?.({ error });
        },
      });
    });
  }
}
