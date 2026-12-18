import type { IExtraOptions } from '@venizia/ignis-kernel';
import type {
  IRelationalDataSource,
  IRelationalTransaction,
} from '#src/relational/core/datasources/common/index';

/** The SQL branch's `IExtraOptions`: narrows `transaction` to a connector-bearing SQL handle so `options.transaction.connector` needs no cast. An engine binds `TConnector` to keep that access typed; unbound it is `unknown`, which is all neutral code can know. */
export interface IRelationalExtraOptions<TConnector = unknown> extends IExtraOptions {
  transaction?: IRelationalTransaction<TConnector>;
}

/** The connector type a given datasource hands out, so a repository's `resolveConnector` stays as specific as the datasource it was bound to. */
export type TRelationalConnectorOf<TDataSource extends IRelationalDataSource> = ReturnType<
  TDataSource['getConnector']
>;

/** The transaction-options shape a given datasource's own `beginTransaction` accepts - Postgres adds `isolationLevel`. */
export type TRelationalTransactionOptionsOf<TDataSource extends IRelationalDataSource> = Parameters<
  TDataSource['beginTransaction']
>[0];

/** The transaction handle a given datasource's own `beginTransaction` resolves to. */
export type TRelationalTransactionOf<TDataSource extends IRelationalDataSource> = Awaited<
  ReturnType<TDataSource['beginTransaction']>
>;

/** A column an upsert's update branch may write: any insert property but the creation audit columns, which only the insert sets. */
export type TUpsertUpdateKey<PersistObject> = Exclude<
  keyof PersistObject & string,
  'createdAt' | 'createdBy'
>;
