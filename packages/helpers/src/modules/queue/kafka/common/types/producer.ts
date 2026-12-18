import type { IDuration } from '#src/common/constants/duration';
import type { CompressionAlgorithmValue, SchemaRegistry, Serializers } from '@platformatic/kafka';
import { type TKafkaAcks } from '../constants.ts';
import { type TKafkaBrokerEventCallback } from './callbacks.ts';
import { type IKafkaConnectionOptions } from './connection.ts';

/** Options for the Kafka producer helper. `acks` takes a {@link KafkaAcks} value; `shutdownTimeout` is an `IDuration`. */
export interface IKafkaProducerOptions<
  KeyType = string,
  ValueType = string,
  HeaderKeyType = string,
  HeaderValueType = string,
> extends IKafkaConnectionOptions {
  identifier?: string;
  serializers?: Partial<Serializers<KeyType, ValueType, HeaderKeyType, HeaderValueType>>;
  compression?: CompressionAlgorithmValue;
  acks?: TKafkaAcks;
  idempotent?: boolean;
  transactionalId?: string;
  strict?: boolean;
  autocreateTopics?: boolean;
  shutdownTimeout?: IDuration;
  registry?: SchemaRegistry<unknown, unknown, KeyType, ValueType, HeaderKeyType, HeaderValueType>;
  onBrokerConnect?: TKafkaBrokerEventCallback;
  onBrokerDisconnect?: TKafkaBrokerEventCallback;
}
