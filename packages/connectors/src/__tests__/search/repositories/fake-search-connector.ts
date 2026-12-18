import { getError } from '@venizia/ignis-helpers/core';

import { model } from '@venizia/ignis-kernel';
import { TypesenseDataSource } from '#src/search/typesense/datasources/index';
import { type TypesenseConnector } from '#src/search/typesense/connector/index';
import {
  type IImportResult,
  type ISearchAliasScoped,
  type ISearchCollectionScoped,
  type ISearchConnector,
  type ISearchDocumentScoped,
  type ISearchResult,
  type ISearchSynonymSetScoped,
} from '#src/search/core/index';
import {
  BaseSearchEntity,
  SearchCollectionFactory,
  field,
  type ISynonym,
} from '#src/search/core/models/index';
import { type ITypesenseDataSourceSettings } from '#src/search/typesense/common/index';

/** Records every connector call and serves canned responses; shared across the repository test suites so the fake stays in one place. */
export class FakeSearchEngineHelper implements ISearchConnector {
  searchCalls: Array<{ collection: string; params: unknown; options?: unknown }> = [];
  searchResponse: ISearchResult = { found: 0, isFoundExact: true, hits: [] };
  /** When non-empty, each search() consumes the next entry so read-retry tests can vary the response per attempt; falls back to `searchResponse` once drained. */
  searchResponses: Array<ISearchResult> = [];
  documents: Record<string, unknown> = {};

  createDocumentCalls: Array<{ collection: string; document: unknown }> = [];
  updateDocumentCalls: Array<{ collection: string; id: string; document: unknown }> = [];

  deleteDocumentCalls: Array<{ collection: string; id: string }> = [];
  deleteDocumentResult = true;

  importDocumentsCalls: Array<{
    collection: string;
    documents: unknown[];
    batchSize?: number;
    action?: string;
  }> = [];

  importDocumentsResponse: IImportResult<unknown> = {
    count: { success: 0, fail: 0 },
    responses: [],
  };

  updateByFilterCalls: Array<{ collection: string; document: unknown; filterBy: string }> = [];
  updateByFilterResponse: { updatedCount: number } = { updatedCount: 0 };

  deleteByFilterCalls: Array<{ collection: string; filterBy: string }> = [];
  deleteByFilterResponse = 0;

  deleteAllDocumentsCalls: Array<{ collection: string }> = [];
  deleteAllDocumentsResponse = true;

  countDocumentsCalls: Array<{ collection: string; filterBy?: string }> = [];
  countDocumentsResponse = 0;

  readonly collection: ISearchCollectionScoped = {
    create: () => {
      return this.createCollection();
    },
    ensure: () => {
      return this.ensureCollection();
    },
    get: () => {
      return this.getCollection();
    },
    list: () => {
      return this.listCollections();
    },
    exists: () => {
      return this.collectionExists();
    },
    patchSchema: () => {
      return this.patchCollectionSchema();
    },
    delete: () => {
      return this.deleteCollection();
    },
  };

  readonly alias: ISearchAliasScoped = {
    upsert: () => {
      return this.upsertAlias();
    },
    get: () => {
      return this.getAlias();
    },
  };

  readonly synonymSet: ISearchSynonymSetScoped = {
    upsert: () => {
      return this.upsertSynonymSet();
    },
    get: () => {
      return this.getSynonymSet();
    },
    list: () => {
      return this.listSynonymSets();
    },
    delete: () => {
      return this.deleteSynonymSet();
    },
    link: () => {
      return this.linkSynonymSets();
    },
  };

