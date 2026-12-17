import type { IDataSource } from '@venizia/ignis-kernel';
import type { ISearchConnector } from '@/search/core/connector';
import type { ISearchCollectionDefinition, TSearchSchema } from '@/search/core/models';
import { SearchQueryParamsUtility } from '@/search/core/repositories/common';
import type { ISearchDataSourceOptions } from '@/search/core/datasources/common';
import type { TMultiSearchEntry } from '@/search/core/repositories/common';
import { MetadataRegistry } from '@venizia/ignis-kernel/metadata';
import { getError, Parser } from '@venizia/ignis-helpers/core';
import { type TClass } from '@venizia/ignis-helpers/common';
import { AbstractSearchDataSource } from './abstract';

/** `searchCollection` is the dual-schema escape hatch: a postgres entity with a search index declares it beside its pgTable `schema`; a search-only entity puts the DSL straight in `schema`. */
type TDiscoverableModelClass = TClass<unknown> & {
  searchCollection?: ISearchCollectionDefinition;
  schema?: unknown;
};

/** Collection discovery/provisioning + connector lifecycle, mirroring BasePostgresDataSource. Paradigm seam: the connector is held via the `ISearchConnector`-bounded generic, never an engine type - engines supply only `createConnector()`. */
export abstract class BaseSearchDataSource<
  Settings extends object = {},
  TConnector extends ISearchConnector = ISearchConnector,
