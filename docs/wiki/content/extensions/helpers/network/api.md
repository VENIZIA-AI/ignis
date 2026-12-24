---
title: Network Reference
description: API reference for IGNIS HTTP fetchers, URL safety (SSRF guard), URL/query/response utilities, TCP/TLS sockets, and UDP sockets.
difficulty: intermediate
---

# Network Reference

API reference for HTTP fetchers, URL/query/response utilities, SSRF URL safety, TCP/TLS sockets, and UDP sockets. For guided examples, see the [Network overview](/extensions/helpers/network/).

## Imports and browser support

| Entry point | Runtime | Exports |
|---|---|---|
| `@venizia/ignis-helpers` | Server (Bun / Node) | Native HTTP classes, `URLPolicy`, `URLGuard`, `URLSafetyRefusal`, `URLBuilder`, `QueryString`, `BodyLimit`, `HTTPResponseReader`, `Cancellation`, TCP/TLS classes, `NetworkUdpClient` |
| `@venizia/ignis-helpers/core` | Browser and server | Browser-pure subset: `BaseNetworkRequest`, `AbstractNetworkFetchableHelper`, `NativeFetcher`, `NativeFetchNetworkRequest`, `BodyLimit`, `FetchSchemaError`, `HTTPResponseReader`, `FetchRequestContext`, `HTTPBody`, `HTTPHeader`, `HTTPStatus`, `HTTPRedirect`, `HTTPRetry`, `URLPolicy`, `URLFetchError`, `URLSafetyErrors`, `URLSafetyDefaults`, `URLSchemes`, `QueryString`, `QueryStringSeparators`, `QueryStringNullishModes`, `QueryStringNestedModes`, `URLBuilder`, `Cancellation` |
| `@venizia/ignis-helpers/axios` | Server (Bun / Node) | `AxiosFetcher`, `AxiosNetworkRequest`, `IAxiosRequestOptions`, `IAxiosNetworkRequestOptions` (optional peer `axios` `^1.21.1`) |

`@venizia/ignis` re-exports helper types only; import runtime classes from `@venizia/ignis-helpers` or its sub-paths.

## HTTP clients

### BaseNetworkRequest

Extends `BaseHelper`, holds a `baseURL`, and delegates to an `IFetchable` fetcher.

| Constructor option | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Used as both `scope` and `identifier` for `BaseHelper` logging |
| `baseURL` | `string` | `''` | Base URL prepended by `getRequestURL()` |
| `fetcher` | `IFetchable` | required | Underlying fetcher instance |

| Method | Signature | Behavior |
|---|---|---|
| `getRequestURL` | `(opts: { baseURL?: string; paths: string[] }): string` | Joins `opts.baseURL ?? this.baseURL` and `paths` via `URLBuilder.join()`. Throws 500 if resolved base is empty (explicit `''` does not fall back) or has `?`/`#`; throws 400 on dot segments, backslashes, or control characters |
| `getRequestPath` | `(opts: { paths: string[] }): string` | Joins `paths` via `URLBuilder.toText()`, prefixing each with `/`; empty array returns `''` |
| `getNetworkService` | `(): IFetchable` | Returns the underlying fetcher |
| `getWorker` | `(): TFetcherWorker<T>` | Returns `typeof fetch` or `AxiosInstance` |

### IFetchable and IRequestOptions

Both fetchers expose `send`, `get`, `post`, `put`, `patch`, `delete`, `query`, `getVariant()`, and `getWorker()`.

- Without `schema`, calls return `Promise<Response>` (`NativeFetcher`) or `Promise<AxiosResponse<unknown>>` (`AxiosFetcher`).
- With `schema: S` (`z.ZodType`), calls return `Promise<IFetchParsed<z.infer<S>, RS>>`: `{ data, status, headers, response }`.
- `query` sends HTTP `QUERY` (safe request with a body). `HTTP.Methods` tokens are lowercase for route definitions; both fetchers accept either case and uppercase `method` right before wire dispatch.

Per-call `IRequestOptions` override fetcher `defaults` (`headers` merge per header):

