import type { IRelationalExtraOptions } from '#src/relational/core/repositories/common/index';
import type { IDatabaseTransaction } from '#src/relational/postgres/datasources/index';
import type { TRelationalConnector } from '#src/relational/postgres/drivers/index';

/**
 * Postgres's `IRelationalExtraOptions`: narrows `transaction` to `IDatabaseTransaction` so
 * `options.transaction.connector` is a `PgDatabase` without a cast. Default for every postgres
 * repository class; extend a plain `IExtraOptions` to opt back out to the neutral shape.
 */
export interface IDatabaseExtraOptions extends IRelationalExtraOptions<TRelationalConnector> {
  transaction?: IDatabaseTransaction;
}
