import type { IRelationalExtraOptions } from '#src/relational/core/repositories/common/index';
import type { ISqliteTransaction } from '#src/relational/sqlite/datasources/common/index';
import type { TSqliteConnector } from '#src/relational/sqlite/drivers/index';

/**
 * SQLite's `IRelationalExtraOptions`: narrows `transaction` to
 * `ISqliteTransaction` so `options.transaction.connector` is an async
 * `BaseSQLiteDatabase` without a cast. Default for every sqlite repository
 * class; extend a plain `IExtraOptions` to opt back out to the neutral shape.
 */
export interface ISqliteExtraOptions extends IRelationalExtraOptions<TSqliteConnector> {
  transaction?: ISqliteTransaction;
}
