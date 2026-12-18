import type {
  IdType,
  IExtraOptions,
  IModelRegistryEntry,
  IPersistableRepository,
  IRequestFilterJudge,
  IModelAccessThroughSettings,
  IVirtualColumn,
  TRequestFilterPart,
  TModelAccessSettings,
  ITransaction,
  TCount,
  TByIdFilter,
  TDataRange,
  TDrizzleQueryOptions,
  TFields,
  TFilter,
  TFindOneOptions,
  TFindOptions,
  TFindRangeOptions,
  TLockOptions,
  TRepositoryOperationScope,
  TRow,
  TScopeOperation,
  TWhere,
} from '@venizia/ignis-kernel';
import {
  AbstractRepository,
  LockStrengths,
  MetadataRegistry,
  RequestFilterParts,
  ScopeFilterMissingBehaviors,
  ScopeFilters,
  ScopeOperations,
} from '@venizia/ignis-kernel';
// Deep imports, not the `@/relational/core/datasources` barrel: the barrel pulls the datasource classes, which import the engine branch's dialect and executor - an init cycle back into this tier.
import { AbstractRelationalDataSource } from '#src/relational/core/datasources/abstract';
import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import { TransactionLifecycle } from '#src/relational/core/datasources/transaction-lifecycle';
import type {
  BaseRelationalEntity,
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { FilterKey } from '@venizia/ignis-filter';
import type { TClass, TNullable } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { and, getTableColumns, inArray, type AnyColumn } from 'drizzle-orm';
import type {
  IRelationalExtraOptions,
  TRelationalConnectorOf,
  TRelationalTransactionOf,
  TRelationalTransactionOptionsOf,
} from './common/index.ts';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { VirtualColumns } from '#src/relational/core/query/virtual-columns';
import { ScopeFilterDenial, ScopeResolution } from '#src/relational/core/scope/resolution';
import { ScopeWriteGuard } from '#src/relational/core/scope/write-guard';

/** The order `build` reads a filter in, and so every include scope: order, where, include. */
const BUILD_READ_ORDER: ReadonlyArray<TRequestFilterPart> = [
  RequestFilterParts.ORDER,
  RequestFilterParts.WHERE,
  RequestFilterParts.INCLUDE,
];

/** Relational implementation of `AbstractRepository`: adds the query dialect + hidden-column exclusion on top of the neutral base, and reaches the database only through `IRelationalQueryExecutor`. Both engine-facing parameters default to the neutral SQL contracts; an engine binds them by subclassing. */
export abstract class RelationalBaseRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = IRelationalExtraOptions,
  TDataSource extends IRelationalDataSource = IRelationalDataSource,
>
  extends AbstractRepository<DataObject, PersistObject, ExtraOptions>
  implements IPersistableRepository<DataObject, PersistObject, ExtraOptions>
{
  /**
   * The `Pick` return type is load-bearing, not decoration. `TWhere<DataObject>` is a homomorphic
   * mapped type over an unresolved type parameter, and TypeScript cannot check a one-key literal
   * against it - `{ id }` fails even though `id` is a real key. `Pick<..., 'id'>` resolves that one
   * key, and the result still assigns to `TWhere<DataObject>` because every key there is optional.
   * Without it every `*ById` method needs a cast, which would hide a genuinely wrong id type.
   */
  protected whereById(opts: { id: DataObject['id'] }): Pick<TWhere<DataObject>, 'id'> {
    return { id: opts.id };
  }

  /** Memoized Set view of the base's `hiddenFields` array - built once on first access. */
  private _hiddenPropertySet: Set<string> | null = null;

  /** Memoized Drizzle column-selection map derived from hidden fields. `null` = not yet computed; `undefined` = computed, no hidden fields. */
  private _visibleColumns: TNullable<Record<string, AnyColumn>> = null;

  /** Set once the virtual columns the model declares have passed their boot check. */
  private _isVirtualChecked = false;

  constructor(
    dataSource?: TDataSource,
    opts?: {
      scope?: string;
      entityClass?: TClass<BaseRelationalEntity<EntitySchema>>;
      operationScope?: TRepositoryOperationScope;
    },
  ) {
    super(dataSource, opts);

    // A model named by the class is checked when the repository is made; one resolved from `@repository` is checked at its first read.
    if (opts?.entityClass) {
      this.getVirtualColumns();
    }
  }

  override get dataSource(): TDataSource {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the base class stores it wider; this class only ever receives its own generic
    return super.dataSource as TDataSource;
  }

  override set dataSource(value: TDataSource) {
    super.dataSource = value;
  }

  override get entity(): BaseRelationalEntity<EntitySchema> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the base class stores it wider; this class only ever receives its own generic
    return super.entity as BaseRelationalEntity<EntitySchema>;
  }

  override set entity(value: BaseRelationalEntity<EntitySchema>) {
    super.entity = value;
  }

  get queryDialect(): IRelationalQueryDialect {
    return this.dataSource.getQueryDialect();
  }

  /** Every Drizzle call the repository tier makes goes through this port, supplied by the engine branch via the datasource. */
  protected get queryExecutor(): IRelationalQueryExecutor<TRelationalConnectorOf<TDataSource>> {
    return this.dataSource.getQueryExecutor();
  }

  get connector(): TRelationalConnectorOf<TDataSource> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the data source answers its connector through a wider contract; `TRelationalConnectorOf` names it from the same generic
    return this.dataSource.getConnector() as TRelationalConnectorOf<TDataSource>;
  }

  override setDataSource(opts: { dataSource: TDataSource }): void {
    super.setDataSource(opts);
  }

  getEntitySchema(): EntitySchema {
    return this.entity.schema;
  }

  /**
   * Judges a request filter's keys as this repository's query reads them: a JSON path names the column it starts with
   * (`[meta].pin`, `.meta.pin` and `meta.pin` all read `meta`), and a refusal is the error the query gives for a column that does
   * not exist. An include scope is judged by the hidden fields of the model its relation points to. The parts are read in the
   * order `build` reads them (order, where, include), and a piece the query refuses on its own is refused with the query's error.
   */
  protected override createRequestFilterJudge(): IRequestFilterJudge {
    return this.judgeSchema({
      schema: this.entity.schema,
      hidden: this.getHiddenProperties(),
      modelEntry: this.getModelEntry(),
    });
  }

  private judgeSchema(opts: {
    schema: TTableSchemaWithId;
    hidden: ReadonlySet<string>;
    /** The model of the root table; a related table is found by its schema. */
    modelEntry?: IModelRegistryEntry;
  }): IRequestFilterJudge {
    const { schema, hidden, modelEntry } = opts;
    const dialect = this.queryDialect;

    return {
      isHidden: ({ key }) => {
        return hidden.has(FilterKey.columnOf({ key }));
      },
      refuse: (refusal) => {
        return dialect.columnNotFoundError(refusal);
      },
      readOrder: () => {
        return BUILD_READ_ORDER;
      },
      queryRefusal: ({ part, value, tableName }) => {
        return RelationalBaseRepository.refusalOf({
          task: () => {
            switch (part) {
              case RequestFilterParts.WHERE: {
                dialect.toWhere({ tableName, schema, where: value });
                break;
              }
              case RequestFilterParts.ORDER: {
                dialect.toOrderBy({ tableName, schema, order: [value] });
                break;
              }
              case RequestFilterParts.INCLUDE: {
                // A known relation is read; its scope is judged key by key.
                dialect.resolveInclusion({
                  inclusion: value,
                  relations: dialect.resolveRelations({ schema, modelEntry }),
                });
                break;
              }
              default: {
                break;
              }
            }
          },
        });
      },
      relation: ({ relation }) => {
        const relations = dialect.resolveRelations({ schema, modelEntry });
        const config: TRelationConfig | undefined = Object.hasOwn(relations, relation)
          ? relations[relation]
          : undefined;

        if (!config) {
          return undefined;
        }

        return this.judgeSchema({
          schema: config.schema,
          hidden: dialect.resolveHiddenProperties({ schema: config.schema }),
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

  /** Hidden fields as a memoized Set, derived from the base's class-keyed `hiddenFields` array. */
  getHiddenProperties(): Set<string> {
    this._hiddenPropertySet ??= new Set(this.hiddenFields);

    return this._hiddenPropertySet;
  }

  hasHiddenProperties(): boolean {
    return this.getHiddenProperties().size > 0;
  }

  /** Drizzle select/returning column map excluding hidden properties. Undefined if none hidden. Memoized. */
  getVisibleProperties(): Record<string, AnyColumn> | undefined {
    if (this._visibleColumns !== null) {
      return this._visibleColumns;
    }

    const hiddenProps = this.getHiddenProperties();

    if (hiddenProps.size === 0) {
      this._visibleColumns = undefined;

      return undefined;
    }

    const columns = getTableColumns(this.entity.schema);
    const visibleProperties: Record<string, AnyColumn> = {};

    for (const key in columns) {
      if (!hiddenProps.has(key)) {
        visibleProperties[key] = columns[key];
      }
    }

    this._visibleColumns = visibleProperties;

    return this._visibleColumns;
  }

  /** The registry entry of this repository's model, found by its name: a name is one model, so a table that several models share still answers for this one. */
  getModelEntry(): IModelRegistryEntry | undefined {
    return MetadataRegistry.getInstance().models.get({ name: this.entity.name });
  }

  getDefaultFilter(): TFilter | undefined {
    return this.modelSettings?.query?.filter;
  }

  getDefaultLimit(): number | undefined {
    return this.defaultLimit;
  }

  hasDefaultFilter(): boolean {
    const defaultFilter = this.getDefaultFilter();

    return defaultFilter !== undefined && Object.keys(defaultFilter).length > 0;
  }

  /**
   * The model's `access` settings. Same override seam as `getDefaultFilter()` - a repository with no
   * resolvable `@model` entity (a synthetic test double, a hand-built stub) overrides this to avoid
   * touching `modelSettings`/`entity` at all.
   */
  getAccessSettings(): TModelAccessSettings | undefined {
    return this.modelSettings?.access;
  }

  /**
   * Holds written rows to the resolved row scope (`access.write`): refuses a row outside
   * it, and for `assign` returns copies with the scope columns filled in. Nothing is written when it
   * throws. Like the read scope, it is not skippable by `shouldSkipDefaultFilter`; a caller that is
   * trusted to write across scopes resolves to `ScopeFilters.UNRESTRICTED`.
   */
  protected async guardScopedWrite<Row extends Record<string, unknown>>(opts: {
    rows: Row[];
    operation: TScopeOperation;
    transaction?: ITransaction;
  }): Promise<Row[]> {
    const settings = this.getAccessSettings();

    if (!settings) {
      return opts.rows;
    }

    if (settings.through) {
      await this.assertParentsInScope({ ...opts, settings });

      return opts.rows;
    }

    return ScopeWriteGuard.apply({
      settings,
      model: this.entity.name,
      rows: opts.rows,
      operation: opts.operation,
    });
  }

  /**
   * A write to a model scoped through its parent: every parent key the rows name must be one the parent's own scope
   * allows for this operation. One query for the batch, read in the write's transaction (with `FOR SHARE` where the
   * engine can lock a row, so a parent that moves tenant after the check cannot be missed). A key that is null, absent,
   * missing from the parent table or outside the scope is the same refusal. An update names a key only to move the
   * row, so a payload without it checks nothing.
   */
  protected async assertParentsInScope(opts: {
    settings: IModelAccessThroughSettings;
    rows: Array<Record<string, unknown>>;
    operation: TScopeOperation;
    transaction?: ITransaction;
  }): Promise<void> {
    const { settings, operation, transaction } = opts;
    const { link, scope } = this.queryDialect.resolveThrough({
      settings,
      schema: this.entity.schema,
      operation,
    });

    // A system frame writes as given: a missing parent is the foreign key's to refuse. A resolver that answers
    // `UNRESTRICTED` still has the keys checked.
    if (ScopeResolution.isSystem()) {
      return;
    }

    const property = link.childProperty;
    const named =
      operation === ScopeOperations.CREATE
        ? opts.rows
        : opts.rows.filter((row) => {
            return property in row;
          });

    if (named.length === 0) {
      return;
    }

    const denied = ScopeWriteGuard.parentDenied({
      model: this.entity.name,
      operation,
      column: property,
    });
    const keys = [
      ...new Set(
        named.map((row) => {
          return row[property];
        }),
      ),
    ];
    const isUnresolved = scope === null || scope === undefined;

    if (
      keys.some((key) => {
        return key === null || key === undefined;
      })
    ) {
      throw denied;
    }

    // A parent that resolves no scope always denies its child: there is no onMissing to open it.
    if (isUnresolved) {
      throw denied;
    }

    const parentScope =
      scope === ScopeFilters.UNRESTRICTED
        ? undefined
        : this.queryDialect.toParentWhere({ link, scope });
    const connector = await this.acquireConnector({ transaction });

    const found = await this.queryExecutor.select<{ key: unknown }>({
      connector,
      table: link.parentSchema,
      columns: { key: link.parentColumn },
      where: and(inArray(link.parentColumn, keys), parentScope),
      lock: this.queryExecutor.supportsRowLock ? { strength: LockStrengths.SHARE } : undefined,
    });

    // Every key sent must be among the keys found, compared as text: a count would let two rows for one key stand in for a
    // missing one, and a key the database coerced (`'1'` for `1`) must still match.
    const foundKeys = new Set(
      found.map((row) => {
        return String(row.key);
      }),
    );

    if (
      !keys.every((key) => {
        return foundKeys.has(String(key));
      })
    ) {
      throw denied;
    }
  }

  /**
   * Row scope from `@model` settings.access - AND-composed like a default filter, but never
   * skippable via `shouldSkipDefaultFilter`: that flag serves `restore()`'s deliberate reach past
   * soft-delete, which must not also reach past tenant/ownership scoping.
   *
   * `dangerouslySkipScopeFilter` is framework-internal only, never part of `IExtraOptions` and never
   * wire-reachable: it exists so a filter this repository already scoped (find()'s own recursive
   * call) is not scoped a second time, and for explicitly-unscoped administrative code written and
   * reviewed at the repository - never inferable from a request.
   */
  protected applyScopeFilter<DO = DataObject>(opts: {
    userFilter?: TFilter<DO>;
    dangerouslySkipScopeFilter?: boolean;
    mutation?: TScopeOperation;
  }): TFilter<DO> {
    const { userFilter, dangerouslySkipScopeFilter, mutation } = opts;

    if (dangerouslySkipScopeFilter) {
      return userFilter ?? {};
    }

    const scopeFilterSettings = this.getAccessSettings();

    if (!scopeFilterSettings) {
      return userFilter ?? {};
    }

    const scopeWhere = this.queryDialect.resolveAccessScope({
      settings: scopeFilterSettings,
      schema: this.entity.schema,
      operation: mutation ?? ScopeOperations.READ,
    });

    // Checked by exact symbol identity, before the null/undefined branch below: only this literal
    // value can skip scoping. A resolver that forgets a `return` on some branch produces
    // `undefined`, which is NOT this symbol and falls through to `onMissing` (deny by default).
    if (scopeWhere === ScopeFilters.UNRESTRICTED) {
      return userFilter ?? {};
    }

    if (scopeWhere !== null && scopeWhere !== undefined) {
      // A write reaches only the rows it may write: the shared (null) rows a read scope allows need `write.sharedRows`.
      // A `through` scope is one foreign key set, but the parent's scope inside it can still carry a null branch: that is
      // narrowed on the hop (`resolveThrough`), so this level has nothing left to narrow.
      const effectiveWhere =
        mutation === undefined || scopeFilterSettings.through
          ? scopeWhere
          : ScopeWriteGuard.mutationWhere({
              settings: scopeFilterSettings,
              model: this.entity.name,
              operation: mutation,
              scopeWhere,
            });

      return this.queryDialect.composeScope({ scopeWhere: effectiveWhere, userFilter });
    }

    if (scopeFilterSettings.onMissing === ScopeFilterMissingBehaviors.ALLOW) {
      return userFilter ?? {};
    }

    // 'deny' (default): an unresolved scope means the framework does not know what this caller may
    // see, and the safe reading of "I do not know" is "nothing" - never "everything". A write says so: a silent count
    // of zero would let a job that lost its scope look done.
    if (mutation !== undefined) {
      throw ScopeWriteGuard.denied({
        model: this.entity.name,
        operation: mutation,
        detail: 'no scope could be resolved for this caller',
      });
    }

    return this.queryDialect.composeScope({
      scopeWhere: ScopeFilterDenial.where<DO>(),
      userFilter,
    });
  }

  /** Merges default filter with user filter. Skippable via shouldSkipDefaultFilter - the row scope from applyScopeFilter is not. */
  applyDefaultFilter<DO = DataObject>(opts: {
    userFilter?: TFilter<DO>;
    shouldSkipDefaultFilter?: boolean;
    dangerouslySkipScopeFilter?: boolean;
    /** The name of the write (`update`, `delete`) when the filter selects rows to change: the row scope then leaves out the shared rows unless `write.sharedRows`. */
    mutation?: TScopeOperation;
  }): TFilter<DO> {
    const { userFilter, shouldSkipDefaultFilter, dangerouslySkipScopeFilter, mutation } = opts;

    const defaultFilter = shouldSkipDefaultFilter ? undefined : this.getDefaultFilter();

    // The default filter is composed with the caller's filter FIRST (a caller can only narrow it), and the row scope goes
    // on LAST and outermost: whatever the caller asked for, it can only narrow the scope.
    const defaulted = defaultFilter
      ? this.queryDialect.mergeFilter({ defaultFilter, userFilter })
      : userFilter;

    return this.applyScopeFilter<DO>({
      userFilter: defaulted,
      dangerouslySkipScopeFilter,
      mutation,
    });
  }

  async beginTransaction(
    opts?: TRelationalTransactionOptionsOf<TDataSource>,
  ): Promise<TRelationalTransactionOf<TDataSource>> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the data source opens its own transaction type, which the shared contract answers wider
    return this.dataSource.beginTransaction(opts) as Promise<TRelationalTransactionOf<TDataSource>>;
  }

  /**
   * Runs `execute` inside a transaction. Given a `transaction`, joins it: its owner commits or rolls
   * back, so this never does. Given none, owns one: begins it, commits when `execute` resolves, and
   * rolls back when `execute` or the commit throws - rethrowing the original error either way. An
   * owned transaction that `execute` already ended is never ended a second time.
   */
  async runInTransaction<ResultType>(opts: {
    transaction?: TRelationalTransactionOf<TDataSource>;
    transactionOptions?: TRelationalTransactionOptionsOf<TDataSource>;
    execute: (opts: { transaction: TRelationalTransactionOf<TDataSource> }) => Promise<ResultType>;
  }): Promise<ResultType> {
    const { transaction, transactionOptions, execute } = opts;

    if (transaction) {
      if (!transaction.isActive) {
        throw getError({
          message: `[${this.constructor.name}][runInTransaction] Transaction is no longer active`,
        });
      }

      if (transactionOptions) {
        this.logger
          .for('runInTransaction')
          .debug('Joined transaction | transactionOptions ignored: %j', transactionOptions);
      }

      return execute({ transaction });
    }

    const ownedTransaction = await this.beginTransaction(transactionOptions);

    let result: ResultType;

    try {
      const result2 = await execute({ transaction: ownedTransaction });
      result = result2;
    } catch (error) {
      if (ownedTransaction.isActive) {
        await this.rollbackOwnedTransaction({ transaction: ownedTransaction });
      }

      throw error;
    }

    if (!ownedTransaction.isActive) {
      return this.resolveEndedByExecute({ transaction: ownedTransaction, result });
    }

    try {
      await ownedTransaction.commit();
    } catch (error) {
      await this.rollbackOwnedTransaction({ transaction: ownedTransaction });
      throw error;
    }

    return result;
  }

  /** `execute` resolved after ending the owned transaction itself: its work stands only if it committed. */
  private resolveEndedByExecute<ResultType>(opts: {
    transaction: ITransaction;
    result: ResultType;
  }): ResultType {
    const { transaction, result } = opts;

    if (TransactionLifecycle.isCommitted({ transaction })) {
      this.logger
        .for('runInTransaction')
        .warn('execute committed the owned transaction itself | Skipped the commit');

      return result;
    }

    throw getError({
      message: `[${this.constructor.name}][runInTransaction] execute ended the owned transaction before it could be committed`,
    });
  }

  /** A rollback failure is only logged: the caller needs the error that made the rollback necessary. */
  private async rollbackOwnedTransaction(opts: { transaction: ITransaction }): Promise<void> {
    try {
      await opts.transaction.rollback();
    } catch (rollbackError) {
      this.logger
        .for('runInTransaction')
        .error(
          'Rollback failed, rethrowing the original error | Rollback error: %s',
          rollbackError,
        );
    }
  }

  /** The virtual columns of this model, by name, checked once. */
  getVirtualColumns(): Record<string, IVirtualColumn> | undefined {
    if (!this._isVirtualChecked) {
      VirtualColumns.assertEntry({
        model: this.entity.name,
        virtual: this.modelSettings?.properties?.virtual,
        table: this.entity.schema,
        relationsResolver: Reflect.get(this.entity.constructor, 'relations'),
      });
      this._isVirtualChecked = true;
    }

    return this.modelSettings?.properties?.virtual;
  }

  /** Builds Drizzle query options from a filter, excluding hidden properties; a virtual column it names becomes an `extras` entry. */
  buildQuery(opts: { filter: TFilter<DataObject> }): TDrizzleQueryOptions {
    return VirtualColumns.split({
      query: this.buildVisibleQuery(opts),
      virtual: this.getVirtualColumns(),
      hidden: this.getHiddenProperties(),
      table: this.entity.schema,
    });
  }

  private buildVisibleQuery(opts: { filter: TFilter<DataObject> }): TDrizzleQueryOptions {
    const result = this.queryDialect.build({
      tableName: this.entity.name,
      schema: this.entity.schema,
      modelEntry: this.getModelEntry(),
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the dialect reads the filter against the table object; `DataObject` is the same row
      filter: opts.filter as TFilter,
    });

    if (!this.hasHiddenProperties()) {
      return result;
    }

    const hiddenProps = this.getHiddenProperties();

    if (result.columns) {
      result.columns = this.omitHiddenColumns({ columns: result.columns, hiddenProps });

      return result;
    }

    const visibleProps = this.getVisibleProperties();

    if (visibleProps) {
      const filteredColumns: Record<string, boolean> = {};

      for (const key in visibleProps) {
        filteredColumns[key] = true;
      }

      result.columns = filteredColumns;
    }

    return result;
  }

  /** Copy of a Drizzle column selection with hidden properties dropped. */
  private omitHiddenColumns(opts: {
    columns: Record<string, boolean>;
    hiddenProps: Set<string>;
  }): Record<string, boolean> {
    const { columns, hiddenProps } = opts;
    const filteredColumns: Record<string, boolean> = {};

    for (const key in columns) {
      if (hiddenProps.has(key)) {
        continue;
      }

      filteredColumns[key] = columns[key];
    }

    return filteredColumns;
  }

  /**
   * The connector for one call: the datasource is open first (a datasource that opens on first use opens here, once, for
   * every concurrent first call), then the transaction's connector or the pooled one. Every verb awaits this before it
   * touches the engine.
   */
  protected async acquireConnector(opts?: {
    transaction?: ITransaction;
  }): Promise<TRelationalConnectorOf<TDataSource>> {
    await this.dataSource.ensureOpen?.();

    return this.resolveConnector(opts);
  }

  /** Resolves the database connector, using the transaction's connector if provided. */
  protected resolveConnector(opts?: {
    transaction?: ITransaction;
  }): TRelationalConnectorOf<TDataSource> {
    const { transaction } = opts ?? {};

    if (!transaction) {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the data source answers its connector through a wider contract; `TRelationalConnectorOf` names it from the same generic
      return this.dataSource.getConnector() as TRelationalConnectorOf<TDataSource>;
    }

    if (!transaction.isActive) {
      throw getError({
        message: `[${this.constructor.name}][resolveConnector] Transaction is no longer active`,
      });
    }

    if (!AbstractRelationalDataSource.isRelationalTransaction(transaction)) {
      throw getError({
        message: `[${this.constructor.name}][resolveConnector] Transaction is not a relational transaction`,
      });
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked above to be a relational transaction; that its connector is of this data source's kind is the caller's promise
    return transaction.connector as TRelationalConnectorOf<TDataSource>;
  }

  /** Validates lock options: requires transaction, incompatible with Query API (include/fields). */
  protected validateLockOptions(opts: {
    lock?: TLockOptions;
    transaction?: ITransaction;
    usesQueryAPI?: boolean;
  }): void {
    if (!opts.lock) {
      return;
    }

    if (!opts.transaction) {
      throw getError({
        message: `[${this.constructor.name}][validateLockOptions] Row-level locking requires a transaction`,
      });
    }

    if (opts.usesQueryAPI) {
      throw getError({
        message: `[${this.constructor.name}][validateLockOptions] Row-level locking is incompatible with Query API`,
      });
    }
  }

  abstract override count(opts: {
    where: TWhere<DataObject>;
    options?: ExtraOptions;
  }): Promise<TCount>;

  abstract override existsWith(opts: {
    where: TWhere<DataObject>;
    options?: ExtraOptions;
  }): Promise<boolean>;

  abstract override find<
    R = unknown,
    const F extends TFields<DataObject> = TFields<DataObject>,
  >(opts: {
    filter: TFilter<DataObject, F>;
    options: TFindRangeOptions<ExtraOptions, TRow<DataObject, R, F>>;
  }): Promise<{ data: Array<TRow<DataObject, R, F>>; range: TDataRange }>;

  abstract override find<
    R = unknown,
    const F extends TFields<DataObject> = TFields<DataObject>,
  >(opts: {
    filter: TFilter<DataObject, F>;
    options?: TFindOptions<ExtraOptions, TRow<DataObject, R, F>>;
  }): Promise<Array<TRow<DataObject, R, F>>>;

  abstract override findOne<
    R = unknown,
    const F extends TFields<DataObject> = TFields<DataObject>,
  >(opts: {
    filter: TFilter<DataObject, F>;
    options?: TFindOneOptions<ExtraOptions, TRow<DataObject, R, F>>;
  }): Promise<TNullable<TRow<DataObject, R, F>>>;

  abstract override findById<
    R = unknown,
    const F extends TFields<DataObject> = TFields<DataObject>,
  >(opts: {
    id: IdType;
    filter?: TByIdFilter<DataObject, F>;
    options?: TFindOneOptions<ExtraOptions, TRow<DataObject, R, F>>;
  }): Promise<TNullable<TRow<DataObject, R, F>>>;

  abstract override create(opts: {
    data: PersistObject;
    options: ExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override create<R = DataObject>(opts: {
    data: PersistObject;
    options?: ExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  abstract override createAll(opts: {
    data: Array<PersistObject>;
    options: ExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override createAll<R = DataObject>(opts: {
    data: Array<PersistObject>;
    options?: ExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: Array<R> }>;

  abstract override updateById(opts: {
    id: IdType;
    data: Partial<PersistObject>;
    options: ExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override updateById<R = DataObject>(opts: {
    id: IdType;
    data: Partial<PersistObject>;
    options?: ExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  abstract override updateBy(opts: {
    data: Partial<PersistObject>;
    where: TWhere<DataObject>;
    options: ExtraOptions & { shouldReturn: false; force?: boolean };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override updateBy<R = DataObject>(opts: {
    data: Partial<PersistObject>;
    where: TWhere<DataObject>;
    options?: ExtraOptions & { shouldReturn?: true; force?: boolean };
  }): Promise<TCount & { data: Array<R> }>;

  abstract override deleteById(opts: {
    id: IdType;
    options: ExtraOptions & { shouldReturn: false };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override deleteById<R = DataObject>(opts: {
    id: IdType;
    options?: ExtraOptions & { shouldReturn?: true };
  }): Promise<TCount & { data: R }>;

  abstract override deleteBy(opts: {
    where: TWhere<DataObject>;
    options: ExtraOptions & { shouldReturn: false; force?: boolean };
  }): Promise<TCount & { data: undefined | null }>;

  abstract override deleteBy<R = DataObject>(opts: {
    where: TWhere<DataObject>;
    options?: ExtraOptions & { shouldReturn?: true; force?: boolean };
  }): Promise<TCount & { data: Array<R> }>;
}
