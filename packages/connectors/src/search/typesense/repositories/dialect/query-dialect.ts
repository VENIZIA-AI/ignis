import { SearchErrors } from '#src/search/core/common/index';
import { SearchDialect } from '#src/search/core/repositories/common/dialect';
import type {
  ISearchCompileCapabilities,
  ISearchQuery,
  ISearchQueryDialect,
  TCompiledWhere,
  TTranslatableSearchInput,
} from '#src/search/core/repositories/common/index';
import { SearchFilterOutcomes, SearchModes } from '#src/search/core/repositories/common/index';
import type { ITypesenseSearchQuery } from '#src/search/typesense/repositories/common/index';
import { QueryOperators, Sorts, type TFilter, type TWhere } from '@venizia/ignis-filter';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationMultipliers } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError, Parser } from '@venizia/ignis-helpers/core';
import type { TRequestFilterClause } from '@venizia/ignis-kernel';

/** Maximum number of `order` entries Typesense `sort_by` can express. */
const MAX_SORT_FIELDS = 3;

/** Names the engine in every rejection, so a caller reading the error knows it is the ENGINE CHOICE that decided it, not the operator. */
const ENGINE = 'Typesense';

/**
 * Typesense has no null: an optional field is either present with a value or absent, and
 * `filter_by` cannot test which. That single fact is why `is: null`, `isn: null`, `exists` and
 * `notExists` are all unexpressible - they are one limitation, not four. The only documented
 * workaround is an INDEXING-time placeholder (write a sentinel, add it to `symbols_to_index`),
 * which is a schema decision the caller owns; a dialect cannot synthesise it.
 */
const NO_NULL_REASON =
  'Typesense has no null representation - an optional field is either present or absent, and filter_by cannot test presence; model it with an explicit sentinel value instead';

/**
 * Which neutral operators this engine can express. EVERY member of `QueryOperators.SCHEME_SET`
 * has a cell - `canExpress` asserts that at construction, so an operator added to the vocabulary
 * cannot reach an engine unclassified and start silently falling through to a default branch.
 */
const CAN_EXPRESS: Record<string, boolean> = {
  [QueryOperators.EQ]: true,
  [QueryOperators.NE]: true,
  [QueryOperators.NEQ]: true,
  [QueryOperators.GT]: true,
  [QueryOperators.GTE]: true,
  [QueryOperators.LT]: true,
  [QueryOperators.LTE]: true,

  // Pattern matching is a RELEVANCE concern in Typesense - it lives in `q`/`query_by`, not filter_by.
  [QueryOperators.LIKE]: false,
  [QueryOperators.NOT_LIKE]: false,
  [QueryOperators.ILIKE]: false,
  [QueryOperators.NOT_ILIKE]: false,
  [QueryOperators.REGEXP]: false,
  [QueryOperators.IREGEXP]: false,

  // Expressible against a VALUE; the `: null` form is refused at the value level (see NO_NULL_REASON).
  [QueryOperators.IS]: true,
  [QueryOperators.IS_NOT]: true,

  [QueryOperators.IN]: true,
  [QueryOperators.INQ]: true,
  [QueryOperators.NIN]: true,

  // See NO_NULL_REASON - the same limitation as `is: null`, deliberately not solved twice.
  [QueryOperators.EXISTS]: false,
  [QueryOperators.NOT_EXISTS]: false,

  [QueryOperators.BETWEEN]: true,
  // Rewritten by De Morgan into `< min OR > max` - see compileOperatorClause.
  [QueryOperators.NOT_BETWEEN]: true,
  // A SQL subquery has no search-engine equivalent.
  [QueryOperators.IN_SQL]: false,
  [QueryOperators.NOT_IN_SQL]: false,

  // Postgres array-containment semantics; Typesense array fields match by value, which is not the same question.
  [QueryOperators.CONTAINS]: false,
  [QueryOperators.CONTAINED_BY]: false,
  [QueryOperators.OVERLAPS]: false,

  // Negating an ARBITRARY subtree needs De Morgan through the whole tree. Partial support would be
  // worse than none: `not: 'x'` would work and `not: { and: [...] }` would not, with no way for a
  // caller to tell which shape they had until it failed.
  [QueryOperators.NOT]: false,

  [QueryOperators.AND]: true,
  [QueryOperators.OR]: true,
};

/** Names a tuning key that sat in the query (a built `filter.order`, a multi-search entry), as `query.<key>` in a refusal, to tell it from the same key in `engineParams`. */
const QUERY_SOURCE = 'query';

/** The checks on a `sort_by` string, shared by `order` (counted as entries) and a caller's own `sortBy`. */
class SortByWire {
  static assertFieldCount(opts: { count: number; method: string }): void {
    const { count, method } = opts;

    if (count > MAX_SORT_FIELDS) {
      throw getError({
        message: `[TypesenseQueryDialect][${method}] search() sort_by supports at most ${MAX_SORT_FIELDS} fields | got: ${count}`,
      });
    }
  }

