import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import type { IRelationalQueryDialect } from '#src/relational/core/query/common/index';
import type {
  IRelationalDataSource,
  IRelationalTransaction,
  TRelationalTransactionOptions,
} from '#src/relational/core/datasources/common/index';
import type { TConstValue } from '@venizia/ignis-helpers/common';
import type { TRelationalConnector } from '#src/relational/postgres/drivers/index';
import type { Pool } from 'pg';
import { ConstClass } from '@venizia/ignis-helpers/common';

/** Postgres transaction isolation levels accepted by `isolationLevel`. */
export class IsolationLevels extends ConstClass {
  static readonly READ_COMMITTED = 'READ COMMITTED';
  static readonly REPEATABLE_READ = 'REPEATABLE READ';
  static readonly SERIALIZABLE = 'SERIALIZABLE';
}

/** One of the {@link IsolationLevels} values. */
export type TIsolationLevel = TConstValue<typeof IsolationLevels>;

/** Postgres transaction options: a typed `isolationLevel` on top of the string-only neutral one. */
export interface IDatabaseTransactionOptions extends TRelationalTransactionOptions {
  isolationLevel?: TIsolationLevel;
}

/**
 * Postgres narrowing: pins the transaction's connector to a `PgDatabase` and requires a resolved
 * isolation level. `connector`, `commit()` and `rollback()` come from `IRelationalTransaction`.
 */
export interface IDatabaseTransaction<
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
> extends IRelationalTransaction<TRelationalConnector<Schema>> {
  isolationLevel: TIsolationLevel;
}

/**
 * Postgres narrowing of `IRelationalDataSource`: pins the connector to `PgDatabase` and narrows
 * `beginTransaction` to the isolation-level-aware `IDatabaseTransaction`.
 */
export interface IPostgresDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = Pool,
> extends IRelationalDataSource<
  Settings,
  Schema,
  ConfigurableOptions,
  Client,
  TRelationalConnector<Schema>
> {
  getQueryDialect(): IRelationalQueryDialect;
  beginTransaction(opts?: IDatabaseTransactionOptions): Promise<IDatabaseTransaction<Schema>>;
}
