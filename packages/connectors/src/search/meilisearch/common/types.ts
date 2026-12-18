import type { IDuration, TConstValue } from '@venizia/ignis-helpers/common';
import { ConstClass } from '@venizia/ignis-helpers/common';

/** Meilisearch task lifecycle. Every write returns a task uid and is invisible to search until SUCCEEDED. */
export class MeilisearchTaskStatuses extends ConstClass {
  static readonly ENQUEUED = 'enqueued';
  static readonly PROCESSING = 'processing';
  static readonly SUCCEEDED = 'succeeded';
  static readonly FAILED = 'failed';
  static readonly CANCELED = 'canceled';

  static isTerminal(value: string): boolean {
    return value === this.SUCCEEDED || value === this.FAILED || value === this.CANCELED;
  }
}

/** Union of the `MeilisearchTaskStatuses` values. */
export type TMeilisearchTaskStatus = TConstValue<typeof MeilisearchTaskStatuses>;

/** Page size used when walking `documents/fetch` for ids during an emulated update-by-filter. */
export const MEILISEARCH_DEFAULT_FETCH_PAGE_SIZE = 1000;

/** Documents per merge-PUT batch. Bounded by the server's payload limit, not by a document count. */
export const MEILISEARCH_DEFAULT_UPDATE_BATCH_SIZE = 1000;

/** Options of `MeilisearchConnector`. */
export interface IMeilisearchConnectorOptions {
  name: string;
  host: string;
  apiKey?: string;

  /** Ceiling for awaiting a write task. The SDK's own `waitForTask` defaults to 5000 ms, far too short for a bulk import, so this connector never relies on that default.
   *
   * @default { value: 5, unit: DurationUnits.MINUTE }
   */
  taskTimeout?: IDuration;
  /** Renamed `taskTimeout`: the old key is refused at compile time only. */
  taskTimeoutMs?: never;

  /**
   * Starting poll interval while awaiting a task; it doubles up to a 1 s ceiling.
   *
   * @default { value: 50, unit: DurationUnits.MILLISECOND }
   */
  taskInterval?: IDuration;
  /** Renamed `taskInterval`: the old key is refused at compile time only. */
  taskIntervalMs?: never;

  scope?: string;
  identifier?: string;
  onInitialized?: (opts: { name: string }) => void;
  onError?: (opts: { name: string; error: unknown }) => void;
}

/** Datasource `config` for Meilisearch; the fields are forwarded to `IMeilisearchConnectorOptions`. */
export interface IMeilisearchDataSourceSettings {
  host: string;
  apiKey?: string;
  taskTimeout?: IDuration;
  /** Renamed `taskTimeout`: the old key is refused at compile time only. */
  taskTimeoutMs?: never;
  taskInterval?: IDuration;
  /** Renamed `taskInterval`: the old key is refused at compile time only. */
  taskIntervalMs?: never;
}

/** A Meilisearch task as a write call returns it (`getTask` answers {@link IMeilisearchPolledTask}); `status` is one of `MeilisearchTaskStatuses`. */
export interface IMeilisearchTask {
  taskUid: number;
  status: string;
  error?: unknown;
  /** A finished task reports what it actually did, e.g. `deletedDocuments` on a documentDeletion. */
  details?: Record<string, unknown>;
}

/** A task as `getTask` returns it: the SDK names the id `uid`, so `taskUid` may be absent. */
export interface IMeilisearchPolledTask extends Omit<IMeilisearchTask, 'taskUid'> {
  taskUid?: number;
}

/** One page of `getDocuments` results with the total number of matching documents. */
export interface IMeilisearchDocumentsPage {
  results: unknown[];
  total: number;
}

/** Narrow structural view of the client surface this connector needs - the real client and the in-test fake both satisfy it. */
export interface IMeilisearchIndexAPI {
  addDocuments(documents: unknown[], options?: unknown): Promise<IMeilisearchTask>;
  updateDocuments(documents: unknown[], options?: unknown): Promise<IMeilisearchTask>;
  getDocument(id: string, options?: unknown): Promise<unknown>;
  getDocuments(params: unknown): Promise<IMeilisearchDocumentsPage>;
  deleteDocument(id: string): Promise<IMeilisearchTask>;
  deleteDocuments(params: unknown): Promise<IMeilisearchTask>;
  deleteAllDocuments(): Promise<IMeilisearchTask>;
  search(query: string | null, params?: unknown): Promise<unknown>;
  updateSettings(settings: unknown): Promise<IMeilisearchTask>;
  getSettings(): Promise<Record<string, unknown>>;
  updateSynonyms(synonyms: Record<string, string[]>): Promise<IMeilisearchTask>;
  resetSynonyms(): Promise<IMeilisearchTask>;
}

/** Narrow structural view of the Meilisearch client the connector needs, so a test fake can stand in for the real client. */
export interface IMeilisearchClientLike {
  index(uid: string): IMeilisearchIndexAPI;
  createIndex(uid: string, options?: { primaryKey?: string }): Promise<IMeilisearchTask>;
  getIndex(uid: string): Promise<unknown>;
  getIndexes(params?: unknown): Promise<{ results: unknown[] }>;
  deleteIndex(uid: string): Promise<IMeilisearchTask>;
  swapIndexes(pairs: Array<{ indexes: string[] }>): Promise<IMeilisearchTask>;
  getTask(taskUid: number): Promise<IMeilisearchPolledTask>;
  health(): Promise<{ status: string }>;
  multiSearch(params: unknown): Promise<unknown>;
}