  /** A non-empty string, balanced, whose top-level entries fit the limit. Commas inside `(...)`, `[...]` or a backtick string are not separators. Field names are Typesense's to check. */
  static assert(opts: { key: string; value: unknown }): void {
    const { key, value } = opts;

    if (typeof value !== 'string' || value.trim() === '') {
      throw getError({
        message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | Expected a non-empty string | Got: ${JSON.stringify(value)}`,
      });
    }

    const owed: string[] = [];
    let isInString = false;
    let isUnbalanced = false;
    let count = 1;

    for (const character of value) {
      if (character === '`') {
        isInString = !isInString;
      } else if (!isInString && character === '(') {
        owed.push(')');
      } else if (!isInString && character === '[') {
        owed.push(']');
      } else if (!isInString && (character === ')' || character === ']')) {
        isUnbalanced ||= owed.pop() !== character;
      } else if (!isInString && owed.length === 0 && character === ',') {
        count += 1;
      }
    }

    if (isUnbalanced || owed.length > 0 || isInString) {
      throw getError({
        message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | Unbalanced brackets or backticks | Got: ${JSON.stringify(value)}`,
      });
    }

    if (value.trimEnd().endsWith(',')) {
      throw getError({
        message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | A trailing comma | Got: ${JSON.stringify(value)}`,
      });
    }

    SortByWire.assertFieldCount({ count, method: 'toWireParams' });
  }
}

/** camelCase `ITypesenseTuning` field -> Typesense wire name, and how its value is checked and shaped. The snake_case strings are values only, never identifiers. */
class TuningWireKeys {
  /** Fields that must be a non-negative integer. */
  private static readonly INTEGER_FIELDS = new Set([
    'numTypos',
    'dropTokensThreshold',
    'typoTokensThreshold',
    'cacheTTL',
  ]);

  /** Fields that must be a positive integer. */
  private static readonly POSITIVE_INTEGER_FIELDS = new Set(['maxCandidates']);

  /** Fields Typesense takes as one comma-joined string when given per `queryBy` field. */
  private static readonly LIST_FIELDS = new Set(['numTypos', 'infix']);

  private static readonly WIRE_BY_FIELD: Record<string, string> = {
    numTypos: 'num_typos',
    dropTokensThreshold: 'drop_tokens_threshold',
    typoTokensThreshold: 'typo_tokens_threshold',
    infix: 'infix',
    prioritizeExactMatch: 'prioritize_exact_match',
    prioritizeTokenPosition: 'prioritize_token_position',
    prioritizeNumMatchingFields: 'prioritize_num_matching_fields',
    textMatchType: 'text_match_type',
    rerankHybridMatches: 'rerank_hybrid_matches',
    useCache: 'use_cache',
    cacheTTL: 'cache_ttl',
    maxCandidates: 'max_candidates',
    sortBy: 'sort_by',
  };

  private static readonly FIELD_BY_WIRE: Record<string, string> = Object.fromEntries(
    Object.entries(TuningWireKeys.WIRE_BY_FIELD).map(([field, wire]) => {
      return [wire, field];
    }),
  );

  private static isDuration(value: unknown): value is IDuration {
    return (
      Parser.isRecord(value) && typeof value.value === 'number' && typeof value.unit === 'string'
    );
  }

  /** The camelCase field a key names, whether it is spelled camelCase or as the wire name; undefined for any other key. */
  static fieldOf(key: string): string | undefined {
    if (Object.hasOwn(TuningWireKeys.WIRE_BY_FIELD, key)) {
      return key;
    }

    return Object.hasOwn(TuningWireKeys.FIELD_BY_WIRE, key)
      ? TuningWireKeys.FIELD_BY_WIRE[key]
      : undefined;
  }

  /** Whether `toWireEntry` handles the key: a tuning key in either spelling, or the renamed `cacheTtl`, which it refuses. */
  static isTuningKey(key: string): boolean {
    return key === 'cacheTtl' || TuningWireKeys.fieldOf(key) !== undefined;
  }

