import type { IDataSourceOpening, ITransaction, TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { AbstractDataSource } from '@venizia/ignis-kernel/repository';
import { MetadataRegistry } from '@venizia/ignis-kernel/metadata';
import type { TClass } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
// Never the `@/common` barrel: its scope filter imports this tier, which would close an import cycle.
import { DuckTypingUtility } from '@/common/internal';
import type { IRelationalTransaction } from '@/relational/core/datasources/common';
import type { IConnectorDriver } from '@/relational/core/drivers';

/**
 * Root of every SQL datasource: one client and the connector its driver builds, with their lifecycle. An engine that
 * only runs SQL extends it directly and passes a schema (`{}`: wiring reads one). It is not an `IRelationalDataSource`:
 * `BaseRelationalDataSource` adds the connection string, dialect, executor, transactions and opening on first use.
 *
 * `mapSecretToSettings` is a driver-config convention, not Postgres SQL, so it belongs on this
 * neutral base - do not move it down into an engine.
 */
export abstract class AbstractRelationalDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
  Client = unknown,
  TConnector = unknown,
  TDriver extends IConnectorDriver<TConnector, unknown> = IConnectorDriver<TConnector, Client>,
> extends AbstractDataSource<Settings, Schema, ConfigurableOptions> {
  connector?: TConnector;

  protected client?: Client;
  protected driver?: TDriver;

  private closePromise?: Promise<void>;

  constructor(opts: { name: string; config: Settings; schema?: Schema }) {
    super({ scope: opts.name });

    this.name = opts.name;
    this.settings = opts.config;

    if (opts.schema) {
      this.schema = opts.schema;
    }
  }

  /** Narrows the neutral `ITransaction` to a SQL transaction handle before accessing `.connector`. A type guard, so it keeps its positional `transaction`. */
  static isRelationalTransaction(
    transaction: ITransaction | undefined,
  ): transaction is IRelationalTransaction<unknown> {
    return transaction !== undefined && 'connector' in transaction;
  }

  /**
   * Lazy and idempotent: builds the driver named by `@datasource({ driver })` over the client
   * `configure()` assigned, then the connector from it. Returns the connector.
   */
  protected wireDriverFromMetadata(): TConnector {
    if (this.connector) {
      return this.connector;
    }

    if (this.driver) {
      const connector = this.driver.createConnector({ schema: this.getSchema() });
      this.connector = connector;

      return connector;
    }

    if (!this.client) {
      throw getError({
        message: `[${this.constructor.name}][wireDriverFromMetadata] No driver and no client | Assign this.client in configure(), or wire a custom driver with useDriver()`,
      });
    }

    const DriverClass = this.resolveDriverClass();

    // `TClass` takes `never[]`, so any driver constructor fits; Reflect.construct passes the client through.
    const driver: TDriver = Reflect.construct(DriverClass, [{ client: this.client }]);

    return this.useDriver({ driver });
  }

  /**
   * Rejects a driver-name string from untyped JS
   * callers: a string carries no module into the bundle.
   */
  protected resolveDriverClass(): TClass<TDriver> {
    const metadata = MetadataRegistry.getInstance().getDataSourceMetadata({
      target: this.constructor,
    });
    const driver = metadata?.driver;

    if (typeof driver !== 'function') {
      throw getError({
        message: `[${this.constructor.name}][resolveDriverClass] @datasource({ driver }) must name a driver CLASS | Got: ${String(driver)} | Use \`@datasource({ driver: NodePostgresDriver })\` with \`import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres'\`, or wire a custom driver with useDriver()`,
      });
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked to be a function above; that it is a driver class is what `@datasource({ driver })` declares
    return driver as TClass<TDriver>;
  }

  protected resolveDriver(): TDriver {
    this.wireDriverFromMetadata();
    const { driver } = this;

    // A connector assigned by hand wires no driver.
    if (driver === undefined) {
      throw getError({
        message: `[${this.constructor.name}][resolveDriver] No driver | Wire one with useDriver(), or leave this.connector unset so @datasource({ driver }) builds both`,
      });
    }

    return driver;
  }

  /**
   * Assigns `this.driver` AND builds `this.connector` in one step - a
   * driver without its connector is silently bypassed on pooled queries. Returns the connector.
   */
  protected useDriver(opts: { driver: TDriver; schema?: Schema }): TConnector {
    this.driver = opts.driver;
    const connector = opts.driver.createConnector({ schema: opts.schema ?? this.getSchema() });
    this.connector = connector;

    return connector;
  }

  /** A datasource that opens on first use has no client, driver or connector until the first call that needs it has awaited `ensureOpen()`. */
  private assertOpenForSyncUse(opts: { member: string }): void {
    if (!this.isOpenDeferred()) {
      return;
    }

    if (this.isClosed()) {
      throw getError({
        message: `[${this.constructor.name}][${opts.member}] The datasource is closed | It opens on first use only before close()`,
      });
    }

    if (this.isOpening()) {
      throw getError({
        message: `[${this.constructor.name}][${opts.member}] The datasource is still opening | Inside configure() use the opening argument (opening.${opts.member}()); outside it, await ensureOpen()`,
      });
    }

    if (!this.isOpen()) {
      throw getError({
        message: `[${this.constructor.name}][${opts.member}] The datasource opens on first use and is not open | Await ensureOpen() first; repository calls do it for you`,
      });
    }
  }

  /** The handles `configure()` is given: the connector and the client through the ungated internals, so its own database work (migrations, seeding) needs no gate. */
  protected override createOpening(): IDataSourceOpening<TConnector, Client> {
    return {
      ...super.createOpening(),
      getConnector: () => this.wireDriverFromMetadata(),
      getClient: () => this.readClient(),
    };
  }

  /** Wires the driver on first use, so a `configure()` that only builds `this.client` is enough. */
  getConnector(): TConnector {
    this.assertOpenForSyncUse({ member: this.getConnector.name });

    return this.wireDriverFromMetadata();
  }

  /**
   * Raw driver client (`pg.Pool` / `Sql`). Throws rather
   * than handing back an `undefined` typed as `Client`.
   */
  getClient(): Client {
    this.assertOpenForSyncUse({ member: this.getClient.name });

    return this.readClient();
  }

  private readClient(): Client {
    if (this.driver) {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `TDriver` is bound to `IConnectorDriver<TConnector, unknown>`, which loses the client type of this data source
      return this.driver.getClient() as Client;
    }

    if (!this.client) {
      throw getError({
        message: `[${this.constructor.name}][getClient] No driver and no client | Assign this.driver in configure()`,
      });
    }

    return this.client;
  }

  /**
   * Ends the connection `configure()` opened. Runs once: every later call returns the first call's
   * promise. Goes through the driver, wired now if nothing queried yet, because its `end()` is the
   * engine's whole teardown - PGlite also clears the exit status it plants on the host process.
   */
  override close(): Promise<void> {
    // A stop that arrives while the first use is still opening waits for that open, then closes what it built.
    this.closePromise ??= this.settleOpening().then(() => this.endConnection());

    return this.closePromise;
  }

  /** Ends a client that a failed open left half-built and forgets the driver and connector, so the next open starts from nothing. */
  protected override async discardPartialOpen(): Promise<void> {
    const { client, driver } = this;

    this.client = undefined;
    this.driver = undefined;
    this.connector = undefined;

    // A close() that is waiting for this open owns the slot: clearing it would let a second close end the connection twice.
    if (!this.isClosed()) {
      this.closePromise = undefined;
    }

    if (driver && typeof driver.end === 'function') {
      await driver.end();

      return;
    }

    if (client !== undefined) {
      await this.drainClient({ client });
    }
  }

  private async endConnection(): Promise<void> {
    if (!this.driver && this.client === undefined) {
      return;
    }

    let driver: TDriver;

    try {
      driver = this.resolveDriver();
    } catch (error) {
      this.logger
        .for(this.close.name)
        .warn('No driver to end the connection with | draining the client | error: %s', error);
      await this.drainClient({ client: this.client });

      return;
    }

    // A hand-made driver cast past `IConnectorDriver` can lack the `end()` its type promises.
    if (typeof driver.end !== 'function') {
      this.logger.for(this.close.name).warn('The driver has no end() | draining the client');
      await this.drainClient({ client: this.client });

      return;
    }

    await driver.end();
  }

  /**
   * Soft-evicts the pool after a secret rotation: rebuilds against the rotated credentials without
   * touching live fields, swaps atomically, then drains the old pool. On failure live state is
   * restored, any half-built pool drained, and the error rethrown.
   */
  async onSecretRotated(opts: { key: string; secret: Record<string, string> }): Promise<void> {
    const logger = this.logger.for(this.onSecretRotated.name);

    // Nothing is open yet, so there is no pool to swap: the rotated credentials wait in the settings for the first use.
    if (this.isOpenDeferred() && !this.isOpen()) {
      Object.assign(this.settings, this.mapSecretToSettings({ secret: opts.secret }));
      logger.info(
        'Datasource not open yet; credentials kept for its first use | key: %s',
        opts.key,
      );

      return;
    }

    const oldClient = this.getClient();

    // Snapshot so a failed rebuild restores the datasource verbatim;
    // `settings` is copied because rotation mutates it in place.
    const savedClient = this.client;
    const savedSettings = { ...this.settings };

    // Rotation only takes effect through this.settings + configure(); a configure() that
    // hard-codes its connection string or reads the environment directly rebuilds with stale credentials.
    Object.assign(this.settings, this.mapSecretToSettings({ secret: opts.secret }));

    // configure() overwrites this.client, so the new pool is captured
    // into a local and the old client restored at once - live fields
    // are never nulled and the old pool keeps serving until the swap.
    let newClient: Client;

    try {
      await this.configure();
      const configured = this.client;

      // The old client is drained after the swap, so a driver built on it would be closed with it.
      if (configured === undefined || configured === savedClient) {
        throw getError({
          message: `[${this.constructor.name}][onSecretRotated] configure() assigned no new client`,
        });
      }

      newClient = configured;
    } catch (error) {
      const halfBuilt = this.client;
      this.client = savedClient;
      this.restoreSettings({ saved: savedSettings });

      if (halfBuilt && halfBuilt !== savedClient) {
        await this.drainClient({ client: halfBuilt });
      }

      logger.error('Secret rotation failed in configure(); kept old pool | key: %s', opts.key);
      throw error;
    }

    this.client = savedClient;

    // Wired into locals: live state must stay on the old pool until the swap below.
    let newDriver: TDriver;
    let newConnector: TConnector;

    try {
      const DriverClass = this.resolveDriverClass();
      newDriver = Reflect.construct(DriverClass, [{ client: newClient }]);
      newConnector = newDriver.createConnector({ schema: this.getSchema() });
    } catch (error) {
      this.restoreSettings({ saved: savedSettings });
      await this.drainClient({ client: newClient });

      logger.error('Secret rotation failed while wiring driver; kept old pool | key: %s', opts.key);
      throw error;
    }

    // Commit the live fields in one synchronous step so there is no null window,
    // then soft-evict the old pool so its in-flight transactions can finish.
    this.client = newClient;
    this.driver = newDriver;
    this.connector = newConnector;

    const isDrained = await this.drainClient({ client: oldClient });

    if (isDrained) {
      logger.info('Old pool drained after secret rotation | key: %s', opts.key);
    }
  }

  /** Puts `settings` back to the snapshot: a key the failed rotation added (the rotated `password`) is removed, not left behind. */
  private restoreSettings(opts: { saved: Settings }): void {
    const { settings } = this;

    for (const key of Object.keys(settings)) {
      if (!(key in opts.saved)) {
        Reflect.deleteProperty(settings, key);
      }
    }

    Object.assign(settings, opts.saved);
  }

  /**
   * Shuts a client down by whichever verb its engine spells it with -
   * `pg.Pool` and postgres.js have `end()`, PGlite and libsql only `close()`.
   * Probed rather than type-tested: this tier must not name an engine, and a
   * client left undrained keeps a WASM instance or file handle alive forever.
   */
  protected async drainClient(opts: { client: unknown }): Promise<boolean> {
    const { client } = opts;

    const drain =
      DuckTypingUtility.getMethod({ value: client, name: 'end' }) ??
      DuckTypingUtility.getMethod({ value: client, name: 'close' });

    if (!drain) {
      this.logger
        .for(this.drainClient.name)
        .warn('Client exposes neither end() nor close(); nothing to drain');

      return false;
    }

    await drain();

    return true;
  }

  /** Vault's database engine returns `{ username, password }`; pg expects `{ user, password }`. */
  protected mapSecretToSettings(opts: { secret: Record<string, string> }): Record<string, unknown> {
    const { username, password } = opts.secret;
    const mapped: Record<string, unknown> = {};

    if (username !== undefined) {
      mapped.user = username;
    }

    if (password !== undefined) {
      mapped.password = password;
    }

    return mapped;
  }
}
