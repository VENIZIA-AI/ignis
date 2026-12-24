---
title: Search & Meilisearch
description: Use Meilisearch with IGNIS search collections, async task awaiting, exact counts, and compile-time capability narrowing.
difficulty: intermediate
---

# Search & Meilisearch

**Running Meilisearch and want IGNIS repositories and search controllers without hiding how Meilisearch works?** `@venizia/ignis-connectors/meilisearch` shares the neutral `@venizia/ignis-connectors/search` layer with Typesense while surfacing real engine differences at compile time or runtime.

Think of Typesense as a teller who hands back a receipt immediately and Meilisearch as a ticket counter that hands you a queue number: every write returns a task uid and stays invisible until the task finishes. IGNIS awaits each task inside the connector so repository contracts stay aligned, while keeping Meilisearch's schemaless settings, index swaps, and concurrency limits explicit.

Install the optional peer dependency (`meilisearch` `^0.62.0 || ^0.63.0 || ^0.64.0`):

```bash
bun add meilisearch
```

`@venizia/ignis` never re-exports Meilisearch, and `@venizia/ignis-connectors/meilisearch` does not re-export the neutral search layer. Import `MeilisearchDataSource` from `@venizia/ignis-connectors/meilisearch`, entities and repositories from `@venizia/ignis-connectors/search`, and `SearchControllerFactory` from `@venizia/ignis-connectors/search/controllers`.

## Defining a collection

Use the same collection DSL as [Search & Typesense](./search-typesense). Because Meilisearch is **schemaless**, the compiler emits an index `uid`, `primaryKey`, and settings object instead of typed columns:

```ts
// src/models/entities/article.model.ts
import { model } from '@venizia/ignis';
import {
  BaseSearchEntity,
  field,
  SearchCollectionFactory,
  type TSearchDocument,
} from '@venizia/ignis-connectors/search';

@model()
export class ArticleDocument extends BaseSearchEntity<typeof ArticleDocument.schema> {
  static override schema = SearchCollectionFactory.define({
    name: 'articles',
    fields: [
      field.id(),
      field.string('title', { searchable: true }),
      field.string('body', { searchable: true }),
      field.string('category', { filterable: true }),
      field.number('score', { filterable: true, sortable: true }),
    ],
    synonyms: [{ id: 'jacket', synonyms: ['jacket', 'coat', 'blazer'] }],
  });
}

export type TArticleDocument = TSearchDocument<typeof ArticleDocument.schema>;
```

| DSL | Compiled Meilisearch setting |
| :--- | :--- |
| `field.id()` | `primaryKey: 'id'` |
| `searchable: true` | `searchableAttributes` (stays `['*']` if none set) |
| `filterable: true` | `filterableAttributes` (required for filtering and faceting) |
| `sortable: true` | `sortableAttributes` |
| `field.vector(...)` | `embedders` entry |
| `synonyms` | Flat `synonyms` dictionary |
| `engineOverrides.meilisearch` | Shallow-merged last onto `settings` |

Accepted-and-ignored options and compiler rules:

