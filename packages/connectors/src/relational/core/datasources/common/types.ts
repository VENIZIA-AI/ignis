import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type {
  AbstractDataSource,
  IDataSourceOpening,
  ITransaction,
  ITransactionOptions,
  TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';

/** Neutral SQL transaction options; each engine adds its own knobs. An alias, not an empty `interface ... extends`, which `@typescript-eslint/no-empty-object-type` rejects. */
export type TRelationalTransactionOptions = ITransactionOptions;

/**
 * The handles a relational datasource's `configure()` is given as its second argument, typed by the datasource's own
 * connector and client: `opening.getClient()` of a PGlite datasource is a `PGlite`.
 *
 * @example
 * ```typescript
 * override async configure(
 *   _options?: object,
 *   opening?: TRelationalDataSourceOpening<TRelationalConnector, PGlite>,
 * ): Promise<void> {
 *   this.client = new PGlite(this.settings.dataDir);
 *   const transaction = await opening!.beginTransaction(); // migrations, seeding
 * }
 * ```
 */
export type TRelationalDataSourceOpening<TConnector, Client> = IDataSourceOpening<
  TConnector,
  Client,
  IRelationalTransaction<TConnector>,
  TRelationalTransactionOptions
>;

/** Transaction handle for a SQL datasource: `connector` runs queries inside the transaction, `commit()` and `rollback()` end it. */
export interface IRelationalTransaction<TConnector> extends ITransaction {
  /** Bound to the transaction's own connection, whichever driver acquired it. */
  connector: TConnector;

  /** Throws if COMMIT fails, per {@link ITransaction.commit}. The connection is discarded where the driver supports it (node-postgres `release(error)`); postgres-js has no destroy semantics, so a poisoned connection returns to its pool. */
  commit(): Promise<void>;

  /** Throws if ROLLBACK fails (same connection-discard caveat as {@link commit}) - but is a silent no-op after the transaction already ended BY FAILURE, keeping `catch (error) { await transaction.rollback(); throw error; }` safe. */
  rollback(): Promise<void>;
}

/** SQL-branch contract, engine-free. Extends `AbstractDataSource` itself, not just `IDataSource`, so repositories can narrow safely. `getConnectionString()` is app-implemented and never called by the framework - an embedded engine with no URL returns its data directory. */
export interface IRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
> extends AbstractDataSource<Settings, Schema, ConfigurableOptions> {
  connector?: TConnector;

  getConnectionString(): TValueOrPromise<string>;
  getConnector(): TConnector;
  getClient(): Client;
  getQueryDialect(): IRelationalQueryDialect;
  getQueryExecutor(): IRelationalQueryExecutor<TConnector>;
  beginTransaction(
    opts?: TRelationalTransactionOptions,
  ): Promise<IRelationalTransaction<TConnector>>;
}
