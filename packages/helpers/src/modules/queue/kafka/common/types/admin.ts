import { type TKafkaBrokerEventCallback } from './callbacks.ts';
import { type IKafkaConnectionOptions } from './connection.ts';

/** Options for the Kafka admin helper. `shutdownTimeout` is in milliseconds. */
export interface IKafkaAdminOptions extends IKafkaConnectionOptions {
  identifier?: string;
  shutdownTimeout?: number;
  onBrokerConnect?: TKafkaBrokerEventCallback;
  onBrokerDisconnect?: TKafkaBrokerEventCallback;
}
