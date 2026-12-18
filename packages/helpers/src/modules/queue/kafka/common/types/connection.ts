import type { IDuration } from '#src/common/constants/duration';
import type { ConfluentSchemaRegistryOptions, ConnectionOptions } from '@platformatic/kafka';

/** Connection options shared by every Kafka helper. `retryDelay` is an `IDuration`. */
export interface IKafkaConnectionOptions extends Omit<ConnectionOptions, 'retryDelay'> {
  bootstrapBrokers: string[];
  clientId: string;
  retries?: number;
  /** @default KafkaDefaults.RETRY_DELAY */
  retryDelay?: IDuration;
}

/** Options for a Confluent schema registry client, with an optional logger `identifier`. */
export interface IKafkaSchemaRegistryOptions extends ConfluentSchemaRegistryOptions {
  identifier?: string;
}