  readonly document: ISearchDocumentScoped = {
    create: (opts) => {
      return this.createDocument(opts);
    },
    get: (opts) => {
      return this.getDocument(opts);
    },
    count: (opts) => {
      return this.countDocuments(opts);
    },
    upsert: (opts) => {
      return this.upsertDocument(opts);
    },
    update: (opts) => {
      return this.updateDocument(opts);
    },
    delete: (opts) => {
      return this.deleteDocument(opts);
    },
    import: (opts) => {
      return this.importDocuments(opts);
    },
    updateBy: (opts) => {
      return this.updateByFilter(opts);
    },
    deleteBy: (opts) => {
      return this.deleteByFilter(opts);
    },
    deleteAll: (opts) => {
      return this.deleteAllDocuments(opts);
    },
    export: () => {
      return this.exportDocuments();
    },
  };

  async getHealth(): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async createCollection(): Promise<void> {}

  async ensureCollection(): Promise<never> {
    throw getError({
      message: '[FakeSearchEngineHelper][ensureCollection] Not needed for this test',
    });
  }

  async getCollection(): Promise<never> {
    throw getError({ message: '[FakeSearchEngineHelper][getCollection] Not needed for this test' });
  }

  async listCollections(): Promise<never[]> {
    return [];
  }

  async collectionExists(): Promise<boolean> {
    return true;
  }

  async patchCollectionSchema(): Promise<void> {}

  async deleteCollection(): Promise<boolean> {
    return true;
  }

  async upsertAlias(): Promise<void> {}

  async getAlias(): Promise<null> {
    return null;
  }

  async upsertSynonymSet(): Promise<void> {
    return undefined;
  }

  async getSynonymSet(): Promise<ISynonym[] | null> {
    return null;
  }

  async listSynonymSets(): Promise<string[]> {
    return [];
  }

  async deleteSynonymSet(): Promise<boolean> {
    return true;
  }

  async linkSynonymSets(): Promise<void> {
    return undefined;
  }

  async createDocument<T extends object>(opts: { collection: string; document: T }): Promise<T> {
    this.createDocumentCalls.push(opts);

    return opts.document;
  }

  async getDocument<T extends object>(opts: { collection: string; id: string }): Promise<T> {
    const document = this.documents[opts.id];

    if (!document) {
      throw getError({
        statusCode: 404,
        messageCode: 'core.search_engine.not_found',
        message: `[getDocument] ${opts.id} not found.`,
      });
    }

    return document as T;
  }

  async countDocuments(opts: { collection: string; filterBy?: string }): Promise<number> {
    this.countDocumentsCalls.push(opts);

    return this.countDocumentsResponse;
  }

  async upsertDocument<T extends object>(opts: { collection: string; document: T }): Promise<T> {
    return opts.document;
  }

  async updateDocument<T extends object>(opts: {
    collection: string;
    id: string;
    document: Partial<T>;
  }): Promise<T> {
    this.updateDocumentCalls.push(opts);

    return opts.document as T;
  }

  async deleteDocument(opts: { collection: string; id: string }): Promise<boolean> {
    this.deleteDocumentCalls.push(opts);

    return this.deleteDocumentResult;
  }

  async importDocuments<T extends object>(opts: {
    collection: string;
    documents: T[];
    batchSize?: number;
    action?: string;
  }): Promise<IImportResult<T>> {
    this.importDocumentsCalls.push(opts);

    return this.importDocumentsResponse as IImportResult<T>;
  }

  async updateByFilter<T extends object>(opts: {
    collection: string;
    document: Partial<T>;
    filterBy: string;
  }): Promise<{ updatedCount: number }> {
    this.updateByFilterCalls.push(opts);

    return this.updateByFilterResponse;
  }

  async deleteByFilter(opts: { collection: string; filterBy: string }): Promise<number> {
    this.deleteByFilterCalls.push(opts);

    return this.deleteByFilterResponse;
  }

  async deleteAllDocuments(opts: { collection: string }): Promise<boolean> {
    this.deleteAllDocumentsCalls.push(opts);

    return this.deleteAllDocumentsResponse;
  }

  async exportDocuments(): Promise<string> {
    return '';
  }

