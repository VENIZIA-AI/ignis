import type { IRelationalConnection, IRelationalDriver } from '#src/relational/core/drivers/index';
import { CommitOutcome } from '#src/relational/core/drivers/index';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import { VirtualColumns } from '#src/relational/core/query/virtual-columns';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { ILogger } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-helpers/core';
import type { IDataSource, TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import {
  MetadataRegistry,
  RelationBuilderRegistry,
  type TRelationBuilder,
} from '@venizia/ignis-kernel';
import { is, Table } from 'drizzle-orm';
import { AbstractRelationalDataSource } from './abstract.ts';
import type {
  IRelationalDataSource,
  IRelationalTransaction,
  TRelationalDataSourceOpening,
  TRelationalTransactionOptions,
} from './common/index.ts';
import { RelationPairing } from './relation-pairing.ts';
import type { ITransactionEnd } from './transaction-lifecycle.ts';
import { TransactionLifecycle, TransactionStates } from './transaction-lifecycle.ts';

/** The handle `beginTransaction()` returns: the shared end rules over one acquired connection. On a failed end the connection is discarded rather than pooled - the next borrower would inherit an open transaction - and the error rethrown: a caller must never believe a failed COMMIT succeeded. */
class ConnectionTransaction<TConnector>
  extends TransactionLifecycle
  implements IRelationalTransaction<TConnector>
{
  readonly connector: TConnector;

  // ES-private so a logged, spread or serialised handle never reaches the datasource settings. The datasource, not its logger: the logger is read only when an end fails or is a no-op.
  readonly #dataSource: { readonly logger: ILogger };
  readonly #connection: IRelationalConnection<TConnector>;

  constructor(opts: {
    dataSource: { readonly logger: ILogger };
    connection: IRelationalConnection<TConnector>;
  }) {
    super();

    this.#dataSource = opts.dataSource;
    this.#connection = opts.connection;
    this.connector = opts.connection.connector;
  }

  protected override async executeEnd(opts: { end: ITransactionEnd }): Promise<unknown> {
    const { end } = opts;
    const result = await this.#connection.execute({ statement: end.statement });

    if (end.endedState === TransactionStates.COMMITTED) {
      CommitOutcome.assertCommitted({ result });
    }

    return result;
  }

  protected override onEnded(): void {
    this.#connection.release();
  }

  protected override onEndFailed(opts: { end: ITransactionEnd; error: unknown }): void {
    const { end, error } = opts;

    this.#dataSource.logger
      .for(end.verb)
      .error('Failed to %s transaction | Error: %s', end.statement, error);
    this.#connection.release({ destroy: true });
  }

  protected override onRollbackAfterFailure(): void {
    this.#dataSource.logger
      .for('rollback')
      .debug('Rollback after a failure-ended transaction - no-op, already torn down');
  }
}

/** Base of a full SQL engine: adds schema auto-discovery from registered repositories, the query ports, transactions and opening on first use. */
export abstract class BaseRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
>
  extends AbstractRelationalDataSource<
    Settings,
    Schema,
    ConfigurableOptions,
    Client,
    TConnector,
    IRelationalDriver<TConnector>
  >
  implements IRelationalDataSource<Settings, Schema, ConfigurableOptions, Client, TConnector>
{
  /** Every repository verb and `beginTransaction()` awaits `ensureOpen()` first, so a relational datasource can open on first use. */
  protected override supportsDeferredOpen(): boolean {
    return true;
  }

  abstract getConnectionString(): TValueOrPromise<string>;
  abstract getQueryDialect(): IRelationalQueryDialect;
  abstract getQueryExecutor(): IRelationalQueryExecutor<TConnector>;

  /** Auto-discovers schema from repositories if not manually provided. */
  override getSchema(): Schema {
    this.schema ??= this.discoverSchema();

    return this.schema;
  }

  protected discoverSchema(): Schema {
    const registry = MetadataRegistry.getInstance();
    const metadata = registry.datasources.metadata({ target: this.constructor });

    if (metadata?.autoDiscovery === false) {
      this.logger.for(this.discoverSchema.name).debug('Auto-discovery disabled for %s', this.name);

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- with auto-discovery off there is no schema to give: an empty one stands for the declared type
      return {} as Schema;
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `this.constructor` is typed `Function`; here it is the class of this data source
    const dataSource = this.constructor as TClass<IDataSource>;
    const { schema, relations } = registry.datasources.schema({ dataSource });

    const models = Object.keys(schema);
    this.logger
      .for(this.discoverSchema.name)
      .debug(
        'Detected model(s) | Name: %s | Count: %s | Models: %j',
        this.name,
        models.length,
        models,
      );

    // A model reached only through an include is not checked by the repository of another model.
    const modelClasses = registry.datasources.modelClasses({ dataSource });

    for (const modelClass of modelClasses) {
      const entry = registry.models.get({ name: registry.models.keyOf({ modelClass }) });

      if (is(entry?.schema, Table)) {
        VirtualColumns.assertEntry({
          model: registry.models.keyOf({ modelClass }),
          virtual: entry.metadata.settings?.properties?.virtual,
          table: entry.schema,
          relationsResolver: entry.relationsResolver,
        });
      }
    }

    const discovered = { ...schema, ...relations };

    // An inverse one() nothing pairs fails here; any other relation drizzle cannot pair is only
    // reported, so a model set that boots today keeps booting, and its first query still throws.
    const { unpaired, outside } = RelationPairing.inspect({
      dataSource: this.constructor.name,
      schema: discovered,
    });
    const fatal = unpaired.find((item) => {
      return RelationPairing.isInverseOne({ relation: item.relation });
    });

    if (fatal) {
      throw getError({ message: fatal.message });
    }

    const logger = this.logger.for(this.discoverSchema.name);

    for (const item of unpaired) {
      logger.warn(item.message);
    }

    if (outside.length > 0) {
      logger.debug(RelationPairing.describeOutside({ outside }));
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `datasources.schema()` is shared by every connector and answers a record; this data source declares its Drizzle schema type
    return discovered as Schema;
  }

  hasDiscoverableModels(): boolean {
    const registry = MetadataRegistry.getInstance();

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `this.constructor` is typed `Function`; here it is the class of this data source
    return registry.datasources.has({ dataSource: this.constructor as TClass<IDataSource> });
  }

  override getCapabilities() {
    return { transactions: true };
  }

  override async beginTransaction(
    opts?: TRelationalTransactionOptions,
  ): Promise<IRelationalTransaction<TConnector>> {
    await this.ensureOpen();

    return this.openTransaction(opts);
  }

  /** Adds the transaction to the handles of the open: `configure()` can run its migrations in one, through the ungated internals. */
  protected override createOpening(): TRelationalDataSourceOpening<TConnector, Client> {
    return {
      ...super.createOpening(),
      beginTransaction: (opts) => {
        return this.openTransaction(opts);
      },
    };
  }

  /** A transaction on a connection of its own, with no gate: for `beginTransaction()` (after the open) and for the open itself. */
  private async openTransaction(
    opts?: TRelationalTransactionOptions,
  ): Promise<IRelationalTransaction<TConnector>> {
    const driver = this.resolveDriver();
    const connection = await driver.acquire({ schema: this.getSchema() });

    try {
      await connection.execute({ statement: this.buildBeginStatement(opts) });
    } catch (error) {
      this.logger.for('beginTransaction').error('Failed to BEGIN transaction | Error: %s', error);

      // No caller ever receives a handle to release this connection, so leaking it exhausts the pool; destroyed rather than pooled because session state after a failed BEGIN is unknown.
      connection.release({ destroy: true });
      throw error;
    }

    return new ConnectionTransaction({ dataSource: this, connection });
  }

  /** The engine's own BEGIN. Postgres interpolates an isolation level; SQLite has none and uses `BEGIN IMMEDIATE`. Never parameterized - `BEGIN ... ISOLATION LEVEL $1` is not valid SQL. */
  protected abstract buildBeginStatement(opts?: TRelationalTransactionOptions): string;
}

// Runs once this module loads. Every engine (postgres, sqlite) extends `BaseRelationalDataSource`, and `discoverSchema()`
// above is the sole caller of `models.relations()`, so this is the one place guaranteed to load with it.
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the factory is registered under the connector-neutral builder type, which does not name Drizzle
RelationBuilderRegistry.set({ builder: RelationsFactory.create as TRelationBuilder });