| Option | Type | Default | Description |
|---|---|---|---|
| `url` | `string` | required | Absolute URL, or path relative to fetcher `baseURL` |
| `method` | `THTTPMethod \| string` | `'get'` | HTTP method; uppercased before dispatch |
| `params` | `Record<string, unknown>` | `undefined` | Appended to URL via `QueryString.toQueryString()` |
| `headers` | `THTTPHeaders` (`Headers \| [string, string][] \| Record<string, string \| number \| null \| undefined>`) | `undefined` | Merged over `defaults.headers`; `null`/`undefined` removes a default header |
| `body` | per fetcher | `undefined` | Request body; refused on `GET` or `HEAD` |
| `timeout` | `IDuration` | `undefined` | Per-attempt deadline. Precedence: call -> `guard.timeout` -> `defaults.timeout` -> 10 s (guarded only) |
| `signal` | `AbortSignal` | `undefined` | Caller abort signal composed with `timeout` via `Cancellation.any()`; rejects with `signal.reason` |
| `schema` | `z.ZodType` | `undefined` | Validates parsed JSON response body; mismatch throws `FetchSchemaError` |
| `acceptStatus` | `readonly number[] \| (status: number) => boolean` | 2xx only | List adds to 2xx; function replaces the check. Accepted statuses never retry |
| `retry` | `IHTTPRetryOptions` | `undefined` | Enables retries; replaces `defaults.retry` whole (`{ maxAttempts: 1 }` disables retry) |
| `guard` | `IURLSafetyPolicy` | `undefined` | Enables SSRF guard (`{}` applies safe defaults). Replaces `defaults.guard` but cannot disable it |
| `maxSize` | `ISize` | `undefined` | Max response body size. Precedence: call -> `guard.maxSize` -> `defaults.maxSize` -> 10 MB (guarded only) |
| `maxRedirects` | `number` | client default (`3` when guarded) | Manual redirect limit. `0` throws `URLFetchError` with `location` on 3xx (unless accepted) |

### Shared fetcher pipeline

`AbstractNetworkFetchableHelper` runs the shared pipeline for both fetchers. It does not extend `BaseHelper` (no `this.logger`).

| Base constructor option | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Client name for error messages and retry operations |
| `baseURL` | `string` | `undefined` | Base URL joined to relative call URLs via `URLBuilder.resolve()`; absolute URLs pass unchanged |
| `defaults` | `IFetcherDefaults` | `{}` | Default `{ timeout, headers, retry, maxSize, guard }` |
| `hooks` | `IFetcherHooks` | `{}` | Lifecycle hooks `{ onRequest, onResponse, onError }` |
| `guardEngine` | `IFetchGuard` | `undefined` | Pass `URLGuard`; calling with `guard` and no `guardEngine` throws 500 before sending |

Attempt order: `onRequest` -> guard vet and DNS pin -> exchange -> manual redirect loop -> `onResponse` -> `acceptStatus` -> `maxSize` and `schema`. Every retry repeats all steps so signatures and DNS answers stay fresh.

**Retry (`IHTTPRetryOptions`):** runs on `Retry.run`.

| Option | Type | Default | Description |
|---|---|---|---|
| `maxAttempts` | `number` | `3` | Total attempts including the initial send |
| `maxTotal` | `IDuration` | `undefined` | Total budget across all attempts and waits |
| `backoff` | `IRetryBackoffOptions` | `initialDelay`: 250 ms, `maxDelay`: 30 s | Delay growth strategy and cap (`RetryDefaults`) |
| `shouldRetry` | `(ctx: IRetryContext) => boolean \| Promise<boolean>` | built-in check | Overrides default retryable classification |
| `onRetry` | `(ctx: IRetryContext & { nextDelay: IDuration }) => void \| Promise<void>` | `undefined` | Called before each backoff wait |

Default retryable failures: network errors, per-attempt timeouts, 5xx, and 429. Never retried by default: other 4xx, 3xx, guard refusals, `FetchSchemaError`, and caller aborts. `Retry-After` (seconds or HTTP date) is honored on 429/503; a wait exceeding `backoff.maxDelay` or `maxTotal` stops retries and throws the last error (negative/malformed values are ignored). Non-replayable bodies (streams) fail before send when `maxAttempts > 1`; strings, typed arrays, `ArrayBuffer`, `Blob`, `URLSearchParams`, arrays, and plain objects are replayable on both fetchers, while standard `FormData` is replayable on `NativeFetcher` only.

**Hooks (`IFetcherHooks`):**

