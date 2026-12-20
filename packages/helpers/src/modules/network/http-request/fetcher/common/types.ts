import type { IDuration } from '#src/common/constants/duration';
import type { ISize } from '#src/common/constants/size';
import type { TValueOrPromise } from '#src/common/index';
import type { TNullable } from '#src/common/types/index';
import type { IURLSafetyPolicy } from '#src/modules/network/url/safety/common/types';
import type { IRetryBackoffOptions, IRetryContext } from '#src/modules/retry/common/types';
import type { AxiosInstance, AxiosResponse } from 'axios';
import type { TFetcherVariant } from '../../common/index.ts';

/** What a fetcher of this variant answers: a `Response` for `'native'`, an `AxiosResponse` for `'axios'`. */
export type TFetcherResponse<T extends TFetcherVariant> = T extends 'native'
  ? Response
  : AxiosResponse<unknown>;

/** The client a fetcher of this variant wraps (`getWorker()`): `fetch` or an axios instance. */
export type TFetcherWorker<T extends TFetcherVariant> = T extends 'axios'
  ? AxiosInstance
  : typeof fetch;

/** A header map as a call or a default writes it: a `Headers`, `[name, value]` pairs or a record. In a record a `null` or `undefined` value removes that header (a default included); a number is sent as text. */
export type THTTPHeaders =
  | Headers
  | Array<[string, string]>
  | Record<string, TNullable<string | number>>;

/** What a fetcher answers when the call passes a `schema`: the parsed body beside the raw response. */
export interface IFetchParsed<D, RS> {
  data: D;
  status: number;
  headers: Headers;
  response: RS;
}

/** Retry settings of a call; the presence of the object turns retrying on. They are `Retry.run`'s. */
export interface IHTTPRetryOptions {
  /** @default 3 */
  maxAttempts?: number;
  /** The budget across every attempt and wait; a `Retry-After` that does not fit ends the retries. */
  maxTotal?: IDuration;
  /** Renamed `maxTotal`: the old key is refused at compile time only. */
  maxTotalMs?: never;
  backoff?: IRetryBackoffOptions;
  /** Replaces the default decision (network error, timeout, 5xx and 429 retry; any other 4xx, a 3xx, a guard refusal, a schema mismatch and a caller abort do not). */
  shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;
  onRetry?: (context: IRetryContext & { nextDelay: IDuration }) => TValueOrPromise<void>;
}

/** What a fetcher applies to every call unless the call says otherwise. */
export interface IFetcherDefaults {
  /** Per attempt. */
  timeout?: IDuration;
  headers?: THTTPHeaders;
  retry?: IHTTPRetryOptions;
  maxSize?: ISize;
  /** Renamed `maxSize`: the old key is refused instead of dropping the cap. */
  maxBytes?: never;
  /** A call may replace this policy with its own; it cannot switch the guard off. */
  guard?: IURLSafetyPolicy;
}

/** The request a hook sees. The url is read-only: a hook cannot send the call elsewhere, so the guard vets what is sent. */
export interface IFetchRequestContext {
  readonly method: string;
  readonly url: string;
  /** Mutable: `onRequest` signs or stamps the request here. */
  readonly headers: Headers;
  /** 1 for the first attempt, then one more per retry. */
  readonly attempt: number;
}

/** One function per moment; none returns a value. */
export interface IFetcherHooks {
  /** Before EVERY send, each retry attempt included, so a signature is fresh. */
  onRequest?: (context: IFetchRequestContext) => TValueOrPromise<void>;
  /** An answer arrived, BEFORE the status check and the schema parse. Once per attempt. */
  onResponse?: (context: {
    request: IFetchRequestContext;
    status: number;
    headers: Headers;
    duration: IDuration;
  }) => TValueOrPromise<void>;
  /** The call failed (a timeout, the network, a refused status, a schema mismatch, a guard refusal); once, with the final error, which is then rethrown. */
  onError?: (context: {
    request: IFetchRequestContext;
    error: unknown;
    attempt: number;
  }) => TValueOrPromise<void>;
}
