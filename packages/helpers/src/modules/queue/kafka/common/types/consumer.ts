import type { IDuration } from '#src/common/constants/duration';
import type { ISize } from '#src/common/constants/size';
import type {
  Deserializers,
  MessagesStreamFallbackModeValue,
  MessagesStreamModeValue,
  SchemaRegistry,
} from '@platformatic/kafka';
import { type TKafkaGroupProtocol } from '../constants.ts';
import {
  type TKafkaBrokerEventCallback,
  type TKafkaGroupJoinCallback,
  type TKafkaGroupLeaveCallback,
  type TKafkaGroupRebalanceCallback,
  type TKafkaHeartbeatErrorCallback,
  type TKafkaLagCallback,
  type TKafkaLagErrorCallback,
  type TKafkaMessageCallback,
  type TKafkaMessageDoneCallback,
  type TKafkaMessageErrorCallback,
  type TKafkaReconnectErrorCallback,
  type TKafkaStreamErrorCallback,
} from './callbacks.ts';
import { type IKafkaConnectionOptions } from './connection.ts';

/** Options for the Kafka consumer helper. `groupId` is required; timeouts and intervals are `IDuration`. */
export interface IKafkaConsumerOptions<
  KeyType = string,
  ValueType = string,
  HeaderKeyType = string,
  HeaderValueType = string,
> extends IKafkaConnectionOptions {
  groupId: string;
  identifier?: string;
  deserializers?: Partial<Deserializers<KeyType, ValueType, HeaderKeyType, HeaderValueType>>;
  /**
   * Automatic offset commit: a boolean, or an `IDuration` that sets the commit interval.
   * @default KafkaDefaults.AUTOCOMMIT
   */
  autocommit?: boolean | IDuration;
  /**
   * Time without a heartbeat before the broker drops the member from the group.
   * @default KafkaDefaults.SESSION_TIMEOUT
   */
  sessionTimeout?: IDuration;
  /**
   * Time between heartbeats to the group coordinator.
   * @default KafkaDefaults.HEARTBEAT_INTERVAL
   */
  heartbeatInterval?: IDuration;
  /**
   * How long the group waits for members to rejoin on a rebalance.
   * @default the `sessionTimeout` in effect
   */
  rebalanceTimeout?: IDuration;
  /**
   * Messages the consume stream buffers before it applies backpressure.
   * @default KafkaDefaults.HIGH_WATER_MARK
   */
  highWaterMark?: number;
  /**
   * Least data a fetch waits for before it returns.
   * @default KafkaDefaults.MIN_SIZE
   */
  minSize?: ISize;
  /** Renamed `minSize`: the old key is refused. */
  minBytes?: never;
  /**
   * Most data a fetch returns.
   * @default KafkaDefaults.MAX_SIZE
   */
  maxSize?: ISize;
  /** Renamed `maxSize`: the old key is refused. */
  maxBytes?: never;
  /**
   * Time a fetch waits for `minSize` before it returns anyway.
   * @default KafkaDefaults.MAX_WAIT_TIME
   */
  maxWaitTime?: IDuration;
  /**
   * Time before the cluster metadata is refreshed.
   * @default KafkaDefaults.METADATA_MAX_AGE
   */
  metadataMaxAge?: IDuration;
  /**
   * The consumer group protocol.
   * @default KafkaDefaults.GROUP_PROTOCOL
   */
  groupProtocol?: TKafkaGroupProtocol;
  groupInstanceId?: string;
  /**
   * Time the helper waits for in-flight work on shutdown.
   * @default KafkaDefaults.SHUTDOWN_TIMEOUT
   */
  shutdownTimeout?: IDuration;
  registry?: SchemaRegistry<unknown, unknown, KeyType, ValueType, HeaderKeyType, HeaderValueType>;

  onBrokerConnect?: TKafkaBrokerEventCallback;
  onBrokerDisconnect?: TKafkaBrokerEventCallback;

  onMessage?: TKafkaMessageCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  onMessageDone?: TKafkaMessageDoneCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  onMessageError?: TKafkaMessageErrorCallback<KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  /** Stream 'error' events; falls back to `onMessageError` when unset. */
  onStreamError?: TKafkaStreamErrorCallback;
  /** Reconnect failures (client rebuild or the reconnect attempt); falls back to `onMessageError` when unset. */
  onReconnectError?: TKafkaReconnectErrorCallback;

  onGroupJoin?: TKafkaGroupJoinCallback;
  onGroupLeave?: TKafkaGroupLeaveCallback;
  onGroupRebalance?: TKafkaGroupRebalanceCallback;
  onHeartbeatError?: TKafkaHeartbeatErrorCallback;

  onLag?: TKafkaLagCallback;
  onLagError?: TKafkaLagErrorCallback;
}

/** Options for starting consumption. `reconnectDelay` is an `IDuration`. */
export interface IKafkaConsumeStartOptions {
  topics: string[];
  /**
   * Where a new consume stream starts reading.
   * @default KafkaDefaults.CONSUME_MODE
   */
  mode?: MessagesStreamModeValue;
  /**
   * Where the stream starts when `mode` finds no committed offset.
   * @default KafkaDefaults.CONSUME_FALLBACK_MODE
   */
  fallbackMode?: MessagesStreamFallbackModeValue;
  /**
   * Time between reconnect attempts.
   * @default KafkaDefaults.RECONNECT_DELAY
   */
  reconnectDelay?: IDuration;
  /** Renamed `reconnectDelay`: the old key is refused at compile time only. */
  reconnectDelayMs?: never;
  /**
   * Reconnect attempts before the consume loop gives up.
   * @default KafkaDefaults.MAX_RECONNECT_ATTEMPTS
   */
  maxReconnectAttempts?: number;
}
