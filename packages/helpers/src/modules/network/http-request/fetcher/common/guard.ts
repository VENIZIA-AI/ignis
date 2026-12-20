import type { IURLSafetyPolicy } from '#src/modules/network/url/safety/common/types';

/** One hop the guard vetted: the url to send to, and the addresses to connect to (empty: connect as the client would). */
export interface IFetchGuardHop {
  url: URL;
  addresses: string[];
  /** The name an https connection to `addresses` verifies the certificate for; unset for a literal address or http. */
  tlsServerName?: string;
}

/** A guarded call: vets the first url and every redirect target, one hop at a time. */
export interface IFetchGuardRoute {
  /** The policy's `timeout` in milliseconds, when it names one: the guard owns the duration units, so a browser bundle does not carry them. */
  // eslint-disable-next-line @venizia/no-unit-suffixed-quantity -- the base-unit number the fetcher reads, converted at the edge; the guard owns the duration units
  readonly timeoutMs?: number;
  vet(opts: { url: string; signal?: AbortSignal }): Promise<IFetchGuardHop>;
}

/**
 * The seam between a fetcher, which is browser-pure, and the url guard, which resolves names with `node:dns`. The server
 * half is `URLGuard`; a fetcher is handed it as `guardEngine`, so a browser bundle never reaches the resolver.
 */
export interface IFetchGuard {
  createRoute(opts: { policy: IURLSafetyPolicy }): IFetchGuardRoute;
}