| Hook | Runs | Context | Notes |
|---|---|---|---|
| `onRequest` | Before every attempt | `FetchRequestContext` (`{ method, url, headers, attempt }`) | Frozen: `url`, `method`, `attempt` are read-only; `headers` is mutable |
| `onResponse` | After every exchange, before status/schema | `{ request, status, headers, duration }` (`IDuration` in ms) | Throwing releases body and fails the call |
| `onError` | Once with the final error | `{ request, error, attempt }` | Rethrows after hook finishes |

**Request logging:** pass `logger?: TFetcherLogger` (`Pick<ILogger, 'debug' | 'info'>`) as the second argument to any verb method to emit one `debug` line per attempt with URL, timeout, method, `headerNames` (no values), and body summary (`[body N chars]` or `[body]`). IGNIS's logger redacts URL credentials; custom loggers receive the raw URL.

### NativeFetcher and NativeFetchNetworkRequest

`NativeFetcher` accepts all base fetcher options plus:

| Option | Type | Default | Description |
|---|---|---|---|
| `defaultConfigs` | `TNativeRequestInit` (`Omit<RequestInit, 'body' \| 'headers' \| 'method' \| 'signal' \| 'redirect'>`) | `{}` | Extra `RequestInit` fields (`credentials`, `mode`, `cache`, etc.) |
| `fetch` | `TNativeFetchSender` | global `fetch` | Custom `(url, init) => Promise<Response>` sender |
| `queryString` | `IQueryStringOptions` | `{}` | Serialization options for `params` |
| `logger` | `TFetcherLogger` | `undefined` | Logs one `info` line at construction if provided |

- Strings, `ArrayBuffer`, typed arrays, `Blob`, `FormData`, `URLSearchParams`, and `ReadableStream` send raw; plain objects/arrays JSON-stringify; `null`/`undefined` send no body. For `FormData`, `URLSearchParams`, and `Blob`, a default `application/json; charset=utf-8` `content-type` is dropped unless explicitly set by the call.
- **Guarded allowlist:** with `guard`, only `credentials`, `mode`, `cache`, `referrer`, `referrerPolicy`, `integrity`, `keepalive`, and `priority` are accepted in `defaultConfigs` or per-call options. Any other key (`unix`, `proxy`, `tls`, `dispatcher`) throws. Use `guard.proxy` for proxied guarded calls.

`NativeFetchNetworkRequest` extends `BaseNetworkRequest<'native'>`, taking `{ name, networkOptions, defaults?, hooks?, guardEngine? }`. `networkOptions` accepts `RequestInit & { baseURL?: string; queryString?: IQueryStringOptions }` (`signal`, `body`, `method`, `redirect` are ignored). Defaults `headers['content-type']` to `'application/json; charset=utf-8'`; `defaults.headers` overrides `networkOptions.headers`.

### AxiosFetcher and AxiosNetworkRequest

Import from `@venizia/ignis-helpers/axios`. Axios runs with `validateStatus: () => true` so the pipeline owns status checks, redirects, and timeouts.

`AxiosFetcher` accepts all base fetcher options (`baseURL` falls back to `defaultConfigs.baseURL`) plus:

| Option | Type | Default | Description |
|---|---|---|---|
| `defaultConfigs` | `Omit<AxiosRequestConfig, 'data' \| 'validateStatus' \| 'allowAbsoluteUrls'>` | `{}` | Axios instance config |
| `logger` | `ILogger` | `undefined` | Logs one `info` line at construction if provided |
| `rejectUnauthorized` | `boolean` | `true` | TLS verification on the shared keep-alive `https.Agent` |

- **Refused call fields:** `data`, `validateStatus`, `paramsSerializer`, `baseURL`, and `allowAbsoluteUrls` throw at runtime on calls.
- **Agents and cap:** unguarded HTTPS uses a shared keep-alive `https.Agent` (caller `httpsAgent` wins). `maxSize` maps to `maxContentLength` and overflows convert to `URLSafetyErrors.BODY_TOO_LARGE` (`413`).
- **Guarded calls:** build a per-exchange non-keep-alive `http.Agent`/`https.Agent` with pinned `lookup`, destroyed in `finally`. Allowlist (plain data only, in `defaultConfigs` and per call): `withCredentials`, `responseType` (never `'stream'`), `responseEncoding`, `xsrfCookieName`, `xsrfHeaderName`, `withXSRFToken`, `maxContentLength`, `maxBodyLength`, `maxRate`, `decompress`, `transitional`, and `rejectUnauthorized` (never `false`). Functions, custom agents, `auth`, `baseURL`, `allowAbsoluteUrls`, and `guard.proxy` are refused; use `AxiosFetcher` without `baseURL` or `NativeFetcher`.

