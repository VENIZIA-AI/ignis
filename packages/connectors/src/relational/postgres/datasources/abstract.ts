import { BaseRelationalDataSource } from '#src/relational/core/datasources/index';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import type { TRelationalConnector } from '#src/relational/postgres/drivers/index';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { PostgresQueryExecutor } from '#src/relational/postgres/query/executor';
import type { ITransaction, TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import type { Pool } from 'pg';
import type { IDatabaseTransaction } from './common/index.ts';

/**
 * Postgres branch root: supplies the Postgres dialect and executor on top of the engine-neutral
 * `BaseRelationalDataSource`. The BEGIN statement stays abstract - `BasePostgresDataSource`
 * supplies it.
 */
export abstract class AbstractPostgresDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = Pool,
> extends BaseRelationalDataSource<
  Settings,
  Schema,
  ConfigurableOptions,
  Client,
  TRelationalConnector<Schema>
> {
  private static queryDialect?: IRelationalQueryDialect;
  private static queryExecutor?: IRelationalQueryExecutor<TRelationalConnector>;

  /**
   * Narrows the neutral `ITransaction` to the Postgres handle before accessing `.connector`. The runtime check is
   * the neutral guard's; only the narrowed type differs. A type guard, so it keeps its positional `transaction`.
   */
  static isDatabaseTransaction(
    transaction: ITransaction | undefined,
  ): transaction is IDatabaseTransaction {
    return BaseRelationalDataSource.isRelationalTransaction(transaction);
  }

  override getQueryDialect(): IRelationalQueryDialect {
    AbstractPostgresDataSource.queryDialect ??= new PostgresQueryDialect();

    return AbstractPostgresDataSource.queryDialect;
  }

  override getQueryExecutor(): IRelationalQueryExecutor<TRelationalConnector<Schema>> {
    AbstractPostgresDataSource.queryExecutor ??= new PostgresQueryExecutor();

    return AbstractPostgresDataSource.queryExecutor;
  }
}
