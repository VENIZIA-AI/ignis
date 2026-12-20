import { BaseRelationalDataSource } from '#src/relational/core/datasources/index';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import type { TSqliteConnector } from '#src/relational/sqlite/drivers/index';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import { SqliteQueryExecutor } from '#src/relational/sqlite/query/executor';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';

/**
 * SQLite branch root: supplies the SQLite dialect and executor on
 * top of the engine-neutral `BaseRelationalDataSource`. The BEGIN
 * statement stays abstract - `BaseSqliteDataSource` supplies it.
 */
export abstract class AbstractSqliteDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
> extends BaseRelationalDataSource<
  Settings,
  Schema,
  ConfigurableOptions,
  Client,
  TSqliteConnector<Schema>
> {
  private static queryDialect?: IRelationalQueryDialect;
  private static queryExecutor?: IRelationalQueryExecutor<TSqliteConnector>;

  override getQueryDialect(): IRelationalQueryDialect {
    AbstractSqliteDataSource.queryDialect ??= new SqliteQueryDialect();

    return AbstractSqliteDataSource.queryDialect;
  }

  override getQueryExecutor(): IRelationalQueryExecutor<TSqliteConnector<Schema>> {
    AbstractSqliteDataSource.queryExecutor ??= new SqliteQueryExecutor();

    return AbstractSqliteDataSource.queryExecutor;
  }
}
