# Request Tracker

Need to trace a slow or failing request across log lines without writing timing code in every controller? `RequestTrackerComponent` attaches `RequestSpyMiddleware` to every request automatically, stamping each incoming and outgoing log entry with the request ID, client IP, method, path, and duration.

> [!IMPORTANT] Registered automatically
> `BaseApplication` registers `RequestTrackerComponent` during startup. You do not need to call `this.component(RequestTrackerComponent)`.

## What it logs

Every request produces an incoming (`=>`) and outgoing (`<=`) line under the `SpyMW` logger scope (HTTP method padded to 8 characters):

```text
[SpyMW] [<request-id>][127.0.0.1][=>] GET      /hello | query: {} | body: null
[SpyMW] [<request-id>][127.0.0.1][<=] GET      /hello | Took: 1.23 (ms)
```

Outside recognized development environments - including when `NODE_ENV` is unset - the body field is omitted:

```text
[SpyMW] [<request-id>][127.0.0.1][=>] GET      /hello | query: {}
[SpyMW] [<request-id>][127.0.0.1][<=] GET      /hello | Took: 1.23 (ms)
```

Read the same request ID inside any handler or middleware to correlate your own logs with `[SpyMW]` and error handler output:

```typescript
const requestId = context.get('requestId');
```

## Security and body-parsing rules

- **Body logging fails closed.** `RequestSpyMiddleware` checks `Environment.ambient` once at construction and logs request bodies only when `NODE_ENV` is in `EnvironmentNames.DEVELOPMENT_ENVS` (`local`, `debug`, `development`, `dev`, `sit`). Every other value (`staging`, `uat`, `production`, an unrecognized name, or unset `NODE_ENV`) omits bodies.
- **Query strings are logged in every environment.** Only `code` and `state` (case-insensitive OAuth callback parameters) are replaced with `REDACTED` by this middleware. Never place access tokens, API keys, or personal data in query strings.
- **Outside development, only JSON bodies are pre-parsed.** In development, `parseBody` runs for every non-streamed request. Outside development, `parseBody` runs only when `Content-Type` includes `application/json` so malformed JSON returns `400 core.request.body_malformed` (`Malformed Body Payload`).
- **Streamed routes stay untouched.** Routes marked as streamed via `BodyLimits.isStreamed(context)` are never read by the spy (logged as `<read by the route>` in development; skipped elsewhere).
- **Use `RequestReader.readForm` for custom form handlers.** Because form bodies are not pre-parsed outside development, calling `context.req.formData()` directly in custom code throws a raw `TypeError` (500) on malformed input. Call `RequestReader.readForm({ req: context.req })` from `@venizia/ignis-helpers/core` instead so malformed input returns `400 core.request.body_malformed`.

## Client IP resolution

IP resolution is best-effort and never blocks a request:

| Priority | Source | Notes |
|---|---|---|
| 1 | `getConnInfo(context)` (`@hono/bun`) | Native Bun connection info; logs one warning if unavailable |
| 2 | `x-real-ip` header | Set by a reverse proxy |
| 3 | `x-forwarded-for` header | Standard proxy chain header |
| 4 | `'unknown'` | Fallback when none of the above resolve |

> [!WARNING] Proxy headers are spoofable
> `x-real-ip` and `x-forwarded-for` can be forged by clients unless your reverse proxy strips and overwrites them. Treat the logged client IP as a diagnostic hint, never as a security boundary.

## Reference

Import from `@venizia/ignis`: `RequestTrackerComponent`, `RequestSpyMiddleware`.

- **Options:** None.
- **Binding key:** `RequestTrackerComponent.REQUEST_TRACKER_MW_BINDING_KEY` (`middlewares.RequestSpyMiddleware`, singleton `IProvider<MiddlewareHandler>`). Do not unbind or replace this key, or boot fails with `Invalid middleware to init request tracker`.
- **Request ID source:** `RESTApplication` installs `requestId()` before components run, using IGNIS's `RequestIdGenerator`.

### `RequestSpyMiddleware.parseBody` outcomes

Public method `parseBody(opts: { req: TContext['req'] }): Promise<unknown>` (outside development, called automatically only for `application/json`):

| Condition | Result |
|---|---|
| Missing `Content-Type`, `Content-Length: 0`, or no body stream | `null` |
| `Content-Type` includes `application/json` | `req.json()` |
| `Content-Type` includes `multipart/form-data` or `application/x-www-form-urlencoded` | `req.parseBody()` |
| `Content-Type` equals `application/octet-stream` | Raw `req.raw.body` stream |
| `Content-Type` starts with `text/` | Cloned text (or cached `req.text()` if already read) |
| Any other `Content-Type` | `'<N bytes, content-type>'` without reading the body |
| Parse error | Throws `400` (`RequestErrors.BODY_MALFORMED`, `'Malformed Body Payload'`) |

## See also

- [Middlewares](/references/base/middlewares) - Default middleware stack
- [Request Utility](/references/utilities/request) - Safe form reading with `RequestReader`
- [Logger Helper](/extensions/helpers/logger/) - Configuring log output and redaction
