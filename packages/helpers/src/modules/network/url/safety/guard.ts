// The server half of the url guard: resolving a hostname needs `node:dns`, so nothing here may be re-exported from the
// `./core` subpath. A fetcher (browser-pure) is handed `URLGuard` as its `guardEngine`.

import { DurationMultipliers } from '#src/common/constants/duration';
import { getError } from '#src/modules/error/index';
import { lookup } from 'node:dns/promises';
import type { IFetchGuardHop, IFetchGuardRoute } from '../../http-request/fetcher/common/guard.ts';
import { URLSafetyDefaults } from './common/constants.ts';
import { URLSafetyErrors } from './common/errors.ts';
import type { IURLSafetyPolicy } from './common/types.ts';
import { URLPolicy } from './policy.ts';

/** One guarded call: it carries the trust of the redirect chain so far, so a hop after an untrusted one never enters a trusted private origin. */
class URLGuardRoute implements IFetchGuardRoute {
  readonly timeoutMs: number | undefined;
  private isChainTrusted = true;
  private isFirstHop = true;

  constructor(
    private readonly policy: IURLSafetyPolicy,
    // Passed in because this class is defined before `URLGuard`, which owns the resolver.
    private readonly resolve: typeof URLGuard.resolvePublicAddresses,
  ) {
    this.timeoutMs = policy.timeout
      ? DurationMultipliers.requireMilliseconds({
          duration: policy.timeout,
          name: 'policy.timeout',
        })
      : undefined;
  }

  async vet(opts: { url: string; signal?: AbortSignal }): Promise<IFetchGuardHop> {
    const { url, signal } = opts;
    const { policy } = this;

    let target: URL;

    if (this.isFirstHop) {
      // The first url: its shape, then its origin decides whether the chain starts trusted.
      target = URLPolicy.assertSafeURL({ url, policy });
      this.isChainTrusted = URLPolicy.isTrustedOrigin({ origin: target.origin, policy });
      this.isFirstHop = false;
    } else {
      // Trust is entered only through a trusted hop: once a hop is not trusted, every later hop gets the full guard.
      const parsed = new URL(url);

      this.isChainTrusted =
        this.isChainTrusted && URLPolicy.isTrustedOrigin({ origin: parsed.origin, policy });
      target = URLPolicy.assertSafeURL({ url, policy, isTrustedAllowed: this.isChainTrusted });
    }

    const addresses = await this.resolve({
      hostname: target.hostname,
      trusted: this.isChainTrusted,
      policy,
      signal,
    });

    // A proxy resolves the name itself, so there is nothing to pin: the caller chose it (`policy.proxy`).
    // A pinned https connection names the host for the certificate; a literal address has no name to verify.
    const tlsServerName =
      target.protocol === 'https:' && !URLPolicy.isLiteralHost({ hostname: target.hostname })
        ? target.hostname
        : undefined;

    return { url: target, addresses: policy.proxy ? [] : addresses, tlsServerName };
  }
}

/**
 * The server half of the url guard, the one name for it. As a fetcher's engine: `new NativeFetcher({ ..., guardEngine: URLGuard })`, then `guard: {}` (or a policy)
 * on a call. Per hop the host is resolved ONCE, every answer is checked, and the request connects to those addresses and
 * to no other, so a DNS answer that changes after the check (DNS rebinding) is never looked up again.
 */
export class URLGuard {
  static createRoute(opts: { policy: IURLSafetyPolicy }): IFetchGuardRoute {
    return new URLGuardRoute(opts.policy, (resolveOpts) => {
      return URLGuard.resolvePublicAddresses(resolveOpts);
    });
  }

