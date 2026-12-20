import { DuckTyping } from '#src/common/internal/index';
import { RelationalDialects } from '#src/relational/core/drivers/driver';
import type { Client } from '@libsql/client';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import type { ILogger, IPoolControlOptions } from '@venizia/ignis-helpers/core';
import {
  ApplicationError,
  BaseHelper,
  BasePoolHelper,
  getError,
  Parser,
} from '@venizia/ignis-helpers/core';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { drizzle } from 'drizzle-orm/libsql';
import type { TSqliteConnection, TSqliteConnector, TSqliteDriver } from './driver.ts';

/**
 * libsql's own name for a local database file, the
 * only protocol whose statements share a connection.
 */
const FILE_PROTOCOL = 'file';

/**
 * SQLite rejects ROLLBACK outside a transaction rather
 * than treating it as a no-op the way Postgres does.
 */
const NO_ACTIVE_TRANSACTION = 'no transaction is active';

/**
 * Pool knobs the driver forwards, minus `size`: one slot
 * IS the mutual exclusion a single connection lacks.
 */
export type TLibSQLDriverOptions = Omit<IPoolControlOptions, 'size'> & { client: Client };

/**
 * Covers `:memory:`, a local file, remote Turso and embedded replicas. Chosen over `better-sqlite3`
 * and `bun:sqlite` for its async result kind - those block the event loop.
 *
 * `acquire()` takes a 1-slot pool, not a second connection: `drizzle()` binds to a `Client`, never
 * to libsql's `Transaction`, and `client.transaction()` swaps the connection out - against
 * `:memory:` that is a DIFFERENT empty database.
 *
 * Consequence: a query on the `createConnector()` connector while a transaction is open runs INSIDE
 * it. Route work that must stay outside one through `acquire()`.
 */
