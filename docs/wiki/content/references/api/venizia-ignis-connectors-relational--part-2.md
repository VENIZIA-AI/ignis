---
title: "@venizia/ignis-connectors/relational (2 of 3)"
description: "Every export of @venizia/ignis-connectors/relational, from the built declarations (generated)."
---

# `@venizia/ignis-connectors/relational (2 of 3)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 3 of [`@venizia/ignis-connectors/relational`](/references/api/venizia-ignis-connectors-relational).

## `IRelationalQueryDialect`

*interface*

The engine-neutral query-dialect surface a repository consumes via `dataSource.getQueryDialect()`, never constructed inside the repository.

```ts
export interface IRelationalQueryDialect {
    /** The relations a schema declares, by name. */
    resolveRelations(opts: {
        schema: TTableSchemaWithId;
        /** The model the schema is read as, for a table that several models share. */
        modelEntry?: IModelRegistryEntry;
    }): Record<string, TRelationConfig>;
    /** The relation one `include` entry names; throws the query's refusal of a malformed entry or an undeclared relation. */
    resolveInclusion(opts: {
        inclusion: unknown;
        relations: Record<string, TRelationConfig>;
    }): {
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
    mergeFilter<T>(opts: {
        defaultFilter?: TFilter<T>;
        userFilter?: TFilter<T>;
    }): TFilter<T>;
    composeScope<T>(opts: {
        scopeWhere: TWhere<T>;
        userFilter?: TFilter<T>;
    }): TFilter<T>;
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
    toUpdateData(opts: {
        transformed: ITransformedUpdateData;
    }): Record<string, unknown>;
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
```

Source: `packages/connectors/src/relational/core/query/common/dialect.ts`

## `IRelationalQueryExecutor`

*interface*

Every Drizzle call the shared repository tier makes, behind one engine-supplied port obtained via `dataSource.getQueryExecutor()`. Stateless: the connector is passed per call because the repository resolves a transaction-bound connector per operation.

