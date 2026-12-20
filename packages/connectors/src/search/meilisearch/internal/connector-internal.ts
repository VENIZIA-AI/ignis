import type { ISearchFacetCount, ISearchResult } from '#src/search/core/index';
import { SearchConnectorInternal } from '#src/search/core/internal/index';
import { DurationUnits, HTTP } from '@venizia/ignis-helpers/common';
import { Parser } from '@venizia/ignis-helpers/core';
import type {
  FederatedMultiSearchParams,
  IndexSwap,
  Meilisearch,
  MultiSearchParams,
} from 'meilisearch';
import type { IMeilisearchClientLike } from '../common/index.ts';

/** Meilisearch error bodies carry `{ message, code, type, link }`; classification keys off `code`. */
export class MeilisearchInternal {
  static readonly INDEX_NOT_FOUND = 'index_not_found';
  static readonly INDEX_ALREADY_EXISTS = 'index_already_exists';
  static readonly DOCUMENT_NOT_FOUND = 'document_not_found';

  /** Reserved RESPONSE keys on a hit. Listed explicitly, not by `_` prefix - `_geo` is a stored DOCUMENT field and prefix-stripping would delete it. */
  private static readonly RESERVED_HIT_KEYS = new Set([
    '_formatted',
    '_matchesPosition',
    '_rankingScore',
    '_rankingScoreDetails',
    '_vectors',
    '_federation',
    '_geoDistance',
  ]);

  /** A Meilisearch failure arrives in TWO shapes and both must be read: `MeilisearchApiError` (SDK throw - body off `cause`, status off `response.status`, NO top-level `code`) and the flat `task.error` response (not an Error, `code` at top level). Missing either misclassifies a by-design 404 as a 503 engine-down. */
  static getErrorCode(opts: { error: unknown }): string | undefined {
    const { error } = opts;

    if (!Parser.isRecord(error)) {
      return undefined;
    }

    if (typeof error.code === 'string') {
      return error.code;
    }

    const causeCode = Parser.isRecord(error.cause) ? error.cause.code : undefined;

    return typeof causeCode === 'string' ? causeCode : undefined;
  }

  static isNotFoundError(opts: { error: unknown }): boolean {
    const code = MeilisearchInternal.getErrorCode(opts);

    if (
      code === MeilisearchInternal.INDEX_NOT_FOUND ||
      code === MeilisearchInternal.DOCUMENT_NOT_FOUND
    ) {
      return true;
    }

    return SearchConnectorInternal.readHTTPStatus(opts) === HTTP.ResultCodes.RS_4.NotFound;
  }

  static isAlreadyExistsError(opts: { error: unknown }): boolean {
    return MeilisearchInternal.getErrorCode(opts) === MeilisearchInternal.INDEX_ALREADY_EXISTS;
  }

  /** Strips Meilisearch's reserved response metadata, leaving the caller's own document intact. */
  private static extractDocument<TDocument extends object>(opts: {
    hit: Record<string, unknown>;
  }): TDocument {
    const { hit } = opts;
    const document: Record<string, unknown> = {};

    const hitEntries = Object.entries(hit);

    for (const [key, value] of hitEntries) {
      if (MeilisearchInternal.RESERVED_HIT_KEYS.has(key)) {
        continue;
      }

      document[key] = value;
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the hit without the engine's reserved keys, named by the caller and not checked
    return document as TDocument;
  }

  /** Maps `facetDistribution` (`{ field: { value: count } }`) and `facetStats` (`{ field: { min, max } }`) onto one `ISearchFacetCount` per field; a count that is not a number is dropped. */
  static mapFacets(opts: { distribution: Record<string, unknown>; stats?: unknown }) {
    const { distribution, stats } = opts;
    const facets: ISearchFacetCount[] = [];

    const distributionEntries = Object.entries(distribution);

    for (const [fieldName, values] of distributionEntries) {
      if (!Parser.isRecord(values)) {
        continue;
      }

      const counts: ISearchFacetCount['counts'] = [];

      const valueEntries = Object.entries(values);

      for (const [value, count] of valueEntries) {
        if (typeof count === 'number') {
          counts.push({ value, count });
        }
      }

      const facet: ISearchFacetCount = { fieldName, counts };
      const fieldStats = Parser.isRecord(stats) ? stats[fieldName] : undefined;

      if (Parser.isRecord(fieldStats)) {
        const facetStats: NonNullable<ISearchFacetCount['stats']> = {};

        if (typeof fieldStats['min'] === 'number') {
          facetStats.min = fieldStats['min'];
        }

        if (typeof fieldStats['max'] === 'number') {
          facetStats.max = fieldStats['max'];
        }

        if (Object.keys(facetStats).length > 0) {
          facet.stats = facetStats;
        }
      }

      facets.push(facet);
    }

    return facets;
  }

  /** Maps a Meilisearch response onto `ISearchResult`: exhaustive `totalHits` preferred over approximate `estimatedTotalHits` (`isFoundExact` says which), wire keys read via bracket access, never identifiers. */
  static mapSearchResult<TDocument extends object>(opts: {
    raw: unknown;
  }): ISearchResult<TDocument> {
    const { raw } = opts;

    if (!Parser.isRecord(raw)) {
      return { found: 0, isFoundExact: true };
    }

    const totalHits = raw['totalHits'];
    const isFoundExact = typeof totalHits === 'number';
    const estimated = raw['estimatedTotalHits'];

    const result: ISearchResult<TDocument> = {
      found: isFoundExact ? totalHits : typeof estimated === 'number' ? estimated : 0,
      isFoundExact,
    };

    if (typeof raw['processingTimeMs'] === 'number') {
      result.searchTime = { value: raw['processingTimeMs'], unit: DurationUnits.MILLISECOND };
    }

    if (Parser.isRecord(raw['facetDistribution'])) {
      result.facetCounts = MeilisearchInternal.mapFacets({
        distribution: raw['facetDistribution'],
        stats: raw['facetStats'],
      });
    }

    if (Array.isArray(raw['hits'])) {
      result.hits = raw['hits'].filter(Parser.isRecord).map((hit) => {
        const entry: {
          document: TDocument;
          highlight?: unknown;
          score?: number;
        } = { document: MeilisearchInternal.extractDocument<TDocument>({ hit }) };

        if (hit['_formatted'] !== undefined) {
          entry.highlight = hit['_formatted'];
        }

        if (typeof hit['_rankingScore'] === 'number') {
          entry.score = hit['_rankingScore'];
        }

        return entry;
      });
    }

    return result;
  }

  /** Adapts the SDK client onto the structural view this connector needs. */
  static adaptClient(opts: { sdk: Meilisearch }): IMeilisearchClientLike {
    const client = opts.sdk;

    return {
      index: (uid: string) => {
        return client.index(uid);
      },
      createIndex: (uid: string, options?: { primaryKey?: string }) => {
        return client.createIndex(uid, options);
      },
      getIndex: (uid: string) => {
        return client.getIndex(uid);
      },
      getIndexes: () => {
        return client.getIndexes();
      },
      deleteIndex: (uid: string) => {
        return client.deleteIndex(uid);
      },
      swapIndexes: (pairs: IndexSwap[]) => {
        return client.swapIndexes(pairs);
      },
      // The one real divergence: the SDK exposes getTask under `client.tasks`, not at the root.
      getTask: (taskUid: number) => {
        return client.tasks.getTask(taskUid);
      },
      health: () => {
        return client.health();
      },
      multiSearch: (params: MultiSearchParams | FederatedMultiSearchParams) => {
        return client.multiSearch(params);
      },
    };
  }
}
