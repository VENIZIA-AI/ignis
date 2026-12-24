---
title: Search & Typesense
description: Index documents, run keyword, semantic, and hybrid search, and expose scoped HTTP search endpoints with Typesense.
difficulty: intermediate
---

# Search & Typesense

**Need typo-tolerant full-text search, faceting, or vector search alongside PostgreSQL?** `@venizia/ignis-connectors/typesense` plugs Typesense into IGNIS's `@model`, `@repository`, and `@datasource` model without pretending a search engine is a relational database.

Think of PostgreSQL as your filing cabinet of source records and Typesense as the card catalog beside it: fast to search by words, facets, or vectors, with no joins, transactions, or row locks. Without a dedicated connector, apps either overload SQL with text scans or scatter raw HTTP search calls with inconsistent security checks.

Install the optional peer dependency (`typesense` `^3.2.0`; declarative synonym sets require Typesense server v30+):

```bash
bun add typesense
```

`@venizia/ignis` never re-exports Typesense, so apps without search never bundle the client. Import search primitives from `@venizia/ignis-connectors/typesense` (or `@venizia/ignis-connectors/search`) and controllers from `@venizia/ignis-connectors/typesense/controllers` (or `@venizia/ignis-connectors/search/controllers`). See [Connectors](/references/base/connectors) for the export layout.

## Defining a search collection

Define a collection with `SearchCollectionFactory.define` and `field`, then derive the document type with `TSearchDocument`:

```ts
// src/models/entities/article.model.ts
import { model } from '@venizia/ignis';
import {
  BaseSearchEntity,
  field,
  SearchCollectionFactory,
  type TSearchDocument,
} from '@venizia/ignis-connectors/typesense';

@model({
  settings: {
    properties: { hidden: ['internalNote'] },
    query: {
      filter: { where: { status: 'published' } },
      limit: { default: 20 },
    },
  },
})
export class ArticleDocument extends BaseSearchEntity<typeof ArticleDocument.schema> {
  static override schema = SearchCollectionFactory.define({
    name: 'articles',
    fields: [
      field.id(),
      field.string('title', { searchable: true, sortable: true }),
      field.string('content', { searchable: true }),
      field.string('category', { facet: true }),
      field.string('status', { facet: true }),
      field.number('publishedAt', { sortable: true, filterable: true }),
      field.strings('tags', { facet: true, optional: true }),
      field.string('internalNote', { optional: true }),
    ],
    defaultSort: 'publishedAt',
    defaultQueryBy: ['title', 'content'],
  });
}

export type TArticleDocument = TSearchDocument<typeof ArticleDocument.schema>;
```

`@model` `properties.hidden` compiles to `exclude_fields` and strips keys in JS on reads and writes. `query.filter.where` is AND-merged into reads unless `shouldSkipDefaultFilter: true` is passed, and `query.limit.default` / `query.limit.max` bound page sizes. Search entities reject `properties.virtual` at repository construction and `settings.access` at boot (use `scope` on `SearchControllerFactory` instead).

### The `field` DSL

| Builder | Wire type | Default / notes |
| :--- | :--- | :--- |
| `field.id()` | `string` | Auto-prepended as required `id` if omitted |
| `field.string` / `strings` | `string` / `string[]` | Required unless `optional: true` |
| `field.number` / `numbers` | `float` / `float[]` | Required unless `optional: true` |
| `field.boolean` / `booleans` | `bool` / `bool[]` | Required unless `optional: true` |
| `field.geopoint` | `geopoint` (`[number, number]`) | Required unless `optional: true` |
| `field.vector(name, opts)` | `float[]` | `dimensions`, `distance`, `embed`, `optional` |

`flags` accepts `searchable`, `filterable`, `facet`, `sortable`, `optional`, and `nullable` (all `boolean`, default `undefined`). `SearchCollectionFactory.define` throws on an empty `name`, empty `fields`, duplicate field or synonym ids, a non-`string` `id`, an unknown `defaultSort`, a non-text `defaultQueryBy`, or `nullable: true` without `optional: true`.

Three Typesense compiler rules matter immediately:

