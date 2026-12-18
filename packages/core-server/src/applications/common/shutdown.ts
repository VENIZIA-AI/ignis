import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';

/** The times of an application's shutdown. */
export class ServerShutdown {
  /** What requests in flight get without `server.shutdownTimeout`. */
  static readonly DEFAULT_TIMEOUT: IDuration = { value: 15, unit: DurationUnits.SECOND };
  /** What a request cut by the timeout gets to write its answer before its connection closes. */
  static readonly GRACE: IDuration = { value: 1, unit: DurationUnits.SECOND };
  /** The largest delay a timer takes; a larger one fires at once. */
  static readonly MAX_TIMER: IDuration = { value: 2_147_483_647, unit: DurationUnits.MILLISECOND };
}
