import { BindingKeys } from '@venizia/ignis-kernel';

/** The times of an application's shutdown, in milliseconds. */
export class ServerShutdown {
  /** Aborts as the server begins to stop: what a component counts its own shutdown time from. */
  static readonly STOPPING_KEY = BindingKeys.build<AbortSignal>({ key: '@app/server/stopping' });

  /** What requests in flight get without `server.shutdownTimeout`. */
  static readonly DEFAULT_TIMEOUT_MS = 15_000;
  /** What a request cut by the timeout gets to write its answer before its connection closes. */
  static readonly GRACE_MS = 1_000;
  /** What one datasource gets to close without `dataSourceCloseTimeoutMs`. */
  static readonly DATASOURCE_CLOSE_MS = 10_000;
  /** The largest delay a timer takes; a larger one fires at once. */
  static readonly MAX_TIMER_MS = 2_147_483_647;
}