  /**
   * Resolves `hostname` once and returns every address it answered, refusing the host when ANY of them is non-public.
   * Checking only the first walks straight into a host that publishes one public A record beside an internal one.
   * An IP literal answers itself. `allowPrivateAddress` skips the check and returns an empty list: nothing to pin to.
   *
   * With `trusted` (the caller has judged the origin trusted AND every hop before it was trusted too) a private answer
   * is accepted, and the addresses are still returned to pin to. A cloud metadata address is accepted only when the trusted origin's host IS
   * that literal; a trusted host NAME that resolves to one is refused.
   */
  static async resolvePublicAddresses(opts: {
    hostname: string;
    trusted?: boolean;
    policy?: IURLSafetyPolicy;
    signal?: AbortSignal;
  }): Promise<string[]> {
    const { hostname, trusted, policy, signal } = opts;

    if (policy?.allowPrivateAddress ?? URLSafetyDefaults.ALLOW_PRIVATE_ADDRESS) {
      return [];
    }

    // `URL.hostname` keeps the brackets on an IPv6 literal; `lookup` does not accept them, and the
    // ENOTFOUND that follows reads as a transient DNS failure rather than the refusal it should be.
    const address = URLPolicy.readHostAddress({ hostname });
    const addresses = await URLGuard.withDeadline({
      work: lookup(address, { all: true }),
      signal,
    });

    if (!addresses.length) {
      throw getError({
        error: URLSafetyErrors.URL_REFUSED,
        message: `[assertPublicHost] Host resolves to nothing | host: ${hostname}`,
      });
    }

    const isLiteral = URLPolicy.isLiteralHost({ hostname });
    const offender = addresses.find((entry) => {
      return trusted
        ? !isLiteral && URLPolicy.isMetadataAddress({ address: entry.address })
        : URLPolicy.isNonPublicAddress({ address: entry.address });
    });

    if (offender) {
      throw getError({
        error: URLSafetyErrors.URL_REFUSED,
        message: `[assertPublicHost] Host resolves to a non-public address | host: ${hostname} | address: ${offender.address}`,
      });
    }

    return addresses.map((entry) => {
      return entry.address;
    });
  }

  /**
   * Rejects when ANY resolved address is non-public.
   *
   * A rebinding window remains when this is called on its own: the address can change between this check and a
   * later connect. a fetcher call with a `guard` closes it by connecting to the address it vetted.
   */
  static async assertPublicHost(opts: {
    hostname: string;
    trusted?: boolean;
    policy?: IURLSafetyPolicy;
  }): Promise<void> {
    await URLGuard.resolvePublicAddresses(opts);
  }

  /** Both halves, in the order they must run: shape first, then the network. */
  static async assertReachableURL(opts: { url: string; policy?: IURLSafetyPolicy }): Promise<URL> {
    const parsed = URLPolicy.assertSafeURL(opts);
    await URLGuard.assertPublicHost({
      hostname: parsed.hostname,
      trusted: URLPolicy.isTrustedOrigin({ origin: parsed.origin, policy: opts.policy }),
      policy: opts.policy,
    });

    return parsed;
  }

  /** Settles with `work`, or rejects with the signal's reason when the deadline passes first: a slow resolver must not outlive it. */
  private static async withDeadline<T>(opts: {
    work: Promise<T>;
    signal?: AbortSignal;
  }): Promise<T> {
    const { work, signal } = opts;

    if (!signal) {
      return work;
    }

    signal.throwIfAborted();

    const aborted = Promise.withResolvers<never>();

    const onAbort = () => {
      return aborted.reject(signal.reason);
    };

    signal.addEventListener('abort', onAbort, { once: true });

    try {
      const settled = await Promise.race([work, aborted.promise]);

      return settled;
    } finally {
      signal.removeEventListener('abort', onAbort);
      // The lookup that lost keeps running; its late answer or error must not surface as an unhandled rejection. Nothing
      // is left to report: the caller already got the deadline's error.
      // eslint-disable-next-line @venizia/no-silent-catch -- the work lost the race; its outcome is irrelevant by now
      work.catch(() => {
        return undefined;
      });
    }
  }
}