- **`facet: true` is accepted and ignored.** Meilisearch facets only on `filterableAttributes`, and the compiler reads `filterable: true`, not `facet: true`. Always set `filterable: true` on fields you filter or facet on.
- **`defaultSort` is validated, then ignored.** The compiler verifies `defaultSort` is marked `sortable: true` and omits it from `settings` because Meilisearch has no `default_sorting_field`.
- **`optional` and `nullable` are ignored by the compiler.** `nullable` still fills absent keys with `null` in JS via `SearchBaseRepository` (see [Nullable fields](./search-typesense#nullable-fields)).
- **Geo and vector limits.** A geopoint field must be named `_geo` (shaped `{ lat, lng }`, max one), and vector distance must be `VectorDistances.COSINE` (`l2`/`ip` throw).

## DataSource and async task polling

Extend `MeilisearchDataSource` with `@datasource()` (no `driver` needed):

```ts
// src/datasources/article-search.datasource.ts
import { datasource } from '@venizia/ignis';
import { MeilisearchDataSource } from '@venizia/ignis-connectors/meilisearch';
import { AppEnvs, DurationUnits } from '@venizia/ignis-helpers';

@datasource()
export class ArticleSearchDataSource extends MeilisearchDataSource {
  constructor() {
    super({
      name: ArticleSearchDataSource.name,
      config: {
        host: AppEnvs.getRequired('APP_ENV_MEILISEARCH_HOST'),
        apiKey: AppEnvs.get('APP_ENV_MEILISEARCH_API_KEY'),
        taskTimeout: { value: 5, unit: DurationUnits.MINUTE },
      },
    });
  }
}
```

| Option | Purpose | Default |
| :--- | :--- | :--- |
| `config.host` | Meilisearch base URL | required |
| `config.apiKey` | Meilisearch API key | none |
| `config.taskTimeout` | Max wait for a write task (`{ value, unit }`) | `{ value: 5, unit: DurationUnits.MINUTE }` |
| `config.taskInterval` | Initial poll interval; doubles up to `1000 ms` | `{ value: 50, unit: DurationUnits.MILLISECOND }` |
| `autoProvision` | Create indexes and apply settings in `configure()` | `false` (`APP_ENV_AUTO_PROVISION_COLLECTION`) |

Every repository write awaits its task via IGNIS's own poller (bypassing the SDK's 5-second default timeout) so documents are immediately searchable on return. Failed tasks raise mapped `4xx` or sanitized `503 core.search_engine.dependency_unavailable`; timed-out tasks raise `504 core.search_engine.task_timeout`. `createCollection` and `ensureCollection` tolerate `index_already_exists` for idempotent restarts.

For fire-and-forget writes, drop to the raw client (`dataSource.getClient()`). Validate caller-supplied index names and documents before calling the raw client because it skips repository guards:

```ts
const client = dataSource.getClient();
await client.index('articles').addDocuments([article]);
```

## Compile-time capabilities and behavior differences

`SearchBaseRepository` is generic on its datasource, so engine-only connector verbs are enforced at compile time:

```ts
import { DefaultSearchRepository } from '@venizia/ignis-connectors/search';
import { MeilisearchDataSource } from '@venizia/ignis-connectors/meilisearch';

export class ArticleRepository extends DefaultSearchRepository<
  TArticleDocument,
  MeilisearchDataSource
> {
  swapIndexes(opts: { nextCollection: string }) {
    return this.connector.swap.indexes({
      pairs: [[this.collectionName, opts.nextCollection]],
    });
  }
}
```

| Capability | Typesense | Meilisearch |
| :--- | :--- | :--- |
| `alias` / `swap` | `alias` required (`swap` absent) | `swap` required (`alias` absent) |
| `synonymSet` / `synonyms` | `synonymSet` required | `synonyms` (flat dictionary) required |
| `collection.patchSchema` | Native | Throws `501 core.not_supported` (use `ensureCollection`) |
| `document.count` | `per_page: 0` search | `POST /documents/fetch` (`limit: 0`) - exact, uncapped |
| `document.updateBy` | Native | Emulated via `documents/fetch` + merge-PUT batches |
| `multiSearch` (`union: true`) | Supported | Throws `501 core.not_supported` (`union: false`) |
| `is: null` / `exists` in `where` | Unsupported (`400`) | Supported (`IS NULL` / `EXISTS`) |
| Dotted keys in `where` | Supported when declared | Throws `400` |
| `skip` / `offset` pagination | Native `offset`/`limit` | `page`/`hitsPerPage` (`skip` must be a multiple of `limit`) |

### Concurrency, errors, and query limits

- **Non-atomic write checks (race conditions).** `create()` checks existence by id to enforce `409 core.search_engine.already_exists`, so two concurrent creates of the same id can both pass and the second overwrites the first (use `this.connector.document.upsert` for intentional last-write-wins). `updateById()` checks existence (throwing `404 core.search_engine.not_found`), awaits `updateDocuments`, then re-reads, so a concurrent write can alter the returned document. `updateBy()` pages ids from `documents/fetch` (1000/page) and sends merge-PUT batches of 1000, so concurrent writes to matched documents may be overwritten.
- **Known connector quirks (`deleteById` and `updateBy`).** `MeilisearchConnector.deleteDocument` returns `true` unconditionally once the task finishes unless `document_not_found`/404 is thrown; on a real server where missing-id deletes finish with `deletedDocuments: 0`, `deleteById()` without `defaultWhere` can return `{ count: 1, data: null }` instead of `{ count: 0, data: null }`. `MeilisearchConnector.updateByFilter` does not reject an empty `document: {}` (unlike Typesense, which throws `400`), so it pages all matching ids and sends no-op merge-PUT batches.
- **Batch-atomic imports (`import` / `createAll`).** Each batch awaits its task before the next starts (`count.fail` is always `0`). On failure, later batches did not run and `error.extra.details` carries `{ totalCount, processedCount }` for resuming.
- **Exact counts and `isFoundExact`.** `count()` uses `documents/fetch` (`limit: 0`), unaffected by Meilisearch's `pagination.maxTotalHits` (default `1000`). On `search()`, `isFoundExact` is `true` only when `totalHits` is returned (`false` for `estimatedTotalHits`).
- **Hidden fields (`properties.hidden`).** Because Meilisearch has no per-query exclusion param, IGNIS sends visible declared fields plus `id` in `attributesToRetrieve` and strips hidden keys from documents and `_formatted` highlights in `SearchBaseRepository`. Warning: `dataSource.multiSearch()` merges `properties.hidden` into `excludeFields`, which `MeilisearchQueryDialect` rejects with an error saying `'excludeFields' is not supported`.
- **Unsupported query options throw.** `filter.order` accepts declared fields only (`400 core.search_engine.unknown_field`; send `_geoPoint(lat, lng):asc` via `mode: 'raw'`). `maxFacetValues`, `facetQuery`, `snippetThreshold`, `groupBy`, `groupLimit`, `groupMissingValues`, `queryByWeights`, and Typesense-only tuning knobs throw. `searchCount()`, `facets()`, and `suggest()` work within these limits.
- **No HTTP tuning allowlist.** `MeilisearchDataSource` leaves `$inferTuning` unset, so `SearchControllerFactory` closes `query.tuning` and `query.allow.tuning`. Pass Meilisearch-native params (like `rankingScoreThreshold`) via server-side `engineParams` or `mode: 'raw'`.
- **Error classification.** Reads both `MeilisearchApiError` (`cause.code` + `response.status`) and flat task-error payloads (`code`), mapping engine 400/404/409/422 errors to `4xx`.

## Vector and hybrid search

`field.vector` compiles to `embedders` (`openai`, `huggingface`, `ollama`, `rest`, or `userProvided`). `mode: SearchModes.SEMANTIC` pins `semanticRatio: 1` and `mode: SearchModes.HYBRID` maps `alpha` to `semanticRatio` (default `0.5`), passing `vector` when `nearVector` is set.

> [!WARNING] Verify vector search against your server version
> IGNIS compiles and translates Meilisearch vector and hybrid queries, but its test suite does not run them end-to-end against a live server, and Meilisearch has moved vector feature gates across versions. Verify against your target server version before production use.

## See also

- [Search & Typesense](./search-typesense) - Collection DSL, search modes, and `SearchControllerFactory`
- [Connectors](/references/base/connectors) - Engine-neutral connector tiers and adding new engines
- [Model Settings](./model-settings) - Shared `@model` settings (`properties.hidden`, `query.filter`, `query.limit`)