  /** The wire entry of one tuning key, in either spelling; throws before a request when a numeric value is not a non-negative integer. */
  static toWireEntry(opts: { key: string; value: unknown }): [string, unknown] {
    const { key, value } = opts;

    if (key === 'cacheTtl') {
      throw getError({
        message: `[TypesenseQueryDialect][toWireParams] 'cacheTtl' is not a tuning key | Renamed to 'cacheTTL' in 0.5.1`,
      });
    }

    const field = TuningWireKeys.fieldOf(key) ?? key;
    const wireKey = TuningWireKeys.WIRE_BY_FIELD[field] ?? field;

    // `cacheTTL` is a duration. The wire spelling `cache_ttl` is Typesense's own whole seconds, passed verbatim.
    if (key === 'cacheTTL') {
      if (!TuningWireKeys.isDuration(value)) {
        throw getError({
          message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | Expected { value, unit } | Got: ${JSON.stringify(value)}`,
        });
      }

      return [
        wireKey,
        DurationMultipliers.requireSeconds({
          duration: value,
          name: `[TypesenseQueryDialect][toWireParams] '${key}'`,
        }),
      ];
    }

    if (TuningWireKeys.INTEGER_FIELDS.has(field)) {
      const values = Array.isArray(value) && field === 'numTypos' ? value : [value];
      const isInvalid = values.some((item) => {
        return typeof item !== 'number' || !Number.isInteger(item) || item < 0;
      });

      if (isInvalid || values.length === 0) {
        throw getError({
          message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | Expected a non-negative integer | Got: ${JSON.stringify(value)}`,
        });
      }
    }

    if (
      TuningWireKeys.POSITIVE_INTEGER_FIELDS.has(field) &&
      (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)
    ) {
      throw getError({
        message: `[TypesenseQueryDialect][toWireParams] Invalid '${key}' | Expected a positive integer | Got: ${JSON.stringify(value)}`,
      });
    }

    if (field === 'sortBy') {
      SortByWire.assert({ key, value });
    }

    if (TuningWireKeys.LIST_FIELDS.has(field) && Array.isArray(value)) {
      return [wireKey, value.join(',')];
    }

    return [wireKey, value];
  }
}

/** camelCase `ISearchQuery` field -> Typesense wire (snake_case) field; the snake_case strings are values only, never identifiers. */
class SearchWireKeys {
  static readonly QUERY = { from: 'query', to: 'q' };
  static readonly FILTER_BY = { from: 'filterBy', to: 'filter_by' };
  static readonly PER_PAGE = { from: 'perPage', to: 'per_page' };
  static readonly INCLUDE_FIELDS = { from: 'includeFields', to: 'include_fields' };
  static readonly EXCLUDE_FIELDS = { from: 'excludeFields', to: 'exclude_fields' };
  static readonly QUERY_BY = { from: 'queryBy', to: 'query_by' };
  static readonly VECTOR_QUERY = { from: 'vectorQuery', to: 'vector_query' };
  static readonly FACET_BY = { from: 'facetBy', to: 'facet_by' };
  static readonly FACET_QUERY = { from: 'facetQuery', to: 'facet_query' };
  static readonly MAX_FACET_VALUES = { from: 'maxFacetValues', to: 'max_facet_values' };
  static readonly HIGHLIGHT_FIELDS = { from: 'highlightFields', to: 'highlight_fields' };
  static readonly HIGHLIGHT_FULL_FIELDS = {
    from: 'highlightFullFields',
    to: 'highlight_full_fields',
  };

  static readonly HIGHLIGHT_START_TAG = { from: 'highlightStartTag', to: 'highlight_start_tag' };
  static readonly HIGHLIGHT_END_TAG = { from: 'highlightEndTag', to: 'highlight_end_tag' };
  static readonly SNIPPET_THRESHOLD = { from: 'snippetThreshold', to: 'snippet_threshold' };
  static readonly GROUP_BY = { from: 'groupBy', to: 'group_by' };
  static readonly GROUP_LIMIT = { from: 'groupLimit', to: 'group_limit' };
  static readonly GROUP_MISSING_VALUES = {
    from: 'groupMissingValues',
    to: 'group_missing_values',
  };

  static readonly QUERY_BY_WEIGHTS = { from: 'queryByWeights', to: 'query_by_weights' };

  private static readonly ENTRIES = [
    SearchWireKeys.QUERY,
    SearchWireKeys.FILTER_BY,
    SearchWireKeys.PER_PAGE,
    SearchWireKeys.INCLUDE_FIELDS,
    SearchWireKeys.EXCLUDE_FIELDS,
    SearchWireKeys.QUERY_BY,
    SearchWireKeys.VECTOR_QUERY,
    SearchWireKeys.FACET_BY,
    SearchWireKeys.FACET_QUERY,
    SearchWireKeys.MAX_FACET_VALUES,
    SearchWireKeys.HIGHLIGHT_FIELDS,
    SearchWireKeys.HIGHLIGHT_FULL_FIELDS,
    SearchWireKeys.HIGHLIGHT_START_TAG,
    SearchWireKeys.HIGHLIGHT_END_TAG,
    SearchWireKeys.SNIPPET_THRESHOLD,
    SearchWireKeys.GROUP_BY,
    SearchWireKeys.GROUP_LIMIT,
    SearchWireKeys.GROUP_MISSING_VALUES,
    SearchWireKeys.QUERY_BY_WEIGHTS,
  ];