- **Accepted-and-ignored flags.** `searchable`, `filterable`, and `nullable` are accepted on `field.*` and dropped from the Typesense schema (Typesense indexes every field by default; `nullable` runs in JS). Only `facet`, `optional`, and `sortable` (`sort`) reach Typesense.
- **`defaultSort` must be numeric.** Typesense's `default_sorting_field` accepts only a scalar `field.number(...)`.
- **Dotted fields require `enable_nested_fields`.** Declaring a dotted field (such as `meta.en`) throws unless you set `engineOverrides: { typesense: { enable_nested_fields: true } }`.

### Nullable fields

Typesense does not store `null`. Writing `note: null` drops the key on read, so mark the field both `optional` and `nullable`:

```ts
field.string('note', { optional: true, nullable: true });
field.string('nickname', { optional: true });
```

| Field declaration | `TSearchDocument` type | Read when key is absent |
| :--- | :--- | :--- |
| `{ optional: true, nullable: true }` | `note?: string \| null` | `null` |
| `{ optional: true }` | `nickname?: string` | Absent |

`find`, `findOne`, `findById`, `search` (`keyword`, `semantic`, `hybrid`), `suggest`, `create`, `createAll`, and `updateById` fill absent nullable keys with `null` in `SearchBaseRepository` (shared with Meilisearch). `mode: 'raw'` and `multiSearch` are passthroughs and fill nothing.

`filter.fields` / `includeFields` limits null-filling to selected fields, and hidden fields stay hidden; selections sent only via `engineParams` (`include_fields`/`exclude_fields`) are not seen by the fill, so unselected nullable fields still read as `null`. Because a stored `null` and an unset key both come back as `null`, store a sentinel value if they must differ. `SearchCollectionFactory.deriveDocumentSchema` defaults absent nullable keys to `null` in `select` and keeps them optional in `create`/`update`.

### Vector fields and synonyms

`field.vector` supports server-side auto-embedding (`embed`) or client-provided vectors (`dimensions` + `distance`, defaulting to `VectorDistances.COSINE`):

```ts
import { VectorDistances, field } from '@venizia/ignis-connectors/typesense';
import { AppEnvs } from '@venizia/ignis-helpers';

// Built-in local model (no API key):
field.vector('embedding', {
  embed: { from: ['title', 'content'], model: { name: 'ts/all-MiniLM-L6-v2' } },
});

// Remote provider (always source keys from env):
field.vector('remoteEmbedding', {
  embed: {
    from: ['title', 'content'],
    model: {
      url: 'https://generativelanguage.googleapis.com/v1beta/openai',
      name: 'openai/gemini-embedding-001',
      apiKey: AppEnvs.getRequired('APP_ENV_GOOGLE_API_KEY'),
    },
  },
});

// Client-provided vectors (VectorDistances: COSINE, INNER_PRODUCT, L2):
field.vector('customEmbedding', { dimensions: 384, distance: VectorDistances.COSINE });
```

Auto-embedded fields (`embed`) are omitted from `TSearchDocument`; client-provided vectors stay as `number[]`.

Declare `synonyms` on `SearchCollectionFactory.define` (omit `root` for multi-way, set `root` for one-way). With `autoProvision` on, `configure()` upserts one global v30+ set named `<collection>_synonyms` and links it to the collection. At runtime, use `dataSource.getConnector().synonymSet` (`upsert`, `get`, `list`, `delete`, `link`).

## DataSource and repositories

Extend `TypesenseDataSource` with `@datasource()` (no `driver` is needed because the base class binds the engine):

```ts
// src/datasources/search.datasource.ts
import { datasource } from '@venizia/ignis';
import { TypesenseDataSource } from '@venizia/ignis-connectors/typesense';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

@datasource()
export class SearchDataSource extends TypesenseDataSource {
  constructor() {
    super({
      name: SearchDataSource.name,
      config: {
        nodes: [
          {
            host: AppEnvs.getRequired('APP_ENV_TYPESENSE_HOST'),
            port: AppEnvs.getRequired('APP_ENV_TYPESENSE_PORT', {
              transform: (raw) => {
                return Parser.toNumber({ input: raw });
              },
            }),
            protocol: AppEnvs.get('APP_ENV_TYPESENSE_PROTOCOL'),
          },
        ],
        apiKey: AppEnvs.getRequired('APP_ENV_TYPESENSE_API_KEY'),
      },
    });
  }
}
```

