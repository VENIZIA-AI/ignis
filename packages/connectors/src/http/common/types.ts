import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { THTTPHeaders, TNativeFetchSender } from '@venizia/ignis-helpers/core';

/** A credential the HTTP datasource attaches to a request: `Authorization: <type> <value>`, and `provider`, when set, as the `x-auth-provider` header. */
export interface IAuthToken {
  value: string;
  /**
   * The authorization scheme.
   *
   * @default 'Bearer'
   */
  type?: string;
  provider?: string;
}

/** What `onUnauthorized` is told besides the request: `attempt` is 1 for the first 401, 2 for the retry's own. */
export interface IHTTPUnauthorizedInfo {
  attempt: number;
}

/** The request a hook is asked about, the SAME object for every hook and every send of one call (a session map may key on it): the repository `paths`, the method, and the final URL with its query. */
export interface IHTTPRequestContext {
  paths: Array<string>;
  method: string;
  url: string;
  /** The call's own signal: a hook may stop waiting on it. A refresh shared by other calls should not be aborted by one. */
  signal?: AbortSignal;
}

/**
 * A request body. A plain object or array goes out as JSON; a string, `Blob`, `FormData`,
 * `URLSearchParams`, `ArrayBuffer` or typed array goes out as it is. Never a stream: the 401 retry
 * sends the same body twice.
 */
export type THTTPBody = string | object;

/** The list-extras request and result types live with the server contract, in kernel. */
export type { TExtraRequest, TExtraResult } from '@venizia/ignis-kernel/repository';

/** What one call may add: its own headers (they win over the configured ones) and a signal to abort it. */
export interface IHTTPCallOptions {
  headers?: THTTPHeaders;
  signal?: AbortSignal;
}

/** Settings of the HTTP datasource: where to send, which headers and token to attach, and what to do on a 401. */
export interface IHTTPDataSourceSettings {
  /** An absolute URL, or a path from the page origin (`/api`). A path-relative one is refused. */
  baseURL: string;

  /** The server's `error.rootKey`: an error envelope wrapped under it is unwrapped before it is read. */
  errorRootKey?: string;

  /** Sent on every request. `x-request-count` is refused - the connector owns it. */
  headers?: THTTPHeaders;

  /** Wins over `resolvers.authToken`, and is sent whatever the request. */
  authToken?: IAuthToken;

  /** What is decided per send: each one runs on every send, the 401 retry included, and a throw fails the request with that error. */
  resolvers?: {
    /** The token for this request; `undefined` means none. */
    authToken?: (context: IHTTPRequestContext) => IAuthToken | undefined;
    /**
     * Headers for this request; wins over `headers`, a call's own win over it. `x-request-count` is refused, and an
     * `authorization` stands only when no token resolves.
     */
    headers?: (context: IHTTPRequestContext) => THTTPHeaders | undefined;
  };

  /** Runs on a 401: `true` retries once (re-resolving the token), `false` lets the 401 stand. `context` is the object the resolvers got for this call; `info.attempt` says which send failed. */
  onUnauthorized?: (
    context: IHTTPRequestContext,
    info: IHTTPUnauthorizedInfo,
  ) => TValueOrPromise<boolean>;

  /** What sends a request: the platform `fetch` when unset. Name one to route through a test double, a proxy or an instrumented client. */
  fetch?: THTTPFetch;
}

/** What sends a request: a URL and its init, a `Response` back. The public name of the sender type. */
export type THTTPFetch = TNativeFetchSender;

/** A list with no `Content-Range` has no total - `hasRange` says so rather than using the page size. */
export interface IHTTPReadResult<R> {
  data: R;
  hasRange: boolean;
  /** Raw header: tells a present-but-unreadable one from an absent one. */
  contentRange?: string;
  total?: number;
  skip?: number;
  dataLength: number;
  /** What a list answered beside its rows, when the server marked it with `x-response-extra`. */
  extra?: Record<string, unknown>;
}

/** What a write answers: the rows the server returned, and its `x-response-count`. */
export interface IHTTPWriteResult<R> {
  data: R;
  count: number;
  /** The status the route answered with. */
  status: number;
  /** What the route answered beside the rows, when the server marked it with `x-response-extra`. */
  extra?: Record<string, unknown>;
}

/** Query parameters a route takes beside `filter` or `where` - a keyword, a scope. The filter and `where` win over a key of the same name. */
export type THTTPExtraQuery = Record<string, unknown>;

/** What the IGNIS search route answers: the total as `found` (`isFoundExact` is false when it is an estimate) and the hits. */
export interface IHTTPSearchResult<R> {
  found: number;
  isFoundExact: boolean;
  hits: Array<{ document: R; score?: number; highlight?: unknown; highlights?: Array<unknown> }>;
}

/** The route segments after the resource. */
export type THTTPRepositoryPaths = {
  /** A count route, if the API has one. Absent, the total comes from `Content-Range`. */
  count?: string;
  /** The IGNIS find-one route. Absent, `findOne` asks the list route for one row. */
  findOne?: string;
  /**
   * The IGNIS search route.
   *
   * @default 'search'
   */
  search?: string;
};