```ts
export interface IRelationalQueryExecutor<TConnector> {
    /** Whether `select` takes a row lock. SQLite locks the whole database, so it does not, and a lock there throws. */
    readonly supportsRowLock: boolean;
    select<R>(opts: ISelectOptions<TConnector>): Promise<Array<R>>;
    count(opts: ICountOptions<TConnector>): Promise<number>;
    findMany<R>(opts: IRelationalQueryOptions<TConnector>): Promise<Array<R>>;
    findFirst<R>(opts: IRelationalQueryOptions<TConnector>): Promise<TNullable<R>>;
    insert<R>(opts: IInsertOptions<TConnector>): Promise<IWriteResult<R>>;
    update<R>(opts: IUpdateOptions<TConnector>): Promise<IWriteResult<R>>;
    remove<R>(opts: IRemoveOptions<TConnector>): Promise<IWriteResult<R>>;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `IRelationalQueryOptions`

*interface*

Input of a relational (`findMany`/`findFirst` style) query on the query executor, run through Drizzle's relational query interface.

```ts
export interface IRelationalQueryOptions<TConnector> {
    connector: TConnector;
    /** Schema registration key - the entity's name (`@model({ name })`, else the class name), used to reach Drizzle's relational query interface. */
    entityName: string;
    query: TDrizzleQueryOptions;
    /** The calling repository's class name, so a thrown error names the class that failed rather than the executor. Falls back to the executor's own name when absent. */
    scope?: string;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `IRelationalTransaction`

*interface*

Transaction handle for a SQL datasource: `connector` runs queries inside the transaction, `commit()` and `rollback()` end it.

```ts
export interface IRelationalTransaction<TConnector> extends ITransaction {
    /** Bound to the transaction's own connection, whichever driver acquired it. */
    connector: TConnector;
    /** Throws if COMMIT fails, per {@link ITransaction.commit}. The connection is discarded where the driver supports it (node-postgres `release(error)`); postgres-js has no destroy semantics, so a poisoned connection returns to its pool. */
    commit(): Promise<void>;
    /** Throws if ROLLBACK fails (same connection-discard caveat as {@link commit}) - but is a silent no-op after the transaction already ended BY FAILURE, keeping `catch (error) { await transaction.rollback(); throw error; }` safe. */
    rollback(): Promise<void>;
}
```

Source: `packages/connectors/src/relational/core/datasources/common/types.ts`

## `IRemoveOptions`

*interface*

Input of a `remove` call on the query executor; `where` omitted removes every row.

```ts
export interface IRemoveOptions<TConnector> {
    connector: TConnector;
    table: TTableSchemaWithId;
    where?: SQL;
    returning?: TColumnSelection;
    shouldReturn: boolean;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `ISelectOptions`

*interface*

Input of a `select` call on the query executor; `connector` is the one resolved for the current operation or transaction.

```ts
export interface ISelectOptions<TConnector> {
    connector: TConnector;
    table: TTableSchemaWithId;
    columns?: TColumnSelection;
    where?: SQL;
    orderBy?: SQL[];
    limit?: number;
    offset?: number;
    /** Postgres `FOR UPDATE` and friends. Engines without row locking throw NotSupported. */
    lock?: TLockOptions;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `IStatementResult`

*interface*

Neutral result of a raw statement. Each driver maps its native shape (pg `rowCount`, postgres-js `count`) at its own boundary - callers never sniff shapes at runtime.

```ts
export interface IStatementResult {
    /** Rows affected - the same `count` the repository verbs return; `0` for control statements (BEGIN / COMMIT / SET LOCAL). */
    count: number;
    /** The command tag the server answered with (`COMMIT`, `ROLLBACK`), where the driver reports one. A `COMMIT` answered `ROLLBACK` means the server aborted the transaction. */
    command?: string;
}
```

Source: `packages/connectors/src/relational/core/drivers/driver.ts`

## `ITransformedUpdateData`

*interface*

Update data split into plain column values and JSON-path updates that need SQL expressions.

```ts
export interface ITransformedUpdateData {
    /** Regular field updates (non-JSON-path keys) */
    regularFields: Record<string, unknown>;
    /** SQL expressions for JSON path updates, keyed by the schema PROPERTY name - not the column name, which is what the emitted SQL quotes. The two diverge whenever a column is declared as `jsonb('meta_data')` under a property called `metadata`. */
    jsonExpressions: Record<string, SQL>;
}
```

Source: `packages/connectors/src/relational/core/query/common/update.ts`

## `IUniqueKey`

*interface*

A unique index or unique constraint of one table, read from its Drizzle declaration by `UniqueKey.of`. It carries the
table itself, so a key of one table does not type-check where another table's key is expected, even when the two
tables share their column names.

```ts
export interface IUniqueKey<Schema extends TTableSchemaWithId = TTableSchemaWithId> {
    /** The table the key belongs to; a repository refuses a key whose table is not its own. */
    readonly table: Schema;
    /** The name of the index or constraint, as declared. */
    readonly name: string;
    /** The key's columns, as table properties, in the declared order. */
    readonly columns: ReadonlyArray<TTableColumnKey<Schema>>;
    /** The predicate of a partial unique index (`uniqueIndex(...).where(...)`), sent as the conflict target's `WHERE`. */
    readonly where?: SQL;
    /** Whether two nulls count as equal for this key (Postgres `NULLS NOT DISTINCT`); a null key column is refused otherwise. */
    readonly nullsNotDistinct: boolean;
}
```

Source: `packages/connectors/src/relational/core/models/common/types.ts`

## `IUpdateOptions`

*interface*

Input of an `update` call on the query executor; `where` omitted updates every row.

```ts
export interface IUpdateOptions<TConnector> {
    connector: TConnector;
    table: TTableSchemaWithId;
    data: Record<string, unknown>;
    where?: SQL;
    returning?: TColumnSelection;
    shouldReturn: boolean;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `IWriteResult`

*interface*

A write's outcome. `count` is authoritative in both modes: with `shouldReturn` true it is `rows.length`, with it false the engine reads its driver's affected-row field and `rows` is empty. A bare `Array<R>` cannot express the second mode, which is why writes do not return one.

```ts
export interface IWriteResult<R> {
    count: number;
    rows: Array<R>;
}
```

Source: `packages/connectors/src/relational/core/query/common/executor.ts`

## `JSON_PATH_PATTERN`

*const*

Regex for validating JSON path components (identifiers, kebab-case, array indices).

```ts
export declare const JSON_PATH_PATTERN: RegExp;
```

Source: `packages/connectors/src/relational/core/query/json-path.ts`

## `JSONPath`

*class*

Parses and validates JSON-path keys such as `meta.tags[0]` used in update data and filters.

```ts
export declare class JSONPath {
    static is(opts: {
        key: string;
    }): boolean;
    static parse(opts: {
        key: string;
    }): {
        columnName: string;
        path: string[];
    };
    /** @throws Error if any path component is invalid. */
    static validateComponents(opts: {
        path: string[];
        tableName: string;
        methodName: string;
    }): void;
    /**
     * @throws Error if the column is not a JSON column. Names no engine type: `jsonb` is unreachable
     * off Postgres.
     */
    static validateColumnType(opts: {
        column: {
            dataType: string;
        };
        columnName: string;
        tableName: string;
        methodName: string;
    }): void;
}
```

Source: `packages/connectors/src/relational/core/query/json-path.ts`

## `many`

*const*

Declares a to-many relation to `schema`.

```ts
export declare const many: <Schema extends TTableSchemaWithId>(schema: Schema, metadata?: TRelationMetadata<typeof RelationTypes.MANY>) => IManyRelation<Schema>;
```

Source: `packages/connectors/src/relational/core/models/relations.ts`

## `ModelFactory`

*class*

Builds an entity class from its table, so a model states each fact once.

````ts
export declare class ModelFactory {
    /**
     * The table comes first, as a plain drizzle table (`pgTable`, `pgSchema(...).table`,
     * `sqliteTable`): relations point at TABLES, so two entities that relate to each other never
     * import each other, and the compiler keeps both row types.
     *
     * @example
     * ```typescript
     * import { ModelFactory, one } from '@venizia/ignis-connectors/relational';
     * import { integer, pgTable } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey() });
     * const posts = pgTable('Post', { id: integer('id').primaryKey(), authorId: integer('author_id') });
     *
     * export class Post extends ModelFactory.defineEntity({
     *   table: posts,
     *   relations: () => ({ author: one(users, { fields: [posts.authorId], references: [users.id] }) }),
     * }) {}
     * ```
     */
    static defineEntity<Schema extends TTableSchemaWithId, Relations extends TRelationDefinitions = {}>(opts: {
        table: Schema;
        relations?: () => Relations;
    }): TDefinedEntityClass<Schema, Relations>;
}
````

Source: `packages/connectors/src/relational/core/models/factory.ts`

## `one`

*const*

Declares a to-one relation to `schema`.

```ts
export declare const one: <Schema extends TTableSchemaWithId>(schema: Schema, metadata?: TRelationMetadata<typeof RelationTypes.ONE>) => IOneRelation<Schema>;
```

Source: `packages/connectors/src/relational/core/models/relations.ts`

## `PersistableRelationalRepository`

*class*

Full CRUD repository extending ReadableRelationalRepository with create, update, and delete.

````ts
export declare class PersistableRelationalRepository<EntitySchema extends TTableSchemaWithId = TTableSchemaWithId, DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>, PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>, ExtraOptions extends IExtraOptions = IRelationalExtraOptions, TDataSource extends IRelationalDataSource = IRelationalDataSource> extends ReadableRelationalRepository<EntitySchema, DataObject, PersistObject, ExtraOptions, TDataSource> {
    constructor(ds?: TDataSource, opts?: {
        entityClass?: TClass<BaseRelationalEntity<EntitySchema>>;
    });
    /** Reach the engine's update transform through `dataSource.getQueryDialect()`. Engines without an update builder return `undefined`. */
    get updateBuilder(): RelationalUpdateBuilder | undefined;
    /** Throw to refuse an update's data. */
    protected validateUpdateData(_opts: {
        data: object;
    }): void;
    /** Reads the caller's `data` once into a plain copy, checks that copy and returns it: the check and the write see the same values, even when `data` is a getter or a proxy. */
    protected checkedUpdateData<Data extends object>(opts: {
        data: Data;
    }): Data;
    /** Guards id-based operations against a null/undefined id, and against any type but string, number and bigint */
    protected validateId(opts: {
        id: unknown;
        operationName: string;
    }): void;
    /** Prevents accidental table-wide updates/deletes by requiring an explicit force flag, checked on the caller's own `where` (a scope or a default filter that joins it does not make it non-empty); returns the built where SQL so callers reuse it instead of rebuilding on identical input. */
    protected validateWhereCondition(opts: {
        where: TWhere<DataObject>;
        /** The `where` the caller wrote, before the default filter and the access scope joined it. Empty means "every row" and needs `force`, however narrow the merged `where` is. Required: a subclass that calls this must say which `where` the caller wrote. */
        callerWhere: TWhere<DataObject>;
        force?: boolean;
        operationName: string;
    }): {
        condition: SQL | undefined;
        isEmptyWhere: boolean;
    };
    protected _create<R = DataObject>(opts: {
        data: Array<PersistObject>;
        options: ExtraOptions & {
            shouldReturn?: boolean;
            log?: TRepositoryLogOptions;
        };
    }): Promise<TCount & {
        data: TNullable<Array<R>>;
    }>;
    /**
     * Inserts one row; `shouldReturn: false` skips reading it back.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * const { data } = await repo.create({ data: { status: 'ACTIVE' } });
     * await repo.create({ data: { status: 'ACTIVE' }, options: { shouldReturn: false } });
     * ```
     */
    create(opts: {
        data: PersistObject;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    create<R = DataObject>(opts: {
        data: PersistObject;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: R;
    }>;
    /**
     * Inserts many rows in one statement.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * const { count } = await repo.createAll({ data: [{ status: 'ACTIVE' }, { status: 'DONE' }] });
     * ```
     */
    createAll(opts: {
        data: Array<PersistObject>;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    createAll<R = DataObject>(opts: {
        data: Array<PersistObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: Array<R>;
    }>;
    /**
     * One `INSERT ... ON CONFLICT (key) DO UPDATE` statement. The key and `update` are checked before anything else, so a
     * bad one runs no guard and no SQL. The new row passes the CREATE guard; the columns the update branch writes pass the
     * UPDATE guard; the existing row must match the UPDATE scope and the default filter (`setWhere`), read in the same
     * statement, so it cannot change between the check and the write.
     */
    protected _upsert<R = DataObject>(opts: {
        data: PersistObject;
        on?: IUniqueKey<EntitySchema>;
        update?: ReadonlyArray<string>;
        options?: ExtraOptions & {
            shouldReturn?: boolean;
            log?: TRepositoryLogOptions;
        };
    }): Promise<TCount & {
        data: TNullable<R>;
    }>;
    /**
     * Inserts one row, or updates the row that already holds its key: one `INSERT ... ON CONFLICT (key) DO UPDATE`
     * statement, with no read before it.
     *
     * - `on` is a key declared with `UniqueKey.of`; omitted, the primary key. Every column of the key must hold a value
     *   (a scope column `write.mode: 'assign'` fills counts); a null is refused with a 400 unless the key is
     *   `nullsNotDistinct`.
     * - `update` lists the columns the update branch writes, each one set in `data` and none of the key. Without it, every
     *   column `data` sets except the key, the primary key and the creation audit columns.
     * - The new row is held to the access scope as `create` holds it, the columns written on a conflict as `update` holds
     *   them, and the existing row must be one the caller may update: a row outside the scope or hidden by the default
     *   filter is left as it is and the call fails with the write-denied 403. `options.shouldSkipDefaultFilter` is ignored.
     * - Defaults apply on insert, `$onUpdate` columns (`modifiedAt`, `modifiedBy`) on a conflict, and hidden fields are
     *   written but not returned.
     * @example
     * ```typescript
     * import { UniqueKey } from '@venizia/ignis-connectors/relational';
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
     *
     * const settings = pgTable(
     *   'Setting',
     *   { id: serial('id').primaryKey(), key: text('key').notNull(), value: text('value') },
     *   (t) => [uniqueIndex('setting_key').on(t.key)],
     * );
     * const settingKey = UniqueKey.of({ table: settings, index: 'setting_key' });
     * declare const repo: DefaultCRUDRepository<typeof settings>;
     * const { data } = await repo.upsert({ data: { key: 'theme', value: 'dark' }, on: settingKey });
     * ```
     */
    upsert(opts: {
        data: PersistObject;
        on?: IUniqueKey<EntitySchema>;
        update?: ReadonlyArray<TUpsertUpdateKey<PersistObject>>;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    upsert<R = DataObject>(opts: {
        data: PersistObject;
        on?: IUniqueKey<EntitySchema>;
        update?: ReadonlyArray<TUpsertUpdateKey<PersistObject>>;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: R;
    }>;
    /**
     * `operation` is what the row scope sees: UPDATE for an update (and a restore), DELETE for a
     * soft delete, which is a delete to the caller even though it is stored as an update.
     */
    protected _update<R = DataObject>(opts: {
        data: Partial<PersistObject>;
        where: TWhere<DataObject>;
        options?: IExtraOptions & {
            shouldReturn?: boolean;
            force?: boolean;
        };
        operation?: typeof ScopeOperations.UPDATE | typeof ScopeOperations.DELETE;
    }): Promise<TCount & {
        data: TNullable<Array<R>>;
    }>;
    /**
     * Updates the row with this `id`.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * const { data } = await repo.updateById({ id: 1, data: { status: 'DONE' } });
     * ```
     */
    updateById(opts: {
        id: DataObject['id'];
        data: Partial<PersistObject>;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    updateById<R = DataObject>(opts: {
        id: DataObject['id'];
        data: Partial<PersistObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: R;
    }>;
    /**
     * Gives each row its own `data`: one update per row, all in one transaction. A row that matches nothing (missing, outside the scope, soft deleted) is `null` in `data` and adds 0 to `count`.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * const rows = [{ id: 1, data: { status: 'DONE' } }, { id: 2, data: { status: 'ACTIVE' } }];
     * await repo.updateEach({ rows, options: { shouldReturn: false } });
     * ```
     */
    updateEach<R = DataObject>(opts: {
        rows: Array<{
            id: DataObject['id'];
            data: Partial<PersistObject>;
        }>;
        options?: ExtraOptions & {
            shouldReturn?: boolean;
            transaction?: TRelationalTransactionOf<TDataSource>;
        };
    }): Promise<TCount & {
        data: TNullable<Array<TNullable<R>>>;
    }>;
    /**
     * Applies one `data` patch to every row matching `where`; an empty `where` needs `options.force`.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * await repo.updateBy({ where: { status: 'ACTIVE' }, data: { status: 'DONE' } });
     * await repo.updateBy({ where: {}, data: { status: 'DONE' }, options: { force: true } });
     * ```
     */
    updateBy(opts: {
        data: Partial<PersistObject>;
        where: TWhere<DataObject>;
        options: ExtraOptions & {
            shouldReturn: false;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    updateBy<R = DataObject>(opts: {
        data: Partial<PersistObject>;
        where: TWhere<DataObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: Array<R>;
    }>;
    protected _delete<R = DataObject>(opts: {
        where: TWhere<DataObject>;
        options?: ExtraOptions & {
            shouldReturn?: boolean;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: TNullable<Array<R>>;
    }>;
    /**
     * Deletes the row with this `id`.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * const { count } = await repo.deleteById({ id: 1 });
     * ```
     */
    deleteById(opts: {
        id: DataObject['id'];
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    deleteById<R = DataObject>(opts: {
        id: DataObject['id'];
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: R;
    }>;
    /**
     * Deletes the rows matching `where`; an empty `where` needs `options.force`.
     * @example
     * ```typescript
     * import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
     * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: serial('id').primaryKey(), status: text('status') });
     * declare const repo: DefaultCRUDRepository<typeof users>;
     * await repo.deleteBy({ where: { status: 'DONE' } });
     * await repo.deleteBy({ where: {}, options: { force: true } });
     * ```
     */
    deleteBy(opts: {
        where: TWhere<DataObject>;
        options: ExtraOptions & {
            shouldReturn: false;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    deleteBy<R = DataObject>(opts: {
        where: TWhere<DataObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: Array<R>;
    }>;
}
````

Source: `packages/connectors/src/relational/core/repositories/persistable.ts`

## `ReadableRelationalRepository`

*class*

Read-only repository. Write operations throw errors.

````ts
export declare class ReadableRelationalRepository<EntitySchema extends TTableSchemaWithId = TTableSchemaWithId, DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>, PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>, ExtraOptions extends IExtraOptions = IRelationalExtraOptions, TDataSource extends IRelationalDataSource = IRelationalDataSource> extends RelationalBaseRepository<EntitySchema, DataObject, PersistObject, ExtraOptions, TDataSource> {
    constructor(ds?: TDataSource, opts?: {
        entityClass?: TClass<BaseRelationalEntity<EntitySchema>>;
    });
    /** Core API is ~15-20% faster but supports neither relations nor field selection. */
    protected canUseCoreAPI(filter: TFilter<DataObject>): boolean;
    /**
     * A request filter is read as `find` reads it: through the Core API (where, then order) when the filter merged with the
     * model's default filter selects no fields and includes nothing, and through `build` (order, where, include) otherwise.
     * Merging with the default filter comes first, so its refusal of a `where` key is the first.
     */
    protected createRequestFilterJudge(): IRequestFilterJudge;
    /** Executes a query through the executor's Core-API `select`. */
    protected findWithCoreAPI<R = DataObject>(opts: {
        filter: TFilter<DataObject>;
        isFindOne?: boolean;
        options?: ExtraOptions;
        /** True only for the recursive call from `find()`, whose `filter` is already scope+default merged - prevents the row scope from being AND-composed twice. Never set from `findOne()`, whose `filter` here is still raw. */
        dangerouslySkipScopeFilter?: boolean;
    }): Promise<Array<R>>;
    /** Executes a query using the executor's relational Query API (supports relations and field selection). */
    protected findWithQueryAPI<R = DataObject>(opts: {
        filter: TFilter<DataObject>;
        options?: ExtraOptions;
    }): Promise<Array<R>>;
    /**
     * The built query with includes as the executor runs it: checked, with hidden columns left out at every level. The
     * installed read-permission checker is asked about the related models first, so a refusal comes before any statement.
     */
    private prepareInclude;
    /**
     * A built query with nothing included runs through the Core `select`; a key `select` cannot take is refused. A
     * selection of no column runs as the relational query with `columns: {}`, which Drizzle refuses before any statement.
     */
    private planBuiltQuery;
    /**
     * Returns the rows matching `filter`; `options.shouldQueryRange` returns them with their range.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * const rows = await repo.find({ filter: { where: { status: 'ACTIVE' }, order: ['id DESC'], limit: 10 } });
     * const page = await repo.find({ filter: { limit: 10 }, options: { shouldQueryRange: true } });
     * ```
     */
    find<R = unknown, const F extends TFields<DataObject> = TFields<DataObject>>(opts: {
        filter: TFilter<DataObject, F>;
        options: TFindRangeOptions<ExtraOptions, TRow<DataObject, R, F>>;
    }): Promise<TDataWithRange<TRow<DataObject, R, F>>>;
    find<R = unknown, const F extends TFields<DataObject> = TFields<DataObject>>(opts: {
        filter: TFilter<DataObject, F>;
        options?: TFindOptions<ExtraOptions, TRow<DataObject, R, F>>;
    }): Promise<Array<TRow<DataObject, R, F>>>;
    /**
     * Yields the rows matching `filter` as pages of `pageSize` rows (default 500), ascending by `id`; each page is a `find`
     * for `id` above the last one read. The first iteration throws a 400 for `order`, `limit`, `skip`, `offset` or `include`
     * in `filter`, a `pageSize` outside 1 to min(10 000, `limit.max` or 1000), a hidden `id` or a composite primary key.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * for await (const page of repo.findEvery({ filter: { where: { status: 'ACTIVE' } }, pageSize: 200 })) {
     *   console.log(page.length);
     * }
     * ```
     */
    findEvery<R = unknown, const F extends TFields<DataObject> = TFields<DataObject>>(opts: {
        filter?: Omit<TFilter<DataObject, F>, 'order' | 'limit' | 'skip' | 'offset' | 'include'>;
        pageSize?: number;
        options?: ExtraOptions;
    }): AsyncGenerator<Array<TRow<DataObject, R, F>>, void, undefined>;
    /**
     * Auto-selects Core API or Query API based on filter complexity.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * const user = await repo.findOne({ filter: { where: { status: 'ACTIVE' } } });
     * ```
     */
    findOne<R = unknown, const F extends TFields<DataObject> = TFields<DataObject>>(opts: {
        filter: TFilter<DataObject, F>;
        options?: TFindOneOptions<ExtraOptions, TRow<DataObject, R, F>>;
    }): Promise<TNullable<TRow<DataObject, R, F>>>;
    /**
     * Delegates to findOne with id in the where clause.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * const user = await repo.findById({ id: 1 });
     * ```
     */
    findById<R = unknown, const F extends TFields<DataObject> = TFields<DataObject>>(opts: {
        id: DataObject['id'];
        filter?: TByIdFilter<DataObject, F>;
        options?: TFindOneOptions<ExtraOptions, TRow<DataObject, R, F>>;
    }): Promise<TNullable<TRow<DataObject, R, F>>>;
    /**
     * Counts the rows matching `where`.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * const { count } = await repo.count({ where: { status: 'ACTIVE' } });
     * ```
     */
    count(opts: {
        where: TWhere<DataObject>;
        options?: ExtraOptions;
    }): Promise<TCount>;
    /**
     * Tells whether at least one row matches `where`.
     * @example
     * ```typescript
     * import { ReadableRepository } from '@venizia/ignis-connectors/postgres';
     * import { integer, pgTable, text } from 'drizzle-orm/pg-core';
     *
     * const users = pgTable('User', { id: integer('id').primaryKey(), status: text('status') });
     * declare const repo: ReadableRepository<typeof users>;
     * const found = await repo.existsWith({ where: { status: 'ACTIVE' } });
     * ```
     */
    existsWith(opts: {
        where: TWhere<DataObject>;
        options?: ExtraOptions;
    }): Promise<boolean>;
    /** @throws Error - disabled in read-only repository. */
    create(opts: {
        data: PersistObject;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    create(opts: {
        data: PersistObject;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: DataObject;
    }>;
    /** @throws Error - disabled in read-only repository. */
    createAll(opts: {
        data: Array<PersistObject>;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    createAll(opts: {
        data: Array<PersistObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: Array<DataObject>;
    }>;
    /** @throws Error - disabled in read-only repository. */
    updateById(opts: {
        id: DataObject['id'];
        data: Partial<PersistObject>;
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    updateById<R = DataObject>(opts: {
        id: DataObject['id'];
        data: Partial<R>;
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: DataObject;
    }>;
    /** @throws Error - disabled in read-only repository. */
    updateBy(opts: {
        data: Partial<PersistObject>;
        where: TWhere<DataObject>;
        options: ExtraOptions & {
            shouldReturn: false;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    updateBy<R = DataObject>(opts: {
        data: Partial<PersistObject>;
        where: TWhere<DataObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: Array<R>;
    }>;
    /** @throws Error - disabled in read-only repository. */
    deleteById(opts: {
        id: DataObject['id'];
        options: ExtraOptions & {
            shouldReturn: false;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    deleteById<R = DataObject>(opts: {
        id: DataObject['id'];
        options?: ExtraOptions & {
            shouldReturn?: true;
        };
    }): Promise<TCount & {
        data: R;
    }>;
    /** @throws Error - disabled in read-only repository. */
    deleteBy(opts: {
        where: TWhere<DataObject>;
        options: ExtraOptions & {
            shouldReturn: false;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: undefined | null;
    }>;
    deleteBy<R = DataObject>(opts: {
        where: TWhere<DataObject>;
        options?: ExtraOptions & {
            shouldReturn?: true;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: Array<R>;
    }>;
}
````

Source: `packages/connectors/src/relational/core/repositories/readable.ts`

## `RecursiveTreeDirections`

*class*

Walk direction relative to `rootId`: DOWN follows `parentColumn -> idColumn` (descendants), UP follows the reverse (ancestors).

```ts
export declare class RecursiveTreeDirections extends ConstClass {
    static readonly UP = "UP";
    static readonly DOWN = "DOWN";
}
```

Source: `packages/connectors/src/relational/core/query/recursive-tree.ts`

## `RecursiveTreeSQL`

*class*

Returns the CTE definition only - the caller writes its own `SELECT ... FROM <name>` around it.
Engine is read off `table`, never asked of the caller, so no option can disagree with the schema.
SQLite's `path` is `char(31)`-delimited text, not an array: exact unless an id contains that byte,
which this class does not reject. Identifiers cannot be parameterized, so `name`/`idColumn`/
`parentColumn`/`columns` are allowlist-checked before reaching a template.

```ts
export declare class RecursiveTreeSQL {
    private static assertValidIdentifier;
    static walk(opts: IRecursiveTreeOptions): SQL;
    /** The anchor's root match: one id keeps the SQL it always had; several ids are an IN list; none is every row without a parent; `start: 'all'` is every row. */
    private static compileRootCondition;
    /** See {@link RecursiveTreeSQL} for why there is no separate `engine` option. */
    private static detectEngine;
    /** Postgres needs an explicit cast so the base and recursive terms agree on the `depth` column's type; SQLite's looser typing does not, but casts anyway for parity and to fail loudly on a non-numeric `startDepth`. */
    private static compileDepthCast;
    /** See {@link RecursiveTreeSQL} for why Postgres and SQLite need different `path`/`is_cycle` shapes. */
    private static compileCycleGuardFragments;
}
```

Source: `packages/connectors/src/relational/core/query/recursive-tree.ts`
