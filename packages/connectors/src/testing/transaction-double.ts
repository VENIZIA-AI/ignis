import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IRelationalTransaction } from '#src/relational/core/datasources/common/types';
import type {
  ITransactionEnd,
  TTransactionState,
} from '#src/relational/core/datasources/transaction-lifecycle';
import {
  TransactionLifecycle,
  TransactionStates,
} from '#src/relational/core/datasources/transaction-lifecycle';
import type { TIsolationLevel } from '#src/relational/postgres/datasources/common/types';
import { IsolationLevels } from '#src/relational/postgres/datasources/common/types';
import type { TSqliteBeginMode } from '#src/relational/sqlite/datasources/common/types';
import { SqliteBeginModes } from '#src/relational/sqlite/datasources/common/types';
import { getError } from '@venizia/ignis-helpers/core';
import type { TConstValue } from '@venizia/ignis-helpers/common';

/**
 * A hook a test passes to see an end statement; it may be async. It reads `state` as the end settles it
 * (COMMITTED or ROLLED_BACK). A throw from it fails the end, and its error is thrown in place of `commitError`/`rollbackError`.
 */
export type TTransactionDoubleHook = () => TValueOrPromise<void>;

/** The events `TransactionDouble.events` records. */
export class TransactionDoubleEvents {
  static readonly BEGIN = 'begin';
  static readonly COMMIT = 'commit';
  static readonly ROLLBACK = 'rollback';
}

/** What `TransactionDouble.events` records: a begin the repository double made, a commit or a rollback that reached the end statement. */
export type TTransactionDoubleEvent = TConstValue<typeof TransactionDoubleEvents>;

/** Options shared by the transaction doubles: the `connector` to expose, errors to throw on the first commit or rollback, and hooks to observe them. */
export interface ITransactionDoubleOptions<TConnector = never> {
  /**
   * What the `connector` getter returns, typed as `TConnector`. Without it the getter throws and is typed
   * `never`. `TConnector` is inferred from the value, so a stub is passed as the real connector type
   * (`stub as unknown as TRelationalConnector`), or the type is named: `new PostgresTransactionDouble<TRelationalConnector>(...)`.
   */
  connector?: TConnector;

  /** Thrown by the first commit(), which then ends the transaction by failure. */
  commitError?: Error;

  /** Thrown by the first rollback(), which then ends the transaction by failure. */
  rollbackError?: Error;

  /** Called, and awaited, when a commit() reaches the end statement: after `commitCount` goes up, before `commitError` is thrown. */
  onCommit?: TTransactionDoubleHook;

  /** Called, and awaited, when a rollback() reaches the end statement: after `rollbackCount` goes up, before `rollbackError` is thrown. */
  onRollback?: TTransactionDoubleHook;
}

/** Options of `PostgresTransactionDouble`: the shared ones plus the `isolationLevel` it reports. */
export interface IPostgresTransactionDoubleOptions<
  TConnector = never,
> extends ITransactionDoubleOptions<TConnector> {
  isolationLevel?: TIsolationLevel;
}

/** Options of `SqliteTransactionDouble`: the shared ones plus the `beginMode` it reports. */
export interface ISqliteTransactionDoubleOptions<
  TConnector = never,
> extends ITransactionDoubleOptions<TConnector> {
  beginMode?: TSqliteBeginMode;
}

/**
 * A transaction handle for unit tests, with no database behind it. It ends by the same rules as the
 * real handle and counts every commit() and rollback() that reached the end statement. `events` lists, in order,
 * each begin, commit and rollback that reached the double. Reading
 * `connector` returns the `connector` option when one was given; without it the read throws, and a
 * repository method that would reach the database must be stubbed.
 */
export class TransactionDouble<TConnector = never>
  extends TransactionLifecycle
  implements IRelationalTransaction<TConnector>
{
  readonly #connector?: TConnector;
  readonly #commitError?: Error;
  readonly #rollbackError?: Error;
  readonly #onCommit?: TTransactionDoubleHook;
  readonly #onRollback?: TTransactionDoubleHook;

  readonly #events: Array<TTransactionDoubleEvent> = [];
  #commitCount = 0;
  #rollbackCount = 0;

  constructor(opts?: ITransactionDoubleOptions<TConnector>) {
    super();

    this.#connector = opts?.connector;
    this.#commitError = opts?.commitError;
    this.#rollbackError = opts?.rollbackError;
    this.#onCommit = opts?.onCommit;
    this.#onRollback = opts?.onRollback;
  }

  get state(): TTransactionState {
    return this.lifecycleState;
  }

  get commitCount(): number {
    return this.#commitCount;
  }

  get rollbackCount(): number {
    return this.#rollbackCount;
  }

  /**
   * Each begin, commit and rollback that reached the double, in the order they came: a snapshot, so a later event is
   * not in a list read earlier. A begin is recorded by `RepositoryDouble.withTransactions` when the code under test
   * opens the transaction; a call that joins this handle opens nothing and records no begin. A second end that the
   * handle refuses is not recorded: it never reached the end statement.
   */
  get events(): ReadonlyArray<TTransactionDoubleEvent> {
    return [...this.#events];
  }

  /** Records a begin. `RepositoryDouble.withTransactions` calls it when `beginTransaction` hands this handle out; a test that builds its own `beginTransaction` stub calls it the same way. */
  recordBegin(): void {
    this.#events.push(TransactionDoubleEvents.BEGIN);
  }

  get connector(): TConnector {
    if (this.#connector !== undefined) {
      return this.#connector;
    }

    throw getError({
      message:
        '[TransactionDouble] connector is not available - stub the repository method that reached the database',
    });
  }

  protected override async executeEnd(opts: { end: ITransactionEnd }): Promise<void> {
    if (opts.end.endedState === TransactionStates.COMMITTED) {
      this.#commitCount++;
      this.#events.push(TransactionDoubleEvents.COMMIT);
      await this.#onCommit?.();

      if (this.#commitError) {
        throw this.#commitError;
      }

      return;
    }

    this.#rollbackCount++;
    this.#events.push(TransactionDoubleEvents.ROLLBACK);
    await this.#onRollback?.();

    if (this.#rollbackError) {
      throw this.#rollbackError;
    }
  }
}

/** The Postgres handle's shape: carries the isolation level the real BEGIN would have used. */
export class PostgresTransactionDouble<TConnector = never> extends TransactionDouble<TConnector> {
  readonly isolationLevel: TIsolationLevel;

  constructor(opts?: IPostgresTransactionDoubleOptions<TConnector>) {
    super(opts);

    this.isolationLevel = opts?.isolationLevel ?? IsolationLevels.READ_COMMITTED;
  }
}

/** The SQLite handle's shape: carries the locking mode the real BEGIN would have used. */
export class SqliteTransactionDouble<TConnector = never> extends TransactionDouble<TConnector> {
  readonly beginMode: TSqliteBeginMode;

  constructor(opts?: ISqliteTransactionDoubleOptions<TConnector>) {
    super(opts);

    this.beginMode = opts?.beginMode ?? SqliteBeginModes.IMMEDIATE;
  }
}
