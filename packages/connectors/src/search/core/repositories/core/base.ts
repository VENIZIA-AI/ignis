import type { IRequestFilterJudge, ITransaction, TRequestFilterPart } from '@venizia/ignis-kernel';
import { MetadataRegistry } from '@venizia/ignis-kernel/metadata';
import { RequestFilterParts } from '@venizia/ignis-kernel/repository';
import type { TFields, TFilter, TLockOptions, TWhere } from '@venizia/ignis-kernel';
import { AbstractRepository } from '@venizia/ignis-kernel/repository';
import { DEFAULT_MAX_LIMIT } from '@venizia/ignis-kernel/repository';
import { SearchErrors } from '#src/search/core/common/index';
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';
import type { AbstractSearchDataSource } from '#src/search/core/datasources/index';
import type { BaseSearchEntity } from '#src/search/core/models/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TClass } from '@venizia/ignis-helpers/common';
import type {
  ISearchQuery,
  ISearchQueryDialect,
  TCompiledWhere,
} from '#src/search/core/repositories/common/index';
import { SearchFilterOutcomes } from '#src/search/core/repositories/common/index';
import { SearchDialect } from '#src/search/core/repositories/common/dialect';

/** The order a search query reads a filter in: `build` reads the order entries, then the caller's where is compiled. */
const SEARCH_READ_ORDER: ReadonlyArray<TRequestFilterPart> = [
  RequestFilterParts.ORDER,
  RequestFilterParts.WHERE,
];

/** Search-repository plumbing on `AbstractRepository`. `TDataSource` carries the concrete connector type through `this.connector`, so a concretely-bound repository reaches its engine's verbs uncast while an engine-agnostic one is forced to write `connector.alias?.…`. */
export abstract class SearchBaseRepository<
  TDocument extends object = object,
  TDataSource extends AbstractSearchDataSource = AbstractSearchDataSource,
