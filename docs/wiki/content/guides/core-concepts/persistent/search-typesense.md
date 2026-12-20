# Search & Typesense

IGNIS ships a **typesense connector** under `@venizia/ignis-connectors/typesense` for full-text and faceted search. It plugs into the same `@model`/`@repository`/`@datasource` decorators as the PostgreSQL connector. Documents replace Drizzle tables, and the query surface is intentionally narrower - search engines are not relational databases.

> [!IMPORTANT] Subpath-only import
> `typesense` is an **optional peer dependency**. Unlike `postgres`, the typesense connector is not re-exported from the `@venizia/ignis` root barrel, so apps that don't use search never pull in the `typesense` client. Always import from `@venizia/ignis-connectors/typesense`:
>
> ```typescript
> import {
>   TypesenseDataSource,
>   BaseSearchEntity,
>   SearchCollectionFactory,
>   field,
> } from '@venizia/ignis-connectors/typesense';
> ```
>
> See [Connectors](/references/base/connectors) for the full dual-door export model.

## Defining a Search Collection

Instead of a Drizzle `pgTable`, define a collection with `SearchCollectionFactory.define` and the `field` DSL:

```typescript
// src/models/entities/article.model.ts
import { model } from '@venizia/ignis';
import {
  BaseSearchEntity,
  SearchCollectionFactory,
  field,
  TSearchDocument,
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
      field.number('views', { sortable: true, filterable: true }),
      field.number('publishedAt', { sortable: true, filterable: true }),
      field.strings('tags', { facet: true, optional: true }),
      field.string('internalNote', { optional: true }),
    ],
    defaultSort: 'publishedAt',
  });
}

export type TArticleDocument = TSearchDocument<typeof ArticleDocument.schema>;
```

The same `@model` settings you use with Drizzle entities - `properties.hidden`, `query.filter`, `query.limit.default` - work identically here. `properties.hidden` compiles to Typesense's `exclude_fields`; `query.filter.where` is AND-merged into every read's `filter_by` unless the caller passes `shouldSkipDefaultFilter: true`.

### The `field` DSL

`field.*` covers the scalar and array wire types plus a `vector` builder for semantic search - there is no date or object builder:

| Builder                        | Wire type                       | Notes                                                                                                                                                                                 |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field.id()`                   | `string`                        | Takes no arguments; hardcoded `{ name: 'id', type: 'string' }`. Auto-prepended if you omit it.                                                                                        |
| `field.string(name, flags?)`   | `string`                        |                                                                                                                                                                                       |
| `field.strings(name, flags?)`  | `string[]`                      |                                                                                                                                                                                       |
| `field.number(name, flags?)`   | `number`                        |                                                                                                                                                                                       |
| `field.numbers(name, flags?)`  | `number[]`                      |                                                                                                                                                                                       |
| `field.boolean(name, flags?)`  | `boolean`                       |                                                                                                                                                                                       |
| `field.booleans(name, flags?)` | `boolean[]`                     |                                                                                                                                                                                       |
| `field.geopoint(name, flags?)` | `geopoint` (`[number, number]`) |                                                                                                                                                                                       |
| `field.vector(name, opts)`     | `float[]`                       | Embedding vector, see [Vector Fields](#vector-fields-for-semantic-search)                                                                                                             |

`field.vector` is for semantic/hybrid search. Its `opts` carry `dimensions`/`distance`/`embed` rather than the shared flags.

Each `flags` object may set `searchable`, `filterable`, `facet`, `sortable`, `optional` and `nullable` (all `boolean`; `nullable` needs `optional: true`, see [Nullable fields](#nullable-fields)). Note: `searchable`/`filterable` have no direct Typesense wire equivalent - Typesense indexes every field by default - so they're dropped at compile time. Only `facet`, `optional`, and `sortable` (mapped to Typesense's `sort`) actually reach the compiled collection schema. They're still worth setting for documentation/intent and for future engines that do distinguish them.

`SearchCollectionFactory.define` validates at call time: throws on an empty `name`, empty `fields`, duplicate field names, a non-`string` `id` field, an unknown `defaultSort` field reference, or a `nullable` field that is not `optional`.

### `TSearchDocument<T>`

Derives the document's TypeScript shape directly from the collection definition - no hand-maintained duplicate type:

```typescript
export type TArticleDocument = TSearchDocument<typeof ArticleDocument.schema>;
// {
//   id: string;
//   title: string;
//   content: string;
//   category: string;
//   status: string;
//   views: number;
//   publishedAt: number;
//   tags?: string[];       // optional: true -> optional property
//   internalNote?: string; // optional: true -> optional property
// }
```

`id` is always `string` and required. Every non-`optional` field is required; every `optional: true` field becomes an optional property.

### Nullable fields

Typesense keeps no null. A document written with `note: null` comes back without the `note` key, so a schema that says `note` is `string | null` rejects the row. Declare the field `nullable`:

```typescript
field.string('note', { optional: true, nullable: true }),
field.string('nickname', { optional: true }),
```

| Field | Document type | Read when the key is absent |
|---|---|---|
| `{ optional: true, nullable: true }` | `note?: string \| null` | `null` |
| `{ optional: true }` | `nickname?: string` | absent |

A read returns `null` for a nullable field whose key is absent: `find`, `findOne`, `findById`, `search` (keyword, semantic and hybrid hits) and `suggest`. So do the documents that `create`, `createAll` and `updateById` return, so a created document and a found one have the same shape. `mode: 'raw'` and the cross-collection `multiSearch` are passthrough and fill nothing. A field selection (`filter.fields`, `includeFields`) limits the fill to the selected fields, so a field you did not select stays absent. Select with `filter.fields`: a selection set only through `engineParams` (`include_fields`, `exclude_fields`) is not seen by the fill, and neither is a dotted path, so a nullable field it leaves out still reads as `null`. A hidden field stays hidden. Writes are unchanged: `nullable` is never sent to Typesense.

A stored `null` and a field that was never set look the same after a round trip: both come back `null`. If the two must differ, store a sentinel value instead.

`SearchCollectionFactory.deriveDocumentSchema` follows the flag. The `select` schema accepts `null` or an absent key and gives `null` for an absent one. The `create` and `update` schemas accept `null`, a value or an absent key, and leave an absent key absent.

The fill lives in the engine-neutral repository, so it applies on Meilisearch too: a nullable field always reads as `T | null`, never absent. Meilisearch keeps nulls, so a stored `null` stays `null`, and a field that was never set also becomes `null`. The compiled index is the same with or without the flag.

## Vector Fields for Semantic Search

`field.vector(name, opts)` declares a `float[]` embedding column. There are two ways to populate it.

**Server-side auto-embedding** - Typesense builds the vector from other fields at index time, so your app never computes an embedding. Point `embed.from` at the source fields and name an embedding model:

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';

// Local built-in model - runs on the Typesense server, no API key, no external calls:
field.vector('embedding', {
  embed: { from: ['title', 'content'], model: { name: 'ts/all-MiniLM-L6-v2' } },
});

// Remote provider - the API key is read from env, never hardcoded. This example is Gemini via
// Google's OpenAI-compatible endpoint (Typesense's `openai/` provider plus a custom `url`):
field.vector('embedding', {
  embed: {
    from: ['title', 'content'],
    model: {
      url: 'https://generativelanguage.googleapis.com/v1beta/openai',
      name: 'openai/gemini-embedding-001',
      apiKey: AppEnvs.get('APP_ENV_GOOGLE_API_KEY'),
    },
  },
});
```

