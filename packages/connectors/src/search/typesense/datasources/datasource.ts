import { BaseSearchDataSource } from '#src/search/core/datasources/index';
import type { ISearchCollectionDefinition } from '#src/search/core/models/index';
import type {
  ISearchQueryDialect,
  TMultiSearchEntry,
} from '#src/search/core/repositories/common/index';
import type { ISearchableDataSourceCapabilities } from '@venizia/ignis-kernel';
import type { Client } from 'typesense';
import type { CollectionCreateSchema } from 'typesense/lib/Typesense/Collections';
import type {
  IMultiSearchResult,
  ITypesenseConnectorOptions,
  ITypesenseDataSourceSettings,
  IUnionSearchResult,
  TDocumentSchema,
  TSearchOptions,
} from '../common/index.ts';
import { TypesenseCollectionCompiler } from '../compiler/index.ts';
import { TypesenseConnector } from '../connector/index.ts';
import type { ITypesenseTuning } from '../repositories/common/index.ts';
import { TypesenseQueryDialect } from '../repositories/dialect/query-dialect.ts';

/** Typesense-backed search datasource: builds/injects a connector, compiles the neutral DSL, and provisions discovered collections. */
export class TypesenseDataSource extends BaseSearchDataSource<
  ITypesenseDataSourceSettings,
  TypesenseConnector
> {
  declare readonly $inferTuning?: ITypesenseTuning;

  /** Stateless dialect - shared across every TypesenseDataSource instance. */
  private static readonly queryDialect: ISearchQueryDialect = new TypesenseQueryDialect();

  protected createConnector(): TypesenseConnector {
    return new TypesenseConnector({
      name: this.name,
      ...this.settings,
    } satisfies ITypesenseConnectorOptions);
  }

  getClient(): Client {
    return this.getConnector().getClient();
  }

  getQueryDialect(): ISearchQueryDialect {
    return TypesenseDataSource.queryDialect;
  }

  /** Narrows the neutral `Promise<unknown>` to Typesense's own multi-search envelopes: `results[]` side by side, or ONE merged result set when `union` is set. */
  override multiSearch<T extends TDocumentSchema = TDocumentSchema>(opts: {
    searches: TMultiSearchEntry[];
    union: true;
    commonParams?: Omit<TMultiSearchEntry, 'collection'>;
    options?: TSearchOptions;
  }): Promise<IUnionSearchResult<T>>;
  override multiSearch<T extends TDocumentSchema = TDocumentSchema>(opts: {
    searches: TMultiSearchEntry[];
    union?: false;
    commonParams?: Omit<TMultiSearchEntry, 'collection'>;
    options?: TSearchOptions;
  }): Promise<IMultiSearchResult<T>>;
  override multiSearch<T extends TDocumentSchema = TDocumentSchema>(opts: {
    searches: TMultiSearchEntry[];
    union?: boolean;
    commonParams?: Omit<TMultiSearchEntry, 'collection'>;
    options?: TSearchOptions;
  }): Promise<IMultiSearchResult<T> | IUnionSearchResult<T>>;
  override multiSearch<T extends TDocumentSchema = TDocumentSchema>(opts: {
    searches: TMultiSearchEntry[];
    union?: boolean;
    commonParams?: Omit<TMultiSearchEntry, 'collection'>;
    options?: TSearchOptions;
  }): Promise<IMultiSearchResult<T> | IUnionSearchResult<T>> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the base data source answers `unknown`: this names the Typesense result, with the document type of the caller, which nothing here checks
    return super.multiSearch(opts) as Promise<IMultiSearchResult<T> | IUnionSearchResult<T>>;
  }

  override getCapabilities(): ISearchableDataSourceCapabilities {
    return {
      transactions: false,
      search: {
        vector: true,
        multi: true,
        union: true,
        synonyms: true,
      },
    };
  }

  compileCollection(opts: { definition: ISearchCollectionDefinition }): CollectionCreateSchema {
    return TypesenseCollectionCompiler.compile(opts);
  }

  async ensureCollection(opts: { definition: ISearchCollectionDefinition }): Promise<void> {
    const schema = this.compileCollection(opts);
    await this.getConnector().collection.ensure({ schema });
  }
}
