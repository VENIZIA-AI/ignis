import type {
  IBFFErrorEnvelope,
  IBFFRequestEnvelope,
  IBFFResponseEnvelope,
} from '#src/envelope/common/index';
import type { IDuration, TConstValue } from '@venizia/ignis-helpers/common';
import { type BFFRoles, type ChannelMessageTypes } from './constants.ts';

/** One of the `BFFRoles` values: `electing`, `leader` or `follower`. */
export type TBFFRole = TConstValue<typeof BFFRoles>;

/**
 * There is deliberately no "a new leader is ready" broadcast. A follower cannot act on one safely:
 * BroadcastChannel does not order messages across senders, so a request posted around the moment of
 * promotion may well be answered by the new leader - and a follower that failed its in-flight
 * requests on hearing the announcement would turn some of those successes into errors. The request
 * timeout is the one honest answer for that window.
 */
export type TChannelMessage =
  | { type: typeof ChannelMessageTypes.REQUEST; envelope: IBFFRequestEnvelope }
  | { type: typeof ChannelMessageTypes.RESPONSE; envelope: IBFFResponseEnvelope }
  | { type: typeof ChannelMessageTypes.ERROR; envelope: IBFFErrorEnvelope };

export interface IPendingRequest {
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
  release: () => void;
}

/** Options for the transport that shares one worker across tabs through a leader election. */
export interface ISharedBFFTransportOptions {
  /** Builds the Worker. Called ONLY by whichever tab wins the election - the others never start one. */
  createWorker: () => Worker;
  /** Distinguishes independent BFFs on one origin. The lock name is derived from it. */
  channelName?: string;
  /** How long a request may wait for its response (30 s when unset). */
  timeout?: IDuration;
  /** Renamed `timeout` (a duration object); refused only at compile time. */
  timeoutMs?: never;
  scope?: string;
}