| Option | Purpose | Default |
| :--- | :--- | :--- |
| `config.nodes` | Host, port, optional `protocol` (`'http'` when omitted: the API key travels in clear text, so set `'https'` outside a private network) | required |
| `config.apiKey` | Typesense API key | required |
| `config.connectionTimeout` | Client timeout (`{ value, unit }`) | `{ value: 5, unit: DurationUnits.SECOND }` |
| `config.numRetries` | SDK retry count | SDK default |
| `autoProvision` | Provision discovered collections and synonyms in `configure()` | `false` (`APP_ENV_AUTO_PROVISION_COLLECTION`) |

`APP_ENV_AUTO_PROVISION_COLLECTION` accepts boolean words (`true`/`1`/`yes`/`on`/`y`/`enabled`, `false`/`0`/`no`/`off`/`n`/`disabled`); any other value stops boot. `dataSource.getCapabilities()` returns `{ transactions: false, search: { vector: true, multi: true, union: true, synonyms: true } }`.

Repository tiers: `SearchBaseRepository` (aliased as `TypesenseBaseRepository`) -> `ReadableSearchRepository` -> `PersistableSearchRepository` -> `DefaultSearchRepository`. Pass the concrete datasource as the second generic so `this.connector` and controller `query.tuning` stay typed:

```ts
// src/repositories/article.repository.ts
import { SearchDataSource } from '#src/datasources/search.datasource';
import { ArticleDocument, type TArticleDocument } from '#src/models/entities/article.model';
import { repository } from '@venizia/ignis';
import { DefaultSearchRepository, TypesenseDataSource } from '@venizia/ignis-connectors/typesense';

@repository({ model: ArticleDocument, dataSource: SearchDataSource })
export class ArticleRepository extends DefaultSearchRepository<
  TArticleDocument,
  TypesenseDataSource
> {
  findByCategory(opts: { category: string; limit?: number }) {
    return this.find({
      filter: {
        where: { category: opts.category },
        limit: opts.limit ?? 20,
      },
    });
  }
}
```

### Filter, pagination, and write rules

- **Filter translation.** `where` compiles to `filter_by`. Undeclared fields throw `400 core.search_engine.unknown_field`; `filter.include` throws. Operators Typesense cannot express (`like`, `ilike`, `regexp`, `exists`, `notExists`, `is: null`, `isNot: null`, `not`, array containment, SQL subqueries) throw `400 core.search_engine.unsupported_operator`.
- **Pagination and limits.** `order` compiles to `sort_by` (max 3 fields). Without `skip`/`offset`, `limit` maps to `per_page`; with them, IGNIS sends native `offset`/`limit` (no multiple-of-limit restriction). `find()` defaults an omitted `limit` to `@model settings.query.limit.default ?? 10` and rejects limits above `@model settings.query.limit.max ?? 1000` with `400 core.search_engine.page_too_large`. Pages over 250 hits split across windows inside one `/multi_search` call (up to 50 windows = 12,500 hits; grouped queries cap at 250). `find`, `findOne`, and `findById` accept `options.retry` for read-after-write lag.
- **Count-only bulk writes.** `updateBy` and `deleteBy` return `{ count, data: null }` and disallow `shouldReturn`. Both reject an empty caller `where` without `options.force: true`. With `force: true`, they run against any remaining filter (`@model query.filter` unless `shouldSkipDefaultFilter: true`); if none remains, `updateBy` still throws and `deleteBy` truncates the collection returning `{ count: 0, data: null }`.
- **Write and error semantics (shared with Meilisearch, except `deleteById`).** Duplicate `create()` throws `409 core.search_engine.already_exists` (use `this.connector.document.upsert({ collection: this.collectionName, document })` for last-write-wins). Missing-id `updateById()` throws `404 core.search_engine.not_found`; on Typesense, missing-id `deleteById()` silently returns `{ count: 0, data: null }` (see the Meilisearch caveat on [Meilisearch](./search-meilisearch)). With `@model query.filter`, `updateById()` and `deleteById()` pre-check via `findById()`, which is not atomic under concurrent writes. Engine `400`/`422`/`404`/`409` errors surface as `4xx`, while transport/5xx/401/403/408/429 failures become sanitized `503 core.search_engine.dependency_unavailable`. Passing `options.transaction` or `options.lock` throws `501 core.not_supported`.

