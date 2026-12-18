import type {
  IModelAccessThroughSettings,
  IModelRegistryEntry,
  IVirtualColumn,
  ScopeFilters,
  TDrizzleQueryOptions,
  TFilter,
  TModelAccessSettings,
  TRequestFilterClause,
  TScopeOperation,
  TWhere,
} from '@venizia/ignis-kernel';
import type { TNullable } from '@venizia/ignis-helpers/common';
import type {
  TRelationConfig,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/common/index';
import type { ScopeThroughLink } from '#src/relational/core/scope/through';
import type { AnyColumn, SQL, SQLWrapper } from 'drizzle-orm';
import type { RelationalUpdateBuilder } from '../update.ts';
import type { ITransformedUpdateData } from './update.ts';

/** The engine-neutral query-dialect surface a repository consumes via `dataSource.getQueryDialect()`, never constructed inside the repository. */
export interface IRelationalQueryDialect {
  /** The relations a schema declares, by name. */
  resolveRelations(opts: {
    schema: TTableSchemaWithId;
    /** The model the schema is read as, for a table that several models share. */
    modelEntry?: IModelRegistryEntry;
  }): Record<string, TRelationConfig>;
  /** The relation one `include` entry names; throws the query's refusal of a malformed entry or an undeclared relation. */
  resolveInclusion(opts: { inclusion: unknown; relations: Record<string, TRelationConfig> }): {
    relationName: string;
    relationConfig: TRelationConfig;
  };
  /** The error the query gives for a `where` key or an `order` field that names no column. */
  columnNotFoundError(opts: {
    clause: TRequestFilterClause;
    key: string;
    tableName: string;
  }): Error;
  /** The fields the model of a schema hides. */
  resolveHiddenProperties(opts: {
    schema: TTableSchemaWithId;
    modelEntry?: IModelRegistryEntry;
  }): Set<string>;
  /** The virtual columns the model of a schema declares, by name; a dialect that does not answer has none. */
  resolveVirtual?(opts: {
    schema: TTableSchemaWithId;
    modelEntry?: IModelRegistryEntry;
  }): Record<string, IVirtualColumn> | undefined;
  /** The engine's update transform; an engine without one leaves it out. */
  readonly updateBuilder?: RelationalUpdateBuilder;
  mergeFilter<T>(opts: { defaultFilter?: TFilter<T>; userFilter?: TFilter<T> }): TFilter<T>;
  composeScope<T>(opts: { scopeWhere: TWhere<T>; userFilter?: TFilter<T> }): TFilter<T>;
  build<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    filter: TFilter<TTableObject<Schema>>;
    /** The model the schema is read as, for a table that several models share. */
    modelEntry?: IModelRegistryEntry;
  }): TDrizzleQueryOptions;
  toWhere<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    where: TWhere<TTableObject<Schema>>;
  }): SQL | undefined;
  /** `expressions` names sort targets the schema cannot: a joined column or a computed `SQL`, keyed by the name an order entry uses. */
  toOrderBy<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    order: string[];
    expressions?: Readonly<Record<string, AnyColumn | SQLWrapper>>;
  }): SQL[];

  /** Splits update data into plain column assignments and engine-specific JSON-path expressions. Postgres composes `jsonb_set`; another engine composes its own. */
  transformUpdate<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    data: Record<string, unknown>;
  }): ITransformedUpdateData;

  /** Flattens a transform result into the object handed to the driver's `set()`. */
  toUpdateData(opts: { transformed: ITransformedUpdateData }): Record<string, unknown>;

  /** The foreign key link of a `through` model and the scope its parent resolves for `operation`: what a write must check its rows against. */
  resolveThrough(opts: {
    settings: IModelAccessThroughSettings;
    schema: TTableSchemaWithId;
    operation: TScopeOperation;
  }): {
    link: ReturnType<typeof ScopeThroughLink.of>;
    scope: TNullable<TWhere> | typeof ScopeFilters.UNRESTRICTED;
  };

  /** The parent's scope as a `where` on the parent table. */
  toParentWhere(opts: {
    link: ReturnType<typeof ScopeThroughLink.of>;
    scope: TWhere;
  }): ReturnType<IRelationalQueryDialect['toWhere']>;

  /**
   * The scope of a model for one call: what its `resolve` answers, or, for a `through` model, a `where` on its
   * foreign key built from its parent's own scope (`UNRESTRICTED` or null when the parent's is).
   */
  resolveAccessScope(opts: {
    settings: TModelAccessSettings;
    schema: TTableSchemaWithId;
    operation: TScopeOperation;
  }): TNullable<TWhere> | typeof ScopeFilters.UNRESTRICTED;
}