  async search<TDocument extends object = object>(opts: {
    collection: string;
    params: unknown;
    options?: unknown;
  }): Promise<ISearchResult<TDocument>> {
    this.searchCalls.push(opts);

    if (this.searchResponses.length > 0) {
      return this.searchResponses.shift() as ISearchResult<TDocument>;
    }

    // Cast to the caller's generic; searchResponse only carries a loose runtime shape.
    return this.searchResponse as ISearchResult<TDocument>;
  }

  async multiSearch(): Promise<never> {
    throw getError({ message: '[FakeSearchEngineHelper][multiSearch] Not needed for this test' });
  }
}

/** Canned, never-dialed settings: the fake connector is always injected below, so `configure()`'s real Typesense-client construction never runs - this only exists to satisfy the type. */
const FAKE_TYPESENSE_SETTINGS: ITypesenseDataSourceSettings = {
  nodes: [{ host: 'localhost', port: 8108 }],
  apiKey: 'fake-api-key',
};

/** Real `TypesenseDataSource` with its connector swapped for `FakeSearchEngineHelper`, keeping `dataSource.getConnector()` typed as `TypesenseConnector` without a live Typesense server. */
export class FakeSearchDataSource extends TypesenseDataSource {
  readonly fakeConnector = new FakeSearchEngineHelper();

  constructor(opts: { name: string; config?: {}; autoProvision?: boolean }) {
    super({
      name: opts.name,
      config: FAKE_TYPESENSE_SETTINGS,
      autoProvision: opts.autoProvision ?? false,
    });
  }

  override getConnector(): TypesenseConnector {
    // TypesenseConnector is a concrete class with a private `client` field, so no ISearchConnector implementer can be structurally assignable to it - this boundary cast is unavoidable.
    return this.fakeConnector as any;
  }
}

/** Shared fixture entity - `isActive: true` default filter + a `secret` hidden field. */
@model({
  type: 'entity',
  name: 'products',
  settings: {
    properties: { hidden: ['secret'] },
    query: { filter: { where: { isActive: true } } },
  },
})
export class ProductDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'products',
    fields: [
      field.string('title', { searchable: true }),
      field.string('secret'),
      field.string('status'),
      field.string('name'),
      field.boolean('isActive'),
    ],
  });
}

/** The document shape of `ProductDocument`, for a repository class that serves it. */
export type TProductDocument = NonNullable<ProductDocument['$inferData']>;

/** Same shape as `ProductDocument` but with no `defaultFilter` - for truncate-path tests. */
@model({
  type: 'entity',
  name: 'products_no_default_filter',
  settings: {
    properties: { hidden: ['secret'] },
  },
})
export class ProductDocumentNoDefaultFilter extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'products_no_default_filter',
    fields: [
      field.string('title', { searchable: true }),
      field.string('secret'),
      field.string('status'),
      field.string('name'),
      field.boolean('isActive'),
    ],
  });
}

/**
 * Declares what searching this collection MEANS - `defaultQueryBy` - plus a vector field, so the
 * keyword fallback and semantic mode's untouched `vectorField` path can both be asserted against
 * one entity. A NEW fixture rather than a field bolted onto a shared one: the existing fixtures'
 * inferred `TSearchDocument` shapes are asserted by other suites.
 */
@model({
  type: 'entity',
  name: 'products_with_default_query_by',
})
export class ProductDocumentWithDefaultQueryBy extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'products_with_default_query_by',
    fields: [
      field.string('title'),
      field.string('name'),
      field.number('price'),
      field.vector('embedding', { dimensions: 4 }),
    ],
    defaultQueryBy: ['title', 'name'],
  });
}

/** Same shape as `ProductDocument` but with an explicit `defaultLimit`. */
@model({
  type: 'entity',
  name: 'products_with_default_limit',
  settings: {
    query: { limit: { default: 5 } },
  },
})
export class ProductDocumentWithDefaultLimit extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'products_with_default_limit',
    fields: [field.string('title', { searchable: true })],
  });
}
