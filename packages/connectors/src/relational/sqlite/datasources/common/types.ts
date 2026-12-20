import type {
  IRelationalDataSource,
  IRelationalTransaction,
  TRelationalTransactionOptions,
} from '#src/relational/core/datasources/common/index';
import type { IRelationalQueryDialect } from '#src/relational/core/query/common/index';
import type { TSqliteConnector } from '#src/relational/sqlite/drivers/index';
import type { TConstValue } from '@venizia/ignis-helpers/common';
import { ConstClass } from '@venizia/ignis-helpers/common';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';

/**
 * SQLite's BEGIN axis is a locking mode, not an isolation level - every SQLite transaction is
 * serializable, so there is no level left to choose.
 */
export class SqliteBeginModes extends ConstClass {
  static readonly DEFERRED = 'DEFERRED';
  static readonly IMMEDIATE = 'IMMEDIATE';
  static readonly EXCLUSIVE = 'EXCLUSIVE';
}

/** One of the `SqliteBeginModes` values: `DEFERRED`, `IMMEDIATE` or `EXCLUSIVE`. */
export type TSqliteBeginMode = TConstValue<typeof SqliteBeginModes>;

/** SQLite transaction options: a locking mode where Postgres takes an isolation level. */
export interface ISqliteTransactionOptions extends TRelationalTransactionOptions {
  beginMode?: TSqliteBeginMode;
}

/**
 * SQLite narrowing: pins the transaction's connector to an async
 * `BaseSQLiteDatabase` and requires a resolved locking mode. `connector`,
 * `commit()` and `rollback()` come from `IRelationalTransaction`.
 */
export interface ISqliteTransaction<
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
> extends IRelationalTransaction<TSqliteConnector<Schema>> {
  beginMode: TSqliteBeginMode;
}

/**
 * SQLite narrowing of `IRelationalDataSource`. `Client` stays `unknown` rather than defaulting to
 * libsql's `Client` the way Postgres defaults to `pg.Pool`: `@libsql/client` is an optional peer,
 * and naming its type here would make the `@venizia/ignis-connectors/sqlite` declarations unusable
 * without it.
 */
export interface ISqliteDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
> extends IRelationalDataSource<
  Settings,
  Schema,
  ConfigurableOptions,
  Client,
  TSqliteConnector<Schema>
> {
  getQueryDialect(): IRelationalQueryDialect;
  beginTransaction(opts?: ISqliteTransactionOptions): Promise<ISqliteTransaction<Schema>>;
}

/**
 * The settings `getConnectionString()` reads by default
 * - libsql's url IS SQLite's connection string.
 */
export interface ISqliteDataSourceSettings {
  /** `:memory:`, `file:./data.db`, `libsql://<host>` or an embedded-replica url. */
  url: string;

  authToken?: string;
}