  /** camelCase field -> wire key, built once from ENTRIES so `wireKey` is O(1) per lookup, not O(n) per field per query. */
  private static readonly WIRE_BY_FIELD: Record<string, string> = Object.fromEntries(
    SearchWireKeys.ENTRIES.map((entry) => {
      return [entry.from, entry.to];
    }),
  );

  /** Resolves a camelCase field to its wire key; unmapped keys (`page`, `offset`) pass through. */
  static wireKey(field: string): string {
    return SearchWireKeys.WIRE_BY_FIELD[field] ?? field;
  }
}

/** Translates repository-level TFilter/TWhere into Typesense search params - pure string building, no dependency on the `typesense` package. Untranslatable shapes (relations, pattern/regex) throw, as does any field name the collection does not declare. */
export class TypesenseQueryDialect extends BaseHelper implements ISearchQueryDialect {
  constructor() {
    super({ scope: TypesenseQueryDialect.name });
  }

  build(opts: {
    filter?: TFilter;
    hiddenFields?: string[];
    capabilities?: ISearchCompileCapabilities;
  }): ITypesenseSearchQuery {
    const { filter, hiddenFields, capabilities } = opts;

    // No early return on a missing filter: `search({ mode: 'keyword', query: 'john' })` carries none, and short-circuiting here skips the exclude-fields block below, leaking the model's hidden properties.
    const { where, fields, order, limit, skip, offset, include } = filter ?? {};

    if (include) {
      throw this.includeNotSupportedError();
    }

    const query: ITypesenseSearchQuery = { query: '*' };

    if (where) {
      const compiled = this.compileWhere({ where, capabilities });

      if (compiled.outcome === SearchFilterOutcomes.FILTER) {
        query.filterBy = compiled.filterBy;
      } else if (compiled.outcome === SearchFilterOutcomes.MATCH_NONE) {
        // Marked, never expressed as a filter: Typesense has no match-nothing primitive, and the
        // repository answers empty without a round-trip rather than sending something approximate.
        query.matchNone = true;
      }
    }

    if (order && order.length > 0) {
      query.sortBy = this.toOrderBy({ order, capabilities });
    }

    // Native offset, not a page number. `SearchDialect.toPage` refuses a skip that is not a multiple of
    // limit, so `skip: 15, limit: 10` was rejected - a rule Typesense never imposed and one the
    // relational reference never had either (relational/.../filter.ts:283-287 passes skip straight
    // through to Drizzle). Exactly one pagination pair reaches the engine, because Typesense
    // documents offset/limit and page/per_page as alternatives without saying which wins if both
    // are present.
    const effectiveSkip = skip ?? offset;

    if (effectiveSkip === undefined) {
      if (limit !== undefined) {
        query.perPage = limit;
      }
    } else {
      query.offset = effectiveSkip;

      if (limit !== undefined) {
        query.limit = limit;
      }
    }

    // An empty selection (`[]`, or an object with no `true`) selects nothing in particular: the engine returns whole documents, so no include list is sent.
    const included = fields ? SearchDialect.toFieldsCSV({ fields }) : '';

    if (included) {
      query.includeFields = included;
    }

    if (hiddenFields && hiddenFields.length > 0) {
      query.excludeFields = hiddenFields.join(',');
    }

    return query;
  }

  /** Maps a camelCase `ISearchQuery` onto Typesense's snake_case wire params via `SearchWireKeys.wireKey`; unmapped keys (`page`, `offset`) pass through unchanged and `engineParams` merges last, verbatim. */
  toWireParams(opts: { query: Partial<ISearchQuery> }): Record<string, unknown> {
    const { query } = opts;
    const { engineParams, ...rest } = query;

    // `matchNone` is a repository-tier instruction, not a search param - dropped here so it can
    // never reach Typesense as an unknown key. `rest` is already a fresh object.
    delete rest.matchNone;

    const wire: Record<string, unknown> = {};
    const tuned = new Map<string, string>();

    // One param may be given once, in either spelling: two spellings would leave the winner to the order they were written in. `source` names where a key sat when it was not `engineParams`, so 'query.sortBy' (what `filter.order` compiles into) is told apart from the 'sortBy' of `engineParams`.
    const setTuning = (key: string, value: unknown, source?: string) => {
      const [wireKey, wireValue] = TuningWireKeys.toWireEntry({ key, value });
      const label = source ? `${source}.${key}` : key;
      const earlier = tuned.get(wireKey);

      if (earlier !== undefined) {
        throw getError({
          message: `[TypesenseQueryDialect][toWireParams] '${earlier}' and '${label}' both set '${wireKey}' | Give it once`,
        });
      }

      tuned.set(wireKey, label);
      wire[wireKey] = wireValue;
    };

    const restEntries = Object.entries(rest);

    for (const [key, value] of restEntries) {
      if (value === undefined) {
        continue;
      }

      if (TuningWireKeys.isTuningKey(key)) {
        setTuning(key, value, QUERY_SOURCE);
        continue;
      }

      wire[SearchWireKeys.wireKey(key)] = value;
    }

    if (!engineParams) {
      return wire;
    }

    const engineEntries = Object.entries(engineParams);

    // engineParams keys are wire names, passed verbatim; the camelCase tuning names are also accepted and mapped, so a caller can type them with ITypesenseTuning.
    for (const [key, value] of engineEntries) {
      // `{ sortBy: condition ? sort : undefined }` is "not given", as an undefined field of the query is skipped above.
      if (value === undefined) {
        continue;
      }

      if (TuningWireKeys.isTuningKey(key)) {
        setTuning(key, value);
        continue;
      }

      // An entry with no value never replaces a parameter the dialect compiled.
      if (value === undefined || (value === null && Object.hasOwn(wire, key))) {
        continue;
      }

      wire[key] = value;
    }

    return wire;
  }