## Searching with `search({ mode })`

`search()` requires a `mode` discriminant (`SearchModes.KEYWORD`, `SEMANTIC`, `HYBRID`, or `RAW`). Non-`raw` modes apply `@model query.filter`, `properties.hidden`, and `TFilter`; `raw` passes parameters straight to Typesense:

```ts
import { SearchModes, type ITypesenseTuning } from '@venizia/ignis-connectors/typesense';

const tuning: ITypesenseTuning = { numTypos: 1, infix: 'fallback' };
await articleRepository.search({
  mode: SearchModes.KEYWORD,
  query: 'renewable energy',
  queryBy: ['title', 'content'],
  filter: { where: { status: 'published' }, limit: 20 },
  facetBy: ['category'],
  highlightFields: ['title'],
  engineParams: { ...tuning, preset: 'listing' },
});

// Semantic (queryText for auto-embed, or nearVector for client vectors):
await articleRepository.search({
  mode: SearchModes.SEMANTIC,
  vectorField: 'embedding',
  queryText: 'renewable energy',
  k: 10,
});

// Hybrid (alpha weights vector vs text, 0 to 1):
await articleRepository.search({
  mode: SearchModes.HYBRID,
  query: 'renewable energy',
  queryBy: ['title'],
  vectorField: 'embedding',
  alpha: 0.5,
  k: 10,
});
```

`semantic` and `hybrid` default `prefix` to `false` because remote embedders reject prefix search (override via `engineParams: { prefix: true }`). Keyword mode also accepts `highlight: false` (sets `highlight_fields: 'none'`, winning over `highlightFields`).

> [!WARNING] Raw mode bypasses model guards
> `mode: SearchModes.RAW` skips `@model query.filter`, `properties.hidden`, and `TFilter` checks. Never interpolate unvalidated caller input into `params.filter_by` or forward untrusted `params` directly.

Engine-neutral options (`facetBy`, `facetQuery`, `maxFacetValues`, `highlightFields`, `highlightFullFields`, `highlightStartTag`, `highlightEndTag`, `snippetThreshold`, `groupBy`, `groupLimit`, `groupMissingValues`, `queryByWeights`) sit at the top level. Typesense-specific options travel in `engineParams`. Thirteen have camelCase types on `ITypesenseTuning`: `numTypos`, `dropTokensThreshold`, `typoTokensThreshold`, `infix`, `prioritizeExactMatch`, `prioritizeTokenPosition`, `prioritizeNumMatchingFields`, `textMatchType`, `rerankHybridMatches`, `useCache`, `cacheTTL` (`{ value, unit }` rounded to whole seconds), `maxCandidates`, and `sortBy`.

`numTypos` and `infix` accept arrays aligned with `queryBy`. Numeric knobs must be non-negative integers (`maxCandidates` positive), and sending both camelCase and wire spellings of one knob throws `400` before calling Typesense. `useCache` and `cacheTTL` route automatically to `/multi_search` query params; unmodeled wire params (`prefix`, `pinned_hits`, `preset`, etc.) pass through verbatim.

### Sorts `filter.order` cannot name

`filter.order` accepts declared fields only, so `_text_match` and `_eval(...)` throw `400`. Pass Typesense's `sort_by` string in `engineParams.sortBy` on `search()`, `searchCount()`, `facets()`, or `suggest()`:

```ts
await articleRepository.search({
  mode: SearchModes.KEYWORD,
  query: 'shoes',
  queryBy: ['title'],
  engineParams: {
    sortBy: '_text_match:desc,_eval([(status:=published):1]):desc,publishedAt:desc',
  },
});
```

