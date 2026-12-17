import { getError } from '@venizia/ignis-helpers/core';
import type { IBffTransport } from './common/types';

type TFetch = typeof globalThis.fetch;

/** The carrier whose `fetch` is replaced - `globalThis` in a page, an object a test controls otherwise. */
interface IFetchCarrier {
  fetch: TFetch;
}

/** Options for replacing `fetch` so matching requests go to a BFF transport. */
export interface IInstallBffFetchOptions {
  /** Anything implementing the transport contract, so an in-process transport works in a test. */
  transport: IBffTransport;
  /**
   * Path prefixes the BFF owns, matched on a segment boundary: `/api` claims `/api` and `/api/...`,
   * never `/apix`. Everything else is passed to the original `fetch` untouched.
   */
  basePath: string | Array<string>;
  /**
   * The origin, or origins, the BFF answers for - the page's own, or an upstream gateway whose
   * calls the BFF stands in for. A request to any other origin goes to the network whatever its path.
   * Unset, only the path decides, so a call to ANY origin under `basePath` is claimed.
   */
  origin?: string | Array<string>;
  /** @default globalThis */
  carrier?: IFetchCarrier;
}

/** Routes the page's own `fetch` into a BFF transport. */
export class BffFetchBridge {
  /**
   * Marks the patched `fetch` so a second install is refused rather than silently stacking. `Symbol.for`
   * and not a private symbol: two copies of this package in one page must still see each other's mark.
   */
  private static readonly BRIDGE_MARKER = Symbol.for('@venizia/ignis-worker/bff-fetch');

  /**
   * Resolves a request's absolute URL WITHOUT constructing a `Request`.
   *
   * This is the whole reason this helper exists rather than one obvious line. `new Request(input)`,
   * where `input` is a `Request` carrying a body, marks that body disturbed - so building one just to
   * read `.url` breaks the very pass-through it is deciding about: the next line hands the same, now
   * unreadable, request to the network.
   *
   * Measured, because the runtimes disagree. Chromium:
   *
   *     original.bodyUsed            // false
   *     new Request(original)
   *     original.bodyUsed            // true
   *     await original.text()        // TypeError: body stream already read
   *
   * Bun does NOT disturb it, so the unit tests pass either way and cannot guard this. The browser is
   * where this code runs, so the browser is the behaviour to write for.
   */
  private static resolveRequestUrl(input: RequestInfo | URL): string {
    if (typeof input === 'string') {
      return new URL(input, globalThis.location?.href).href;
    }

    if (input instanceof URL) {
      return input.href;
    }

    return input.url;
  }

  private static toPrefixList(basePath: string | Array<string>): Array<string> {
    // Trailing slashes trimmed once, so the boundary test below is one comparison and one prefix check.
    const prefixes = (Array.isArray(basePath) ? basePath : [basePath])
      .map((prefix) => {
        return prefix.replace(/\/+$/, '');
      })
      .filter((prefix) => {
        return prefix.length > 0;
      });

    if (prefixes.length === 0) {
      throw getError({
        message:
          '[installBffFetch] Invalid basePath | At least one non-empty path prefix is required',
      });
    }

    return prefixes;
  }

  /**
   * Routes the page's own `fetch` into a BFF transport for anything under `basePath`, and leaves every
   * other call on the network untouched.
   *
   * This is the seam that lets an existing HTTP client talk to an in-browser IGNIS application without
   * knowing one exists. A data provider, an SDK or a generated client reaches the network through the
   * global `fetch` and usually accepts no custom fetcher, so answering that `fetch` is the only place
   * an in-browser backend becomes a drop-in swap rather than a fork of the client.
   *
   * Install it BEFORE the application that will use it boots: a request issued while the original
   * `fetch` is still in place leaves the page and 404s against whatever is serving it.
   *
   * @returns The uninstall function. It restores the previous `fetch` only if this bridge is still the
   * installed one - if something patched `fetch` afterwards, restoring would silently discard that.
   */
  static install(opts: IInstallBffFetchOptions): () => void {
    const { transport, basePath } = opts;
    const origins =
      opts.origin === undefined
        ? undefined
        : new Set(
            (Array.isArray(opts.origin) ? opts.origin : [opts.origin]).map((value) => {
              return new URL(value).origin;
            }),
          );
    const carrier: IFetchCarrier = opts.carrier ?? globalThis;

    const prefixes = BffFetchBridge.toPrefixList(basePath);
    const previousFetch = carrier.fetch;

    if (Object.getOwnPropertyDescriptor(previousFetch, BffFetchBridge.BRIDGE_MARKER)) {
      throw getError({
        message:
          '[installBffFetch] A BFF fetch bridge is already installed | Uninstall it first, or pass every prefix to a single install',
      });
    }

    const networkFetch = previousFetch.bind(carrier);

    const bridged = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      return new Promise<Response>((resolve) => {
        const work = () => {
          const url = new URL(BffFetchBridge.resolveRequestUrl(input));
          const { pathname } = url;
          const isOwnOrigin = origins === undefined || origins.has(url.origin);
          const isOwnPath = prefixes.some((prefix) => {
            return pathname === prefix || pathname.startsWith(`${prefix}/`);
          });

          if (!isOwnOrigin || !isOwnPath) {
            return networkFetch(input, init);
          }

          // Constructed only now, on the branch that owns the request - so the pass-through above never
          // disturbs a body it is about to hand to the network.
          return transport.fetch({ request: new Request(input, init) });
        };

        resolve(work());
      });
    };

    // Whatever the runtime hung on `fetch` comes along - Bun puts `preconnect` there, and a
    // replacement that dropped it would break any caller reaching for it. Copying the descriptors is
    // also what makes this satisfy `typeof fetch` rather than merely resembling it.
    Object.defineProperties(bridged, Object.getOwnPropertyDescriptors(previousFetch));
    Object.defineProperty(bridged, BffFetchBridge.BRIDGE_MARKER, { value: true });

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a runtime may type `fetch` with more members (Bun adds `preconnect`); the copied descriptors provide them unseen by the compiler
    carrier.fetch = bridged as TFetch;

    return () => {
      if (carrier.fetch !== bridged) {
        return;
      }

      carrier.fetch = previousFetch;
    };
  }
}