  /** Writes the mode dispatch, the vector clause and the `prefix` default onto `query`; everything engine-specific about a non-raw search lives here, so the repository tier stays neutral. */
  applySearchInput(opts: { query: ISearchQuery; input: TTranslatableSearchInput }): void {
    const { input } = opts;
    const searchQuery: ITypesenseSearchQuery = opts.query;

    switch (input.mode) {
      case SearchModes.KEYWORD: {
        if (input.query) {
          searchQuery.query = input.query;
        }

        if (input.queryBy) {
          searchQuery.queryBy = input.queryBy.join(',');
        }

        break;
      }
      case SearchModes.SEMANTIC: {
        // Vector search: prefix matching is meaningless and remote embedders reject it outright, so it defaults off - applyCommonParams still lets an explicit caller override it.
        searchQuery.prefix = false;

        if (input.nearVector) {
          searchQuery.vectorQuery = this.buildVectorClause({ ...input, field: input.vectorField });
          break;
        }

        if (!input.queryText) {
          throw getError({
            message: `[TypesenseQueryDialect][applySearchInput] semantic mode requires 'nearVector' or 'queryText'`,
          });
        }

        // Auto-embed: the engine vectorizes queryText against vectorField; vector_query carries k.
        searchQuery.query = input.queryText;
        searchQuery.queryBy = input.vectorField;
        searchQuery.vectorQuery = this.buildVectorClause({ ...input, field: input.vectorField });
        break;
      }
      case SearchModes.HYBRID: {
        // Same as semantic: the embedded query hits the remote embedder, which rejects prefix search.
        searchQuery.prefix = false;
        searchQuery.query = input.query;

        // Auto-embed (no nearVector) needs the embedding field in query_by; a supplied vector keeps text fields only.
        searchQuery.queryBy = input.nearVector
          ? input.queryBy.join(',')
          : [...input.queryBy, input.vectorField].join(',');

        searchQuery.vectorQuery = this.buildVectorClause({ ...input, field: input.vectorField });
        break;
      }
      default: {
        break;
      }
    }

    this.applyCommonParams({ query: searchQuery, input });

    // Applied after the common params so that turning highlighting off wins over highlightFields.
    if (input.mode === SearchModes.KEYWORD && input.highlight === false) {
      searchQuery.highlightFields = 'none';
    }
  }

  /** Builds Typesense's `<field>:([v1, v2, ...], k: N, alpha: A)` vector-search clause; an omitted `nearVector` emits an empty `[]`, Typesense's server-side auto-embed path, rather than requiring the caller to already hold a vector. */
  private buildVectorClause(opts: {
    field: string;
    nearVector?: number[];
    k?: number;
    alpha?: number;
    distanceThreshold?: number;
    ef?: number;
  }): string {
    const { field, nearVector, k, alpha, distanceThreshold, ef } = opts;

    const vectorCSV = (nearVector ?? [])
      .map((value) => {
        return this.escapeValue({ field, value });
      })
      .join(', ');

    let clause = `${field}:([${vectorCSV}]`;

    if (k !== undefined) {
      clause += `, k: ${k}`;
    }

    if (alpha !== undefined) {
      clause += `, alpha: ${alpha}`;
    }

    if (distanceThreshold !== undefined) {
      clause += `, distance_threshold: ${distanceThreshold}`;
    }

    if (ef !== undefined) {
      clause += `, ef: ${ef}`;
    }

    clause += ')';

    return clause;
  }