> extends AbstractSearchDataSource<Settings> {
  protected autoProvision: boolean;
  protected hiddenFieldsByCollectionMap?: Record<string, string[]>;
  protected connector?: TConnector;

  private readonly injectedConnector?: TConnector;

  constructor(opts: ISearchDataSourceOptions<Settings> & { connector?: TConnector }) {
    super({ scope: opts.name });

    this.name = opts.name;
    this.settings = opts.config;
    this.injectedConnector = opts.connector;

    // `globalThis.process?.` not bare `process.`: `search/core` sits in the browser-pure root
    // barrel, and a free `process` identifier throws a ReferenceError outside Node.
    this.autoProvision =
      opts.autoProvision ??
      Parser.toBoolean({
        input: globalThis.process?.env?.APP_ENV_AUTO_PROVISION_COLLECTION,
        name: 'APP_ENV_AUTO_PROVISION_COLLECTION',
      });
    this.logger.info(
      '[constructor] Auto Provision Collection - autoProvision: %s',
      this.autoProvision,
    );
  }

  /** A pg entity's `schema` is a pgTable, not an `ISearchCollectionDefinition` - narrows by shape so a pgTable is never mistaken for and provisioned as a search collection. */
  private static isSearchCollectionDefinition(
    value: unknown,
  ): value is ISearchCollectionDefinition {
    return (
      typeof value === 'object' &&
      value !== null &&
      'name' in value &&
      typeof value.name === 'string' &&
      'fields' in value &&
      Array.isArray(value.fields)
    );
  }

  /** The engine's connector instance - the ONLY engine-specific step of the lifecycle. */
  protected abstract createConnector(): TConnector;

  /** Builds the connector (unless injected, e.g. for tests), then provisions collections. Re-entrant-safe: a second call is a logged no-op, not a re-provision. */
  async configure(): Promise<void> {
    if (this.connector) {
      this.logger
        .for(this.configure.name)
        .info('Already configured | Name: %s | Skipping re-provisioning', this.name);

      return;
    }

    this.connector = this.injectedConnector ?? this.createConnector();

    await this.provisionCollections();
  }

  getConnector(): TConnector {
    if (!this.connector) {
      throw getError({
        message: `[${this.constructor.name}] Connector not initialized | Name: ${this.name} | Call configure() first`,
      });
    }

    return this.connector;
  }

  /** Auto-discovers collections from repositories if not manually provided. */
  override getSchema(): TSearchSchema {
    this.schema ??= this.discoverCollections();

    return this.schema;
  }

  hasDiscoverableModels(): boolean {
    const registry = MetadataRegistry.getInstance();

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `this.constructor` is typed `Function`; here it is the class of this data source
    return registry.datasources.has({ dataSource: this.constructor as TClass<IDataSource> });
  }

  /** Cross-collection, so it lives on the datasource, not a repository; the envelope is engine-specific, so the return is `unknown` and `TypesenseDataSource` narrows it. */
  multiSearch(opts: {
    searches: TMultiSearchEntry[];
    union?: boolean;
    commonParams?: Omit<TMultiSearchEntry, 'collection'>;
    options?: unknown;
  }): Promise<unknown> {
    const { searches, union: isUnion, commonParams, options } = opts;
    const dialect = this.getQueryDialect();
    const hiddenByCollection = this.hiddenFieldsByCollection();

    // Same friendly -> wire mapping search() uses, unioning each entry's hidden fields into excludeFields per collection.
    const wireSearches = searches.map((entry) => {
      return {
        collection: entry.collection,
        ...dialect.toWireParams({
          query: SearchQueryParamsUtility.toSearchQueryParams({
            input: this.applyHiddenExclusion({ entry, hiddenByCollection }),
          }),
        }),
      };
    });
    const wireCommonParams = commonParams
      ? dialect.toWireParams({
          query: SearchQueryParamsUtility.toSearchQueryParams({ input: commonParams }),
        })
      : undefined;

    return this.getConnector().multiSearch({
      searches: wireSearches,
      union: isUnion,
      commonParams: wireCommonParams,
      options,
    });
  }

  /** Reads `static searchCollection`, falling back to shape-guarded `static schema`; honors `@datasource({ autoDiscovery: false })` same as the postgres branch. */
  protected discoverCollections(): TSearchSchema {
    return this.discoverDefinitions<ISearchCollectionDefinition>({
      label: 'collection',
      read: (modelClass) => {
        return this.readCollectionDefinition(modelClass);
      },
    });
  }

  /** Reads a bound model class's collection definition - dual-schema `searchCollection` first, then shape-guarded `schema`; undefined when it carries neither. */
  private readCollectionDefinition(
    modelClass: TClass<unknown>,
  ): ISearchCollectionDefinition | undefined {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the two static members a search model may carry: `schema` is shape-checked below, `searchCollection` is taken as declared
    const model = modelClass as TDiscoverableModelClass;

    if (model.searchCollection) {
      return model.searchCollection;
    }

    return BaseSearchDataSource.isSearchCollectionDefinition(model.schema)
      ? model.schema
      : undefined;
  }

  /** Collection name -> `@model` properties.hidden for cross-collection operations. Collections with none are omitted, so callers own exclusion for absent entries; memoized per instance and never invalidated because the metadata is frozen after boot. */
  protected hiddenFieldsByCollection(): Record<string, string[]> {
    this.hiddenFieldsByCollectionMap ??= this.discoverHiddenFieldsByCollection();

    return this.hiddenFieldsByCollectionMap;
  }

  /** The registry/model walk behind `hiddenFieldsByCollection` - mirrors the `getSchema()` / `discoverCollections()` split. */
  protected discoverHiddenFieldsByCollection(): Record<string, string[]> {
    const registry = MetadataRegistry.getInstance();
    const result: Record<string, string[]> = {};

    const boundModelClasses = this.getBoundModelClasses();

    for (const modelClass of boundModelClasses) {
      const definition = this.readCollectionDefinition(modelClass);

      if (!definition) {
        continue;
      }

      const hidden = registry.models.metadata({ target: modelClass })?.settings?.properties?.hidden;

      if (hidden && hidden.length > 0) {
        result[definition.name] = hidden;
      }
    }

    return result;
  }

  /** Unions a collection's hidden fields into one multiSearch entry's excludeFields; an entry whose collection is not a discovered definition passes through untouched - the caller owns exclusion there. */
  private applyHiddenExclusion(opts: {
    entry: TMultiSearchEntry;
    hiddenByCollection: Record<string, string[]>;
  }): TMultiSearchEntry {
    const { entry, hiddenByCollection } = opts;
    const hiddenFields = hiddenByCollection[entry.collection];

    if (!hiddenFields || hiddenFields.length === 0) {
      return entry;
    }

    const excludeFields = Array.from(new Set([...(entry.excludeFields ?? []), ...hiddenFields]));

    return { ...entry, excludeFields };
  }

  /** Provisions discovered collections via ensureCollection (additive-only; destructive migration is caller policy). Skipped if autoProvision is false; failures propagate so boot fails loudly. */
  protected async provisionCollections(): Promise<void> {
    const logger = this.logger.for(this.provisionCollections.name);

    if (!this.autoProvision) {
      logger.info(
        'autoProvision disabled | Skipping collection provisioning | Name: %s',
        this.name,
      );

      return;
    }

    const definitions = Object.values(this.getSchema());

    for (const definition of definitions) {
      await this.ensureCollection({ definition });

      if (!definition.synonyms?.length) {
        continue;
      }

      await this.provisionSynonyms({ definition });
    }

    logger.info('Provisioned collection(s) | Name: %s | Count: %s', this.name, definitions.length);
  }

  /** Engines expose synonyms as named linkable sets, a flat per-collection dictionary, or neither - both groups are optional on `ISearchConnector`, hence the branch. */
  protected async provisionSynonyms(opts: {
    definition: ISearchCollectionDefinition;
  }): Promise<void> {
    const { definition } = opts;
    const logger = this.logger.for(this.provisionSynonyms.name);
    const connector = this.getConnector();
    const items = definition.synonyms ?? [];

    if (connector.synonymSet) {
      // Stays distinct from Typesense's own auto-migration name (`<collection>_synonyms_index`) so the two never clash.
      const synonymSetName = `${definition.name}_synonyms`;

      await connector.synonymSet.upsert({ name: synonymSetName, items });
      await connector.synonymSet.link({
        collection: definition.name,
        synonymSets: [synonymSetName],
      });

      return;
    }

    if (connector.synonyms) {
      await connector.synonyms.set({ collection: definition.name, items });

      return;
    }

    logger.warn(
      'Collection declares synonyms but the engine exposes no synonym API | Name: %s | Collection: %s',
      this.name,
      definition.name,
    );
  }
}