Before calling Typesense, IGNIS requires a non-empty string with balanced brackets and backticks, at most 3 top-level comma-separated entries (`_eval(...)` counts as one), no trailing comma, and no concurrent `filter.order` or `sort_by`. Field names inside `_eval(...)` are checked by Typesense. Over HTTP, `sortBy` can never be added to `query.allow.tuning`.

### Count a search with `searchCount()`

Use `count({ where })` for exact filter-only counts, and `searchCount()`, `facets()`, or `suggest()` for text queries (all three accept `engineParams` so results stay aligned with `search()`):

```ts
const { count, isFoundExact } = await articleRepository.searchCount({
  query: 'renewable',
  queryBy: ['title', 'content'],
  where: { status: 'published' },
});

const { facets, found } = await articleRepository.facets({
  facetBy: ['category'],
  query: 'renewable',
  where: { status: 'published' },
  maxFacetValues: 20,
  facetQuery: 'category:ener',
});

const suggestions = await articleRepository.suggest({
  query: 'renew',
  queryBy: ['title'],
  limit: 5,
  includeFields: ['id', 'title'],
  where: { status: 'published' },
});
```

- **`searchCount()`** runs a `limit: 0` keyword search. If `search_cutoff` triggers, `isFoundExact` is `false` and `count` is an estimate. An absorbing `where` (`{ or: [] }`) or missing collection returns `{ count: 0, isFoundExact: true }`.
- **`facets()`** requires non-empty `facetBy` and a positive integer `maxFacetValues` (if set). Each entry has `{ fieldName, counts: [{ value, count, highlighted? }], sampled?, stats? }`.
- **`suggest()`** runs keyword search with highlighting off, default `limit: 8` (capped by `@model settings.query.limit.max`), and returns `[]` on a blank `query`.
- **Hidden fields and wildcards.** On a model with `properties.hidden`, naming a hidden field or `*` in `facetBy`, `facetQuery`, `queryBy`, `groupBy`, `highlightFields`, `highlightFullFields`, or `vectorField` throws before calling the engine.
- **Result envelope (`ISearchResult`).** Check `isFoundExact` before trusting `found`. Hits carry `document`, `score` (`text_match`), `rankFusionScore`, `vectorDistance`, `highlight`, and `highlights`; `searchTime` is `{ value, unit: 'ms' }`.

### Vietnamese and other diacritics

Typesense folds European diacritics only on fields with no `locale`; Vietnamese vowels such as `ơ`, `ư`, `ạ`, `ả`, `ở`, `ứ` may not fold to ASCII. Store a folded shadow field (`field.string('titleFolded', { searchable: true })`) in the same write and search both fields:

```ts
class Diacritics {
  static fold(opts: { text: string }): string {
    return opts.text
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .replaceAll('đ', 'd')
      .replaceAll('Đ', 'D')
      .normalize('NFC');
  }
}

// Requires `titleFolded` declared visible on the collection schema:
const titleFolded = Diacritics.fold({ text: 'Sữa tươi' }); // 'Sua tuoi'
await articleRepository.search({
  mode: SearchModes.KEYWORD,
  query: 'sua',
  queryBy: ['title', 'titleFolded'],
  queryByWeights: [2, 1],
});
```

Leave the shadow field visible (`search()` rejects hidden fields in `queryBy`) and omit it from responses with `filter.fields` or `includeFields`.

### Cross-collection multi-search

Call `dataSource.multiSearch()` to query multiple collections in one round trip (set `union: true` to merge hits into one ranked list):

```ts
await articleRepository.dataSource.multiSearch({
  searches: [
    { collection: 'articles', query: 'energy', queryBy: ['title'] },
    { collection: 'authors', query: 'energy' },
  ],
  commonParams: { perPage: 20 },
});
```

`dataSource.multiSearch()` merges `@model properties.hidden` into `excludeFields` only for discovered `@repository` collections. Aliases, unbound collections, and `dataSource.getConnector().multiSearch()` apply **no** automatic field exclusion and no default filter - validate caller input and pass `excludeFields` explicitly.

