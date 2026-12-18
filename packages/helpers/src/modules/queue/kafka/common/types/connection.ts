import type { IDuration } from '#src/common/constants/duration';
import type { ConfluentSchemaRegistryOptions, ConnectionOptions } from '@platformatic/kafka';

/** Connection options shared by every Kafka helper. `retryDelay`, `connectTimeout` and `requestTimeout` are `IDuration`s. */
export interface IKafkaConnectionOptions extends Omit<
  ConnectionOptions,
  'retryDelay' | 'connectTimeout' | 'requestTimeout'
> {
  bootstrapBrokers: string[];
  clientId: string;
  retries?: number;
  /** @default KafkaDefaults.RETRY_DELAY */
  retryDelay?: IDuration;
  /** How long a connection attempt waits; the client's own default when unset. */
  connectTimeout?: IDuration;
  /** How long a request waits for its answer; the client's own default when unset. */
  requestTimeout?: IDuration;
}

/** Options for a Confluent schema registry client, with an optional logger `identifier`. */
export interface IKafkaSchemaRegistryOptions extends ConfluentSchemaRegistryOptions {
  identifier?: string;
}
