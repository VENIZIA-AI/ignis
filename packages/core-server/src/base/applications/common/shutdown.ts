/** The times of an application's shutdown, in milliseconds. */
export class ServerShutdown {
  /** What requests in flight get without `server.shutdownTimeout`. */
  static readonly DEFAULT_TIMEOUT_MS = 15_000;
  /** What a request cut by the timeout gets to write its answer before its connection closes. */
  static readonly GRACE_MS = 1_000;
  /** What a signal's forced exit leaves, after the connections close, for hooks and datasources. */
  static readonly SIGNAL_MARGIN_MS = 4_000;
  /** The largest delay a timer takes; a larger one fires at once. */
  static readonly MAX_TIMER_MS = 2_147_483_647;
}