  /** Copies faceting/highlighting/grouping/tuning params (shared by keyword/semantic/hybrid, absent from `raw`) onto the query; arrays are comma-joined as `build` joins queryBy/fields. */
  private applyCommonParams(opts: {
    query: ITypesenseSearchQuery;
    input: TTranslatableSearchInput;
  }): void {
    const { query, input } = opts;

    if (input.facetBy) {
      query.facetBy = input.facetBy.join(',');
    }

    if (input.facetQuery !== undefined) {
      query.facetQuery = input.facetQuery;
    }

    if (input.maxFacetValues !== undefined) {
      query.maxFacetValues = input.maxFacetValues;
    }

    if (input.highlightFields) {
      query.highlightFields = input.highlightFields.join(',');
    }

    if (input.highlightFullFields) {
      query.highlightFullFields = input.highlightFullFields.join(',');
    }

    if (input.highlightStartTag !== undefined) {
      query.highlightStartTag = input.highlightStartTag;
    }

    if (input.highlightEndTag !== undefined) {
      query.highlightEndTag = input.highlightEndTag;
    }

    if (input.snippetThreshold !== undefined) {
      query.snippetThreshold = input.snippetThreshold;
    }

    if (input.groupBy) {
      query.groupBy = input.groupBy.join(',');
    }

    if (input.groupLimit !== undefined) {
      query.groupLimit = input.groupLimit;
    }

    if (input.groupMissingValues !== undefined) {
      query.groupMissingValues = input.groupMissingValues;
    }

    if (input.queryByWeights) {
      query.queryByWeights = input.queryByWeights.join(',');
    }

    // engineParams carries Typesense's own wire-keyed tuning params, merged verbatim by toWireParams; copied onto the query here so the single-search path reaches that merge.
    if (input.engineParams) {
      query.engineParams = input.engineParams;
    }
  }

  /**
   * this returned `''` for it - indistinguishable from "no constraint", which is precisely how an
   * empty `or` came to widen the query it was written to narrow. It now throws on that input.
   */
  toWhere(opts: { where: TWhere }): string {
    const compiled = this.compileWhere({ where: opts.where });

    switch (compiled.outcome) {
      case SearchFilterOutcomes.FILTER: {
        return compiled.filterBy;
      }
      case SearchFilterOutcomes.MATCH_ALL: {
        return '';
      }
      default: {
        throw getError({
          error: SearchErrors.UNSUPPORTED_OPERATOR,
          message: `[TypesenseQueryDialect][toWhere] This where compiles to MATCH-NOTHING, which a filter_by string cannot express | engine: '${ENGINE}' | returning '' here would match EVERYTHING - call compileWhere() and honour its 'matchNone' outcome instead`,
        });
      }
    }
  }

  /** Compiles a `TWhere` into a Typesense `filter_by` expression or one of the two absorbing outcomes. Top-level keys conjoin. */
  compileWhere(opts: { where: TWhere; capabilities?: ISearchCompileCapabilities }): TCompiledWhere {
    const { where, capabilities } = opts;
    const clauses: TCompiledWhere[] = [];

    for (const key in where) {
      // TWhere<T = any> is a mapped-over-`any` type with no narrower runtime shape to recover here; `unknown` is the honest type for a `for...in` value.
      const value: unknown = where[key];

      if (value === undefined) {
        continue;
      }

      switch (key) {
        case QueryOperators.AND: {
          clauses.push(this.compileLogicalGroup({ value, capabilities, isDisjunction: false }));
          break;
        }
        case QueryOperators.OR: {
          clauses.push(this.compileLogicalGroup({ value, capabilities, isDisjunction: true }));
          break;
        }
        default: {
          clauses.push(this.compileFieldClause({ field: key, value, capabilities }));
        }
      }
    }

    return SearchDialect.reduceCompiled({ clauses, isDisjunction: false, joiner: ' && ' });
  }

  /** @see ISearchQueryDialect.canExpress */
  canExpress(opts: { operator: string }): boolean {
    return CAN_EXPRESS[opts.operator] ?? false;
  }

  /** @see ISearchQueryDialect.conjoin */
  conjoin(opts: { clauses: TCompiledWhere[] }): TCompiledWhere {
    const { clauses } = opts;
    const combined = SearchDialect.reduceCompiled({
      clauses,
      isDisjunction: false,
      joiner: ' && ',
    });

    // Parenthesised once two clauses actually join, reproducing byte-for-byte what the previous
    // `{ and: [defaultWhere, where] }` merge emitted through the logical-group path.
    return clauses.filter((clause) => {
      return clause.outcome === SearchFilterOutcomes.FILTER;
    }).length > 1
      ? SearchDialect.parenthesize({ compiled: combined })
      : combined;
  }

  includeNotSupportedError(): Error {
    return getError({
      message:
        '[TypesenseQueryDialect][build] search() does not support "include" - relations cannot be translated to a Typesense filter',
    });
  }

  fieldNotFoundError(opts: { clause: TRequestFilterClause; field: string }): Error {
    return SearchDialect.fieldNotFoundError({
      field: opts.field,
      engine: ENGINE,
      method: opts.clause === 'order' ? 'toOrderBy' : 'compileWhere',
    });
  }

