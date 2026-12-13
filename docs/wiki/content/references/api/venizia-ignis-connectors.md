---
title: "@venizia/ignis-connectors"
description: "Every export of @venizia/ignis-connectors, from the built declarations (generated)."
---

# `@venizia/ignis-connectors`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

1 exports, 1 with TSDoc. 138 more are re-exported from other entries (listed at the end).

## `ScopeFilterUtility`

*class*

Boot-time checks for models that declare `settings.access` (scope filtering).

```ts
export declare class ScopeFilterUtility {
    /**
     * Why a `through` chain cannot work, or undefined. Walks from `name` toward the model that holds a resolver: every
     * hop needs a `one` relation with a single-column key, the parent needs an `access`, and the chain is at most
     * `ScopeThroughLink.MAX_DEPTH` hops with no model twice. A key with no index is a warning: it still works, slowly.
     */
    private static throughProblem;
    /**
     * Refuses to boot when `settings.access` is declared where it cannot be honoured. Both cases
     * are silent at runtime and fail in OPPOSITE directions: a search-backed model returns more rows,
     * a context-less one returns none: with no execution runner installed there is no request to read.
     */
    static assertScopeFilterSupported(opts: {
        logger?: ILogger;
    }): void;
}
```

Source: `packages/connectors/src/common/scope-filter.ts`

## Re-exported

- `AbstractRelationalDataSource` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `AbstractSearchDataSource` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `AuditUserResolver` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `BaseRelationalDataSource` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `BaseRelationalEntity` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `BaseSearchConnector` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `BaseSearchDataSource` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `BaseSearchEntity` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `CommitOutcomes` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `DefaultRelationalRepository` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `DefaultSearchRepository` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `field` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `FilterBuilder` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IAliasInfo` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `IConnectorDriver` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ICountOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IDefinedEntity` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IEntity` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IImportResult` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `IInsertConflictOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IInsertOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IManyRelation` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IMigration` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IOneRelation` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRecursiveTreeOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalConnection` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalDataSource` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalDriver` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalExtraOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalQueryDialect` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalQueryExecutor` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalQueryOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRelationalTransaction` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IRemoveOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ISearchAliasScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchCollectionDefinition` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchCollectionScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchCompileCapabilities` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchConnector` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchConnectorCallbacks` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchDataSourceOptions` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchDocumentScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchEmbedConfig` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchEmbedModelConfig` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchFacetCount` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchFacetStats` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchFacetValue` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchFieldDefinition` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchQuery` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchQueryDialect` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchResult` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchSwapScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchSynonymScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISearchSynonymSetScoped` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ISelectOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IStatementResult` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ISynonym` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ITransformedUpdateData` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IUniqueKey` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IUpdateOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `IWriteResult` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `JSON_PATH_PATTERN` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `JsonPathUtility` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `many` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ModelFactory` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `MultiSearchEntrySchema` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `MultiSearchInputSchema` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `one` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `PersistableRelationalRepository` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `PersistableSearchRepository` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `ReadableRelationalRepository` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ReadableSearchRepository` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `RecursiveTreeDirections` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RecursiveTreeSql` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationalBaseRepository` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationalDialects` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationalEntityUtility` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationalMigrationRunner` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationalUpdateBuilder` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationDeclarations` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `RelationsFactory` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ScopeFilterDenial` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `ScopeResolution` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `SearchBaseRepository` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchCollectionFactory` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchErrors` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchFieldTypes` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchFilterOutcomes` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchInputSchema` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchModes` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SearchQueryParamsUtility` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `SoftDeletableRelationalRepository` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TableColumnCache` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TAuditUserId` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TColumnDefinition` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TColumnDefinitions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TColumnSelection` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TCompiledWhere` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TDefinedEntityClass` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TDeletedAtColumn` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TEntityObject` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TFieldFlags` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TGetIdType` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TIdColumn` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TMultiSearchEntry` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TMultiSearchInput` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TPrimaryKey` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TransactionErrors` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRecursiveTreeDirection` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalConnectorOf` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalDataSourceOpening` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalDialect` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalTransactionOf` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalTransactionOptions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationalTransactionOptionsOf` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationConfig` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationDefinition` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationDefinitions` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TRelationMetadata` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TSearchDocument` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchFieldTsType` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchFieldType` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchFilterOutcome` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchInput` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchMode` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSearchSchema` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TSoftDeletableTableSchema` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTableColumnKey` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTableColumns` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTableInsert` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTableObject` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTableSchemaWithId` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TTranslatableSearchInput` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TUpsertUpdateKey` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `TVectorDistance` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `TypesenseBaseRepository` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
- `UniqueKeys` from [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational)
- `VectorDistances` from [`@venizia/ignis-connectors/typesense`](/references/api/venizia-ignis-connectors-typesense)