## Search Controller Factory

`SearchControllerFactory.build` generates `POST /search` and optionally `POST /multi-search` with Zod validation and OpenAPI schemas:

```ts
// src/controllers/article-search.controller.ts
import { ArticleRepository } from '#src/repositories/article.repository';
import { Authentication, controller } from '@venizia/ignis';
import { SearchControllerFactory } from '@venizia/ignis-connectors/typesense/controllers';

const BaseArticleSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
});

@controller({ path: '/articles' })
export class ArticleSearchController extends BaseArticleSearchController {}
```

> [!WARNING] Authentication alone does not restrict rows
> `authenticate` with JWT strategies lets **any signed-in user search every document** in the collection. Add `scope` or `authorize` whenever documents are tenant-scoped or user-owned.

Closed-by-default rules:

- **`authenticate` is required.** Pass `{ strategies: [...] }` to protect routes, or `{ skip: true }` to open them intentionally (which also drops `authorize`). Missing `authenticate` or an empty strategy list throws at build time.
- **Routes are opt-in toggles.** Omitted or `{ use: false }` routes are not registered. Add `request: { headers: z.object(...) }` on a route to require and document headers (`400` if missing).
- **`modes.allow` restricts friendly modes.** Defaults to `keyword`, `semantic`, and `hybrid`. Pass `modes: { allow: [SearchModes.KEYWORD] }` to narrow validation (`400`) and OpenAPI; empty, duplicate, unknown, or `'raw'` entries throw at build time.
- **Subclasses need no constructor.** If you declare one, forward every argument to `super(...)`.

### Scope the search per request

Because search models reject `@model settings.access`, use `scope` on `SearchControllerFactory.build`:

```ts
import { Authentication, ScopeFilters } from '@venizia/ignis';
import { SearchControllerFactory } from '@venizia/ignis-connectors/typesense/controllers';

const ScopedArticleSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  scope: ({ context }) => {
    const user = context.get(Authentication.CURRENT_USER);

    if (user?.isAdmin) {
      return ScopeFilters.UNRESTRICTED;
    }

    // `merchantId` must be a field declared on the collection, or the search is refused.
    return user?.merchantId ? { merchantId: user.merchantId } : null;
  },
});
```

| `scope` returns | Request behavior |
| :--- | :--- |
| Usable `TWhere` | ANDed with `input.filter.where` (client can only narrow, never widen) |
| `{ or: [] }` | Returns `200` with empty hits without calling Typesense |
| `ScopeFilters.UNRESTRICTED` | No scope applied for this call |
| `null`, `undefined`, unusable `where`, or throws | Fails closed with `403`; nothing is searched |

A scoped controller refuses `mode: 'raw'` (`400`) and throws at build time if `routes.multiSearch` or `modes.raw` is enabled.

### Extra body keys for the scope

Add scope-only body keys with `request.body.extend` (validated across every mode with `400` on bad values, shown in OpenAPI, refused at build time if colliding with base search keys, and stripped before calling the repository):

```ts
import { z } from '@hono/zod-openapi';

const IdScopedSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  request: { body: { extend: { ids: z.array(z.string().min(1)).max(50) } } },
  scope: ({ input }) => {
    return { id: { inq: input.ids } };
  },
});
```

> [!WARNING] Caller-supplied keys narrow a search, they do not authorize it
> The caller chooses `ids`, so this sample lets any signed-in user read any document by id. On tenant-scoped or user-owned data, also add a condition from the signed-in user, as in the section above.

### Settings the server chooses

Use `query` (`normalize`, `fixed`, `default`, `allow.tuning`) to control search settings on the server, and `inject` to resolve DI classes once at boot for every callback (`scope`, `query.fixed`, `query.default`, `query.normalize`, `response.transform`):