The `model` config is camelCase and maps to Typesense's snake_case `model_config` at compile time (`name` becomes `model_name`, `apiKey` becomes `api_key`, `accessToken` becomes `access_token`, and so on). Any provider field not modeled is passed through unchanged. Never hardcode `apiKey` into a committed schema - source it from an environment variable.

**Client-provided vectors** - you compute the embedding yourself and send it with each document. Declare `dimensions` and a distance metric instead of `embed`:

```typescript
import { VectorDistances } from '@venizia/ignis-connectors/typesense';

field.vector('embedding', { dimensions: 384, distance: VectorDistances.COSINE });
// VectorDistances: COSINE ('cosine'), INNER_PRODUCT ('ip'), L2 ('l2')
```

An auto-embedded field (one with `embed`) is **omitted from `TSearchDocument`** - the server owns it, so it never appears in your create/update payloads. A client-provided vector field (dimensions only, no `embed`) stays in the document type as `number[]`.

See [Searching](#searching-with-search-mode) for querying these fields with `mode: 'semantic'` and `mode: 'hybrid'`.

## Synonyms

Declare synonym sets on the collection; they are provisioned alongside it at `configure()`:

```typescript
static override schema = SearchCollectionFactory.define({
  name: 'articles',
  fields: [ /* ... */ ],
  synonyms: [
    // Multi-way (no `root`): every term matches the others.
    { id: 'ml', synonyms: ['ml', 'machine learning', 'deep learning'] },
    // One-way (`root` set): a query for the root also matches the synonyms, not the reverse.
    { id: 'js', root: 'javascript', synonyms: ['js', 'ecmascript', 'nodejs'] },
  ],
});
```

Declarative `synonyms` are provisioned as one **synonym set** per collection (named `<collection>_synonyms`) and linked to it. That matches Typesense v30+'s global synonym-sets model - the pre-v30 per-collection synonyms API was removed. For runtime management outside the declarative schema, the connector exposes the synonym-set verbs through the raw client escape hatch:

```typescript
const connector = repository.dataSource.getConnector();
await connector.upsertSynonymSet({
  name: 'articles_synonyms',
  items: [{ id: 'db', synonyms: ['db', 'database', 'datastore'] }],
});
await connector.linkSynonymSets({ collection: 'articles', synonymSets: ['articles_synonyms'] });
// getSynonymSet({ name }) / listSynonymSets() / deleteSynonymSet({ name }) round out the set.
```

## Configuring a DataSource

```typescript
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
              transform: raw => Parser.toNumber({ input: raw }),
            }),
            protocol: AppEnvs.get('APP_ENV_TYPESENSE_PROTOCOL'),
          },
        ],
        apiKey: AppEnvs.getRequired('APP_ENV_TYPESENSE_API_KEY'),
      },
      // NO schema property - collections auto-discovered from @repository bindings, same convention as postgres.
    });
  }
}
```

No `driver` in the decorator, and that is not an omission. A relational datasource has to name one, because a single `BasePostgresDataSource` runs on either `pg` or `postgres` and something must pick. A search datasource has already picked: `extends TypesenseDataSource` **is** the engine reference, and it is what carries the `typesense` package into your bundle. Naming the engine twice would just be a second chance to disagree with yourself.

`TypesenseDataSource` extends `BaseSearchDataSource` (adds auto-discovery/provisioning) which extends `AbstractSearchDataSource` (engine contract: `getConnector()`, `getQueryDialect()`, `compileCollection()`, `ensureCollection()`, `multiSearch()`) which extends the engine-neutral `AbstractDataSource`. Since `TypesenseDataSource` never overrides `beginTransaction()`, it inherits the neutral `NotSupported` default - see [Connectors](/references/base/connectors).

Auto-provisioning is **off by default**. Turn it on by constructing the datasource with `autoProvision: true`, or by setting `APP_ENV_AUTO_PROVISION_COLLECTION=true`. With it on, `configure()` provisions every discovered collection (`ensureCollection()` per definition, plus any declared `synonyms`).

`getCapabilities()` reports what the engine supports so callers can probe before relying on a feature across engines:

```typescript
dataSource.getCapabilities();
// { transactions: false, search: { vector: true, multi: true, union: true, synonyms: true } }
```

## Repository Tiers

Mirrors the PostgreSQL connector's ladder, but for documents instead of rows:

```
AbstractRepository (engine-neutral)
  -> SearchBaseRepository (narrows dataSource/entity to AbstractSearchDataSource/BaseSearchEntity)
       also exported as TypesenseBaseRepository
    -> ReadableSearchRepository (count, existsWith, find, findOne, findById, search<TResult>(),
                                 searchCount, facets, suggest)
      -> PersistableSearchRepository (create, createAll, updateById, updateBy,
                                      deleteById, deleteBy, import)
        -> DefaultSearchRepository (convenience alias, adds nothing)
```

```typescript
// src/repositories/article.repository.ts
import { SearchDataSource } from '#src/datasources/search.datasource';
import { ArticleDocument, TArticleDocument } from '#src/models/entities';
import { repository } from '@venizia/ignis';
import { DefaultSearchRepository } from '@venizia/ignis-connectors/typesense';

@repository({ model: ArticleDocument, dataSource: SearchDataSource })
export class ArticleRepository extends DefaultSearchRepository<TArticleDocument> {
  findByCategory(opts: { category: string }) {
    return this.find({ filter: { where: { category: opts.category } } });
  }
}
```

`find()`/`findOne()`/`findById()`/`count()`/`existsWith()` accept the same `TFilter`/`TWhere` shape as PostgreSQL repositories. The `TypesenseQueryDialect` translates `where` into Typesense's `filter_by` syntax, `order` into `sort_by` (max 3 fields - a Typesense limit), `limit`/`skip` into `per_page`/`page`, and `fields` into `include_fields`. `filter.include` is **not supported** and throws - there is no relation model for documents.

One repository per collection is the intended shape: the repository knows its model, its default filter and its hidden fields. When the collection is only known at runtime, such as a registry that picks it by name, call the connector instead. Its methods take `collection`: `dataSource.getConnector().search({ collection, params })`. The connector applies no model, so no default filter and no hidden fields.

Search engines index asynchronously, so a document can be missing right after a write. `find()`/`findOne()`/`findById()` accept the same `options.retry` as PostgreSQL - re-read until the document shows up:

```typescript
const article = await articleRepository.findById({
  id,
  options: { retry: { maxAttempts: 4 } },
});
```

Same options, same rules as PostgreSQL - see [Read Retry](/references/base/repositories/advanced/locking-and-read-retry#read-retry-replica-lag). The only difference is moot: retry skips inside a transaction, and search has no transactions to begin with.

### Envelope differences vs. PostgreSQL

| Aspect | PostgreSQL repositories | Search repositories |
|---|---|---|
| Range queries | Extra `COUNT(*)` query for `shouldQueryRange: true` | One search call already returns `found` |
| `updateBy`/`deleteBy` with empty `where` | Requires `force: true` | Requires `force: true` |
| Returning updated/deleted rows | Native SQL `RETURNING` | None: `updateBy`/`deleteBy` are count-only |
| `createAll` | Native bulk insert, returns each row | Typesense bulk import |

Details the table leaves out:

- `updateBy` and `deleteBy` need a `where` of the caller's own: an empty one throws without `options.force`, whatever the `@model` `query.filter` adds. With `force`, the write takes the filter that is left (`query.filter`, unless `shouldSkipDefaultFilter`). When none is left, `updateBy` still throws, and `deleteBy` empties the collection.
- `updateBy`/`deleteBy` are **count-only**: `data` is always `null` and `shouldReturn` is rejected at the type level (no hidden engine read is bolted on). Read the affected documents explicitly before the write when you need them.
- `createAll` "created" rows are the input rows whose per-row response did not report `success: false`.

### Write error semantics (shared by both search engines)

- **`create()` with a duplicate id throws `409`** (`normalized.code: 'core.search_engine.already_exists'`) on both Typesense and Meilisearch. A duplicate is a conflict, never a silent overwrite.
- For last-write-wins, drop to the connector. There is no repository `upsert()`: `this.connector.document.upsert({ collection: this.collectionName, document })` is the call.
- On Meilisearch, the duplicate pre-check is not atomic, so two concurrent creates of the same id can both pass it. See the [Meilisearch guide](./search-meilisearch) and use the connector upsert when that's possible.
- **`updateById()` against a missing id throws `404` (`normalized.code: 'core.search_engine.not_found'`)** on both engines. This is the deliberate divergence from the PostgreSQL connector, where a missing-id `updateById` is a silent `{ count: 0 }`.
- **`deleteById()` against a missing id is silent** (`{ count: 0, data: null }`), matching the relational connectors.
- **A request the engine rejects is a 4xx, not a 503.** A 400 or 422 throws that status with the engine message kept, a 404 the verb does not tolerate throws `404 core.search_engine.not_found`, and a 409 throws `409 core.search_engine.already_exists`. Only a transport failure, a 5xx, a 401/403, a 408 or a 429 throws the sanitized `503 core.search_engine.dependency_unavailable`.
- **Typesense `import` does not throw `ImportError`.** The connector passes `throwOnFail: false`, so a rejected row is in `count.fail` and `responses` of the result.

## Searching with `search({ mode })`

Beyond the `find()` tier (filter-only reads that return documents), `search()` is the search-engine entry point. It is one method whose shape is selected by `mode`, so TypeScript narrows the options to just that mode's fields. You never juggle every parameter at once. `mode` defaults to `keyword`.

The `keyword`/`semantic`/`hybrid` modes reuse the same filter translation as `find()` (`@model` `query.filter`, `properties.hidden`, `where`/`order`/`limit`), then layer the search term or vector on top. The `raw` mode is a full passthrough with no translation.

**`keyword`** - full-text search:

```typescript
await repository.search({
  mode: 'keyword',
  query: 'renewable energy',
  queryBy: ['title', 'content'], // which fields to match
  filter: { where: { published: true }, limit: 20 }, // optional, same TFilter as find()
});
```

**`semantic`** - vector search. Supply a precomputed vector, or `queryText` against a server-side auto-embed field:

```typescript
// Client-provided vector:
await repository.search({ mode: 'semantic', vectorField: 'embedding', nearVector: [0.12, ...], k: 10 });

// Server-side auto-embed (the field was declared with `embed`) - Typesense embeds the text for you:
await repository.search({ mode: 'semantic', vectorField: 'embedding', queryText: 'renewable energy', k: 10 });
```

**`hybrid`** - keyword and vector blended. `alpha` weights vector against text (0 to 1):

```typescript
await repository.search({
  mode: 'hybrid',
  query: 'renewable energy',
  queryBy: ['title'],
  vectorField: 'embedding',
  alpha: 0.5,
  k: 10,
});
```

> [!NOTE]
> `semantic` and `hybrid` default `prefix=false`: prefix matching is meaningless for vector search. Remote embedders (OpenAI/Google/...) reject it too (`Prefix search is not supported for remote embedders`). Pass `engineParams: { prefix: true }` to override.

**`raw`** - native Typesense params, no `TFilter`/`query.filter`/`properties.hidden` translation. Use it for any engine feature the modes above do not model:

```typescript
await repository.search({
  mode: 'raw',
  params: { q: '*', filter_by: 'price:>100', vector_query: 'embedding:([...], k:10)' },
});
```

> [!NOTE]
> `raw` skips `@model` `query.filter`, so it can surface documents the `find()`/`keyword` tiers would hide (for example non-`published` articles). Apply any tenant or visibility filtering explicitly in `params.filter_by` when exposing raw search over HTTP.

All non-`raw` modes accept the same optional camelCase tuning fields, mapped to Typesense's snake_case at the dialect boundary. That covers faceting (`facetBy`, `facetQuery`, `maxFacetValues`), highlighting (`highlightFields`, `highlightFullFields`, `highlightStartTag`/`highlightEndTag`, `snippetThreshold`), grouping (`groupBy`, `groupLimit`, `groupMissingValues`), and `queryByWeights`. These are the ENGINE-NEUTRAL fields - every search engine supports them.

Typesense-specific tuning goes through `engineParams`, because the neutral input schema carries no knob that only one engine understands. Thirteen of those knobs have a camelCase name, typed by `ITypesenseTuning`: `numTypos`, `dropTokensThreshold`, `typoTokensThreshold`, `infix`, `prioritizeExactMatch`, `prioritizeTokenPosition`, `prioritizeNumMatchingFields`, `textMatchType`, `rerankHybridMatches`, `useCache`, `cacheTTL`, `maxCandidates` and `sortBy` (see [Sorts `filter.order` cannot name](#sorts-filter-order-cannot-name)). A list sets `numTypos` or `infix` per `queryBy` field. The numeric ones (`cacheTTL` aside) must be non-negative integers (`maxCandidates` a positive one), under either spelling; anything else throws before a request, and so does giving one param twice (`numTypos` and `num_typos`). `cacheTTL` is a `{ value, unit }` duration (sent as whole seconds; the wire name `cache_ttl` stays Typesense's own seconds). `useCache` and `cacheTTL` are sent as multi-search query parameters, where Typesense reads them. Every other knob (`prefix`, `exhaustive_search`, `pinned_hits`, `hidden_hits`, `preset`, ...) keeps its wire name, and wire names are passed verbatim:

```typescript
import type { ITypesenseTuning } from '@venizia/ignis-connectors/typesense';

const tuning: ITypesenseTuning = { numTypos: 1, infix: 'fallback' };

await repository.search({
  mode: 'keyword',
  query: 'shoes',
  queryBy: ['name'],
  engineParams: { ...tuning, preset: 'listing' },
});
```

`engineParams` is the one door to the engine's own parameters, so over HTTP every search controller refuses it, scoped or not (`400`), unless the controller names the tuning a caller may send: see [Engine parameters over HTTP](#engine-parameters-over-http). A repository call from server code takes it as shown here.

Sorting by a declared field is `filter.order` in the neutral input, and the dialect sends it as `sort_by` (at most three fields, each one the collection declares; a string field also needs `sortable: true`, which Typesense checks). `suggest()` takes no `order`, so its documents come back in relevance order unless you pass `sortBy`.

### Sorts `filter.order` cannot name

`filter.order` accepts declared fields only, so `_text_match` and `_eval(...)` get a `400`. Give Typesense's own `sort_by` string as `sortBy` in `engineParams`:

```typescript
await repository.search({
  mode: 'keyword',
  query: 'shoes',
  queryBy: ['name'],
  engineParams: {
    sortBy: '_text_match:desc,_eval([(status:=ACTIVATED):1]):desc,createdAt:desc',
  },
});
```

`search()`, `searchCount()`, `facets()` and `suggest()` take it. The dialect checks these before a request, and nothing else:

| Rule | Why |
|---|---|
| A non-empty, balanced string | An empty `sort_by` is a mistake, not "no sort"; a stray bracket or backtick would hide the entry count |
| At most three top-level entries | Typesense's limit; `_eval(...)` counts as one, however many commas it holds |
| Given once | `sortBy` with `filter.order`, or with `sort_by`, throws instead of letting one win |
| No trailing comma | The engine would get an empty entry |

Field names and the inside of an `_eval` expression are Typesense's to check. A search controller refuses `engineParams` over HTTP, `sortBy` included. Meilisearch has no `sortBy` equivalent. Its neutral `order` also accepts declared fields only: an undeclared one gets the same `400` before the engine is called.

`searchCount()`, `facets()` and `suggest()` take the same `engineParams`, checked and sent the same way, so they match what a `search()` with that tuning matches. Without it, a count, a facet or a suggestion can differ from the search beside it (an accented query that finds unaccented names in `search()` finds none in `suggest()`). Repository methods are not routes, so the scoped-controller refusal is unchanged: a search controller's routes call `search()` and `multiSearch()` only, and a scoped one still answers `400` to `engineParams` on `/search`.

```typescript
await repository.search({
  mode: 'keyword',
  query: 'shoes',
  queryBy: ['name'],
  facetBy: ['brand', 'color'], // faceted counts
  highlightFields: ['name'], // marked matches
  groupBy: ['brand'],
  groupLimit: 3, // grouped results
});
```

`mode` values are also available as the `SearchModes` const (`SearchModes.KEYWORD`/`SEMANTIC`/`HYBRID`/`RAW`) if you prefer named constants over string literals.

A keyword search also takes `highlight: false`, which returns no highlight markup (Typesense `highlight_fields: none`) and wins over `highlightFields`.

### Vietnamese and other diacritics

A query typed without diacritics can miss text that has them. Typesense documents the fold only for a field with no `locale`, which it treats as English: "diacritics (accent marks) are automatically removed from European accented characters". A field with a non-English `locale` keeps its diacritics, so a `locale` is not the fix. It also sits outside the `field` DSL, which takes no `locale`.

The letters outside that fold are the ones to check on your own data. For Vietnamese, a collection indexed as English was measured to fold `à`, `á`, `ê` and `đ` but not `ơ`, `ư` or the dotted and hooked vowels (`ạ`, `ả`, `ị`, `ọ`, `ở`, `ứ`): `sữa` found 325 documents and `sua` found 1. Typesense's docs do not list the letters, so treat that as a measurement, not a guarantee, and repeat it on your version.

The recipe is a folded shadow field. Strip the diacritics when you write the document, store the result in a second field and put both in `queryBy`:

```typescript
class Diacritics {
  static fold(text: string): string {
    return text
      .normalize('NFD')
      .replace(/\p{M}+/gu, '') // the combining marks, horns included
      .replaceAll('đ', 'd')
      .replaceAll('Đ', 'D')
      .normalize('NFC');
  }
}

// in the collection: field.string('title', { searchable: true }), field.string('titleFolded', { searchable: true })
await repository.create({
  data: { title: 'Sữa tươi', titleFolded: Diacritics.fold('Sữa tươi') }, // 'Sua tuoi'
});

await repository.search({
  mode: 'keyword',
  query: 'sua',
  queryBy: ['title', 'titleFolded'],
  queryByWeights: [2, 1], // an exact accented match ranks first
});
```

`đ` has no decomposition, so it is replaced by hand; every other letter above decomposes into a base letter and combining marks. A query typed with diacritics still matches `title`, so the query needs no folding. Two things to know:

- **Leave the shadow field visible.** `search()` refuses a field the model hides (`properties.hidden`) in `queryBy`, so hiding `titleFolded` would block it. Choose the fields you return with `filter.fields` (`includeFields` in `suggest()`) instead.
- **Index it from the same write.** A folded field that is not updated with `title` goes stale; compute it in the one place that writes the document, and fold again when you re-import.

### Count a search with `searchCount()`

`count({ where })` counts by filter only, and it is always exact. `searchCount()` counts what a text query matches:

```typescript
const { count, isFoundExact } = await articleRepository.searchCount({
  query: 'renewable',
  queryBy: ['title', 'content'], // omit it to use the model's defaultQueryBy
  where: { published: true },
});
```

It is a search with a page of 0, so `count` is the engine's `found`. When the engine stops early (`search_cutoff`), `isFoundExact` is `false` and `count` is an estimate. A `where` that matches nothing answers `{ count: 0, isFoundExact: true }` without calling the engine, and so does a collection that does not exist yet.

### Facets without hits with `facets()`

`facets()` returns the counts of one or more fields and no documents:

```typescript
const { facets, found } = await articleRepository.facets({
  facetBy: ['category', 'author'],
  query: 'renewable', // optional, '*' when omitted
  queryBy: ['title'],
  where: { published: true },
  maxFacetValues: 20, // values per field
  facetQuery: 'category:ener', // narrow one field's values by a prefix
});
```

`facetBy` must name at least one field and `maxFacetValues` must be a positive integer; either breach throws before a request. A field the model hides (`properties.hidden`) cannot be named in `facetBy`, in `facetQuery`, in `queryBy`, in `groupBy` or in `highlightFields` / `highlightFullFields`, here or in `search()`, because a count, a match, a group key or a highlight on it would tell the caller what it holds. `facets` is empty when the engine returned none. Meilisearch refuses `maxFacetValues` and `facetQuery`.

### Autocomplete with `suggest()`

`suggest()` is the call behind a search box: the documents that match what the user has typed so far.

```typescript
const articles = await articleRepository.suggest({
  query: 'renew',
  queryBy: ['title'], // omit it to use the model's defaultQueryBy
  limit: 5, // 8 when omitted
  includeFields: ['id', 'title'],
  where: { published: true },
});
```

It is a keyword search, never semantic, with highlighting off and a small page. The last word matches as a prefix, which both engines do by default. A blank `query` answers `[]` without calling the engine. `limit` must be a positive integer and stays under the model's `settings.query.limit.max`.

### The result envelope

`search()` returns the engine's search envelope (unlike `find()`, which returns documents):

```typescript
interface ISearchResult<TDocument extends object = object> {
  found: number;
  isFoundExact: boolean;
  outOf?: number;
  searchTime?: IDuration; // { value, unit: 'ms' }, how long the engine took
  hits?: Array<{
    document: TDocument;
    highlight?: unknown;
    highlights?: unknown[];
    score?: number;
    rankFusionScore?: number;
    vectorDistance?: number;
  }>;
  facetCounts?: ISearchFacetCount[];
  groupedHits?: unknown[];
}

interface ISearchFacetCount {
  fieldName: string;
  counts: Array<{ value: string; count: number; highlighted?: string }>;
  sampled?: boolean;
  stats?: { avg?: number; max?: number; min?: number; sum?: number; totalValues?: number };
}
```

`isFoundExact` is required, and it is the field to read before trusting `found`. There is no `textMatch` field; the per-hit relevance number is `score`, and it is the keyword match score in every mode, hybrid included. A hybrid or vector hit also carries `rankFusionScore` and `vectorDistance`. Facet `value` is always a string, numbers included; `stats` is set only for a numeric field.

## Cross-Collection Multi-Search

A single search targets one collection, so it lives on the repository. Searching **many** collections in one round trip lives on the **datasource**:

```typescript
await repository.dataSource.multiSearch({
  searches: [
    { collection: 'products', query: 'shoes', queryBy: ['name'] },
    { collection: 'brands', query: 'shoe' },
  ],
  commonParams: { perPage: 20 }, // optional defaults applied to every search
});
```

Federated by default - the result is one entry per search, side by side. Pass `union: true` to merge them into a single ranked result set instead:

```typescript
await repository.dataSource.multiSearch({
  searches: [
    /* ... */
  ],
  union: true,
});
```

Both `searches` entries and `commonParams` are camelCase (`filterBy`, `queryBy`, `perPage`); the datasource maps them to Typesense's snake_case wire format the same way single-collection `search()` does. For native snake_case access, `getConnector().multiSearch(...)` takes the engine's own params.

> [!NOTE]
> `multiSearch` adds a collection's `@model properties.hidden` to the `excludeFields` of an entry that names it, and returns what the engine returns: it does not check the field names of an entry or reshape the answer. An entry naming a collection IGNIS did not discover (an alias, or a collection with no bound `@repository` model) gets no exclusion, so the **caller owns exclusion** there. `getConnector().multiSearch(...)` adds nothing at all. Over HTTP, `modes.raw` and multi-search return what the engine returns: open them only to callers who may read everything.

## Search Controller Factory

`SearchControllerFactory.build` generates the search endpoints you list, mirroring how `CRUDControllerFactory.build` generates CRUD endpoints:

```typescript
// src/controllers/search.controller.ts
import { ArticleRepository } from '#src/repositories';
import { Authentication, controller } from '@venizia/ignis';
import { SearchControllerFactory } from '@venizia/ignis-connectors/typesense/controllers';

// The entity comes from @repository({ model }) on ArticleRepository; a route that is not { use: true } does not exist.
const BaseSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
});

@controller({ path: '/articles' })
export class ArticleSearchController extends BaseSearchController {}
```

The subclass needs no constructor. The factory injects the repository bound under the class name, the same way `CRUDControllerFactory.build` does. The path is only on `@controller`. To inject a different repository, declare your own constructor with `@inject` on its first parameter - that wins.

Import the factory from `@venizia/ignis-connectors/typesense/controllers` (or `@venizia/ignis-connectors/search/controllers`), never from `@venizia/ignis-connectors/typesense`. That entry loads without `hono`, so it carries no controller.

`authenticate` is required. `{ strategies: [Authentication.STRATEGY_JWT] }` admits a JWT caller only, and `{ skip: true }` opens the routes on purpose. A config with no strategy and no `skip` throws when the controller is built, so a route is never open by omission. `{ skip: true }` also drops `authorize`, as it does for any route.

`routes.search: { use: true }` registers `POST /search` (request body is the mode-discriminated schema, so validation and OpenAPI come for free, and the handler dispatches to `repository.search`). `routes.multiSearch: { use: true }` registers `POST /multi-search`, which dispatches to `dataSource.multiSearch`. A route that is left out, or `{ use: false }`, is not served. The routes register after the subclass's `binding()`. `mode: 'raw'` and multi-search answer `400` until the controller opts in: see [Raw mode and multi-search over HTTP](#raw-mode-and-multi-search-over-http). For anything the factory does not cover, write a custom `BaseRESTController` calling `repository.search()` or `getClient()` directly.

A route can document, and require, request headers with the same `request.headers` a CRUD route takes: a Zod object schema.

```typescript
const BaseSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true, request: { headers: z.object({ 'x-merchant-id': z.string() }) } } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
});
```

A request without the header is a `400`, and the OpenAPI document lists it. A route that names no headers is unchanged.

### Scope the search per request

Search repositories ignore the `@model` `access` setting (a model that sets it refuses to boot), so a search route sees every document unless you scope it. Give the factory a `scope`: a function of the request context that returns the filter this caller may search within.

```typescript
import { Authentication, ScopeFilters } from '@venizia/ignis';

const ScopedSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } }, // a scoped controller cannot serve multi-search: leave it out
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  scope: ({ context }) => {
    const user = context.get(Authentication.CURRENT_USER);

    if (user?.isAdmin) {
      return ScopeFilters.UNRESTRICTED;
    }

    return user?.merchantId ? { merchantId: user.merchantId } : null; // null refuses the request (403)
  },
});
```

| `scope` returns | The request |
|---|---|
| A `where` | The server ANDs it into `input.filter.where` |
| `ScopeFilters.UNRESTRICTED` | No scope for this call (an admin, a system job) |
| `null`, `undefined`, a value that is not a usable `where`, or it throws | Refused with `403`; nothing is searched |

A usable `where` follows the same rule as a model's [`access.resolve`](/guides/core-concepts/persistent/model-settings#resolve): a non-empty object with every value and operator value defined, and `and` / `or` written as lists of usable filters (an `and` needs at least one). When the scope depends on a value the caller may not have, return `null` without it:

```typescript
const scopeOf = (user: { merchantId: string; region?: string }) => {
  if (user.region === undefined) {
    return null;
  }

  return { merchantId: user.merchantId, region: user.region };
};
```

The client's own `where` sits inside the AND, so it can narrow the scope and never widen or remove it.

A scope is a `where` ANDed into a filter, so the three inputs that carry the engine's own filter string cannot take one. A scoped controller therefore refuses `mode: 'raw'` (`400`), and `SearchControllerFactory.build` throws when `routes.multiSearch` is on. Every controller refuses `mode: 'raw'`, multi-search and `engineParams` unless it opts in, see below.

### Extra body keys for the scope

A facet the search body does not have (a list of ids that must ALL match, say) is lost before the scope runs. Add it with `request.body.extend`, a Zod shape. Each key is validated with the rest of the body, in every `mode`, and a bad value is a `400`. The OpenAPI document shows it. The validated body reaches `scope` as `input`, typed from the shape:

```typescript
import { z } from '@hono/zod-openapi';

const ScopedSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  request: { body: { extend: { ids: z.array(z.string().min(1)).max(50) } } },
  scope: ({ input }) => ({ id: { inq: input.ids } }), // input.ids is string[]
});
```

A key the search body already has (`query`, `filter`, ...) is refused when the controller is built. The extra keys are not search fields: nothing but your `scope` reads them. Without `request`, the body is the base body and an unknown key is dropped.

### Settings the server chooses

`query` fixes or defaults what a search asks the engine for, so a route stays one search and the client cannot widen it. Every name is camelCase and typed against the model and the engine. The engine's tuning is typed through the repository's datasource, so declare the repository of [Repository Tiers](#repository-tiers) with the datasource class as a second type argument:

```typescript
// src/repositories/article.repository.ts
import { SearchDataSource } from '#src/datasources/search.datasource';
import { ArticleDocument, TArticleDocument } from '#src/models/entities';
import { repository } from '@venizia/ignis';
import { DefaultSearchRepository, TypesenseDataSource } from '@venizia/ignis-connectors/typesense';

@repository({ model: ArticleDocument, dataSource: SearchDataSource })
export class ArticleRepository extends DefaultSearchRepository<TArticleDocument, TypesenseDataSource> {}
```

```typescript
import { Authentication, controller } from '@venizia/ignis';
import { SearchControllerFactory } from '@venizia/ignis-connectors/typesense/controllers';

const BaseSearchController = SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  query: {
    // Wins over the client: a client queryBy is a 400.
    fixed: { queryBy: ['title', 'content'], queryByWeights: { title: 3, content: 1 } },
    // Used when the client sent nothing for that setting.
    default: ({ input }) => ({
      order: ['title DESC'],
      tuning: {
        numTypos: 'query' in input && /^\d+$/.test(input.query ?? '') ? 0 : { title: 1, content: 1 },
        prioritizeExactMatch: true,
      },
    }),
    // The tuning names a client may send in `engineParams`.
    allow: { tuning: ['typoTokensThreshold'] },
  },
});
```

| Setting | Meaning |
|---|---|
| `queryBy` | Text fields searched, in order. Keyword and hybrid only |
| `queryByWeights` | A weight per field name. The controller writes the positional list for the effective `queryBy` |
| `order` | Typed entries such as `'title DESC'`. Give it instead of `tuning.sortBy`, never with it |
| `tuning` | The engine's knobs (`ITypesenseTuning` for Typesense). A list knob such as `numTypos` or `infix` is a record keyed by field name |

- **Precedence per setting.** `fixed`, then what the client sent, then `default`, then the model's `defaultQueryBy`. A client value for a fixed setting is a `400` that names it. A tuning name only counts from the client when `allow.tuning` lists it, and a name is fixed or allowed, never both.
- **A function source.** It gets `{ context, input }`, where `input` is the validated body after the scope, so it sees the `request.body.extend` keys. A string literal you keep in a variable first widens to `string`: write `const order = ['title DESC' as const]`. A literal returned in place is typed from the option. Do not pass type arguments to `build`: they switch the inference off, so `injected` would be typed `{}`.
- **Hybrid needs no `queryBy` from the client** once `query.fixed` or `query.default` is set: the body's `queryBy` becomes optional, and the server's list (else the model's `defaultQueryBy`) is used.
- **A keyed record names every `queryBy` field.** A fixed record that does not cover the effective `queryBy` is a `400` when the client sent the `queryBy`, and a `500` when the server or the model chose the list. A default one is dropped.
- **Typed tuning needs the datasource.** Write the repository as `DefaultSearchRepository<TArticle, TypesenseDataSource>`. A repository that leaves the second type argument out has no typed tuning: `query.tuning` is closed, and `query.allow.tuning` takes no name, so nothing can be allowed over HTTP. Meilisearch binds none, so the same holds there.
- **The definition is checked when the controller is built.** A tuning value of `undefined` counts as not given. A blank fixed `tuning.sortBy` throws. A field the model does not have, a hidden field (a dotted child of one too), a `queryBy` field that is not text, a weight for a field outside `queryBy`, and `order` with `tuning.sortBy` in one layer all throw. A function source is checked on every request and answers `500`, because the value is the server's: so does a tuning value the engine refuses (`numTypos: -1`).
- **No fixed setting beside raw access.** `query.fixed` and `query.default` throw when `modes.raw` or `routes.multiSearch` is on: both hand the engine its own parameters, so a fixed setting would not apply.

### Engine parameters over HTTP

A search request's `engineParams` hands the engine tuning. It could replace the controller's own `filter_by` and name fields the model hides, so a search controller, scoped or not, refuses a request that carries it with `400 engineParams is not available on this search controller`, in `search` and in every entry of `multi-search`. The key alone is the request: an empty `engineParams: {}` is refused too.

A controller that wants callers to tune something names the knobs in `query.allow.tuning`:

```typescript
// ArticleRepository extends DefaultSearchRepository<TArticleDocument, TypesenseDataSource>
SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  query: { allow: { tuning: ['typoTokensThreshold', 'numTypos'] } },
});
```

- **The body takes exactly those names.** `engineParams` is a strict object in the OpenAPI document. A name that is not listed, or its wire spelling (`typo_tokens_threshold`), is a `400`.
- **A name that selects rows or fields, or orders them, can never be listed.** `sortBy`, `preset`, `pinnedHits` and the rest of the parameters that choose rows, fields or order. `SearchControllerFactory.build` throws when the list holds one.
- **A name `ITypesenseTuning` has no entry for cannot be listed.** `prefix` is one. Set it in server code: `repository.search({ engineParams: { prefix: true } })`. Without the datasource type argument, and on Meilisearch, no name can be listed.
- **Server code is not affected.** `repository.search({ ..., engineParams })` takes any parameter, as before.

### Reshape the response

`response` changes the hits a `POST /search` returns, for a route that must not show every field or every hit:

```typescript
import { z } from '@hono/zod-openapi';

const PublicArticle = z.object({ id: z.string(), title: z.string() });

SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  response: {
    use: true,
    document: PublicArticle,
    transform: ({ hits }) =>
      hits.map((hit) => ({ ...hit, document: { id: hit.document.id, title: hit.document.title } })),
  },
});
```

- **`document` is the shape of a hit's document.** It replaces the model's schema in the OpenAPI document, and the types of `transform` follow it.
- **The transform may drop hits.** `found` stays the engine's count. `Content-Range` keeps the engine's page (`records 10-11/40`), `X-Response-Count` is the number of hits in this response, and a page whose hits were all dropped prints `records */40` with a count of `0`. An empty page does not mean the last one.
- **Only `document` is parsed.** The other keys of a hit (`score`, `highlight`) are returned as the transform gives them.
- **The server's code is checked.** Every transformed document is parsed against `document`. A document that does not match, a transform that throws, or a result that is not a list answers `500`.
- **Not with raw access.** `raw` mode and multi-search return the engine's documents as they are, so `response` throws when `modes.raw` or `routes.multiSearch` is on.

### Dependencies for the function sources

A callback that runs on a request never looks anything up in the container. It declares the classes it needs in `inject`, and every function source (`scope`, `query.fixed`, `query.default`, `query.normalize`, `response.transform`) receives the instances as `injected`, typed from the map:

```typescript
// Placeholders: your own database repository and service.
declare class ArticleRowRepository {
  find(opts: { filter: { where: { id: { inq: string[] } } } }): Promise<{ id: string }[]>;
}
declare class TenantService {
  merchantOf(opts: { userId: string }): Promise<string>;
}

SearchControllerFactory.build({
  repository: ArticleRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  inject: { rows: ArticleRowRepository, tenants: TenantService },
  scope: async ({ context, injected }) => {
    const user = context.get(Authentication.CURRENT_USER);

    return { merchantId: await injected.tenants.merchantOf({ userId: String(user.userId) }) };
  },
  response: {
    use: true,
    document: PublicArticle, // the schema of the previous section
    // The index can be stale: reread the rows by id and drop the hits whose row is gone.
    transform: async ({ hits, injected }) => {
      const rows = await injected.rows.find({
        filter: { where: { id: { inq: hits.map((hit) => hit.document.id) } } },
      });
      const live = new Set(rows.map((row) => row.id));

      return hits
        .filter((hit) => live.has(hit.document.id))
        .map((hit) => ({ ...hit, document: { id: hit.document.id, title: hit.document.title } }));
    },
  },
});
```

- **Resolved once, at boot.** The container builds the controller with its dependencies, so a class that is not registered fails the boot, not a request.
- **Classes only.** A key-bound or optional dependency is not declared here, and `inject` throws when a value is not a class.
- **A subclass with its own constructor** must pass every argument on to `super`. One that leaves them out is refused when it is built (`A declared dependency was not injected`, `500`). One that passes another object in their place is not caught.
- **A test hands the callback fakes.** A function source is a plain function of its options: call it with `injected: { tenants: { merchantOf: () => 'm-1' } }`.
- **Type arguments.** Do not pass type arguments to `build`: they switch the inference off, and `injected` is typed `{}`.

### Normalize the query text

`query.normalize` rewrites the text before anything else reads it: `query` of a keyword or hybrid request, `queryText` of a semantic one.

```typescript
query: {
  normalize: ({ text }) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(),
  default: ({ input }) => ({ tuning: { numTypos: 'query' in input && /^\d+$/.test(input.query ?? '') ? 0 : 1 } }),
},
```

- **Order.** It runs after the scope and before `fixed` and `default`, so a function source, and the digit-only rule above, read the normalized text.
- **No text, no call.** A request that carries none is left as it is, and the engine still turns an empty string into `*`.
- **Errors.** A throw, or a result that is not a string, answers `500`. It cannot be used with `modes.raw` or `routes.multiSearch`.
- **It receives** `{ text, context, input, injected }`.

### What these options do not cover

- **A sort expression.** The guarantee is that a `tuning.sortBy` string names no hidden field anywhere in it: the string is split on everything that cannot be part of a field name, and a token that equals a hidden field (or reaches one) is refused, so quotes and brackets cannot hide a name. A value that happens to equal a hidden name (`title:=secret`) is refused too. Each top-level entry must also name a field of the model, or one of the engine's own sort names (`_text_match`, `_seq_id`, `_group_found`, `_vector_distance`, `_eval`, `_vector_query`, exact case). Only the engine knows the rest of the expression, so a `sortBy` it refuses answers `500` on the first request. A tuning name that selects rows or fields (`filter_by`, `include_fields`, `queryBy`, in either spelling) is refused in `fixed` and `default` like in `allow.tuning`.
- **No rows for a caller.** A scope that returns `{ or: [] }` answers `200` with no hits and never calls the engine. `null` is the refusal (`403`).

### Limit the modes a route takes

`POST /search` takes `keyword`, `semantic` and `hybrid`. `modes.allow` names the ones a route serves:

```typescript
SearchControllerFactory.build({
  repository: ProductSearchRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  modes: { allow: [SearchModes.KEYWORD] },
});
```

- **One source.** The body schema is built from the list, so a request with another `mode` is a `400` from the validator, and the OpenAPI document shows only the listed modes.
- **Left out, nothing changes.** Every friendly mode is served.
- **Mistakes fail the build.** An empty list, a duplicate and a name that is not a mode throw when the controller is built; a typo does not compile.
- **`raw` is not in the list.** It has its own toggle, below.
- **Multi-search does not use it.** It needs `modes.raw`, which already allows any query.
- **The engine's own limits are not checked.** A `semantic` mode on a collection without vectors still reaches the engine.

### Raw mode and multi-search over HTTP

`mode: 'raw'` and a multi-search entry hand the engine their parameters as they are. The model's default filter and its hidden fields are not applied to them, and a multi-search entry can name any collection. So every generated search controller answers `400` to both, scoped or not, until it opts in:

```typescript
SearchControllerFactory.build({
  repository: ProductSearchRepository,
  routes: { search: { use: true } },
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  modes: { raw: { use: true } },
});
```

> [!WARNING]
> `modes.raw: { use: true }` exposes the whole collection to every caller the route admits, including the fields the model hides and the rows its default filter leaves out. Opt in only for a route that only trusted callers reach (an internal tool behind its own authorization).

- **A scoped controller cannot opt in.** The scope cannot be applied to the engine's own parameters, so `SearchControllerFactory.build` throws when `scope` and `modes.raw` are both on.
- **Server code is not affected.** `repository.search({ mode: 'raw' })` and `dataSource.multiSearch()` work as before.

## Big collections: streaming export, timeouts and import errors

These are methods of the connector (`dataSource.getConnector()`), not of the repository.

**Stream an export instead of building one string.** `exportDocuments` returns the whole export as one string, which breaks past the string limit (on Bun a string holds at most 2^31 - 1 characters, about 2 GiB of ASCII text). `streamDocuments` is an async iterable of NDJSON lines, one document per line without its newline, read as the engine sends them; memory stays at one chunk and one partial line, so you can write to disk as it arrives:

```typescript
const connector = dataSource.getConnector();
const file = Bun.file('products.ndjson').writer();

for await (const line of connector.streamDocuments({
  collection: 'products',
  excludeFields: ['embedding'],
  timeout: { value: 30, unit: DurationUnits.MINUTE },
})) {
  file.write(`${line}\n`);
}

await file.end();
```

A failure before the first line throws as `exportDocuments` does; one in the middle throws from the loop, after the lines you already have.

**`excludeFields` next to `includeFields`.** Both `exportDocuments` and `streamDocuments` take `filterBy`, `includeFields` and `excludeFields`. A copy job drops its vector fields with `excludeFields: ['embedding']`. `search()` already takes `excludeFields` (and the model's `properties.hidden` are added to it).

**A timeout for one call.** The client has one timeout (`connectionTimeout`, a `{ value, unit }` duration, 5 seconds by default). `timeout` (a positive duration) overrides it for one call of `exportDocuments`, `streamDocuments`, `importDocuments`, `getCollection`, `createCollection` and `patchCollectionSchema`. It is how long to wait for the engine's answer (an import answers once the batch is processed; a schema change once it is applied) and then the longest silence on the connection: it is not a deadline for the whole transfer, so a download that keeps arriving never trips it. `typesense-js` has no timeout per call, so the connector runs that call on a second client with the timeout set; when you give the connector your own `client`, also pass `createClient` in its options, or a call with `timeout` is refused. A client you wrote yourself also needs `documents().exportStream`.

**A stream whose reader pauses.** A stream you stop reading is a connection that falls silent, and the engine's socket is closed after `timeout` of it. If you import each batch while you read, the import must finish within the stream's `timeout`; otherwise spool the stream to a file first and import from the file. A copy of a collection is `getCollection`, `createCollection`, `streamDocuments` to a file, then `importDocuments` from it.

**Fail on a partial import.** `importDocuments` returns rejected rows in `count.fail` and `responses` and does not throw. Pass `throwOnFail: true` to get a `422` after the last batch instead, with the counts in `extra.details` and every per-row response on the error's `responses` (they hold the rejected documents, so they are not in `extra`, which goes on the wire).

**Remote embedding and the ids of an import.** A collection whose fields are embedded by a remote provider often has to import with a smaller embedding batch than the engine's default, a longer wait and more tries. `importDocuments` takes them as camelCase options and sends the snake_case parameters Typesense documents:

```typescript
await connector.importDocuments({
  collection: 'articles',
  documents,
  remoteEmbedding: { batchSize: 20, timeout: { value: 1, unit: DurationUnits.MINUTE }, numTries: 3 }, // remote_embedding_batch_size, _timeout_ms, _num_tries
  returnId: true, // each row of `responses` carries the document `id`
});
```

- Each number must be a positive integer, and `timeout` a positive duration (sent to Typesense in milliseconds); a field you leave out is the engine's own default, and a bad one is a `400` before anything is sent.
- `remoteEmbedding.timeout` is how long Typesense waits for the provider. It is not this client's request timeout (`timeout` of the call).
- `returnId` and `returnDoc` add the `id` and the stored `document` to each row of `responses`. `returnDoc` keeps every imported document in memory until the import ends: use it for a small import.
- `action`, `batchSize`, `dirtyValues` and `throwOnFail` stay the connector's own options: they are the same for every batch and cannot be passed twice.
- These options are Typesense's: `importDocuments` is the Typesense connector's method. Meilisearch has no equivalent, and the neutral `documents.import` takes `batchSize` only.

**A missing document as `null`.** `getDocument` throws `404 core.search_engine.not_found`. `findDocument({ collection, id })` (also `document.find`) returns `null` for a missing document, the way `getAlias` does, and throws for any other failure. A missing collection is a 404 too, so a mistyped collection name also answers `null`.

**`updateByFilter` refuses an empty `document`** with a `400` before it calls the engine.

## Transactions and Locking

The typesense connector has no transaction or row-level-locking model. Passing a `transaction` or `lock` option to any repository method throws:

```typescript
await articleRepository.updateById({
  id: '123',
  data: { title: 'New' },
  options: { transaction: tx }, // throws: 501, normalized.code 'core.not_supported'
});
```

This is the same `ApplicationError.throwNotSupported` convention used everywhere in the framework for capabilities an engine doesn't implement - see [Connectors](/references/base/connectors) and [Transactions](./transactions).

## See Also

- **Related Concepts:**
  - [Connectors](/references/base/connectors) - Base-vs-connectors architecture, dual-door exports
  - [DataSources](/references/base/datasources) - Engine-neutral DataSource contract + PostgreSQL connector
  - [Repositories](/references/base/repositories/) - PostgreSQL connector repository reference (for comparison)
  - [Models](./models) - `@model` settings shared across connectors

- **Example App:**
  - `examples/typesense-search/` - Full end-to-end app (model, datasource, repository, CRUD + search controllers)
