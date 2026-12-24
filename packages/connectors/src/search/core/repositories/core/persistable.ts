import { SearchErrors } from '#src/search/core/common/index';
import type { AbstractSearchDataSource } from '#src/search/core/datasources/index';
import type { IImportResult } from '#src/search/core/index';
import type { BaseSearchEntity } from '#src/search/core/models/index';
import { SearchFilterOutcomes } from '#src/search/core/repositories/common/index';
import type { TClass, TNullable } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { IdType, IExtraOptions, TCount, TWhere } from '@venizia/ignis-kernel';
import { EntityId, RepositoryOperationScopes } from '@venizia/ignis-kernel/repository';
import { ReadableSearchRepository } from './readable.ts';

/** Write-tier search-repository - creates/updates through the connector, dialect-translating `where` clauses. */
export class PersistableSearchRepository<
  TDocument extends object = object,
  TDataSource extends AbstractSearchDataSource = AbstractSearchDataSource,
> extends ReadableSearchRepository<TDocument, TDataSource> {
  constructor(ds?: TDataSource, opts?: { scope?: string; entityClass?: TClass<BaseSearchEntity> }) {
    super(ds, opts);
    this._operationScope = RepositoryOperationScopes.READ_WRITE;
  }

  /** Narrows one `unknown` `IImportResult.responses` row enough to read the per-row `success` flag `createAll` filters on. */
  private static isImportRowLike(value: unknown): value is { success?: boolean } {
    return typeof value === 'object' && value !== null;
  }

  override create(opts: {
    data: TDocument;
    options: IExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  override create<R = TDocument>(opts: {
    data: TDocument;
    options?: IExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  override async create<R = TDocument>(opts: {
    data: TDocument;
    options?: IExtraOptions & { shouldReturn?: boolean };
  }): Promise<TCount & { data: TNullable<R> }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const created = await this.connector.document.create<TDocument>({
      collection: this.collectionName,
      document: opts.data,
    });

    if (opts.options?.shouldReturn === false) {
      return { count: 1, data: null };
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the type of the created document; the engine's answer is not checked against it
    return { count: 1, data: this.shapeDocument(created as R) };
  }

  override createAll(opts: {
    data: Array<TDocument>;
    options: IExtraOptions & { shouldReturn: false; batchSize?: number };
  }): Promise<TCount & { data: undefined | null }>;

  override createAll<R = TDocument>(opts: {
    data: Array<TDocument>;
    options?: IExtraOptions & { shouldReturn?: true; batchSize?: number };
  }): Promise<TCount & { data: Array<R> }>;

  /** Delegates to import(). Typesense's bulk import reports only per-row success/fail with no echoed document, so "created" is the caller's input rows filtered to the accepted ones. */
  override async createAll<R = TDocument>(opts: {
    data: Array<TDocument>;
    options?: IExtraOptions & { shouldReturn?: boolean; batchSize?: number };
  }): Promise<TCount & { data: TNullable<Array<R>> }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const { data, options } = opts;
    const rs = await this.import({ documents: data, batchSize: options?.batchSize });

    if (options?.shouldReturn === false) {
      return { count: rs.count.success, data: null };
    }

    const created = data.filter((_document, index) => {
      const response = rs.responses[index];

      return PersistableSearchRepository.isImportRowLike(response)
        ? response.success !== false
        : true;
    });

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `created` is the caller's own input rows (a bulk import echoes none), named `R` unchecked, as on the single create
    return { count: rs.count.success, data: this.shapeDocuments(created as unknown as Array<R>) };
  }

  override updateById(opts: {
    id: IdType;
    data: Partial<TDocument>;
    options: IExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  override updateById<R = TDocument>(opts: {
    id: IdType;
    data: Partial<TDocument>;
    options?: IExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  /** Guards against defaultWhere by re-reading via findById first (costs one read; skippable via shouldSkipDefaultFilter). A guard failure throws the same sanitized 404 as a missing document. */
  override async updateById<R = TDocument>(opts: {
    id: IdType;
    data: Partial<TDocument>;
    options?: IExtraOptions & { shouldReturn?: boolean };
  }): Promise<TCount & { data: TNullable<R> }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const { id, data, options } = opts;
    EntityId.assertScalar({ id, operationName: 'updateById' });

    if (this.defaultWhere && !options?.shouldSkipDefaultFilter) {
      const found = await this.findById({ id, options });

      if (!found) {
        throw getError({
          error: SearchErrors.NOT_FOUND,
          message: `[${this.constructor.name}][updateById] Document not found or excluded by the default filter | Collection: ${this.collectionName} | Id: ${id}`,
        });
      }
    }

    const updated = await this.connector.document.update<TDocument>({
      collection: this.collectionName,
      id: String(id),
      document: data,
    });

    if (options?.shouldReturn === false) {
      return { count: 1, data: null };
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the type of the updated document; the engine's answer is not checked against it
    return { count: 1, data: this.shapeDocument(updated as R) };
  }

  /** Count-only: search engines have no RETURNING and no extra read is bolted on, so `data` is always `null` and `shouldReturn` is rejected at the type level - callers wanting the affected documents read them before updating. */
  override async updateBy(opts: {
    data: Partial<TDocument>;
    where: TWhere;
    options?: Omit<IExtraOptions, 'shouldReturn'> & { force?: boolean };
  }): Promise<TCount & { data: null }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const { data, where, options } = opts;
    const { filterBy, matchNone } = this.buildScopedFilter({
      where,
      shouldSkipDefaultFilter: options?.shouldSkipDefaultFilter,
    });

    // Checked BEFORE the undefined guard: an absorbing where selects no document, which is a
    // well-formed request to update nothing - not the "no effective where" the guard refuses.
    if (matchNone) {
      return { count: 0, data: null };
    }

    if (filterBy === undefined || (!options?.force && this.isEmptyCallerWhere({ where }))) {
      throw getError({
        message: `[${this.constructor.name}][updateBy] DENY to perform | Collection: ${this.collectionName} | Empty where condition - a bulk update needs a where; options.force updates what @model settings.query.filter matches, never an unfiltered collection`,
      });
    }

    const result = await this.connector.document.updateBy<TDocument>({
      collection: this.collectionName,
      document: data,
      filterBy,
    });

    return { count: result.updatedCount, data: null };
  }

  override deleteById(opts: {
    id: IdType;
    options: IExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  override deleteById<R = TDocument>(opts: {
    id: IdType;
    options?: IExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  /** Guards against defaultWhere same as updateById: an excluded document reports { count: 0 }, same as a genuinely missing one. Skippable via shouldSkipDefaultFilter. */
  override async deleteById<R = TDocument>(opts: {
    id: IdType;
    options?: IExtraOptions & { shouldReturn?: boolean };
  }): Promise<TCount & { data: TNullable<R> }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const { id, options } = opts;
    EntityId.assertScalar({ id, operationName: 'deleteById' });
    let found: TNullable<TDocument> = null;

    if (this.defaultWhere && !options?.shouldSkipDefaultFilter) {
      const result = await this.findById({ id, options });
      found = result;

      if (!found) {
        return { count: 0, data: null };
      }
    }

    const didDelete = await this.connector.document.delete({
      collection: this.collectionName,
      id: String(id),
    });

    if (!didDelete) {
      return { count: 0, data: null };
    }

    // Typesense's delete has no RETURNING equivalent: `data` is what the `query.filter` guard above already read, if it did.
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the type of the document read before the delete
    const data = options?.shouldReturn === false ? null : ((found as R) ?? null);

    return { count: 1, data };
  }

  /** Count-only like updateBy. A where that restricts nothing is refused without options.force. With force, the delete takes the filter that is left (settings.query.filter unless skipped, or a subclass scope) and empties the collection only when none is left; a truncate reports no per-document count, so it returns { count: 0, data: null }. */
  override async deleteBy(opts: {
    where: TWhere;
    options?: Omit<IExtraOptions, 'shouldReturn'> & { force?: boolean };
  }): Promise<TCount & { data: null }> {
    this.assertNoTransaction(opts.options);
    this.assertNoLock(opts.options);

    const logger = this.logger.for(this.deleteBy.name);
    const { where, options } = opts;
    const { filterBy, matchNone } = this.buildScopedFilter({
      where,
      shouldSkipDefaultFilter: options?.shouldSkipDefaultFilter,
    });

    // Checked BEFORE the undefined guard, and the reason `matchNone` exists as a distinct outcome:
    // an absorbing where selects no document. Collapsing it to `undefined` would enter the branch
    // below and, with `force`, TRUNCATE the collection - the exact inversion of what was asked.
    if (matchNone) {
      return { count: 0, data: null };
    }

    // The caller's own `where` decides, as in a relational delete: the model's default filter is not a selection.
    if (!options?.force && this.isEmptyCallerWhere({ where })) {
      throw getError({
        message: `[${this.constructor.name}][deleteBy] DENY to perform | Collection: ${this.collectionName} | Empty where condition - pass options.force to delete what is left of the filter (@model settings.query.filter, unless shouldSkipDefaultFilter); when no filter is left, force empties the collection`,
      });
    }

    if (filterBy === undefined) {
      const didTruncate = await this.connector.document.deleteAll({
        collection: this.collectionName,
      });

      logger.warn(
        'TRUNCATED collection on explicit force (engine reports no per-document count) | Collection: %s | Truncated: %s',
        this.collectionName,
        didTruncate,
      );

      return { count: 0, data: null };
    }

    const deletedCount = await this.connector.document.deleteBy({
      collection: this.collectionName,
      filterBy,
    });

    return { count: deletedCount, data: null };
  }

  /** Bulk import through the neutral document facade. Per-row write `action` is Typesense-only vocabulary - callers needing it use `dataSource.getConnector().importDocuments(...)` directly. */
  import(opts: { documents: TDocument[]; batchSize?: number }): Promise<IImportResult<unknown>> {
    const { documents, batchSize } = opts;

    const importOpts: {
      collection: string;
      documents: TDocument[];
      batchSize?: number;
    } = {
      collection: this.collectionName,
      documents,
    };

    if (batchSize !== undefined) {
      importOpts.batchSize = batchSize;
    }

    return this.connector.document.import<TDocument>(importOpts);
  }

  /** Whether the caller's `where` restricts nothing, whatever the default filter adds to it. */
  private isEmptyCallerWhere(opts: { where?: TWhere }): boolean {
    const { where } = opts;

    if (!where) {
      return true;
    }

    // Compiled alone, not through `compileEffectiveWhere`: a scope added there is not the caller's.
    const compiled = this.queryDialect.compileWhere({
      where,
      capabilities: { fields: this.collectionFields },
    });

    return compiled.outcome === SearchFilterOutcomes.MATCH_ALL;
  }

  /** Resolves filterBy, AND-merging defaultWhere unless shouldSkipDefaultFilter. Returns undefined when there's no effective where - callers decide (updateBy refuses; deleteBy truncates). */
  protected buildFilterBy(opts: {
    where?: TWhere;
    shouldSkipDefaultFilter?: boolean;
  }): string | undefined {
    return this.buildScopedFilter(opts).filterBy;
  }

  /**
   * The write-path filter as THREE outcomes, because two of them are catastrophically different
   * here: `filterBy: undefined` means "no effective where", which `deleteBy` treats as licence to
   * truncate when `force` is set. An absorbing where must never land there -
   * `deleteBy({ where: { or: permittedIds.map(...) } })` on an EMPTY permission list has to
   * delete nothing, not the entire collection. `matchNone` is what keeps the two apart.
   */
  protected buildScopedFilter(opts: { where?: TWhere; shouldSkipDefaultFilter?: boolean }): {
    filterBy?: string;
    matchNone: boolean;
  } {
    const { where, shouldSkipDefaultFilter } = opts;

    const query = this.buildQuery({
      filter: where !== undefined ? { where } : undefined,
      shouldSkipDefaultFilter,
    });

    return { filterBy: query.filterBy, matchNone: query.matchNone === true };
  }
}