```ts
// Placeholder service for illustration - replace with your real service; protects nothing on its own.
declare class TenantService {
  merchantOf(opts: { userId: string }): Promise<string | null>;
}

const TunedSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  inject: { tenants: TenantService },
  scope: async ({ context, injected }) => {
    const user = context.get(Authentication.CURRENT_USER);
    const merchantId = user
      ? await injected.tenants.merchantOf({ userId: String(user.userId) })
      : null;

    return merchantId ? { merchantId } : null;
  },
  query: {
    normalize: ({ text }) => {
      return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
    },
    fixed: {
      queryBy: ['title', 'content'],
      queryByWeights: { title: 3, content: 1 },
    },
    default: ({ input }) => {
      const isDigits = 'query' in input && /^\d+$/.test(input.query ?? '');

      return {
        order: ['publishedAt DESC'],
        tuning: {
          numTypos: isDigits ? 0 : { title: 1, content: 1 },
          prioritizeExactMatch: true,
        },
      };
    },
    allow: { tuning: ['typoTokensThreshold'] },
  },
});
```

| `query` option | Purpose | Default |
| :--- | :--- | :--- |
| `query.normalize` | Rewrites `query` (`keyword`/`hybrid`) or `queryText` (`semantic`) after `scope`, before `fixed`/`default` | none |
| `query.fixed` | Server-enforced `queryBy`, `queryByWeights`, `order`, `tuning`; client sending a fixed setting gets `400` | none |
| `query.default` | Fallback when client omits a setting (above `@model defaultQueryBy`) | none |
| `query.allow.tuning` | Client-settable camelCase tuning knobs in `engineParams` | `[]` (all refused) |

- **Precedence:** `fixed` > client > `default` > `@model defaultQueryBy`. Setting `fixed` or `default` makes `queryBy` optional on `hybrid` requests.
- **Typed tuning needs the datasource generic.** Declare `DefaultSearchRepository<TArticleDocument, TypesenseDataSource>` and do not pass explicit type arguments to `build` (they disable inference for `injected` and `input`).
- **Build-time vs. per-request checks.** Static `fixed`/`default` objects reject unknown/hidden fields, non-text `queryBy`, missing keyed fields, `order` + `tuning.sortBy`, and fixed + allowed tuning at build time. Function sources and `query.normalize` validate per request and return `500` on invalid values or throws.
- **Keyed records (`queryByWeights`, per-field `numTypos`/`infix`).** Must cover every effective `queryBy` field (`400` if client chose `queryBy`, `500` if server/model chose it, dropped if in `default`).
- **`tuning.sortBy` safety.** Every token is checked against `properties.hidden`, and each top-level entry must start with a model field or Typesense built-in sort name (`_text_match`, `_seq_id`, `_group_found`, `_vector_distance`, `_eval`, `_vector_query`).
- **`inject` and raw incompatibility.** `inject` takes classes only. `query.fixed`, `query.default`, and `query.normalize` throw at build time if `modes.raw` or `routes.multiSearch` is enabled.

### Engine parameters over HTTP

Every search controller refuses `engineParams` (`400`, including `{}`) on `/search` and `/multi-search` unless listed in `query.allow.tuning`:

```ts
// Add scope or authorize if documents are tenant-scoped (authenticate alone reaches all documents).
SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  query: { allow: { tuning: ['typoTokensThreshold', 'numTypos'] } },
});
```

Only listed camelCase names are accepted (`400` for unlisted names or wire spellings like `typo_tokens_threshold`). Parameters that select rows, fields, or order (`sortBy`, `preset`, `pinnedHits`, `filterBy`, `includeFields`, etc.) throw at build time, and knobs outside `ITypesenseTuning` (like `prefix`) stay server-side on `repository.search()`.

### Reshape the response

Use `response` on `POST /search` to trim hit documents, drop stale hits, and replace the OpenAPI document schema:

```ts
// Placeholder repository - replace with your real relational repository; protects nothing on its own.
declare class ArticleRowRepository {
  find(opts: {
    filter: { where: { id: { inq: string[] } }; limit: number };
  }): Promise<Array<{ id: string }>>;
}

const PublicArticle = z.object({ id: z.string(), title: z.string() });

// Add scope or authorize if documents are tenant-scoped (authenticate alone reaches all documents).
SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  inject: { rows: ArticleRowRepository },
  response: {
    use: true,
    document: PublicArticle,
    transform: async ({ hits, injected }) => {
      if (hits.length === 0) {
        return [];
      }

      const rows = await injected.rows.find({
        filter: {
          where: {
            id: {
              inq: hits.map((hit) => {
                return hit.document.id;
              }),
            },
          },
          limit: hits.length,
        },
      });
      const liveIds = new Set(
        rows.map((row) => {
          return row.id;
        }),
      );

      return hits
        .filter((hit) => {
          return liveIds.has(hit.document.id);
        })
        .map((hit) => {
          return { ...hit, document: { id: hit.document.id, title: hit.document.title } };
        });
    },
  },
});
```

Every returned `hit.document` is parsed against `response.document` (`500` on mismatch, non-array return, or throw). Dropping hits keeps `found` and `Content-Range` at the engine's page (`X-Response-Count` is the returned hit count; all-dropped pages send `Content-Range: records */<found>` with count `0`). Incompatible with `modes.raw` and `routes.multiSearch`.

### Raw mode and multi-search over HTTP

Both `mode: 'raw'` and `POST /multi-search` return `400` until explicitly enabled:

```ts
SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true }, multiSearch: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  modes: { raw: { use: true } },
});
```

> [!WARNING] Raw mode and multi-search expose the full engine
> `modes.raw: { use: true }` exposes hidden fields, rows excluded by `@model query.filter`, and (with `multiSearch`) every collection on the cluster to every admitted caller. Use it only on internal routes behind strict authorization; it cannot be combined with `scope`, `query.fixed`, `query.default`, `query.normalize`, or `response`.

## Large collections and connector verbs

Use `dataSource.getConnector()` for streaming exports, custom imports, and per-call timeouts. Raw connector verbs skip repository validation and model guards - never pass unvalidated caller input as `collection`, `id`, or `filterBy`.

```ts
import { DurationUnits } from '@venizia/ignis-helpers';

const connector = dataSource.getConnector();
const writer = Bun.file('articles.ndjson').writer();

for await (const line of connector.streamDocuments({
  collection: 'articles',
  excludeFields: ['embedding'],
  timeout: { value: 30, unit: DurationUnits.MINUTE },
})) {
  writer.write(`${line}\n`);
}

await writer.end();
```

- **Streaming export (`streamDocuments`).** Yields NDJSON lines without hitting Bun's ~2 GiB string limit (unlike `exportDocuments`). Both accept `filterBy`, `includeFields`, and `excludeFields`. If your reader pauses longer than `timeout`, the socket closes - spool to disk before importing batches.
- **Per-call `timeout`.** `exportDocuments`, `streamDocuments`, `importDocuments`, `getCollection`, `createCollection`, and `patchCollectionSchema` take a positive `{ value, unit }` `timeout` (response wait + idle silence, not total transfer time). If you injected a custom `client`, also pass `createClient` in connector options or per-call `timeout` throws.
- **Bulk import (`importDocuments`).** Defaults: `action: TypesenseImportActions.CREATE`, `batchSize: 100`, `throwOnFail: false`. With `throwOnFail: true`, rejected rows throw `422` after the last batch with counts in `error.extra.details` and per-row results on `error.responses` (kept off `extra` to avoid wire leakage). For remote embedders, pass `remoteEmbedding: { batchSize, timeout, numTries }` (`timeout` is Typesense's provider wait, not client timeout). `returnId` and `returnDoc` attach ids or documents to `responses` (use `returnDoc` only on small imports).
- **Lookup and patch guards.** `getDocument` throws `404 core.search_engine.not_found`; `findDocument` (`document.find`) returns `null` for a missing document or missing collection. `updateByFilter` rejects `{}` with `400`.

## See also

- [Search & Meilisearch](./search-meilisearch) - Meilisearch connector, async task polling, and engine differences
- [Connectors](/references/base/connectors) - Engine-neutral connector tiers and subpath export rules
- [Model Settings](./model-settings) - Shared `@model` settings (`properties.hidden`, `query.filter`, `query.limit`)