export class LibSQLDriver<
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
> implements TSqliteDriver<Schema, Client> {
  /** The engine this driver speaks; the migration ledger reads it (see {@link RelationalDialects}). */
  readonly dialect = RelationalDialects.SQLITE;

  private readonly client: Client;

  /**
   * The pooled resource IS the single client, so `create()` always hands back the same instance.
   * The pool contributes mutual exclusion, not connection multiplicity.
   */
  private readonly slot: BasePoolHelper<Client>;

  private readonly logger: ILogger;

  /**
   * A leaked transaction never releases the one slot, so without a timeout every later `acquire()`
   * in the process hangs forever and silently. 30s outlasts any honest SQLite write transaction -
   * one writer at a time is the engine's own limit - and turns a leak into a named error.
   */
  static readonly DEFAULT_ACQUIRE_TIMEOUT: IDuration = { value: 30, unit: DurationUnits.SECOND };

  constructor(opts: TLibSQLDriverOptions) {
    const { client, acquireTimeout, maxWaitingClients, scope } = opts;

    // A `bun:sqlite` / better-sqlite3 Database leads with prepare()/exec() and has none
    // of these, so the wrong driver class fails here rather than at the first query.
    const isLibSQLClient = DuckTyping.hasMembers({
      value: client,
      members: {
        execute: 'function',
        batch: 'function',
        transaction: 'function',
        protocol: 'string',
      },
    });

    if (!isLibSQLClient) {
      throw getError({
        message: `[${LibSQLDriver.name}] Expected an \`@libsql/client\` Client | Got a client without execute()/batch()/transaction() - a \`bun:sqlite\` Database? | Construct \`createClient({ url: 'file:./data.db' })\``,
      });
    }

    this.client = client;
    // Not `LoggerFactory`: it reaches the helpers root barrel, which pulls `ioredis` and fails a
    // browser bundle on `tls`.
    this.logger = new BaseHelper({ scope: LibSQLDriver.name }).getLogger();

    this.slot = new BasePoolHelper<Client>({
      size: 1,
      acquireTimeout: acquireTimeout ?? LibSQLDriver.DEFAULT_ACQUIRE_TIMEOUT,
      maxWaitingClients,
      scope: scope ?? LibSQLDriver.name,
      create: () => {
        return this.client;
      },
      destroy: (resource) => {
        return this.scrubSession({ resource });
      },
    });
  }

  createConnector(opts: { schema: Schema }): TSqliteConnector<Schema> {
    return drizzle({ client: this.client, schema: opts.schema });
  }

  async acquire(opts: { schema: Schema }): Promise<TSqliteConnection<Schema>> {
    // A remote client opens a stream per statement and closes it, so BEGIN would neither hold nor
    // error - the transaction would silently not exist.
    if (this.client.protocol !== FILE_PROTOCOL) {
      ApplicationError.throwNotSupported({
        scope: LibSQLDriver.name,
        feature: `Explicit transactions over a '${this.client.protocol}' libsql client - every statement runs on its own connection, so BEGIN cannot hold; use a \`file:\` or \`:memory:\` url, or an embedded replica`,
      });
    }

    let client: Client;

    // The bare pool error names only a timeout; on one connection the cause is almost always an
    // unreleased transaction, so say so where the caller reads it.
    try {
      const result2 = await this.slot.acquire();
      client = result2;
    } catch (error) {
      throw getError({
        message: `[${LibSQLDriver.name}][acquire] Could not borrow the single libsql connection | ${(Parser.isRecord(error) ? error.message : undefined) ?? String(error)} | An unreleased transaction still holds it - commit/rollback it, or raise \`acquireTimeout\``,
      });
    }

    let connector: TSqliteConnector<Schema>;

    try {
      connector = drizzle({ client, schema: opts.schema });
    } catch (error) {
      this.slot.release({ resource: client });
      throw error;
    }

    // Every borrower gets the SAME object, so a stale handle releasing twice would hand the
    // slot away underneath whoever holds it now. The latch makes the second release a no-op.
    let isReleased = false;

    return {
      connector,

      execute: async (executeOpts: { statement: string }) => {
        const result = await client.execute(executeOpts.statement);

        return { count: result.rowsAffected ?? 0 };
      },

      query: async <R>(queryOpts: { statement: string }) => {
        const result = await client.execute(queryOpts.statement);

        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the row type of the query; the driver types rows loosely and nothing here checks them
        return (result.rows ?? []) as Array<R>;
      },

      release: (releaseOpts?: { destroy?: boolean }) => {
        if (isReleased) {
          return;
        }

        isReleased = true;

        if (releaseOpts?.destroy !== true) {
          this.slot.release({ resource: client });

          return;
        }

        // Discard cannot throw the connection away - there is one client and no
        // replacement. The slot is re-created from the same instance after the destroy
        // hook scrubs it, so the next waiter never inherits an unknown transaction.
        this.slot.discard({ resource: client }).catch((error) => {
          this.logger.for('release').error('Failed to discard the libsql slot | Error: %s', error);
        });
      },
    };
  }

  getClient(): Client {
    return this.client;
  }

  async end(): Promise<void> {
    await this.slot.destroy();
    this.client.close();
  }

  /**
   * The pool's destroy hook. A failed COMMIT/ROLLBACK may leave the connection inside a transaction
   * and the next borrower would inherit it. The client offers no way to ask whether one is open, so
   * the ROLLBACK is issued blind and its rejection is the ordinary answer of a clean connection.
   */
  private async scrubSession(opts: { resource: Client }): Promise<void> {
    const { resource } = opts;

    if (resource.closed) {
      return;
    }

    try {
      await resource.execute('ROLLBACK');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (message.includes(NO_ACTIVE_TRANSACTION)) {
        this.logger.for(this.scrubSession.name).debug('Nothing to scrub | %s', message);

        return;
      }

      this.logger
        .for(this.scrubSession.name)
        .warn('Failed to scrub the libsql session | Error: %s', error);
    }
  }
}
