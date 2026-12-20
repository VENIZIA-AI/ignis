import type { ISearchConnectorCallbacks } from '#src/search/core/index';
import type { IDuration } from '@venizia/ignis-helpers/common';
import type { ITypesenseClientLike, ITypesenseNode } from './client.ts';

/** Options of `TypesenseConnector`. */
export interface ITypesenseConnectorOptions extends ISearchConnectorCallbacks {
  name: string;
  nodes: ITypesenseNode[];
  apiKey: string;
  /**
   * Timeout of the whole client.
   *
   * @default { value: 5, unit: DurationUnits.SECOND }
   */
  connectionTimeout?: IDuration;
  /** Renamed `connectionTimeout`: the old key is refused at compile time only. */
  connectionTimeoutSeconds?: never;
  numRetries?: number;
  scope?: string;
  identifier?: string;
  /**
   * Builds the client of one call that sets `timeout`: `typesense-js` has one timeout per client, so a per-call
   * timeout runs on its own client with `connectionTimeout` set. The default builds a `Client` from `nodes`,
   * `apiKey` and `numRetries`; pass it when you inject your own `client` (a test fake, a wrapped client).
   */
  createClient?: (opts: { connectionTimeout: IDuration }) => ITypesenseClientLike;
}

/** What a call can say about itself. */
export interface ITypesenseCallOptions {
  /**
   * Overrides the client's `connectionTimeout` for this call: a positive whole number of milliseconds once converted.
   * It is how long to wait for the engine's answer and, once a body is arriving, the longest silence before the call fails;
   * it is not a deadline for the whole transfer. A call that answers late (an import, a schema change) needs it; a stream
   * whose reader pauses (an import of each batch, a slow disk) needs it larger than the longest pause.
   */
  timeout?: IDuration;
  /** Renamed `timeout`: the old key is refused at compile time only. */
  timeoutMs?: never;
}

/** Datasource `config` for Typesense: server nodes, API key, and the client's timeout and retry settings. */
export interface ITypesenseDataSourceSettings {
  nodes: Array<{ host: string; port: number; protocol?: string }>;
  apiKey: string;
  connectionTimeout?: IDuration;
  /** Renamed `connectionTimeout`: the old key is refused at compile time only. */
  connectionTimeoutSeconds?: never;
  numRetries?: number;
}

/** The remote-embedding parameters of an import, each a positive integer; a field left out is the engine's default. Sent as `remote_embedding_batch_size`, `remote_embedding_timeout_ms` and `remote_embedding_num_tries`. */
export interface ITypesenseRemoteEmbeddingOptions {
  batchSize?: number;
  /** How long Typesense waits for the provider; not this client's request timeout. */
  timeout?: IDuration;
  /** Renamed `timeout`: the old key is refused at compile time only. */
  timeoutMs?: never;
  numTries?: number;
}
