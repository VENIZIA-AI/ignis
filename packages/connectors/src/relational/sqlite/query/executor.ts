import type {
  ICountOptions,
  IInsertOptions,
  IRelationalQueryExecutor,
  IRelationalQueryOptions,
  IRemoveOptions,
  ISelectOptions,
  IUpdateOptions,
  IWriteResult,
} from '#src/relational/core/query/common/index';
import type { TSqliteConnector } from '#src/relational/sqlite/drivers/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TNullable } from '@venizia/ignis-helpers/common';
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';
import { IncludeStatement } from '#src/relational/core/query/include-statement';
import { VirtualColumns } from '#src/relational/core/query/virtual-columns';
import type { AnyColumn } from 'drizzle-orm';
import { is, SQL, sql } from 'drizzle-orm';
import { SQLiteColumn } from 'drizzle-orm/sqlite-core';

/**
 * Translates already-built SQL fragments (`where`, `orderBy`, projections) to Drizzle Core calls.
 * Filter-to-SQL compilation is not done here: it is the query dialect's work.
 *
 * The `rows as Array<R>` every write verb ends in is convention, not proof: Drizzle infers
 * `returning()`'s row type from the table schema, not from the caller-chosen R.
 */
export class SqliteQueryExecutor implements IRelationalQueryExecutor<TSqliteConnector> {
  readonly supportsRowLock = false;
  private readonly utf8Connectors = new WeakSet<TSqliteConnector>();
  private readonly orderedAggregates = new WeakMap<TSqliteConnector, boolean>();

  async select<R>(opts: ISelectOptions<TSqliteConnector>): Promise<Array<R>> {
    const { connector, table, columns, where, orderBy, limit, offset, lock } = opts;

    // SQLite locks the whole database file, never a row, so there is no `FOR UPDATE` to
    // emit. A write transaction (`BEGIN IMMEDIATE`) already excludes every other writer.
    if (lock) {
      ApplicationError.throwNotSupported({
        scope: SqliteQueryExecutor.name,
        feature: 'Row-level locking (SELECT ... FOR UPDATE)',
      });
    }

    let query = columns
      ? connector.select(this.toSelectedFields({ columns })).from(table).$dynamic()
      : connector.select().from(table).$dynamic();

    if (where) {
      query = query.where(where);
    }

    if (orderBy && orderBy.length > 0) {
      query = query.orderBy(...orderBy);
    }

    if (limit !== undefined) {
      query = query.limit(limit);
    }

    if (offset !== undefined) {
      query = query.offset(offset);
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `$dynamic()` types its rows from the table schema, not from the caller's `R`
    return query as Promise<Array<R>>;
  }

  async count(opts: ICountOptions<TSqliteConnector>): Promise<number> {
    const { connector, table, where } = opts;

    return connector.$count(table, where);
  }

  async findMany<R>(opts: IRelationalQueryOptions<TSqliteConnector>): Promise<Array<R>> {
    this.assertRegistered(opts);

    const { connector, entityName, query } = opts;
    const isOrderInAggregate = await this.hasOrderedAggregate({ connector });
    const statement = IncludeStatement.build({
      engine: 'sqlite',
      connector,
      tableKey: entityName,
      config: query,
      isOrderInAggregate,
    });
    await this.assertUtf8({ connector });
    const rows = await connector
      .select(IncludeStatement.toSelection({ statement }))
      .from(statement.from)
      .orderBy(...statement.orderBy)
      .$withCache(false);

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the statement's rows follow the query, not the caller's `R`
    return rows as Array<R>;
  }

  async findFirst<R>(opts: IRelationalQueryOptions<TSqliteConnector>): Promise<TNullable<R>> {
    const rows = await this.findMany<R>({ ...opts, query: { ...opts.query, limit: 1 } });

    return rows[0] ?? null;
  }

  /**
   * Whether the server reads an order inside `json_group_array`, asked once for each connector with a statement that reads no table.
   * Only a syntax error means no: any other error goes to the caller and is not remembered. The version number is not asked, because
   * a server may report a version that has the syntax and still refuse it.
   */
  async hasOrderedAggregate(opts: { connector: TSqliteConnector }): Promise<boolean> {
    const { connector } = opts;
    const known = this.orderedAggregates.get(connector);

    if (known !== undefined) {
      return known;
    }

    let isAccepted = true;

    try {
      await connector.all(
        sql`select json_group_array(x order by x) as ordered from (select 1 as x)`,
      );
    } catch (error) {
      if (!SqliteQueryExecutor.isSyntaxError({ error })) {
        throw error;
      }

      isAccepted = false;
    }

    this.orderedAggregates.set(connector, isAccepted);

    return isAccepted;
  }

  /** Drizzle wraps the driver's error: the text is looked for along the whole chain of causes. */
  private static isSyntaxError(opts: { error: unknown }): boolean {
    let current: unknown = opts.error;

    for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
      if (/syntax error/i.test(current.message)) {
        return true;
      }

      current = current.cause;
    }

    return false;
  }