  private toOrderBy(opts: { order: string[]; capabilities?: ISearchCompileCapabilities }): string {
    const { order, capabilities } = opts;

    SortByWire.assertFieldCount({ count: order.length, method: 'build' });

    return order
      .map((entry) => {
        const { field, direction } = Sorts.parseEntry({ entry });

        SearchDialect.assertKnownField({
          field,
          engine: ENGINE,
          capabilities,
          method: 'toOrderBy',
        });

        return `${field}:${direction}`;
      })
      .join(',');
  }

  /** A logical group always parenthesises, so precedence never depends on where the group sat in the tree. */
  private compileLogicalGroup(opts: {
    value: unknown;
    capabilities?: ISearchCompileCapabilities;
    isDisjunction: boolean;
  }): TCompiledWhere {
    const { value, capabilities, isDisjunction } = opts;
    const items = Array.isArray(value) ? value : [value];

    const clauses = items.map((item) => {
      // Only an object is a where.
      if (!Parser.isPlainRecord(item)) {
        throw getError({
          message: `[TypesenseQueryDialect][toWhere] search() expected a logical group member to be an object | got: ${JSON.stringify(item)}`,
        });
      }

      return this.compileWhere({ where: item, capabilities });
    });

    // An empty member (`{}`) compiles to matchAll and the algebra absorbs it correctly: identity
    // under `and`, absorbing under `or`. Dropping it by string-length, as this once did, is what
    // turned `or: []` into "no constraint".
    return SearchDialect.parenthesize({
      compiled: SearchDialect.reduceCompiled({
        clauses,
        isDisjunction,
        joiner: isDisjunction ? ' || ' : ' && ',
      }),
    });
  }

  private compileFieldClause(opts: {
    field: string;
    value: unknown;
    capabilities?: ISearchCompileCapabilities;
  }): TCompiledWhere {
    const { field, value, capabilities } = opts;

    SearchDialect.assertKnownField({ field, engine: ENGINE, capabilities });

    if (Array.isArray(value)) {
      // Mirrors relational `buildValueCondition`: an empty IN-list can match nothing, so it is
      // absorbing false - NOT the malformed `field:=[]` this used to emit.
      return value.length === 0
        ? { outcome: SearchFilterOutcomes.MATCH_NONE }
        : SearchDialect.toFilterClause({
            filterBy: `${field}:=[${this.escapeArray({ field, value })}]`,
          });
    }

    if (!SearchDialect.isOperatorObject(value)) {
      return SearchDialect.toFilterClause({
        filterBy: `${field}:=${this.escapeValue({ field, value })}`,
      });
    }

    const clauses = Object.entries(value).map(([op, opValue]) => {
      return this.compileOperatorClause({ field, op, value: opValue });
    });

    const combined = SearchDialect.reduceCompiled({
      clauses,
      isDisjunction: false,
      joiner: ' && ',
    });

    // Parenthesised only when more than one operator actually contributed a filter, preserving the
    // exact shape callers already assert on for the single-operator case.
    return clauses.filter((clause) => {
      return clause.outcome === SearchFilterOutcomes.FILTER;
    }).length > 1
      ? SearchDialect.parenthesize({ compiled: combined })
      : combined;
  }

