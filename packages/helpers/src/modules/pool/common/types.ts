import type { IDuration } from '#src/common/constants/duration';
import { type TNullable, type TValueOrPromise } from '#src/common/types/index';

/** Snapshot of a pool: `size` is its configured cap, `available` counts idle resources, `borrowed` those handed out, `pending` the queued acquirers. */
export interface IPoolStats {
  size: number;
  available: number;
  borrowed: number;
  pending: number;
}

/** Public contract of an object pool (implemented by AbstractPoolHelper). */
export interface IPool<T> {
  /** Borrow a resource (creating/waiting as needed). Single-borrower until released/discarded. */
  acquire(): Promise<T>;

  /** Return a borrowed resource to the pool (or destroy it if the pool is being torn down). */
  release(opts: { resource: T }): void;

  /** acquire → run execution → release on success; on ANY error DISCARD (destroy) the resource + rethrow. */
  use<R>(opts: { execution: (resource: T) => TValueOrPromise<R> }): Promise<R>;

  /** Remove a borrowed resource from the pool and destroy it. */
  discard(opts: { resource: T }): Promise<void>;

  /** Pre-create resources up to `size` and place them idle. */
  warmup(): Promise<void>;

  /** Drain the pool: reject waiters, destroy idle resources, block new acquires. */
  destroy(): Promise<void>;
  getStats(): IPoolStats;
}

/** Sizing/timeout knobs shared by every pool (no resource-lifecycle callbacks). */
export interface IPoolControlOptions {
  /** Max number of resources the pool will hold/create. */
  size: number;
  /** Max time to wait for a free resource; omitted → wait forever. */
  acquireTimeout?: IDuration;
  /** Renamed `acquireTimeout`: the old key is refused at compile time only. */
  acquireTimeoutMs?: never;
  /** Max queued acquirers; omitted → unlimited. Exceeded → acquire() rejects (load-shed). */
  maxWaitingClients?: number;
  /**
   * Logger scope.
   * @default 'BasePoolHelper'
   */
  scope?: string;
}

/** Options for the callback-configured {@link BasePoolHelper}: control knobs plus resource lifecycle as callbacks (AbstractPoolHelper subclasses may instead override the protected hooks directly). */
export interface IPoolOptions<T> extends IPoolControlOptions {
  /** Factory to create one resource. */
  create: () => TValueOrPromise<T>;

  /** Teardown on destroy()/discard()/validate-fail/reset-fail. */
  destroy?: (resource: T) => TValueOrPromise<void>;

  /** Checked when an idle resource is about to be handed out; false → destroyed + replaced. */
  validate?: (resource: T) => TValueOrPromise<boolean>;

  /** Run on an idle resource just before hand-out (e.g. clear state). Throw → resource discarded. */
  reset?: (resource: T) => TValueOrPromise<void>;
}

/** One queued acquirer. Cancellation/skip is owned by the FifoQueue; this only carries the settlers. */
export interface IPoolWaiter<T> {
  resolve: (resource: T) => void;
  reject: (error: unknown) => void;
  timer: TNullable<ReturnType<typeof setTimeout>>;
}