  /** Included rows are read as text: a UTF-16 database would give other values. Only a passed check is remembered. */
  private async assertUtf8(opts: { connector: TSqliteConnector }) {
    const { connector } = opts;

    if (this.utf8Connectors.has(connector)) {
      return;
    }

    const [row] = await connector.all<{ bytes: number }>(
      sql`select length(cast('a' as blob)) as bytes`,
    );

    if (row?.bytes !== 1) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[SqliteQueryExecutor] A UTF-16 SQLite database cannot be read with include',
      });
    }

    this.utf8Connectors.add(connector);
  }

  async insert<R>(opts: IInsertOptions<TSqliteConnector>): Promise<IWriteResult<R>> {
    const { connector, table, values, returning, shouldReturn, onConflict } = opts;
    const inserted = connector.insert(table).values(values);
    const query = onConflict
      ? inserted.onConflictDoUpdate({
          target: this.toConflictTarget({ columns: onConflict.target }),
          targetWhere: onConflict.targetWhere,
          set: onConflict.set,
          setWhere: onConflict.setWhere,
        })
      : inserted;

    if (!shouldReturn) {
      const result = await query;

      return { count: this.readAffectedRowCount({ result }), rows: [] };
    }

    const pending = returning
      ? query.returning(this.toSelectedFields({ columns: returning }))
      : query.returning();
    const rows = await pending;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the row type of the query; the driver types rows loosely and nothing here checks them
    return { count: rows.length, rows: rows as Array<R> };
  }

  async update<R>(opts: IUpdateOptions<TSqliteConnector>): Promise<IWriteResult<R>> {
    const { connector, table, data, where, returning, shouldReturn } = opts;
    const query = connector.update(table).set(data).where(where);

    if (!shouldReturn) {
      const result = await query;

      return { count: this.readAffectedRowCount({ result }), rows: [] };
    }

    const pending = returning
      ? query.returning(this.toSelectedFields({ columns: returning }))
      : query.returning();
    const rows = await pending;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the row type of the query; the driver types rows loosely and nothing here checks them
    return { count: rows.length, rows: rows as Array<R> };
  }

  async remove<R>(opts: IRemoveOptions<TSqliteConnector>): Promise<IWriteResult<R>> {
    const { connector, table, where, returning, shouldReturn } = opts;
    const query = connector.delete(table).where(where);

    if (!shouldReturn) {
      const result = await query;

      return { count: this.readAffectedRowCount({ result }), rows: [] };
    }

    const pending = returning
      ? query.returning(this.toSelectedFields({ columns: returning }))
      : query.returning();
    const rows = await pending;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the row type of the query; the driver types rows loosely and nothing here checks them
    return { count: rows.length, rows: rows as Array<R> };
  }

  /** The conflict target, narrowed to SQLite columns; a column of another engine cannot name a SQLite key. */
  private toConflictTarget(opts: { columns: AnyColumn[] }): SQLiteColumn[] {
    const { columns } = opts;

    if (
      !columns.every((column): column is SQLiteColumn => {
        return is(column, SQLiteColumn);
      })
    ) {
      throw getError({
        message: '[insert] Invalid conflict target | every target column must be a SQLite column',
      });
    }

    return columns;
  }

  /**
   * Validates schema registration. The error wording
   * names the entity and lists the available keys, and a test asserts it word for word.
   */
  private assertRegistered(opts: IRelationalQueryOptions<TSqliteConnector>) {
    const { connector, entityName } = opts;
    const scope = opts.scope ?? this.constructor.name;

    if (!connector.query) {
      throw getError({
        message: `[${scope}] Connector query interface not available | Ensure datasource is properly configured with schema`,
      });
    }

    if (!connector.query[entityName]) {
      const availableKeys = Object.keys(connector.query);
      throw getError({
        message: `[${scope}] Schema key mismatch | Entity name '${entityName}' not found in connector.query | Available keys: [${availableKeys.join(', ')}] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key`,
      });
    }
  }

  /**
   * The projection a caller built from the table's columns, narrowed to what Drizzle's SQLite
   * builders take. The neutral options carry it as a plain record; a value that is not a SQLite
   * column or an SQL expression cannot name a field of this engine.
   */
  private toSelectedFields(opts: {
    columns: Record<string, unknown>;
  }): Record<string, SQLiteColumn | SQL | SQL.Aliased> {
    const fields: Record<string, SQLiteColumn | SQL | SQL.Aliased> = {};

    const columnEntries = Object.entries(opts.columns);

    for (const [key, value] of columnEntries) {
      const mark = VirtualColumns.find({ node: value });

      // A virtual column is read as its declared type says.
      if (mark && is(value, SQL.Aliased)) {
        fields[key] = VirtualColumns.selectionOf({ engine: 'sqlite', node: value, mark });
        continue;
      }

      if (!is(value, SQLiteColumn) && !is(value, SQL) && !is(value, SQL.Aliased)) {
        throw getError({
          message: `[toSelectedFields] Invalid column selection | '${key}' must be a SQLite column or an SQL expression`,
        });
      }

      fields[key] = value;
    }

    return fields;
  }

  /**
   * Rows affected by a write with no RETURNING. Reads libsql's `ResultSet.rowsAffected`
   * off the raw result - engine knowledge the shared repository tier must not hold.
   * Drivers reporting `changes` instead are synchronous, and `TSqliteConnector` is
   * pinned to `'async'`, so none can arrive here.
   */
  private readAffectedRowCount(opts: { result: unknown }): number {
    const { result } = opts;

    // A driver whose Drizzle run-result resolves to nothing carries no count to read.
    if (result === null || result === undefined) {
      return 0;
    }

    if (typeof result !== 'object') {
      throw getError({
        message: `[readAffectedRowCount] Unrecognized driver result | expected a libsql ResultSet | got: ${typeof result}`,
      });
    }

    const { rowsAffected }: { rowsAffected?: unknown } = result;

    if (typeof rowsAffected !== 'number') {
      throw getError({
        message: `[readAffectedRowCount] Unrecognized driver result | expected 'rowsAffected' (libsql) | got keys: ${Object.keys(result).join(', ')}`,
      });
    }

    return rowsAffected;
  }
}