  private compileOperatorClause(opts: {
    field: string;
    op: string;
    value: unknown;
  }): TCompiledWhere {
    const { field, op, value } = opts;

    switch (op) {
      case QueryOperators.EQ: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.NEQ:
      case QueryOperators.NE: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:!=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.IS: {
        // Mirrors PostgresQueryOperators.FNS[IS] (maps null to isNull(column)) for a real value; the null form is the NO_NULL_REASON limitation.
        if (value === null) {
          this.logger
            .for(this.compileOperatorClause.name)
            .warn(
              'Unsupported operator | operator: %s | field: %s | engine: %s | reason: %s',
              op,
              field,
              ENGINE,
              NO_NULL_REASON,
            );

          return SearchDialect.throwUnsupportedOperator({
            operator: op,
            field,
            engine: ENGINE,
            reason: NO_NULL_REASON,
          });
        }

        return SearchDialect.toFilterClause({
          filterBy: `${field}:=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.IS_NOT: {
        if (value === null) {
          this.logger
            .for(this.compileOperatorClause.name)
            .warn(
              'Unsupported operator | operator: %s | field: %s | engine: %s | reason: %s',
              op,
              field,
              ENGINE,
              NO_NULL_REASON,
            );

          return SearchDialect.throwUnsupportedOperator({
            operator: op,
            field,
            engine: ENGINE,
            reason: NO_NULL_REASON,
          });
        }

        return SearchDialect.toFilterClause({
          filterBy: `${field}:!=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.GT: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:>${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.GTE: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:>=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.LT: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:<${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.LTE: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:<=${this.escapeValue({ field, value })}`,
        });
      }
      case QueryOperators.IN:
      case QueryOperators.INQ: {
        // Relational: `inq: []` -> sql`false`. Nothing is a member of the empty set.
        if (Array.isArray(value) && value.length === 0) {
          return { outcome: SearchFilterOutcomes.MATCH_NONE };
        }

        return SearchDialect.toFilterClause({
          filterBy: `${field}:=[${this.escapeArray({ field, value })}]`,
        });
      }
      case QueryOperators.NIN: {
        // Relational: `nin: []` -> sql`true`. Excluding nothing excludes nothing.
        if (Array.isArray(value) && value.length === 0) {
          return { outcome: SearchFilterOutcomes.MATCH_ALL };
        }

        return SearchDialect.toFilterClause({
          filterBy: `${field}:!=[${this.escapeArray({ field, value })}]`,
        });
      }
      case QueryOperators.BETWEEN: {
        return SearchDialect.toFilterClause({
          filterBy: `${field}:[${this.escapeBetween({ field, value })}]`,
        });
      }
      case QueryOperators.NOT_BETWEEN: {
        // De Morgan: NOT (min <= x <= max) is (x < min) OR (x > max). Typesense has no negated
        // range, but the rewrite is exact for any field that HAS a value.
        const [min, max] = this.assertBetweenTuple({ field, value });

        return SearchDialect.toFilterClause({
          filterBy: `(${field}:<${this.escapeValue({ field, value: min })} || ${field}:>${this.escapeValue({ field, value: max })})`,
        });
      }
      case QueryOperators.EXISTS:
      case QueryOperators.NOT_EXISTS: {
        // The same limitation as `is: null` - stated once, in NO_NULL_REASON.
        this.logger
          .for(this.compileOperatorClause.name)
          .warn(
            'Unsupported operator | operator: %s | field: %s | engine: %s | reason: %s',
            op,
            field,
            ENGINE,
            NO_NULL_REASON,
          );

        return SearchDialect.throwUnsupportedOperator({
          operator: op,
          field,
          engine: ENGINE,
          reason: NO_NULL_REASON,
        });
      }
      default: {
        this.logger
          .for(this.compileOperatorClause.name)
          .warn('Unsupported operator | operator: %s | field: %s | engine: %s', op, field, ENGINE);

        return SearchDialect.throwUnsupportedOperator({
          operator: op,
          field,
          engine: ENGINE,
        });
      }
    }
  }

  private escapeValue(opts: { field?: string; value: unknown }): string {
    const { field, value } = opts;

    if (typeof value === 'string') {
      if (value.includes('`')) {
        throw getError({
          message: `[TypesenseQueryDialect][toWhere] search() cannot safely represent a value containing a backtick | field: '${field}' | value: '${value}'`,
        });
      }

      return `\`${value}\``;
    }

    if (typeof value === 'number') {
      // NaN/Infinity would silently produce an unparseable filter_by token (e.g. 'price:>NaN') instead of a clear rejection.
      if (!Number.isFinite(value)) {
        throw getError({
          message: `[TypesenseQueryDialect][toWhere] search() does not support non-finite numbers (NaN/Infinity) | field: '${field}' | value: ${value}`,
        });
      }

      return String(value);
    }

    if (typeof value === 'boolean') {
      return String(value);
    }

    throw getError({
      message: `[TypesenseQueryDialect][toWhere] search() does not support this value type | field: '${field}' | value: ${JSON.stringify(value)}`,
    });
  }

  private escapeArray(opts: { field?: string; value: unknown }): string {
    const { field, value } = opts;

    if (!Array.isArray(value)) {
      throw getError({
        message: `[TypesenseQueryDialect][toWhere] search() expected an array value | field: '${field}' | value: ${JSON.stringify(value)}`,
      });
    }

    return value
      .map((item) => {
        return this.escapeValue({ field, value: item });
      })
      .join(',');
  }

  /** Shared by `between` and `notBetween` so the two cannot disagree on what a valid range is. */
  private assertBetweenTuple(opts: { field?: string; value: unknown }): [unknown, unknown] {
    const { field, value } = opts;

    if (!Array.isArray(value) || value.length !== 2) {
      throw getError({
        message: `[TypesenseQueryDialect][toWhere] search() 'between' requires a [min, max] tuple | field: '${field}' | value: ${JSON.stringify(value)}`,
      });
    }

    return [value[0], value[1]];
  }

  private escapeBetween(opts: { field?: string; value: unknown }): string {
    const { field, value } = opts;
    const [min, max] = this.assertBetweenTuple({ field, value });

    return `${this.escapeValue({ field, value: min })}..${this.escapeValue({ field, value: max })}`;
  }
}