`AxiosNetworkRequest` extends `BaseNetworkRequest<'axios'>`, taking `{ name, networkOptions, defaults?, hooks?, guardEngine? }`. `networkOptions` defaults `withCredentials: true`, `headers['content-type']: 'application/json; charset=utf-8'`, and `timeout: { value: 1, unit: DurationUnits.MINUTE }`. `defaults.timeout` and `defaults.headers` override `networkOptions`.

## URL, query, response, and cancellation utilities

### URLBuilder

| Method | Signature | Behavior |
|---|---|---|
| `join` | `(opts: { baseURL: string; paths: readonly string[]; scope: string; origin?: string }): URL` | Validates base/paths, resolves relative base (`/api`) against `origin` or `location.origin` (500 on server without `origin`), asserts result stays under base origin and path |
| `resolve` | `(opts: { baseURL: string; url: string; scope: string }): string` | Returns absolute `url` unchanged; joins relative `url` via `join()`, keeping query/fragment |
| `assertBase` | `(opts: { baseURL: string; scope: string }): void` | Throws 500 if base is not absolute or `/`-prefixed, or contains `?`/`#` |
| `assertPaths` | `(opts: { paths: readonly string[]; scope: string }): void` | Throws 400 on dot segments (`.`, `..`, `%2e%2e`, trailing space), backslashes (`\`, `%5c`), or control chars |
| `assertUnderBase` | `(opts: { url: URL; baseURL: string; origin?: string; scope: string }): void` | Throws 400 if resolved URL escapes base origin or path |
| `toText` | `(opts: { baseURL: string; paths: readonly string[] }): string` | Joins base and `/`-prefixed paths; escapes stray `%` (not `%XX`) as `%25` before `?`/`#`, leaving `?`/`#` and `//` unchanged |
| `readLocationOrigin` | `(): string \| undefined` | Returns `globalThis.location.origin` when available |

### QueryString

`QueryString.toQueryString(opts)` serializes `params` without Node builtins (spaces encode as `%20`):

| Option | Type | Default | Description |
|---|---|---|---|
| `params` | `Record<string, unknown>` | required | Key-value pairs |
| `nullish` | `QueryStringNullishModes` (`'skip' \| 'empty'`) | `'skip'` | `'skip'` omits `null`/`undefined` (including in arrays); `'empty'` writes `key=` |
| `nested` | `QueryStringNestedModes` (`'drop' \| 'json'`) | `'drop'` | `'drop'` repeats array keys and empties objects; `'json'` encodes objects and arrays as one JSON parameter |

### BodyLimit and HTTPResponseReader

`BodyLimit` enforces byte limits on `Response` streams (default `maxSize`: 10 MB):

- `capStream({ source, maxSize? })`: wraps a `ReadableStream<Uint8Array>` to error with `BODY_TOO_LARGE` when bytes exceed `maxSize`.
- `readBytes({ response, maxSize? })` / `readText({ response, maxSize? })`: checks `Content-Length` first, then streams and cancels immediately on overflow.
- `readPrefix({ response, maxSize })`: reads at most `maxSize` bytes and cancels the rest without throwing.
- `readDeclaredLength({ headers })` / `refuse({ detail })`: reads `Content-Length` (`0` if absent/invalid) and creates `BODY_TOO_LARGE` (`413`).

`HTTPResponseReader` parses IGNIS server responses (`Response` input):

- `readText({ response, maxSize? })`: returns `''` on 204 or null body; applies `BodyLimit` when `maxSize` is set.
- `readBody({ response, context })` / `readJSON({ response, context })`: returns `null` on 204/empty; `readBody` parses JSON when `Content-Type` matches `/json/i` and returns text otherwise; invalid JSON throws 502.
- `readFile({ response })`: returns `{ blob, filename?, contentType? }`; throws `toApplicationError()` on non-2xx.
- `readErrorEnvelope({ body, rootKey? })` / `readError({ response, rootKey? })`: extracts `{ message, statusCode, normalized, requestId, extra, details }`.
- `toApplicationError({ response, context?, rootKey? })` / `fromFetchError({ error, context?, rootKey? })`: converts a failed response or `URLFetchError<Response>` into `ApplicationError`, chaining upstream `requestId` values in `extra.upstreamRequestIds`.
- `readExtra({ body, headers })`: unwraps `extra` when `x-response-extra` is present.
- `parseContentRange({ header })`: parses `records 0-24/137` or `records */137` into `{ skip?, total }`.
- `parseContentDisposition({ header })`: extracts `{ type?, filename? }`, preferring RFC 8187 `filename*` (`UTF-8`/`ISO-8859-1`) over quoted/bare `filename`.

### Cancellation

`Cancellation.any({ signals })` combines multiple `AbortSignal`s into one that aborts with the first aborted input's `reason`. Calls `AbortSignal.any` when present; falls back to listener forwarding on older runtimes (such as iOS before 17.4).

> [!WARNING] Listener retention without native AbortSignal.any
> Where `AbortSignal.any` is unavailable, listeners stay attached to every input until one aborts. Sharing one long-lived signal across many requests without a timeout retains those listeners until that signal aborts.

## URL Safety

SSRF protection for untrusted URLs, split into two halves:

| Class | Import from | Needs | Decides |
|---|---|---|---|
| `URLPolicy` | `@venizia/ignis-helpers` or `@venizia/ignis-helpers/core` | Pure string/number checks | Syntax, credentials, trusted origins, schemes, literal IP ranges |
| `URLGuard` | `@venizia/ignis-helpers` only | `node:dns/promises` | DNS resolution, all-address validation, per-hop address pinning |

Hostnames that resolve to private IPs pass `URLPolicy` by design (no DNS lookup). Use `URLPolicy` alone only where DNS does not exist.

### IURLSafetyPolicy

Passed as `guard` per call or in `defaults.guard`. Raw defaults live on `URLSafetyDefaults`; protocol constants live on `URLSchemes` (`HTTP: 'http:'`, `HTTPS: 'https:'`).

| Option | Type | Default | Description |
|---|---|---|---|
| `allowedSchemes` | `string[]` | `['https:']` | Permitted protocols (with trailing `:`) for non-trusted origins |
| `allowPrivateAddress` | `boolean` | `false` | Permits private IPs and skips DNS pinning; enabling on user input re-opens SSRF |
| `hosts` | `{ trusted: TTrustedOrigin[]; strict?: boolean }` | `undefined` | Exact trusted origins; `strict` (default `false`) rejects all unlisted origins |
| `maxRedirects` | `number` | `3` | Redirect hop cap; `0` throws `URLFetchError` on 3xx |
| `timeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | Per-attempt timeout |
| `maxSize` | `ISize` | `{ value: 10, unit: SizeUnits.MEGABYTE }` | Max response body size |
| `proxy` | `string` | `undefined` | `http://host:port` proxy (`NativeFetcher` only). `HTTP_PROXY`/`HTTPS_PROXY` are ignored on guarded calls |

> [!WARNING] Proxied guarded requests are not IP-pinned
> With `guard.proxy` set on `NativeFetcher`, DNS checks still run locally, but the proxy resolves and connects itself. Point `guard.proxy` only at a proxy that enforces its own internal-address blocklist.

### URLPolicy

| Method | Signature | Behavior |
|---|---|---|
| `assertSafeURL` | `(opts: { url: string; policy?: IURLSafetyPolicy; isTrustedAllowed?: boolean }): URL` | Checks in order: URL parse -> reject username/password -> validate `hosts` -> pass if trusted (`isTrustedAllowed` default `true`) -> reject if `strict` -> check `allowedSchemes` -> reject non-public literal IP |
| `resolveTrustedOrigins` | `(opts: { scope: string; trusted?: unknown; label?: string }): ReadonlySet<string>` | Validates exact `http`/`https` origins (`new URL(e).origin === e`; rejects paths, trailing slashes, credentials, uppercase, default ports, wildcards, `0.0.0.0`, `[::]`, port `0`) or throws 500 |
| `isTrustedOrigin` | `(opts: { origin: string; policy?: IURLSafetyPolicy }): boolean` | True if `origin` is in validated `policy.hosts.trusted` |
| `isLiteralHost` | `(opts: { hostname: string }): boolean` | True for IPv4 or IPv6 literals |
| `isMetadataAddress` | `(opts: { address: string }): boolean` | True for cloud metadata IPs (`169.254.0.0/16`, `100.100.100.200`, `fd00:ec2::254`, `fe80::/10`, and IPv6-embedded IPv4 forms) or unparseable input |
| `isLoopbackHost` | `(opts: { hostname: string }): boolean` | True for `localhost`, `127.0.0.0/8`, or `[::1]` |
| `isNonPublicAddress` | `(opts: { address: string }): boolean` | Fail-closed IP literal check (domain names, non-canonical IPv4 like `0177.0.0.1`, strings > 45 chars return `true`). Blocks loopback, private, CGNAT, link-local, metadata, multicast, benchmarking, reserved, and IPv6-embedded IPv4 (v4-mapped, v4-compatible, NAT64 `64:ff9b::/32`, 6to4 `2002::/16`) |
| `readHostAddress` | `(opts: { hostname: string }): string` | Strips IPv6 brackets (`[::1]` -> `::1`) |
| `isRefusedError` | `(opts: { error: unknown }): boolean` | Delegates to `URLSafetyRefusal.is()` (`URL_REFUSED` or `BODY_TOO_LARGE`) |

### URLGuard

| Method | Signature | Behavior |
|---|---|---|
| `createRoute` | `(opts: { policy: IURLSafetyPolicy }): IFetchGuardRoute` | Per-call route tracker used when passed as `guardEngine: URLGuard` |
| `resolvePublicAddresses` | `(opts: { hostname: string; trusted?: boolean; policy?: IURLSafetyPolicy; signal?: AbortSignal }): Promise<string[]>` | Resolves all DNS records (`all: true`) under `signal`; throws `URL_REFUSED` if empty or if any IP is disallowed |
| `assertPublicHost` | `(opts: { hostname: string; trusted?: boolean; policy?: IURLSafetyPolicy }): Promise<void>` | Rejects if any resolved address is disallowed |
| `assertReachableURL` | `(opts: { url: string; policy?: IURLSafetyPolicy }): Promise<URL>` | Runs `URLPolicy.assertSafeURL()` then `URLGuard.assertPublicHost()` |

> [!WARNING] Check-then-connect DNS rebinding race
> Calling `assertPublicHost()` or `assertReachableURL()` before opening a separate HTTP connection leaves a TOCTOU window where DNS can rebind to a private IP before connect. Always fetch untrusted URLs through `NativeFetcher` or `AxiosFetcher` with `guardEngine: URLGuard` and `guard`, which pins the connection to vetted addresses.

### Guarded fetching behavior

- **Pinning and failover:** each hop resolves once, checks every IP, and connects directly to vetted IPs (ignoring env proxies). `NativeFetcher` preserves `Host` (overriding caller `Host`) and TLS SNI `serverName`, and fails over across multiple addresses only on connect-phase errors (`ECONNREFUSED`, `ENETUNREACH`, `EHOSTUNREACH`, `EADDRNOTAVAIL`); non-`GET`/`HEAD` requests never fail over after connect. `AxiosFetcher` uses `pinnedLookup` and delegates connect/SNI/failover to `node:http`/`node:https`.
- **Manual redirects:** every 301/302/303/307/308 hop is re-checked and re-pinned. A 303, or 301/302 on `POST`, switches to `GET` without body/body headers. A 307/308 with a body throws `URL_REFUSED` if crossing origins or if non-replayable. Cross-origin hops drop all headers except `accept`, `accept-language`, and `user-agent`. Exceeding `maxRedirects` throws `URL_REFUSED`.
- **Trusted origins (`hosts`):** bypass `allowedSchemes` and private-IP checks while still pinning DNS and refusing URL credentials. Cloud metadata IPs open only when the trusted origin's host is that exact IP literal, never via hostname resolution. Trust holds only across consecutive trusted hops; once any hop is untrusted, later redirects to trusted origins receive full checks. Passing `allowedHosts` or `strict: true` with an empty `trusted` list throws a 500 configuration error.

### Errors and refusals

| Error / Code | Status | Retryable | Meaning |
|---|---|---|---|
| `URLFetchError<RS>` | `statusCode: 400` (`error.status` is upstream) | 429 and 5xx only | Non-accepted status (up to 64 KiB body readable on `NativeFetcher`), `maxRedirects: 0` 3xx (`error.location`), or invalid `Location`. Narrow with `URLFetchError.is(error)` |
| `FetchSchemaError` (`core.fetch.schema_mismatch`) | `502` | No | Invalid JSON or Zod mismatch; `error.issues` holds `{ path, code }` only. Narrow with `FetchSchemaError.is(error)` |
| `URLSafetyErrors.URL_REFUSED` (`core.url_safety.url_refused`) | `400` | No | Malformed URL, URL credentials, disallowed scheme, non-public IP, untrusted origin in strict mode, redirect violation, or too many hops |
| `URLSafetyErrors.BODY_TOO_LARGE` (`core.url_safety.body_too_large`) | `413` | No | Response body exceeded `maxSize`. Narrow with `URLSafetyRefusal.isBodyTooLarge({ error })` |

Empty credentials (`https://@host/`) pass `assertSafeURL`. Timeout rejects with `TimeoutError`, while a caller `AbortSignal` rejects with `signal.reason` (already-aborted signals fail before DNS lookup).

```typescript
import { HTTP, NativeFetcher, URLFetchError, URLGuard } from '@venizia/ignis-helpers';

const fetcher = new NativeFetcher({ name: 'preview', guardEngine: URLGuard });

async function inspectUrl(opts: { url: string }) {
  try {
    const response = await fetcher.get({ url: opts.url, guard: { maxRedirects: 0 } });
    return { status: response.status, location: undefined };
  } catch (error) {
    if (URLFetchError.is(error) && error.status === HTTP.ResultCodes.RS_3.Found) {
      return { status: error.status, location: error.location };
    }
    if (URLFetchError.is(error) && error.status === HTTP.ResultCodes.RS_4.NotFound) {
      return null;
    }
    throw error;
  }
}
```

## TCP and TLS sockets

### BaseNetworkTCPServer, NetworkTCPServer, and NetworkTLSTCPServer

`NetworkTCPServer` (`node:net`, hardcoded `scope: 'NetworkTCPServer'`) and `NetworkTLSTCPServer` (`node:tls`, hardcoded `scope: 'NetworkTLSTCPServer'`) extend `BaseNetworkTCPServer`, omit `createServerFn`, and expose `static newInstance(opts)`. Construction immediately calls `configure()` and starts listening.

| Option (`ITCPSocketServerOptions`) | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Server identifier |
| `scope` | `string` | `opts.identifier` (overridden by subclasses) | Logger scope |
| `serverOptions` | `Partial<net.ServerOpts \| tls.TlsOptions>` | required | Server options (TLS certs/keys for TLS) |
| `listenOptions` | `Partial<net.ListenOptions>` | required | Host, port, and listen options |
| `authenticateOptions` | `{ required: boolean; duration?: IDuration }` | required | When `required: true`, positive `duration` is required or constructor throws |
| `createServerFn` | `(opts, listener) => Server` | required on base | Pre-wired on concrete subclasses |
| `extraEvents` | `Record<string, (opts: { id, socket, args }) => void \| Promise<void>>` | `{}` | Extra per-socket events (run via `Execution.fireAndForget`) |
| `onServerReady` / `onServerError` | `(opts: { server, error? }) => void` | `undefined` | Server lifecycle hooks (`error` is always caught so the process does not crash) |
| `onClientConnected` / `onClientData` / `onClientClose` / `onClientError` | client callbacks | `undefined` | Per-socket hooks isolated by `invokeHook()` (throws are logged, not uncaught) |

`TCPClientStates` defines `UNAUTHORIZED` (`'unauthorized'`), `AUTHENTICATING` (`'authenticating'`), and `AUTHENTICATED` (`'authenticated'`). Each `ITCPSocketClient` stores a UUID v4 `id`, `socket`, `state`, `subscriptions: Set<string>`, and `storage: { connectedAt, authenticatedAt, authenticateTimeout?, [key]: unknown }`. Unauthenticated clients exceeding `authenticateOptions.duration` receive `'Unauthorized Client'` and `socket.end()`.

| Method | Signature | Behavior |
|---|---|---|
| `getClients` / `getClient` / `getServer` | `getClients()`, `getClient({ id })`, `getServer()` | Access the null-prototype client map or underlying server |
| `doAuthenticate` | `(opts: { id: string; state: TTCPClientState }): void` | Updates state; `AUTHENTICATED` sets `authenticatedAt` and clears kick-timer; other states set `authenticatedAt = null` |
| `emit` | `(opts: { clientId: string; payload: Buffer \| string }): void` | Writes to client socket; never throws (logs `error` if missing/not writable, `info` if empty) |
| `shutdown` | `(): Promise<void>` | Clears all auth timers, destroys all sockets, clears `clients`, awaits `server.close()`. Idempotent; safe if never bound |

### BaseNetworkTCPClient, NetworkTCPClient, and NetworkTLSTCPClient

`NetworkTCPClient` (`node:net`, `scope: 'NetworkTCPClient'`) and `NetworkTLSTCPClient` (`node:tls`, `scope: 'NetworkTLSTCPClient'`) extend `BaseNetworkTCPClient`, omit `createClientFn`, and expose `static newInstance(opts)`. Construction does not auto-connect.

| Option (`INetworkTCPClientProps`) | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Client identifier |
| `scope` | `string` | `opts.identifier` (overridden by subclasses) | Logger scope |
| `options` | `net.TcpSocketConnectOpts \| tls.ConnectionOptions` | required | Connection options (redacted via `Redact.secrets()` in internal logs) |
| `reconnect` | `boolean` | `false` | Enables fixed 5000 ms reconnect in default `handleError` |
| `maxRetry` | `number` | `5` | Max reconnect attempts (positive integer; `0` or negative disables reconnect) |
| `encoding` | `BufferEncoding` | `undefined` | Applies `socket.setEncoding()` so `onData` receives strings |
| `createClientFn` | `(opts, listener?) => Socket` | required on base | Pre-wired on concrete subclasses |
| `onConnected` / `onData` / `onClosed` / `onError` | lifecycle callbacks | `handleConnected` / `handleData` / `handleClosed` / `handleError` | Default `handleConnected` resets reconnect count; custom `onError` replaces `handleError` and skips built-in reconnect |

| Method | Signature | Behavior |
|---|---|---|
| `connect` | `(opts: { resetReconnectCounter: boolean }): void` | No-op if connected or `options` empty; destroys stale socket, connects, registers listeners, sets encoding |
| `disconnect` | `(): void` | Destroys socket, clears reconnect timer, sets `client = null` |
| `forceReconnect` | `(): void` | Calls `disconnect()` then `connect({ resetReconnectCounter: true })` |
| `isConnected` / `getClient` | `(): Socket \| null \| undefined` | `isConnected()` is truthy when `client` exists and `readyState !== 'closed'` |
| `emit` | `(opts: { payload: Buffer \| string }): void` | Writes payload; logs and returns if uninitialized or empty |

## UDP sockets

### NetworkUdpClient

Extends `BaseHelper` (`scope: 'NetworkUdpClient'`). Wraps a `node:dgram` `udp4` socket; call `connect()` to bind (`NetworkUdpClient.newInstance(opts)` accepts the same object; its options interface is not exported).

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Client identifier |
| `port` | `number` | required | Non-negative integer (`0` requests an ephemeral OS port; invalid values log and skip bind) |
| `host` | `string` | `undefined` | Bind address |
| `reuseAddr` | `boolean` | `undefined` | Passed to `dgram.createSocket({ type: 'udp4', reuseAddr })` |
| `multicastAddress` | `{ groups?: string[]; interface?: string }` | `undefined` | Logged on connect/close and passed to `onBind` |
| `onConnected` / `onData` / `onClosed` / `onError` | socket callbacks | `handleConnected` / `handleData` / `handleClosed` / `handleError` | Isolated by `invokeHook()` |
| `onBind` | `(opts: { identifier, socket, host?, port, reuseAddr?, multicastAddress? }) => void \| Promise<void>` | `undefined` | Runs after bind via `Execution.fireAndForget`; call `socket.addMembership()` here |

Methods: `connect()`, `disconnect()`, `isConnected()`, `getClient()`.

## See also

- [Network overview](/extensions/helpers/network/) - guided examples and transport selection