> extends AbstractRepository<TDocument, TDocument> {
  constructor(
    dataSource?: TDataSource,
    opts?: { scope?: string; entityClass?: TClass<BaseSearchEntity> },
  ) {
    super(dataSource, opts);

    // A search repository never reads `virtual`: a model that declares one would silently return none of them.
    // The model comes from `entityClass` or from the `@repository` binding; a repository with neither has no model to read.
    const hasModel =
      opts?.entityClass !== undefined ||
      MetadataRegistry.getInstance().repositories.binding({ target: new.target }) !== undefined;

    if (hasModel && this.modelSettings?.properties?.virtual) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${this.constructor.name}] The model '${this.entity.name}' declares virtual columns, which only a relational model reads`,
      });
    }
  }

  override get dataSource(): TDataSource {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the base class stores it wider; this class only ever receives its own generic
    return super.dataSource as TDataSource;
  }

  override set dataSource(value: TDataSource) {
    super.dataSource = value;
  }

  override get entity(): BaseSearchEntity {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the base getter has no generic of its own; a search repository only ever receives a `BaseSearchEntity`
    return super.entity as BaseSearchEntity;
  }

  override set entity(value: BaseSearchEntity) {
    super.entity = value;
  }

  get collectionName(): string {
    return this.entity.name;
  }

  protected get connector(): ReturnType<TDataSource['getConnector']> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the data source answers its connector through the shared contract; the type names it from the same generic
    return this.dataSource.getConnector() as ReturnType<TDataSource['getConnector']>;
  }

  protected get queryDialect(): ISearchQueryDialect {
    return this.dataSource.getQueryDialect();
  }

  /**
   * A request filter naming a hidden field is refused with the error the engine's dialect gives for a field the collection does
   * not declare. The filter is read as `buildQuery` reads it: an `include` is refused first, then the order entries, then the
   * where keys; a piece the dialect refuses on its own is refused with the dialect's error.
   */
  protected override createRequestFilterJudge(): IRequestFilterJudge {
    const judge = super.createRequestFilterJudge();

    return {
      ...judge,
      refuse: ({ clause, key }) => {
        return this.queryDialect.fieldNotFoundError({ clause, field: key });
      },
      readOrder: () => {
        return SEARCH_READ_ORDER;
      },
      filterRefusal: ({ filter }) => {
        return filter.include ? this.queryDialect.includeNotSupportedError() : undefined;
      },
      queryRefusal: ({ part, value }) => {
        return SearchBaseRepository.refusalOf({
          task: () => {
            if (part === RequestFilterParts.WHERE) {
              this.queryDialect.compileWhere({
                where: value,
                capabilities: { fields: this.collectionFields },
              });
            } else if (part === RequestFilterParts.ORDER) {
              this.queryDialect.build({
                filter: { order: [value] },
                capabilities: { fields: this.collectionFields },
              });
            }
          },
        });
      },
    };
  }

  /** The error `task` throws, or `undefined`. */
  private static refusalOf(opts: { task: () => void }): Error | undefined {
    try {
      opts.task();
    } catch (error) {
      return error instanceof Error
        ? error
        : getError({ message: 'A value that is not an Error was thrown', cause: error });
    }

    return undefined;
  }

  get multiSearch(): TDataSource['multiSearch'] {
    return this.dataSource.multiSearch.bind(this.dataSource);
  }

  override setDataSource(opts: { dataSource: TDataSource }): void {
    super.setDataSource(opts);
  }

  /** WRITE responses never pass through the engine's exclude-fields filter, so the hidden properties are stripped here - the relational branch gets the same guarantee from `.returning(visibleProperties)`. */
  protected omitHiddenFields<R>(document: R): R {
    const hiddenFields = this.hiddenFields;

    if (hiddenFields.length === 0 || document === null || typeof document !== 'object') {
      return document;
    }

    const visible = { ...document };
    this.deleteHidden({ target: visible, path: '' });

    return visible;
  }

  private _hiddenPaths?: {
    names: ReadonlySet<string>;
    parents: ReadonlySet<string>;
    prefixes: readonly string[];
  };

  /** The hidden names, every dotted prefix of one, and each name with its trailing dot. Memoized per repository instance, like `nullableFields`. */
  private get hiddenPaths(): NonNullable<typeof this._hiddenPaths> {
    this._hiddenPaths ??= {
      names: new Set(this.hiddenFields),
      prefixes: this.hiddenFields.map((name) => {
        return `${name}.`;
      }),
      parents: new Set(
        this.hiddenFields.flatMap((name) => {
          const parts = name.split('.');

          return parts.slice(1).map((_, index) => {
            return parts.slice(0, index + 1).join('.');
          });
        }),
      ),
    };

    return this._hiddenPaths;
  }

  /** Deletes from `target`, a copy at the dotted `path`, every key that is hidden: nested, or written flat as `meta.pin`. */
  private deleteHidden(opts: { target: object; path: string }): void {
    const { target, path } = opts;
    const { names, parents, prefixes } = this.hiddenPaths;

    const targetKeys = Object.keys(target);

    for (const key of targetKeys) {
      const name = path === '' ? key : `${path}.${key}`;

      const isUnderHidden =
        name.includes('.') &&
        prefixes.some((item) => {
          return name.startsWith(item);
        });

      if (names.has(name) || isUnderHidden) {
        Reflect.deleteProperty(target, key);
        continue;
      }

      if (parents.has(name)) {
        const value: unknown = Reflect.get(target, key);
        Reflect.set(target, key, this.copyWithoutHidden({ value, key, path: name }));
      }
    }
  }

  /** A copy of `value`, found at `path` above a hidden field, without it; the engine's own object is not changed. */
  private copyWithoutHidden(opts: { value: unknown; key: string; path: string }): unknown {
    const { value, key, path } = opts;

    if (value === null || typeof value !== 'object') {
      return value;
    }

    // Once per value, with its key, as JSON.stringify calls it; what it returns is not converted again.
    const toJSON: unknown = Reflect.get(value, 'toJSON');
    const json: unknown =
      typeof toJSON === 'function' ? Reflect.apply(toJSON, value, [key]) : value;

    // A Date, for one, is sent as a primitive: nothing is nested under it, so it stays as it is.
    if (json === null || typeof json !== 'object') {
      return value;
    }

    if (Array.isArray(json)) {
      return json.map((item, index) => {
        return this.copyWithoutHidden({ value: item, key: String(index), path });
      });
    }

    const copy = { ...json };

    // Left on the copy, it would convert the value a second time when the answer is written.
    if (typeof Reflect.get(copy, 'toJSON') === 'function') {
      Reflect.deleteProperty(copy, 'toJSON');
    }

    this.deleteHidden({ target: copy, path });

    return copy;
  }

  private _nullableFields?: readonly string[];

  /** Names of the fields declared `nullable`: the engine keeps no null, so a read puts it back. Memoized per repository instance, like `collectionFields`. */
  protected get nullableFields(): readonly string[] {
    this._nullableFields ??= (this.entity?.schema?.fields ?? [])
      .filter((item) => {
        return item.nullable;
      })
      .map((item) => {
        return item.name;
      });

    return this._nullableFields;
  }

  /**
   * The nullable fields a read fills: with a selection (`filter.fields`, which becomes the engine's
   * include list) only the selected ones, because every other key is absent by the caller's own
   * choice and `TRow` says so. No selection, or an empty one the engine reads as none: all of them.
   */
  protected selectedNullableFields(opts: { fields?: TFields }): readonly string[] {
    const names = opts.fields ? SearchDialect.toFieldNames({ fields: opts.fields }) : [];

    return names.length === 0
      ? this.nullableFields
      : this.nullableFields.filter((name) => {
          return names.includes(name);
        });
  }

  /** A document as it leaves the repository: a nullable field the engine dropped is `null` again, a hidden field is gone. The engine's own object is not changed. Writes have no selection. */
  protected shapeDocument<R>(document: R, opts: { fields?: TFields } = {}): R {
    return this.shapeWith({ document, nullable: this.selectedNullableFields(opts) });
  }

  /**
   * A hit's `highlight` as it leaves the repository: it is built from the document's own fields (Meilisearch copies `_formatted`,
   * which holds every retrieved attribute), so it loses the hidden fields the document loses. A record loses its hidden keys;
   * a list of entries loses those whose `field` is hidden. Anything else is returned as it is.
   */
  protected shapeHighlight<R>(highlight: R): R {
    const hiddenFields = this.hiddenFields;

    if (hiddenFields.length === 0 || highlight === null || typeof highlight !== 'object') {
      return highlight;
    }

    if (Array.isArray(highlight)) {
      const judge = this.createRequestFilterJudge();

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a filtered list is a list of the same entries, which the unresolved `R` cannot show
      return highlight.filter((entry) => {
        const name =
          entry !== null && typeof entry === 'object' ? Reflect.get(entry, 'field') : undefined;

        // An entry for a parent of a hidden field goes too: its snippet is built from the whole value.
        return typeof name !== 'string' || !judge.isHidden({ key: name });
      }) as R;
    }

    return this.omitHiddenFields(highlight);
  }

  protected shapeDocuments<R>(documents: R[], opts: { fields?: TFields } = {}): R[] {
    if (this.hiddenFields.length === 0 && this.nullableFields.length === 0) {
      return documents;
    }

    const nullable = this.selectedNullableFields(opts);

    return documents.map((document) => {
      return this.shapeWith({ document, nullable });
    });
  }

  private shapeWith<R>(opts: { document: R; nullable: readonly string[] }): R {
    const { document, nullable } = opts;

    if (nullable.length === 0 || document === null || typeof document !== 'object') {
      return this.omitHiddenFields(document);
    }

    const missing = nullable.filter((name) => {
      return Reflect.get(document, name) == null;
    });

    return this.omitHiddenFields({
      ...document,
      ...Object.fromEntries(
        missing.map((name) => {
          return [name, null];
        }),
      ),
    });
  }

  /** No search engine here has a transaction primitive (this tier is engine-neutral - Typesense and Meilisearch both inherit it) - a caller-supplied options.transaction is rejected loudly instead of silently running outside the transaction the caller expects. */
  protected assertNoTransaction(opts?: { transaction?: ITransaction }): void {
    if (!opts?.transaction) {
      return;
    }

    ApplicationError.throwNotSupported({
      scope: this.dataSource.constructor.name,
      feature: 'Transactions',
    });
  }

  /** Row-level locking (SELECT ... FOR UPDATE) has no search-engine equivalent - same NotSupported convention as assertNoTransaction. */
  protected assertNoLock(opts?: { lock?: TLockOptions }): void {
    if (!opts?.lock) {
      return;
    }

    ApplicationError.throwNotSupported({
      scope: this.dataSource.constructor.name,
      feature: 'Row-level locking',
    });
  }

  private _collectionFields?: Set<string>;

  /**
   * Field names the collection declares, or undefined when it declares none - which means
   * "unvalidated", not "no fields": an entity carrying no `ISearchCollectionDefinition` must
   * compile exactly as it did before field checking existed.
   *
   * Read from the entity's own typed `schema` rather than by casting into `entity.constructor`;
   * `BaseSearchEntity.schema` is instance-side and already an `ISearchCollectionDefinition`.
   * Memoized per repository instance - the definition is frozen after boot.
   */
  protected get collectionFields(): ReadonlySet<string> | undefined {
    if (!this._collectionFields) {
      const fields = this.entity?.schema?.fields;
      this._collectionFields = new Set(
        (fields ?? []).map((field) => {
          return field.name;
        }),
      );
    }

    return this._collectionFields.size > 0 ? this._collectionFields : undefined;
  }

  /**
   * Builds a dialect-translated query, always stripping hiddenFields.
   *
   * The caller's `where` and the repository-owned `defaultWhere` are compiled SEPARATELY and
   * combined after, rather than merged into one tree first. Merging first makes the two
   * indistinguishable, and the repository's own clause would then have to satisfy the
   * caller-facing field check: `SprocketDocument` in integration-wiring.test.ts declares
   * [title, secretCode] but carries `query.filter: { where: { isActive: true } }`, so every
   * request through it would 400 ITSELF. Compiling separately makes the trust boundary a matter
   * of WHICH CALL IS MADE, which - unlike a flag threaded through the recursion - cannot be wrong
   * at a nested level.
   */
  protected buildQuery(opts: {
    filter?: TFilter;
    shouldSkipDefaultFilter?: boolean;
  }): ISearchQuery {
    const { filter, shouldSkipDefaultFilter } = opts;
    const defaultWhere = shouldSkipDefaultFilter ? undefined : this.defaultWhere;

    this.assertLimitWithinCeiling({ limit: filter?.limit });

    // `where` is withheld from `build` and compiled below: handing it over merged would field-check
    // the repository's own clause along with the caller's.
    const query = this.queryDialect.build({
      filter: filter ? { ...filter, where: undefined } : undefined,
      hiddenFields: this.hiddenFields,
      capabilities: { fields: this.collectionFields },
    });

    const compiled = this.compileEffectiveWhere({ where: filter?.where, defaultWhere });

    switch (compiled.outcome) {
      case SearchFilterOutcomes.FILTER: {
        query.filterBy = compiled.filterBy;
        break;
      }
      case SearchFilterOutcomes.MATCH_NONE: {
        query.matchNone = true;
        break;
      }
      case SearchFilterOutcomes.MATCH_ALL:
      default: {
        // Vacuously true - nothing to set and nothing to short-circuit. Spelled out rather than
        // left as an unwritten else, so all three outcomes are visibly accounted for.
        break;
      }
    }

    return query;
  }

  /**
   * Refuses a caller-supplied page larger than this model allows.
   *
   * POLICY, and the counterweight to a guardrail this tier removed: an engine used to refuse more
   * than 250 hits per page, so an unreasonable `limit` failed fast and cheap. Now that such a page
   * is served, something has to decide when it is unreasonable, and the framework would otherwise
   * be less safe than before it could satisfy the request.
   *
   * It lives in `buildQuery` because that is the one point BOTH `find()` and `search()` pass
   * through - enforcing in `find()` alone would leave `search()` as a way around it, which is not
   * a ceiling. `mode: 'raw'` bypasses `buildQuery` and therefore bypasses this deliberately: raw
   * is the documented escape hatch and its callers own the consequences. They still cannot exceed
   * the connector's physical ceiling, which is the intended layering - policy is opt-out-able,
   * physics is not.
   */
  protected override assertLimitWithinCeiling(opts: { limit?: number; scope?: string }): void {
    const { limit } = opts;
    const ceiling = this.maxLimit ?? DEFAULT_MAX_LIMIT;

    if (limit === undefined) {
      return;
    }

    // The lower bound the base class checks, restated here because this override replaces it. A
    // negative limit tested `<= ceiling` and passed, and the engines answer it inconsistently.
    if (!Number.isInteger(limit) || limit < 0) {
      throw getError({
        message: `[${this.constructor.name}][buildQuery] Invalid 'limit' | Expected a non-negative integer | Got: ${limit}`,
      });
    }

    if (limit <= ceiling) {
      return;
    }

    throw getError({
      error: SearchErrors.PAGE_TOO_LARGE,
      message: `[${this.constructor.name}][buildQuery] Requested page exceeds this model's limit | collection: '${this.collectionName}' | requested: ${limit} | maximum: ${ceiling} | raise it with @model settings.query.limit.max if larger pages are genuinely needed`,
    });
  }

  /**
   * Compiles the caller clause (field-checked) and the repository-owned default clause
   * (unchecked), then ANDs them via the dialect - `defaultWhere` first, preserving the order the
   * previous `{ and: [defaultWhere, where] }` merge produced.
   */
  protected compileEffectiveWhere(opts: { where?: TWhere; defaultWhere?: TWhere }): TCompiledWhere {
    const { where, defaultWhere } = opts;
    const dialect = this.queryDialect;
    const clauses: TCompiledWhere[] = [];

    if (defaultWhere) {
      clauses.push(dialect.compileWhere({ where: defaultWhere }));
    }

    if (where) {
      clauses.push(
        dialect.compileWhere({ where, capabilities: { fields: this.collectionFields } }),
      );
    }

    return dialect.conjoin({ clauses });
  }
}
