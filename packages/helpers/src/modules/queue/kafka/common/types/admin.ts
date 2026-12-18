import type { IDuration } from '#src/common/constants/duration';
import { type TKafkaBrokerEventCallback } from './callbacks.ts';
import { type IKafkaConnectionOptions } from './connection.ts';

/** Options for the Kafka admin helper. `shutdownTimeout` is an `IDuration`. */
export interface IKafkaAdminOptions extends IKafkaConnectionOptions {
  identifier?: string;
  shutdownTimeout?: IDuration;
  onBrokerConnect?: TKafkaBrokerEventCallback;
  onBrokerDisconnect?: TKafkaBrokerEventCallback;
}
