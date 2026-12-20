import type { ISearchQuery } from '#src/search/core/repositories/common/index';

/** Meilisearch-only search parameters. `MeilisearchQueryDialect` is the only writer. */
export interface IMeilisearchSearchQuery extends ISearchQuery {
  /** `semanticRatio` 0..1: 0 = pure keyword, 1 = pure vector. `embedder` names an `embedders` entry. */
  hybrid?: { semanticRatio: number; embedder: string };

  /** Caller-supplied query vector, used with a `userProvided` embedder or to bypass auto-embedding. */
  vector?: number[];
}
