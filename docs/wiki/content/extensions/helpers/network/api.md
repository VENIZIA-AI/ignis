---
title: Network - Full Reference
description: Complete reference for every network helper class - HTTP fetchers, TCP/TLS socket client and server, UDP client - and every option and type
difficulty: intermediate
---

# Network - Full Reference

Exhaustive reference for `BaseNetworkRequest` and its fetchers, the TCP/TLS client-server hierarchy, `NetworkUdpClient`, the `URLPolicy`/`URLGuard` safety guard, and every option type. For a readable introduction and the most common tasks, start with the [Network overview](/extensions/helpers/network/).

## Find what you need

| You're looking for | Go to |
|---|---|
| The HTTP client base class and URL helpers | [BaseNetworkRequest](#basenetworkrequest) |
| Axios-backed HTTP client | [AxiosFetcher](#axiosfetcher) / [AxiosNetworkRequest](#axiosnetworkrequest) |
| Native-`fetch`-backed HTTP client | [NativeFetcher](#nativefetcher) / [NativeFetchNetworkRequest](#nativefetchnetworkrequest) |
| Schema, retry, hooks, status check on every call | [AbstractNetworkFetchableHelper](#abstractnetworkfetchablehelper) |
| One signal out of several, also without `AbortSignal.any` | [Cancellation](#cancellation) |
| Why the `QUERY` method must reach the wire uppercase | [HTTP.Methods](#http-methods) |
| Secret redaction in request logs | [Request Logging and Redaction](#request-logging-and-redaction) |
| Plain TCP or TLS server, client tracking, authentication | [BaseNetworkTCPServer](#basenetworktcpserver) |
| Plain TCP or TLS client, auto-reconnect behavior | [BaseNetworkTCPClient](#basenetworktcpclient) |
| UDP client and multicast | [NetworkUdpClient](#networkudpclient) |
| Fetching a url a user supplied, without opening an SSRF hole | [URL Safety](#url-safety) |
| Every option and type in one place | [Types Reference](#types-reference) |

**Files:**

- [`packages/helpers/src/modules/network/http-request/base-network-request.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/base-network-request.ts) - `BaseNetworkRequest`
- [`packages/helpers/src/modules/network/http-request/fetcher/base-fetcher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/fetcher/base-fetcher.ts) - `IFetchable`, `IRequestOptions`, `AbstractNetworkFetchableHelper`
- [`packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts) - `NativeFetcher`, `NativeFetchNetworkRequest`
- [`packages/helpers/src/modules/network/http-request/fetcher/axios-fetcher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/fetcher/axios-fetcher.ts) - `AxiosFetcher`, `AxiosNetworkRequest` (`@venizia/ignis-helpers/axios` sub-path)
- [`packages/helpers/src/modules/network/tcp-socket/base-tcp-server.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/base-tcp-server.ts) - `BaseNetworkTCPServer`, `ITCPSocketClient`, `ITCPSocketServerOptions`
- [`packages/helpers/src/modules/network/tcp-socket/base-tcp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/base-tcp-client.ts) - `BaseNetworkTCPClient`, `INetworkTCPClientProps`
- [`packages/helpers/src/modules/network/tcp-socket/network-tcp-server.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/network-tcp-server.ts) - `NetworkTCPServer`
- [`packages/helpers/src/modules/network/tcp-socket/network-tcp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/network-tcp-client.ts) - `NetworkTCPClient`
- [`packages/helpers/src/modules/network/tcp-socket/network-tls-tcp-server.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/network-tls-tcp-server.ts) - `NetworkTLSTCPServer`
- [`packages/helpers/src/modules/network/tcp-socket/network-tls-tcp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/network-tls-tcp-client.ts) - `NetworkTLSTCPClient`
- [`packages/helpers/src/modules/network/udp-socket/network-udp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/udp-socket/network-udp-client.ts) - `NetworkUdpClient`, `INetworkUdpClientProps`
- [`packages/helpers/src/modules/network/url/safety/policy.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/url/safety/policy.ts) - `URLPolicy`
- [`packages/helpers/src/modules/network/url/safety/guard.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/url/safety/guard.ts) - `URLGuard`
- [`packages/helpers/src/modules/network/url/safety/common/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/url/safety/common) - `IURLSafetyPolicy`, `URLSafetyDefaults`, `URLSchemes`, `URLSafetyErrors`
- [`packages/helpers/src/modules/execution/cancellation.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/execution/cancellation.ts) - `Cancellation`
- [`packages/helpers/src/common/redact.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/common/redact.ts) - `Redact.secrets`, `Redact.urlCredentials`
- [`packages/helpers/src/common/constants/http.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/common/constants/http.ts) - `HTTP.Methods`, `THTTPMethod`

## Architecture

```
BaseHelper
  ├── BaseNetworkRequest<T extends TFetcherVariant>
  │     ├── AxiosNetworkRequest        (T = 'axios')
  │     └── NativeFetchNetworkRequest  (T = 'native')
  │
  ├── BaseNetworkTCPServer<ServerOpts, ServerType, ClientType>
  │     ├── NetworkTCPServer           (net.createServer, net.Socket)
  │     └── NetworkTLSTCPServer        (tls.createServer, tls.TLSSocket)
  │
  ├── BaseNetworkTCPClient<ClientOpts, ClientType>
  │     ├── NetworkTCPClient           (net.connect, net.Socket)
  │     └── NetworkTLSTCPClient        (tls.connect, tls.TLSSocket)
  │
  └── NetworkUdpClient

AbstractNetworkFetchableHelper<V, RQ, RS>  (implements IFetchable, NOT a BaseHelper)
  ├── AxiosFetcher                     (V = 'axios')
  └── NativeFetcher                    (V = 'native')
```

Every class that extends `BaseHelper` inherits scoped logging via `this.logger`. `AbstractNetworkFetchableHelper` and its two fetchers do **not** extend `BaseHelper`. They accept an optional `logger` parameter per call instead - see [Request Logging and Redaction](#request-logging-and-redaction).

---

## HTTP Request API

### BaseNetworkRequest

```typescript
class BaseNetworkRequest<T extends TFetcherVariant> extends BaseHelper
```

Base class for HTTP request helpers. Holds a base URL and delegates to an `IFetchable` fetcher.

#### Constructor

```typescript
constructor(opts: {
  name: string;
  baseURL?: string;
  fetcher: IFetchable<T, IRequestOptions, TFetcherResponse<T>>;
})
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `name` | `string` | Helper name, used as both `scope` and `identifier` for logging |
| `baseURL` | `string` | Base URL prepended to request paths. Defaults to `''` |
| `fetcher` | `IFetchable` | The underlying HTTP fetcher implementation |

#### Methods

##### `getRequestURL(opts)`

Builds a full URL by combining a base URL with path segments, through [`URLBuilder.join`](#urlbuilder). Throws if no base URL is available, or a path is refused.

```typescript
getRequestURL(opts: {
  baseURL?: string;
  paths: Array<string>;
}): string
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `baseURL` | `string` | Overrides the instance's base URL; falls back to `this.baseURL` |
| `paths` | `string[]` | Path segments to append. Each is prefixed with `/` if missing. A dot segment (`..`, `%2e%2e`), a backslash and a control character are refused with a `400` |

An explicit empty `baseURL` does **not** fall back - it throws.

**Refuses (400):** a path that is a dot segment or hides one, or carries a backslash or a control character; the message starts with `[<client name>] A request path must stay under the base path`. The base may not carry a `?` or a `#` (500).

**Throws:** `ApplicationError` (via `getError`, `statusCode: 500`) with message `'[getRequestURL] Invalid configuration for third party request base url!'` when both `opts.baseURL` and `this.baseURL` resolve to empty.

**Example:**

```typescript
client.getRequestURL({ paths: ['v1', 'users', '123'] });
// => 'https://api.example.com/v1/users/123'

client.getRequestURL({ baseURL: 'https://other.api.com', paths: ['health'] });
// => 'https://other.api.com/health'
```

##### `getRequestPath(opts)`

Joins path segments, ensuring each starts with `/`. An empty `paths` array joins to `''`.

```typescript
getRequestPath(opts: { paths: Array<string> }): string
```

**Example:**

```typescript
client.getRequestPath({ paths: ['v1', 'users'] });
// => '/v1/users'
```

##### `getNetworkService()`

Returns the underlying `IFetchable` fetcher instance.

```typescript
getNetworkService(): IFetchable<T, IRequestOptions, TFetcherResponse<T>>
```

##### `getWorker()`

Returns the raw HTTP client from the fetcher (`AxiosInstance` for Axios, `typeof fetch` for Node Fetch). Delegates to `fetcher.getWorker()`.

```typescript
getWorker(): TFetcherWorker<T>
```

---

### IFetchable Interface

```typescript
interface IFetchable<
  V extends TFetcherVariant,
  RQ extends IRequestOptions,
  RS extends TFetcherResponse<V>,
> {
  send(opts: RQ & { schema?: undefined }, logger?: TFetcherLogger): Promise<RS>;
  send<S extends z.ZodType>(opts: RQ & { schema: S }, logger?: TFetcherLogger): Promise<IFetchParsed<z.infer<S>, RS>>;
  // get, post, put, patch, delete and query have the same two overloads

  getWorker(): TFetcherWorker<V>;
}
```

Without `schema` a call answers the raw `Response` (`AxiosResponse` for Axios). With `schema` it answers `IFetchParsed`:

```typescript
interface IFetchParsed<D, RS> {
  data: D;          // z.infer of the schema
  status: number;
  headers: Headers;
  response: RS;     // the raw answer
}
```

All shortcuts (`get`, `post`, `put`, `patch`, `delete`, `query`) set `method` and call the same pipeline as `send()`. `query` sends the HTTP `QUERY` method ([RFC 9110/10008](https://www.ietf.org/archive/id/draft-ietf-httpbis-safe-method-w-body-10.html)). It behaves like `GET` but carries a body - useful for search payloads too large to fit a query string. `send<T>()` no longer exists: pass a `schema` to get a typed body.

### IRequestOptions

Every field is per call, and wins over the fetcher's `defaults`.

| Field | Type | Meaning |
|---|---|---|
| `url` | `string` | Absolute url |
| `method` | `THTTPMethod` | Defaults to `get`; either case |
| `params` | `Record<string, unknown>` | Written into the url query |
| `headers` | `Headers \| Record<string, string \| null \| undefined>` | Merged per header with the defaults; the call wins; `null` or `undefined` removes a default |
| `body` | per fetcher | The request body |
| `timeout` | `IDuration` | **Per attempt**, e.g. `{ value: 5, unit: 'second' }` |
| `signal` | `AbortSignal` | The caller's own abort. It rejects with the caller's reason, apart from a timeout (`TimeoutError`) |
| `schema` | `z.ZodType` | Parse the JSON body; a mismatch is a [`FetchSchemaError`](#fetchschemaerror) |
| `acceptStatus` | `number[] \| (status: number) => boolean` | The one opt-out of "a status outside 2xx throws": a list adds to 2xx, a function decides alone. See [Status check](#status-check) |
| `retry` | `IHTTPRetryOptions` | Present turns retrying on. See [Retry](#retry) |
| `guard` | `IURLSafetyPolicy` | Present turns the [url guard](#url-safety) on for this call |
| `maxSize` | `ISize` | Cap on the response body, as `{ value, unit }` |
| `maxRedirects` | `number` | `0` returns a 3xx as a `URLFetchError`; a positive number walks the redirects by hand |

### Cancellation

`Cancellation.any` gives one signal out of several. iOS before 17.4 has no `AbortSignal.any`, so use this where code must run there.

```typescript
import { Cancellation } from '@venizia/ignis-helpers/core';

const caller = new AbortController();
const signal = Cancellation.any({ signals: [caller.signal, AbortSignal.timeout(10_000)] });
```

- Import the value from `@venizia/ignis-helpers/core` or `@venizia/ignis-helpers`. `@venizia/ignis` exposes only the type.
- The result aborts with the first input that aborts, with that input's `reason`. It is already aborted when an input is.
- Where `AbortSignal.any` exists, it is called. The fetchers use `Cancellation.any` for a call with a signal and a timeout.

> [!WARNING]
> Without `AbortSignal.any`, the listeners stay on every input until one input aborts, also after the work has ended. With a timeout among the inputs, they stay at the longest until it fires. Many requests that share one long-lived signal hold memory for that long, with no cap.

### HTTP.Methods

The const-class every fetcher dispatches on:

```typescript
HTTP.Methods = {
  GET: 'get', POST: 'post', PUT: 'put', PATCH: 'patch',
  DELETE: 'delete', HEAD: 'head', OPTIONS: 'options', QUERY: 'query',
} as const;

type THTTPMethod = TValueOf<typeof HTTP.Methods> | Uppercase<TValueOf<typeof HTTP.Methods>>;
```

> [!IMPORTANT]
> - **Every `HTTP.Methods` token is lowercase.** `@hono/zod-openapi` route definitions accept no other case.
> - **Both fetchers accept either case on input**, `'post'` or `'POST'`. Each calls `method.toUpperCase()` immediately before dispatching to its transport.
> - **This is not cosmetic.** A lowercase `patch` or `query` that reaches a server unchanged is rejected by most servers.

---

### AbstractNetworkFetchableHelper

```typescript
abstract class AbstractNetworkFetchableHelper<
  V extends TFetcherVariant,
  RQ extends IRequestOptions,
  RS extends TFetcherResponse<V>,
> implements IFetchable<V, RQ, RS>
```

The one pipeline both fetchers run. A concrete fetcher supplies only the exchange (one request on the wire); the status check, the schema, retries, hooks, the guard, redirects and the body cap are shared. Does **not** extend `BaseHelper` - it has no `this.logger`.

#### Constructor

```typescript
constructor(opts: {
  name: string;
  variant: V;
  defaults?: IFetcherDefaults;
  hooks?: IFetcherHooks;
  guardEngine?: IFetchGuard;
})
```

| Option | Meaning |
|---|---|
| `defaults` | `{ timeout, headers, retry, maxSize, guard }` for every call, see below |
| `hooks` | `{ onRequest, onResponse, onError }`, see [Hooks](#hooks) |
| `guardEngine` | The server half of the url guard: pass `URLGuard` |

A call replaces `timeout`, `retry`, `maxSize` and `guard`; `headers` merge per header. A call can replace a default `guard` with its own policy, never remove it. A call with `guard` and no engine fails with an error that says so.

#### Pipeline order

For each attempt: `onRequest` → the guard vets the url and pins its addresses → the request is sent → redirects are walked by hand → `onResponse` → the status check → the body cap and the schema. A retry repeats all of it, so a signature and a DNS lookup are fresh each time.

#### Status check

A status outside 2xx throws `URLFetchError<RS>` with `status`, `url`, `headers`, `location` (a redirect) and the `response`, whose body (the first 64 KiB) is still readable: `await error.response.json()` reads the server's error envelope. A 3xx the client followed is judged on its final answer.

`acceptStatus` is the only opt-out. A list adds to 2xx:

```typescript
const response = await fetcher.get({
  url,
  acceptStatus: [HTTP.ResultCodes.RS_4.NotFound],
});
```

A function decides alone, for the cases a list cannot say (it can refuse a 2xx too):

```typescript
await fetcher.get({ url, acceptStatus: (status) => status < 500 });
```

An empty list is 2xx only. An accepted status is an answer, so it is never retried.

#### Retry

`retry` is `IHTTPRetryOptions`: `maxAttempts` (default 3), `maxTotal` (an `IDuration`: the budget across every attempt and wait), `backoff`, `shouldRetry`, `onRetry`. It runs on `Retry.run`.

- Retried by default: a network error, a timeout, a 5xx and a 429.
- Never retried by default: any other 4xx, a 3xx, a guard refusal, a schema mismatch, a caller abort.
- A `Retry-After` header (seconds or an HTTP date) on a 429 or 503 is the least wait before the next attempt. A wait above `backoff.maxDelay` (30 seconds by default) or above `maxTotal` ends the retries: the last error is thrown. A negative or garbled value is ignored.
- A POST is retried only because the caller passed `retry`. Keep the call idempotent (an idempotency key).
- A body that can be sent only once (a stream) cannot be retried when `maxAttempts` is above 1: the call fails before anything is sent. A string, bytes, a `Blob`, `URLSearchParams`, a standard `FormData`, an array and a plain object can.
- `shouldRetry` replaces the default decision; it may return a promise (`async`).

#### Hooks

Exactly three functions, none returns a value.

| Hook | Runs | Gets |
|---|---|---|
| `onRequest` | Before every send, each retry attempt included | `{ method, url, headers, attempt }` |
| `onResponse` | Once per attempt, before the status check and the schema | `{ request, status, headers, duration }` (`duration` is an `IDuration` in milliseconds) |
| `onError` | Once, with the final error, which is then rethrown | `{ request, error, attempt }` |

`headers` of `onRequest` is mutable; its `url` is read-only, so a hook cannot send the call to a host the guard did not vet. `onError` sees a timeout, a network failure, a refused status, a schema mismatch and a guard refusal. A hook that throws fails the call. For signed service calls see [the signed service calls hook](/extensions/components/authentication/usage).

#### FetchSchemaError

A body that does not fit the `schema` (or is not JSON, or is empty) throws `FetchSchemaError`: status code 502, code `core.fetch.schema_mismatch`, with `status`, `url` and `issues: Array<{ path, code }>`. It names the paths and the rules. It never carries the body or the values.

#### Methods

##### `send` / `get` / `post` / `put` / `patch` / `delete` / `query`

See [IFetchable](#ifetchable-interface). Each takes `(opts, logger?)`.

##### `getProtocol(url)`

Returns `HTTP.Protocols.HTTP` (`'http'`) if `url` starts with `'http:'`, otherwise `HTTP.Protocols.HTTPS` (`'https'`).

##### `getWorker()`

Returns the underlying HTTP client instance (`fetch` or the axios instance).

---

### AxiosFetcher

```typescript
class AxiosFetcher extends AbstractNetworkFetchableHelper<
  'axios',
  IAxiosRequestOptions,
  AxiosResponse<unknown>,
  AxiosInstance
>
```

Axios as the client. The status check, redirects and deadline belong to the pipeline: the instance runs with `validateStatus: () => true`, so axios no longer throws on a status.

#### Constructor

```typescript
constructor(opts: {
  name: string;
  defaultConfigs?: AxiosRequestConfig;
  defaults?: IFetcherDefaults;
  hooks?: IFetcherHooks;
  guardEngine?: IFetchGuard;
  logger?: ILogger;
  rejectUnauthorized?: boolean;
})
```

`opts.logger`, if provided, logs `'Creating new network request worker instance! Name: %s'` once at construction time.

#### IAxiosRequestOptions

An axios config where `body` is sent as axios `data`, plus [`IRequestOptions`](#irequestoptions). The fields the pipeline owns (`url`, `method`, `params`, `data`, `headers`, `signal`, `timeout`, `maxRedirects`, `validateStatus`) are not taken from the axios config.

> [!NOTE]
> - **`maxSize` is `maxContentLength` in axios.** Axios stops the read when the body crosses it, with its own error, not the cap's message.
> - **HTTPS gets a shared `https.Agent`** with certificate verification ON and keep-alive. Pass `rejectUnauthorized: false` only when you mean to accept an unverified certificate. A caller `httpsAgent` wins.
> - **A guarded call accepts only an allowlist of plain-data request options**, per call and in `defaultConfigs`: `withCredentials`, `responseType` (not `stream`), `responseEncoding`, `xsrfCookieName`, `xsrfHeaderName`, `withXSRFToken`, `maxContentLength`, `maxBodyLength`, `maxRate`, `decompress`, `transitional` and `rejectUnauthorized` (never `false`; neither is `rejectUnauthorized: false` on the fetcher). Any other key is refused with a message that names it. That covers an agent, `socketPath`, `lookup`, `transport`, `proxy`, `httpVersion`, `http2Options`, a custom `adapter` and any option axios adds later. Functions are refused too: `transformRequest`, `transformResponse`, `paramsSerializer`, `formSerializer` and the progress callbacks run with the axios config as `this` and could rewrite the url or the socket. `auth` (axios re-applies it after a cross-origin redirect) and `baseURL` / `allowAbsoluteUrls` (axios combines urls) are refused, and so is an `AxiosNetworkRequest` built with `baseURL`: a guarded call needs one absolute url, so use an `AxiosFetcher` without `baseURL`, or a `NativeFetcher`. pass `Authorization` in `headers`, one absolute `url`, and transform the body and the answer yourself.
> - **A guarded call never uses the shared agent.** It gets an agent of its own whose `lookup` answers only the vetted addresses, with keep-alive off, destroyed after the exchange: no pin outlives the call, and the certificate is still verified for the name you asked for. A test pins SNI, certificate verification and the environment proxy on a real TLS server.

---

### AxiosNetworkRequest

```typescript
class AxiosNetworkRequest extends BaseNetworkRequest<'axios'>
```

Pre-configured HTTP client using Axios. Import only from the sub-path - `import { AxiosNetworkRequest } from '@venizia/ignis-helpers/axios'`.

```typescript
interface IAxiosNetworkRequestOptions {
  name: string;
  networkOptions: Omit<AxiosRequestConfig, 'baseURL' | 'headers' | 'timeout'> & {
    baseURL?: string;
    headers?: Record<string, string>;
    timeout?: IDuration;
  };
  defaults?: IFetcherDefaults;
  hooks?: IFetcherHooks;
  guardEngine?: IFetchGuard;
}
```

| Setting | Default |
|---------|---------|
| `headers['content-type']` | `'application/json; charset=utf-8'` |
| `withCredentials` | `true` |
| `timeout` | `{ value: 1, unit: 'minute' }`, per attempt |

`validateStatus` is gone: a status outside 2xx throws a `URLFetchError`; use `acceptStatus` per call. `networkOptions.baseURL` maps to Axios's `baseURL`.

---

### NativeFetcher

```typescript
class NativeFetcher extends AbstractNetworkFetchableHelper<
  'native',
  INativeFetchRequestOptions,
  Response,
  typeof fetch
>
```

Native `fetch` as the client.

#### Constructor

```typescript
constructor(opts: {
  name: string;
  defaultConfigs?: TNativeRequestInit;
  defaults?: IFetcherDefaults;
  hooks?: IFetcherHooks;
  guardEngine?: IFetchGuard;
  fetch?: TNativeFetchSender;
  queryString?: IQueryStringOptions;
  logger?: TFetcherLogger;
})
```

`fetch` is what sends a request, in place of the global `fetch` (read at call time): `(url: string, init: RequestInit) => Promise<Response>`, for a test double, a proxy or an instrumented client. `defaultConfigs` carries the `RequestInit` settings the pipeline does not own (`credentials`, `mode`, `cache`, ...); `headers` and `signal` are not part of it, they belong to `defaults` and to the call. `queryString` decides how `params` are written into the url (see [`QueryString.toQueryString`](#querystring-toquerystring)). `TFetcherLogger` is `Pick<ILogger, 'debug' | 'info'>`. `getWorker()` returns the global `fetch`.

#### INativeFetchRequestOptions

`RequestInit` (less `body`, `headers`, `method`, `signal`, `redirect`, which the pipeline owns) plus [`IRequestOptions`](#irequestoptions).

#### Behavior

- `method` defaults to `get` and is uppercased before dispatch.
- `body` is sent as given when it is a string, `Blob`, `ArrayBuffer`, typed array, `FormData`, `URLSearchParams` or `ReadableStream`; a plain object or an array is JSON-encoded; `null` or `undefined` sends no body. A `GET` or `HEAD` with a body is refused.
- Query `params` are appended to `url`; the separator is `?` when the url has no query yet, `&` when it has.
- `timeout` is per attempt and composed with the caller's `signal`, never substituted.
- With `guard`, the request goes to the address the guard vetted (`Host` and TLS server name stay the url's own), and `HTTP_PROXY` / `HTTPS_PROXY` is ignored on that connection. With a guard only `credentials`, `mode`, `cache`, `referrer`, `referrerPolicy`, `integrity`, `keepalive` and `priority` are accepted besides the pipeline's own options, per call and in `defaultConfigs`; any other key (`unix`, `dispatcher`, `proxy`, `tls`, one Bun adds later) is refused. `guard.proxy` is the one way through a proxy.

---

### NativeFetchNetworkRequest

```typescript
class NativeFetchNetworkRequest extends BaseNetworkRequest<'native'>
```

Pre-configured HTTP client using native `fetch`. Exported from the root barrel - no extra dependency.

```typescript
interface INativeFetchNetworkRequestOptions {
  name: string;
  networkOptions: RequestInit & {
    baseURL?: string;
    queryString?: IQueryStringOptions;
  };
  defaults?: IFetcherDefaults;
  hooks?: IFetcherHooks;
  guardEngine?: IFetchGuard;
}
```

| Setting | Default |
|---------|---------|
| `headers['content-type']` | `'application/json; charset=utf-8'` |

A caller's `Content-Type`, in any case, replaces the default. Set `timeout` in `defaults` or on the call: it is per attempt.

---

### `QueryString.toQueryString`

```typescript
QueryString.toQueryString(opts: { params: Record<string, unknown>; nullish?: 'empty' | 'skip'; nested?: 'drop' | 'json' }): string
```

Writes `params` as a query string without `node:querystring`, so it works in a browser. It matches `node:querystring` except for the empty values: an array repeats its key (`a=1&a=2`), `null`, `undefined` and an empty array leave the pair out (`nullish: 'empty'` writes `a=` for a `null` or `undefined` instead), an object gives an empty value, a space is `%20`.

| Option | Value | Effect |
|---|---|---|
| `nullish` | `'skip'` (default) | The pair is left out (inside an array too) |
| `nullish` | `'empty'` | `a=`, as `node:querystring` writes it |
| `nested` | `'drop'` (default) | An object is an empty value; an array repeats its key |
| `nested` | `'json'` | An object **or an array** is ONE JSON parameter |

With `nested: 'json'` an array becomes `ids=%5B1%2C2%5D` and an object `filter=%7B%22where%22...`; primitives are unchanged.

A client that sends a JSON filter passes `{ nested: 'json' }`, through `NativeFetchNetworkRequest`'s `networkOptions.queryString`.

---

### Request Logging and Redaction

Neither fetcher logs anything by default. `send()` and every shortcut accept an **optional** `logger` as the second argument. With one, each request writes one `debug` line, in both fetchers. Pass a logger to get it - typically `this.logger`, whether the caller is a `BaseHelper` subclass or extends `BaseNetworkRequest` directly:

```typescript
await this.getNetworkService().post({ url, body }, this.logger);
```

The line holds the url, the timeout and `{ method, headerNames, body }`:

| Part | What is written |
|---|---|
| `headerNames` | The header names. No header value is written. |
| `body` | `[body N chars]` for a string, `[body]` for anything else, nothing when there is none. |
| url | The url as the call gave it. IGNIS's log formatter masks a url password and credential-like query parameters; a logger of your own receives the url whole. |

---

## TCP Socket API

### BaseNetworkTCPServer

```typescript
class BaseNetworkTCPServer<
  SocketServerOptions extends ServerOpts = ServerOpts,
  SocketServerType extends SocketServer = SocketServer,
  SocketClientType extends SocketClient = SocketClient,
> extends BaseHelper
```

Abstract TCP server with client tracking, authentication flow, and event delegation.

#### Constructor

```typescript
constructor(opts: ITCPSocketServerOptions<SocketServerOptions, SocketServerType, SocketClientType>)
```

**Throws:** `ApplicationError` when `authenticateOptions.required` is `true` and `duration` is missing or `0`; a negative or unknown-unit `duration` throws too, naming `authenticateOptions.duration`. Message: `'TCP Server | Invalid authenticate duration | Required duration for authenticateOptions'`.

The constructor calls `configure()`, which creates the server via `createServerFn` and starts listening.

#### Protected Properties

| Property | Type | Description |
|----------|------|-------------|
| `serverOptions` | `Partial<SocketServerOptions>` | Server creation options |
| `listenOptions` | `Partial<ListenOptions>` | Listen configuration |
| `authenticateOptions` | `{ required: boolean; duration?: IDuration }` | Auth settings |
| `clients` | `Record<string, ITCPSocketClient<SocketClientType>>` | Connected client registry |
| `server` | `SocketServerType` | The underlying server instance |
| `extraEvents` | `Record<string, (opts) => TValueOrPromise<void>>` | Additional per-client socket events to register |

- **Hooks never crash the process.** `onClientData`, `onClientConnected`, `onClientClose`, `onClientError`, `onServerReady`, `onServerError`, and each `extraEvents` entry all run through an internal `invokeHook()` wrapper.
- **Why it exists.** A hook throwing synchronously inside a raw `net`/`tls` event listener would otherwise be an uncaught exception. That crashes the process. `invokeHook()` catches the throw and logs it instead.

#### Methods

##### `configure()`

Creates the server using `createServerFn`, registers a server-level `error` listener (routed to `onServerError`, never left to crash the process), and starts listening. Called automatically by the constructor.

```typescript
configure(): void
```

##### `onNewConnection(opts)`

Handles a new client connection:

- Assigns a unique ID, a UUID v4.
- Registers `data`/`error`/`close`/`extraEvents` listeners on the socket.
- Tracks the client in the `clients` registry.
- Invokes `onClientConnected`.
- Starts the authentication kick-timer when `authenticateOptions.required` is `true`.

```typescript
onNewConnection(opts: { socket: SocketClientType }): void
```

##### `getClients()` / `getClient(opts)` / `getServer()`

```typescript
getClients(): Record<string, ITCPSocketClient<SocketClientType>>
getClient(opts: { id: string }): ITCPSocketClient<SocketClientType> | undefined
getServer(): SocketServerType
```

##### `doAuthenticate(opts)`

Transitions a client's authentication state.

```typescript
doAuthenticate(opts: {
  id: string;
  state: 'unauthorized' | 'authenticating' | 'authenticated';
}): void
```

| New state | Effect |
|---|---|
| `'authenticated'` | Sets `storage.authenticatedAt` to the current `Date`; clears the pending kick-timer |
| `'unauthorized'` / `'authenticating'` | Sets `storage.authenticatedAt` to `null` |

##### `emit(opts)`

Writes data to a specific client's socket. Never throws - each failure case logs and returns instead:

| Condition | Log level |
|-----------|-----------|
| Client not found for `clientId` | `error` |
| Socket not writable | `error` |
| Payload empty (`!payload?.length`) | `info` |

```typescript
emit(opts: { clientId: string; payload: Buffer | string }): void
```

##### `shutdown()`

Tears the server down completely and resolves even while clients are still attached.

```typescript
async shutdown(): Promise<void>
```

**Order of operations:**

1. Clears every client's pending authenticate kick-timer.
2. Destroys every client socket.
3. Empties the `clients` registry.
4. Calls `server.close()` and awaits its callback.

- **Why this order.** `server.close()` alone never resolves while a socket is still attached. A caller reaching through `getServer().close()` on a busy server would hang forever.
- **Idempotent.** A second call is a no-op that resolves cleanly.
- **Safe on a server that never finished `listen()`.** Logs the resulting `ERR_SERVER_NOT_RUNNING` rather than throwing.
- **After `shutdown()`**, new connection attempts are refused.

---

### ITCPSocketClient

```typescript
interface ITCPSocketClient<SocketClientType> {
  id: string;
  socket: SocketClientType;
  state: 'unauthorized' | 'authenticating' | 'authenticated';
  subscriptions: Set<string>;
  storage: {
    connectedAt: Date;
    authenticatedAt: Date | null;
    authenticateTimeout?: ReturnType<typeof setTimeout> | null;
    [additionField: symbol | string]: unknown;
  };
}
```

---

### NetworkTCPServer

```typescript
class NetworkTCPServer extends BaseNetworkTCPServer<ServerOpts, Server, Socket>
```

Plain TCP server using `net.createServer`.

#### Constructor

```typescript
constructor(opts: Omit<ITCPSocketServerOptions, 'createServerFn'>)
```

The `createServerFn` is pre-set to `net.createServer`. `scope` is hardcoded to `'NetworkTCPServer'`, overriding any `opts.scope`.

#### Static Methods

##### `newInstance(opts)`

```typescript
static newInstance(
  opts: Omit<ITCPSocketServerOptions, 'createServerFn'>
): NetworkTCPServer
```

---

### NetworkTLSTCPServer

```typescript
class NetworkTLSTCPServer extends BaseNetworkTCPServer<TlsOptions, tls.Server, TLSSocket>
```

TLS-encrypted TCP server using `tls.createServer`.

#### Constructor

```typescript
constructor(opts: Omit<ITCPSocketServerOptions<TlsOptions, tls.Server, TLSSocket>, 'createServerFn'>)
```

The `createServerFn` is pre-set to `tls.createServer`. `scope` is hardcoded to `'NetworkTLSTCPServer'`. Pass TLS certificates and keys in `serverOptions` (type `TlsOptions` from `node:tls`). Every method, including `shutdown()`, is identical to `NetworkTCPServer`.

#### Static Methods

##### `newInstance(opts)`

```typescript
static newInstance(
  opts: Omit<ITCPSocketServerOptions<TlsOptions, tls.Server, TLSSocket>, 'createServerFn'>
): NetworkTLSTCPServer
```

---

### BaseNetworkTCPClient

```typescript
class BaseNetworkTCPClient<
  SocketClientOptions extends PlainConnectionOptions | TlsConnectionOptions,
  SocketClientType extends PlainSocketClient | TLSSocketClient,
> extends BaseHelper
```

Abstract TCP client with auto-reconnect, encoding support, and lifecycle hooks.

#### Constructor

```typescript
constructor(opts: INetworkTCPClientProps<SocketClientOptions, SocketClientType>)
```

Does **not** call `connect()` automatically. Construction only stores options - call `connect({ resetReconnectCounter })` explicitly.

#### Protected Properties

| Property | Type | Description |
|----------|------|-------------|
| `client` | `SocketClientType \| null` | The underlying socket, or `null`/`undefined` when disconnected |
| `options` | `SocketClientOptions` | Connection options |
| `reconnect` | `boolean` | Whether auto-reconnect is enabled (default: `false`) |
| `retry` | `{ maxReconnect: number; currentReconnect: number }` | Reconnect state. `maxReconnect` defaults to `5` |
| `encoding` | `BufferEncoding \| undefined` | Socket encoding |

##### `getLoggableOptions()`

```typescript
protected getLoggableOptions(): unknown
```

Returns `Redact.secrets({ value: this.options })`. A TLS client's `options` **is** its private key material - `key`/`cert`/`passphrase`. Every internal log call uses this method instead of logging `this.options` directly, or the key would be written to every log file and aggregator downstream.

#### Methods

##### `connect(opts)`

Establishes the connection:

- No-op with a log line if already connected (`isConnected()`) or if `options` is empty.
- Otherwise, in order:
  1. Destroys any stale `client` first.
  2. Creates the socket via `createClientFn`.
  3. Registers `data`/`close`/`error` listeners.
  4. Applies `encoding`, if set.

```typescript
connect(opts: { resetReconnectCounter: boolean }): void
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `resetReconnectCounter` | `boolean` | If `true`, resets `retry.currentReconnect` to `0` before connecting |

##### `disconnect()`

Destroys the socket, clears the reconnect timeout, and sets `client` to `null`. No-op with a log line if `client` is not set.

```typescript
disconnect(): void
```

##### `forceReconnect()`

Calls `disconnect()` then `connect({ resetReconnectCounter: true })`.

```typescript
forceReconnect(): void
```

##### `isConnected()`

Returns a truthy value if `client` exists and its `readyState` is not `'closed'`.

```typescript
isConnected(): SocketClientType | null | undefined
```

##### `emit(opts)`

Writes data to the server. Logs and returns without throwing if `client` is not initialized or the payload is empty.

```typescript
emit(opts: { payload: Buffer | string }): void
```

##### `getClient()`

```typescript
getClient(): SocketClientType | null | undefined
```

##### `handleConnected()` / `handleData(_opts)` / `handleClosed()` / `handleError(error)`

Default handlers used when the matching `onConnected`/`onData`/`onClosed`/`onError` option is omitted.

```typescript
handleConnected(): void                                                   // Logs, resets retry.currentReconnect to 0
handleData(_opts: { identifier: string; message: string | Buffer }): void // No-op
handleClosed(): void                                                      // Logs the closure
handleError(error: unknown): void                                             // Logs; schedules a reconnect if eligible
```

**Reconnect gate on `handleError`:**

| Condition | Result |
|-----------|--------|
| `reconnect` is `false` | No reconnect - the first guard returns immediately |
| `retry.currentReconnect >= retry.maxReconnect` | No reconnect - the first guard returns immediately |
| `maxReconnect === -1` | **No reconnect, ever** (see below) |
| `reconnect` is `true` and `currentReconnect < maxReconnect` (with `maxReconnect >= 0`) | Reconnect scheduled |

With `maxReconnect === -1`, `currentReconnect` starts at `0` and `0 >= -1` is already true, so the first guard returns before any attempt is made.

> [!IMPORTANT]
> - **`maxReconnect: -1` does not mean unlimited reconnects - it disables reconnection entirely.** That is the opposite of the "`-1` = unlimited" convention used elsewhere in the framework - the Redis retry helper, for example.
> - **A second guard further down the method is dead code.** `if (maxReconnect > -1 && currentReconnect >= maxReconnect)` can never be true. By the time control reaches it, the first guard has already ruled out `currentReconnect >= maxReconnect`.
> - Source: [`base-tcp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/base-tcp-client.ts).

The reconnect delay is a **fixed 5000 ms**. There is no backoff growth on the TCP/TLS client, unlike the Redis helper's exponential strategy.

---

### NetworkTCPClient

```typescript
class NetworkTCPClient extends BaseNetworkTCPClient<TcpSocketConnectOpts, Socket>
```

Plain TCP client using `net.connect`.

#### Constructor

```typescript
constructor(
  opts: Omit<INetworkTCPClientProps<TcpSocketConnectOpts, Socket>, 'createClientFn'>
)
```

The `createClientFn` is pre-set to `net.connect`. `scope` is hardcoded to `'NetworkTCPClient'`.

#### Static Methods

##### `newInstance(opts)`

```typescript
static newInstance(
  opts: Omit<INetworkTCPClientProps<TcpSocketConnectOpts, Socket>, 'createClientFn'>
): NetworkTCPClient
```

---

### NetworkTLSTCPClient

```typescript
class NetworkTLSTCPClient extends BaseNetworkTCPClient<ConnectionOptions, TLSSocket>
```

TLS-encrypted TCP client using `tls.connect`.

#### Constructor

```typescript
constructor(
  opts: Omit<INetworkTCPClientProps<ConnectionOptions, TLSSocket>, 'createClientFn'>
)
```

The `createClientFn` is pre-set to `tls.connect`. `scope` is hardcoded to `'NetworkTLSTCPClient'`. Pass TLS certificates and keys in `options` (type `ConnectionOptions` from `node:tls`). Every method is identical to `NetworkTCPClient`.

#### Static Methods

##### `newInstance(opts)`

```typescript
static newInstance(
  opts: Omit<INetworkTCPClientProps<ConnectionOptions, TLSSocket>, 'createClientFn'>
): NetworkTLSTCPClient
```

---

## UDP Socket API

### NetworkUdpClient

```typescript
class NetworkUdpClient extends BaseHelper
```

UDP datagram client with multicast support, using `node:dgram` internally (`type: 'udp4'`). No client/server split - one class handles both send and receive. `scope` is always hardcoded to `'NetworkUdpClient'` (no `scope` option exists on `INetworkUdpClientProps`).

#### Constructor

```typescript
constructor(opts: INetworkUdpClientProps)
```

Construction only stores options; call `connect()` explicitly to bind the socket.

#### Static Methods

##### `newInstance(opts)`

```typescript
static newInstance(opts: INetworkUdpClientProps): NetworkUdpClient
```

#### Methods

##### `connect()`

Creates a `dgram.Socket` and binds it, in order:

1. Creates the socket (`type: 'udp4'`, `reuseAddr` from options).
2. Registers `close`/`error`/`listening`/`message` listeners.
3. Binds to `port`/`host`.

Each listener routes through an internal `invokeHook()` wrapper - the same synchronous-throw guard as the TCP server. `onBind` fires after binding completes; it's the place to join multicast groups via `socket.addMembership(group, iface)`.

```typescript
connect(): void
```

No-op with a log line in two cases: `client` is already set, or `port` fails `Number.isInteger(port) && port >= 0`. Port `0` itself is valid - it means "let the OS assign a free port" - and is accepted.

##### `disconnect()`

Closes the socket and sets `client` to `null`. No-op with a log line if `client` is not set.

```typescript
disconnect(): void
```

##### `isConnected()`

Returns the underlying socket if bound, or `null`/`undefined` otherwise.

```typescript
isConnected(): dgram.Socket | null | undefined
```

##### `getClient()`

```typescript
getClient(): dgram.Socket | null | undefined
```

##### `handleConnected()` / `handleData(opts)` / `handleClosed()` / `handleError(opts)`

Default handlers used when the matching `onConnected`/`onData`/`onClosed`/`onError` option is omitted:

| Handler | Log level | Logged context |
|---------|-----------|-----------------|
| `handleConnected` | `info` | `host`, `port`, `multicastAddress` |
| `handleClosed` | `info` | `host`, `port`, `multicastAddress` |
| `handleData` | `info` | `host`, `port` only - no `multicastAddress` |
| `handleError` | `error` | `host`, `port` only - no `multicastAddress` |

```typescript
handleConnected(): void
handleData(opts: { identifier: string; message: string | Buffer; remoteInfo: dgram.RemoteInfo }): void
handleClosed(): void
handleError(opts: { identifier: string; error: Error }): void
```

---

## Types Reference

### TFetcherVariant / TFetcherResponse / TFetcherWorker

```typescript
type TFetcherVariant = TConstValue<typeof FetcherVariants>; // 'native' | 'axios'

type TFetcherResponse<T extends TFetcherVariant> =
  T extends 'native' ? Response : AxiosResponse<unknown>;

type TFetcherWorker<T extends TFetcherVariant> =
  T extends 'axios' ? AxiosInstance : typeof fetch;
```

### THTTPMethod

```typescript
type THTTPMethod = TValueOf<typeof HTTP.Methods> | Uppercase<TValueOf<typeof HTTP.Methods>>;
// 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head' | 'options' | 'query'
// | 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'QUERY'
```

### ITCPSocketServerOptions

```typescript
interface ITCPSocketServerOptions<
  SocketServerOptions extends ServerOpts = ServerOpts,
  SocketServerType extends SocketServer = SocketServer,
  SocketClientType extends SocketClient = SocketClient,
> {
  scope?: string;
  identifier: string;

  serverOptions: Partial<SocketServerOptions>;
  listenOptions: Partial<ListenOptions>;
  authenticateOptions: { required: boolean; duration?: IDuration };

  extraEvents?: Record<
    string,
    (opts: { id: string; socket: SocketClientType; args: unknown }) => TValueOrPromise<void>
  >;

  createServerFn: (
    options: Partial<SocketServerOptions>,
    connectionListener: (socket: SocketClientType) => void,
  ) => SocketServerType;

  onServerReady?: (opts: { server: SocketServerType }) => void;
  onClientConnected?: (opts: { id: string; socket: SocketClientType }) => void;
  onClientData?: (opts: { id: string; socket: SocketClientType; data: Buffer | string }) => void;
  onClientClose?: (opts: { id: string; socket: SocketClientType }) => void;
  onClientError?: (opts: { id: string; socket: SocketClientType; error: Error }) => void;
  onServerError?: (opts: { server: SocketServerType; error: Error }) => void;
}
```

`onServerError` fires when the underlying `net`/`tls` server emits `'error'` - for example `EADDRINUSE` from a port already in use. Without this listener, the event is unhandled and takes the whole process down with it.

### INetworkTCPClientProps

```typescript
interface INetworkTCPClientProps<
  SocketClientOptions extends PlainConnectionOptions | TlsConnectionOptions,
  SocketClientType extends PlainSocketClient | TLSSocketClient,
> {
  identifier: string;
  scope?: string;
  options: SocketClientOptions;
  reconnect?: boolean;
  maxRetry?: number;
  encoding?: BufferEncoding;
  createClientFn: (
    options: SocketClientOptions,
    connectionListener?: () => void,
  ) => SocketClientType;
  onConnected?: (opts: { client: SocketClientType }) => TValueOrPromise<void>;
  onData?: (opts: { identifier: string; message: string | Buffer }) => TValueOrPromise<void>;
  onClosed?: (opts: { client: SocketClientType }) => void;
  onError?: (error: unknown) => void;
}
```

### INetworkUdpClientProps

```typescript
interface INetworkUdpClientProps {
  identifier: string;
  host?: string;
  port: number;
  reuseAddr?: boolean;
  multicastAddress?: {
    groups?: Array<string>;
    interface?: string;
  };
  onConnected?: (opts: { identifier: string; host?: string; port: number }) => void;
  onData?: (opts: {
    identifier: string;
    message: string | Buffer;
    remoteInfo: dgram.RemoteInfo;
  }) => void;
  onClosed?: (opts: { identifier: string; host?: string; port: number }) => void;
  onError?: (opts: { identifier: string; host?: string; port: number; error: Error }) => void;
  onBind?: (opts: {
    identifier: string;
    socket: dgram.Socket;
    host?: string;
    port: number;
    reuseAddr?: boolean;
    multicastAddress?: { groups?: Array<string>; interface?: string };
  }) => TValueOrPromise<void>;
}
```

---

## URL Safety

The guard for a url your application did not choose - a webhook target, an avatar link, an import source. Without it a request can be steered at `169.254.169.254` and the cloud credentials behind it.

It ships as part of the network module, so the root barrel carries it:

```typescript
import { URLPolicy, URLGuard, URLSchemes, URLSafetyDefaults } from '@venizia/ignis-helpers';
import type { IURLSafetyPolicy, TTrustedOrigin } from '@venizia/ignis-helpers';
import { URLFetchError } from '@venizia/ignis-helpers';
```

### Two halves, split on purpose

| Class | Needs | Decides |
|---|---|---|
| `URLPolicy` | nothing but string and number work | The shape of a url: scheme, trusted origins, and a literal IP address |
| `URLGuard` | `node:dns` | What a hostname resolves to, and the per-call vetting a fetcher runs: resolve, check every address, pin, re-check each redirect hop |

`URLPolicy` is re-exported from the browser-pure `@venizia/ignis-helpers/core` subpath. It never imports `guard.ts`, and `make purity` fails the build if that changes. `URLGuard` stays out of `/core`.

The split has a consequence you must know: a hostname that **resolves** to a private address passes `URLPolicy` on purpose. Only `URLGuard` catches that. Call `URLPolicy` alone only where DNS does not exist.

### IURLSafetyPolicy

Passed as `guard` on a fetcher call or in the fetcher's `defaults`. Every field is per call. An application that must reach plain `http` on one route says so at that call site, rather than weakening a constant for everyone.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `allowedSchemes` | `string[]` | `['https:']` | The schemes a guarded call will speak. `file:` and `gopher:` are the classic pivots, and neither is reachable |
| `allowPrivateAddress` | `boolean` | `false` | Turning it on in a path that takes user input re-opens the hole this guard exists to close |
| `hosts` | `{ trusted: TTrustedOrigin[]; strict?: boolean }` | - | Origins you trust, and whether to trust nothing else (see [Trusted origins](#trusted-origins)) |
| `maxRedirects` | `number` | `3` | Hops allowed. Each one is re-checked. `0` returns the 3xx as a `URLFetchError` |
| `timeout` | `IDuration` | 10 seconds | A slow host holds a worker slot for exactly this long |
| `maxSize` | `ISize` | `URLSafetyDefaults.MAX_SIZE`, `{ value: 10, unit: SizeUnits.MEGABYTE }` | The read stops and cancels the moment the body crosses it |
| `proxy` | `string` | - | `http://host:port` of a proxy the guarded request goes through |

`proxy`: the address check still runs, but the connection is NOT pinned, because the proxy resolves the name. The environment proxy is never used.

`timeout` takes an `IDuration`, not a number of milliseconds. `URLSafetyDefaults` holds the raw values: `ALLOWED_SCHEMES`, `ALLOW_PRIVATE_ADDRESS`, `MAX_REDIRECTS`, `TIMEOUT` (an `IDuration`, 10 seconds), `MAX_SIZE`. `URLSchemes` holds `HTTP` (`'http:'`) and `HTTPS` (`'https:'`), with the trailing colon that `URL.protocol` returns.

### URLPolicy

| Method | Signature | Does |
|---|---|---|
| `assertSafeURL` | `(opts: { url: string; policy?: IURLSafetyPolicy }): URL` | Parses and checks the url. Returns the parsed `URL`, or throws |
| `resolveTrustedOrigins` | `(opts: { scope: string; trusted?: unknown; label?: string }): ReadonlySet<string>` | Validates a list of trusted origins and returns it as a set; throws a configuration error naming the bad entry |
| `isMetadataAddress` | `(opts: { address: string }): boolean` | `true` for a cloud metadata address (`169.254.0.0/16`, `100.100.100.200`, `fd00:ec2::254`, `fe80::/10`) |
| `isLoopbackHost` | `(opts: { hostname: string }): boolean` | `true` for `localhost`, `127.0.0.0/8` and `::1`, as the URL parser writes them |
| `isNonPublicAddress` | `(opts: { address: string }): boolean` | `true` for any address an untrusted url must never reach. Takes an IP literal only: a domain name answers `true` |
| `readHostAddress` | `(opts: { hostname: string }): string` | Strips the brackets off an IPv6 literal - `[::1]` becomes `::1` |

`assertSafeURL` checks, in this order: a malformed url (refused); a url that carries a username or a password (always, no policy flag; an empty `https://@host/` has none and passes); the policy's `hosts` (a leftover `allowedHosts` or an invalid trusted entry throws a configuration error); a trusted origin, which returns here; `hosts.strict`, which refuses any other origin; a scheme outside `allowedSchemes`; and a literal address that is not public.

`isNonPublicAddress` fails closed. An address it cannot parse counts as non-public, because a guard that fails open on a string it does not understand is not a guard. It covers loopback, the private v4 ranges, carrier-grade NAT, link-local (`169.254.0.0/16`, the metadata address), benchmarking, multicast, and the v6 equivalents. It also unwraps both spellings of an IPv4-mapped v6 address, because `new URL` rewrites `::ffff:169.254.169.254` into the hex form and a dotted-quad check alone would read green.

An IPv6 literal is expanded to its eight 16-bit groups before it is classified, so `::1`, `0:0:0:0:0:0:0:1` and `0000:0000:0000:0000:0000:0000:0000:0001` get one answer. An address that carries an IPv4 one is judged by the IPv4 rules: v4-mapped (`::ffff:0:0/96`), v4-compatible (`::a.b.c.d`), NAT64 (`64:ff9b::/96`, so `64:ff9b::a9fe:a9fe` is the metadata address) and 6to4 (`2002::/16`). Multicast (`ff00::/8`), site-local (`fec0::/10`), documentation (`2001:db8::/32`, `3fff::/20`), the IETF protocol assignments `2001::/23` (Teredo among them), discard (`100::/64`), SRv6 (`5f00::/16`), the rest of `64:ff9b::/32` and the reserved `::/8` are non-public. IPv4 text must be canonical dotted decimal: `0177.0.0.1` (octal to some parsers) and `1e2.0.0.1` answer `true`. A url is canonicalised by `new URL` first, so this matters to a caller that passes a raw string. A string longer than 45 characters is not an IPv6 address and answers `true` at once.

### URLGuard

| Method | Signature | Does |
|---|---|---|
| `assertPublicHost` | `(opts: { hostname: string; policy? }): Promise<void>` | Resolves the host and rejects if **any** address is non-public |
| `assertReachableURL` | `(opts: { url: string; policy? }): Promise<URL>` | Both halves, in the order they must run: shape, then network |
| `resolvePublicAddresses` | `(opts: { hostname: string; trusted?; policy?; signal? }): Promise<string[]>` | The vetted addresses of a host |

`assertPublicHost` checks every resolved address, not the first. A host can publish one public A record beside an internal one. Called on their own, these only check: the address can change before your own connect, so send through a fetcher with `guard`.

### URLBuilder

`URLBuilder.join({ baseURL, paths, scope, origin? })` returns the `URL` of a request and is the one place a base and path segments are joined: `BaseNetworkRequest.getRequestURL` and the connectors' `HTTPDataSource` both use it.

| Method | Does |
|---|---|
| `join` | Checks the base and the paths, joins them, resolves a relative base (`/api`) against `origin` (the page's, by default) and refuses a result that leaves the base's origin or path |
| `assertBase` | The base is absolute or a path from the origin, and carries no `?` or `#` |
| `assertPaths` | No path is a dot segment, hides one (`%2e%2e`, `.%2e`, a trailing space, a `?` or `#` after the dots), or carries a backslash, `%5c` or a control character |
| `toText` | `baseURL` (no trailing slash) and each path with one leading slash |

A `?` or `#` inside a path segment is not escaped: it starts the query or the fragment, as it always did (use `params` for a query, or `%3F` and `%23` for the characters themselves). A `%` that is not an escape (`100%`) is written `%25`; a valid escape (`%20`) is left alone. A double slash (`a//b`) is not refused: it cannot leave the base.

`HTTPResponseReader.readText({ response, maxSize? })` turns a `Response` into text, the one way every reader does it: `''` for a 204, an empty body or no body, and the read fails at `maxSize`. The fetchers' schema path uses it too.

`URLGuard` is also what you hand a fetcher as `guardEngine` (`createRoute`). The name `UrlIngest` is gone, with `fetchGuarded`, `readCappedBody` and `capStream`: the fetchers do that work now, and `BodyLimit` holds the body cap.

### Guarded fetching

Pass `guard` to a call, or set it in the fetcher's `defaults`, and give the fetcher the engine:

```typescript
import { NativeFetcher, SizeUnits, URLGuard } from '@venizia/ignis-helpers';

const fetcher = new NativeFetcher({ name: 'webhooks', guardEngine: URLGuard });

const response = await fetcher.post({
  url: customerWebhookUrl,
  body: event,
  headers: { 'x-signature': signature },
  guard: { maxRedirects: 0 },
  maxSize: { value: 2, unit: SizeUnits.MEGABYTE },
  timeout: { value: 5, unit: DurationUnits.SECOND },
  retry: { maxAttempts: 3 },
});
```

Per attempt the guard resolves the host, checks every answer, and the request connects to those addresses and no other, so a DNS answer that changes after the check (DNS rebinding) is never looked up again. The `Host` header and, for https, the TLS server name stay the url's own: the certificate is still verified for the name you asked for. A `Host` in `headers` is ignored.

Redirects are walked by hand, so every hop is checked and pinned again. A 301 or 302 on a POST, and a 303, become a GET without the body. A 307 or 308 repeats the request; with a body it is refused when it leaves the origin, so a signed payload is never replayed to a host a redirect chose. When a hop changes origin, every caller header is dropped except `accept`, `accept-language` and `user-agent`. Running out of hops is the "Too many redirects" refusal. A request that may already have reached the server (a reset after the body went out) is not repeated on the next vetted address unless it is a GET or HEAD, so a webhook is not delivered twice; a refused connection does move on.

`timeout` is per attempt; `retry.maxTotal` is the total budget. A guard in `defaults` can be replaced by a call's own policy, never removed. A call with `guard` and no `guardEngine` fails with an error that says what to pass, and sends nothing.

Both fetchers can guard. The Axios fetcher connects through a per-exchange agent whose `lookup` answers only the vetted addresses; an option outside the allowlist is refused with a guard, and so is `guard.proxy` (use `NativeFetcher`). A guarded call always caps the body it reads: `maxSize` defaults to the policy's 10 MB.

To store what comes back without buffering it, `fetcher.get({ url, guard, maxSize })` returns a response whose body fails the moment it crosses `maxSize`; pipe `response.body` onward.

> [!WARNING]
> `policy.proxy` sends the request through a proxy you chose, which resolves the name itself: the address check still runs, the connection is not pinned. The environment's `HTTP_PROXY` / `HTTPS_PROXY` is ignored on a pinned connection, so it cannot undo the pin.

### Trusted origins

`hosts` names the origins your application trusts. It is the one setting for "this internal service is allowed" and for "nothing but these".

```typescript
// An internal service, reached on purpose. Every other url keeps the full guard.
await fetcher.get({
  url: 'http://vault.corp.local:8200/v1/secret',
  guard: { hosts: { trusted: ['http://vault.corp.local:8200'] } },
});

// Only the CDN, nothing else.
const policy = { hosts: { trusted: ['https://cdn.example.com' as const], strict: true } };
```

- **Exact origins.** An entry is scheme, host and a non-default port, written as `new URL(entry).origin` writes it. Another port, scheme or host is another origin.
- **Passes whatever it resolves to.** A trusted origin is reached even when it resolves to a private address. The request still connects to the addresses that were checked.
- **Trust is entered only through a trusted hop.** A trusted origin passes as a private target when the first url is trusted, or when every hop before it was trusted (trusted to trusted). Once a hop is not trusted, every later hop gets the full guard: a public url cannot redirect into a trusted internal origin, and a trusted metadata literal is not reachable that way. Each hop is judged again and pinned to the addresses that were checked; a redirect from a trusted origin to an untrusted private address is refused on that hop.
- **`strict: true`.** Only trusted origins pass; a public origin that is not listed is refused before any request. It needs at least one trusted origin.
- **`allowedSchemes`.** Applies to urls that are not trusted. A trusted origin carries its own scheme.
- **Metadata addresses.** `169.254.169.254` and its kin open only when the trusted origin's host IS that IP literal. A trusted host name that resolves to one is refused.
- **Credentials.** A url with a username or a password is refused even on a trusted origin.

An entry that is not exactly an origin - a path, a trailing slash, credentials, upper case, a default port (`:443`), a wildcard, an odd IP spelling such as `http://2130706433` - throws a configuration error naming the entry. It is never ignored.

`allowedHosts` was removed. A policy that still carries it throws, because dropping it would widen "only these hosts" to "any public host".

### A typed error for an answer you did not get

Any status outside 2xx, and a redirect that was not followed, raise a `URLFetchError<RS>` (`RS` is the raw response type):

| Field | Meaning |
|---|---|
| `status` | The status the upstream answered with |
| `url` | The url you asked for |
| `headers` | The response headers |
| `response` | The upstream's answer, with the first 64 KiB (`URLFetchError.MAX_BODY_BYTES`) of its body still readable |
| `location` | The raw `Location` header of a redirect, when it had one |

`statusCode` (the status this server answers with) stays 400. `URLFetchError.is(error)` narrows an error.

```typescript
try {
  await fetcher.get({ url, guard: { maxRedirects: 0 } });
} catch (error) {
  if (URLFetchError.is(error) && error.status === 302) {
    return error.location; // the redirect target, for you to judge
  }

  if (URLFetchError.is(error) && error.status === 404) {
    return null;
  }

  throw error;
}
```

With `maxRedirects: 0` the first 3xx is that error and nothing is followed. A `Location` that is not a url raises it too, instead of a bare `TypeError`. With a positive `maxRedirects`, running out of hops is still the "Too many redirects" refusal.

### Cancelling a request

`signal` joins the one deadline: an abort by the caller rejects with the caller's own reason (`signal.reason`, an `AbortError` by default), the deadline with a `TimeoutError`. Tell them apart by `error.name`, or by `signal.aborted`. An already aborted signal rejects before any lookup.

```typescript
const controller = new AbortController();
const response = await fetcher.get({ url, guard: policy, signal: controller.signal });
```

### Telling a refusal from a retryable failure

A refusal carries `core.url_safety.url_refused` (`URLSafetyErrors.URL_REFUSED`), except a body over the cap: that one carries `core.url_safety.body_too_large` (`URLSafetyErrors.BODY_TOO_LARGE`, status 413). `URLPolicy.isRefusedError({ error })` is true for both; `URLSafetyRefusal.isBodyTooLarge({ error })` tells the oversized body from a refused address.

A refused url is refused forever. A bad scheme, a non-public address, an origin outside a strict trusted list, a malformed url, too many hops, an oversized body - retrying any of those repeats the same rejection and turns your retry loop into a repeat scanner. Drop the work instead.

A timeout, a DNS failure, or a 5xx answers `false`. Those are worth another attempt, and the fetcher raises them without a refusal code (a 4xx or 5xx as a [`URLFetchError`](#a-typed-error-for-an-answer-you-did-not-get)). The fetcher's own `retry` already applies this rule: it never retries a guard refusal.

```typescript
await fetcher.get({ url: userSuppliedUrl, guard: {}, retry: { maxAttempts: 3 } });
```

## See also

- [Network overview](/extensions/helpers/network/) - introduction and the most common tasks
