---
title: Middlewares Reference
description: Technical reference for built-in middlewares, CORS, body limits, error handling, request spy, and custom middleware
difficulty: intermediate
---

# Middlewares Reference

Technical reference for IGNIS built-in middlewares, installed automatically during `initialize()`.

## Quick Reference

| Middleware / Helper | Exported from `@venizia/ignis` | Purpose |
| --- | --- | --- |
| `RequestFrameMiddleware` | Yes | Opens a scoped execution frame for every request. |
| `Cors` | No (configured via `configs.middlewares.cors`) | Installs Hono `cors()` from `configs.middlewares.cors`. |
| `BodyLimits` | Yes | Enforces the default 5 MiB limit and per-route overrides (`BodyLimits.route`, `BodyLimits.stream`). |
| `notFoundLogger` | Yes | Logs final unrouted `404` responses at `warn` level. |
| `notFoundHandler` | Yes | Returns JSON `404` for unmatched routes. |
| `AppErrorMiddleware` | No (`BaseAppErrorMiddleware` is exported) | Global `onError` handler (Zod, Postgres SQLSTATE, generic). |
| `RequestSpyMiddleware` | No (`REQUEST_ID_KEY` is exported) | Request/response access log and dev-only body logging. |
| `EmojiFaviconMiddleware` | Yes | Serves an emoji SVG on `/favicon.ico`. |

## Default Registration Order

`BaseApplication.registerDefaultMiddlewares()` installs `RequestFrameMiddleware`, calls `RESTApplication.registerDefaultMiddlewares()`, then registers `RequestTrackerComponent` and `EmojiFaviconMiddleware`:

1. `RequestFrameMiddleware.create()` on both `server` and `rootRouter` (every request runs inside its own scoped execution frame).
2. `Cors.register()` when `configs.middlewares.cors` is configured and `enable !== false` (runs first so early `413`/`400` responses still carry CORS headers).
3. `requestId()` using `this.generateRequestId()`.
4. `BodyLimits` limiter (default 5 MiB unless `configs.middlewares.bodyLimit` overrides or sets `enable: false`).
5. `notFoundLogger({ logger: this.logger })` (installed ahead of `methodNotAllowed` so a `405` logs once, not as a `404` and a `405`).
6. Hono `methodNotAllowed` (returns `405` with `Allow` header via `getError()`).
7. `server.onError(...)` with `AppErrorMiddleware` (or `BaseAppErrorMiddleware` on kernel-only hosts).
8. `server.notFound(notFoundHandler())`.
9. `RequestTrackerComponent` (`RequestSpyMiddleware`, reading the request ID installed in step 3).
10. `EmojiFaviconMiddleware.create({ icon: this.configs.favicon ?? '🔥' })`.

> [!NOTE]
> `cors` and `bodyLimit` are the only keys `IMiddlewareConfigs` reads automatically. Because `IMiddlewareConfigs` declares an index signature (`[extra: string | symbol]: unknown`), an extra key such as `middlewares: { csrf: { ... } }` compiles without error and is never read - the application looks protected and is not. Install other Hono middlewares (such as CSRF, compression, or IP restriction) inside `setupMiddlewares()`.

## Set `configs.middlewares` in the Constructor

`registerDefaultMiddlewares()` reads `configs.middlewares` **before** `staticConfigure()` runs. Always pass `cors` and `bodyLimit` through the constructor `config`. Modifying `bodyLimit` in `staticConfigure()` or `preConfigure()` throws at boot (`assertBodyLimitUnchanged`), whereas a late `cors` assignment does not throw and is silently ignored because it is read too late to take effect.

```typescript
const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: {
      cors: { origin: ['https://app.example.com'] },
    },
  },
});
```

## CORS (`configs.middlewares.cors`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `origin` | `string \| string[] \| ((origin, context) => string \| null)` | required | Allowed origin(s) or wildcard pattern(s). Boot fails if empty or if `credentials: true` is combined with bare `'*'`. |
| `enable` | `boolean` | `true` | Only `false` disables CORS. |
| `path` | `string` | `'*'` | Path pattern where CORS applies. |
| `allowMethods`, `allowHeaders`, `exposeHeaders`, `credentials` | Hono `cors()` options | Hono defaults | Passed through to Hono's `cors()`; keys you leave unset keep Hono's defaults. |
| `maxAge` | `IDuration` (`{ value, unit }`, such as `{ value: 1, unit: DurationUnits.DAY }`) | Hono default | How long a browser may cache the preflight answer. Converted to whole seconds. |

To let a browser read the request ID, list `HTTP.Headers.REQUEST_TRACING_ID` (`x-request-id`) in `exposeHeaders`. Preflight `OPTIONS` requests return `204` before the body limit runs. Without CORS headers on early framework `413` or `400` responses, browsers report a network error instead of a readable HTTP status.

> [!NOTE]
> A `cors()` added manually in `setupMiddlewares()` still works, but it runs after the framework's early exits so those responses carry no CORS headers. Move the policy into `configs.middlewares.cors`.

### Wildcard Origins

`Cors.matchOriginPattern` supports subdomain wildcards (`https://*.example.com`) and port wildcards (`http://localhost:*`, `https://*.example.com:*`):

| Request `Origin` | `https://*.example.com` |
| --- | --- |
| `https://app.example.com`, `https://a.b.example.com` | matches |
| `https://example.com` (apex) | no (list separately) |
| `https://evilexample.com`, `https://example.com.evil.net` | no |
| `http://app.example.com` | no (scheme must match) |
| `https://app.example.com:8443` | no (port must match; write `https://*.example.com:8443` for that port, or `https://*.example.com:*` for any) |

| Request `Origin` | `http://localhost:*` |
| --- | --- |
| `http://localhost`, `http://localhost:3000`, `http://localhost:65535` | matches |
| `https://localhost:3000` | no |
| `http://localhost.evil.com:3000`, `http://sub.localhost:3000` | no |
| `http://localhost:abc`, `http://localhost:0`, `http://localhost:3000@evil.com` | no (port must be `1`-`65535`) |

The `*` of a subdomain wildcard stands for the whole leftmost host label and nothing else. Hosts must be lowercase, subdomain wildcards need at least two labels after `*.`, and IPv6 hosts are not supported. Invalid patterns (such as `https://*`, `https://*.com`, `https://app*.example.com`, `http://*:*`, `http://local*:*`, or `*.example.com` without a scheme) refuse to boot. Matching origins are echoed back, so `credentials: true` is allowed with valid patterns.

> [!WARNING]
> `http://localhost:*` allows any page on any port on the visitor's machine to call your API. Use it for development only.

## Body limit (`configs.middlewares.bodyLimit`)

When unset, every route gets a default limit of **5 MiB** (`BodyLimits.DEFAULT_MAX_SIZE`). A configured `bodyLimit` replaces that default; `enable: false` removes it.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `maxSize` | `ISize` | `BodyLimits.DEFAULT_MAX_SIZE` (5 MiB) when unset | Ceiling size. Non-finite, negative, or unknown unit throws at boot. |
| `enable` | `boolean` | `true` | Only `false` disables the limit (fail-closed). |
| `path` | `string` | all paths | Limits only matching paths when set. |
| `onError` | `(context: Context) => Response \| Promise<Response>` | throws `RequestErrors.BODY_TOO_LARGE` (`413`) | Custom over-limit handler. |

When `path` is set, only routes under that path are limited - the 5 MiB default is replaced, not added, so other paths become unlimited.

```typescript
import { SizeUnits } from '@venizia/ignis-helpers/common';

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: {
      bodyLimit: { enable: true, maxSize: { value: 10, unit: SizeUnits.MEGABYTE } },
    },
  },
});
```

### Per-Route Limits and Streaming

- **`BodyLimits.route({ maxSize })`**: put it in the route's `middleware` (`configs: { ...routeConfig, middleware: [BodyLimits.route({ maxSize: { value: 50, unit: SizeUnits.MEGABYTE } })] }`). The default limit steps aside for that route and this one answers instead, larger or smaller, for a declared length or a chunked body. `maxSize` is a fixed `ISize` or a function `(context) => ISize | Promise<ISize>`. A dynamic resolver runs once per request before the body is read; if it throws, its error is returned and the body is not read; a value that is not a valid size is a `500`. Exceeding the limit returns `413` with code `core.request.body_too_large`.
- **`BodyLimits.stream()`**: also goes in the route's `middleware`. It opts out of the default limit and prevents `RequestSpyMiddleware` from buffering the body. The route must enforce its own bounds (gRPC routes use it and bound each message with `limits.maxMessageSize`). Like `BodyLimits.route`, the marker applies to every handler matched on the request, so another route matching the same path loses the default limit too.
- Raise `configs.server.maxRequestBodySize` to at least your largest route limit; Bun's default (128 MiB) rejects first without an IGNIS JSON envelope.

> [!WARNING]
> Static-asset upload routes (see [the upload route](/extensions/components/static-asset/api)) enforce `serverUpload.maxSize` early on declared `Content-Length` and also apply a route body limit (`maxFiles` files of `maxSize` plus multipart framing) for chunked uploads. Raise `configs.server.maxRequestBodySize` above the largest limit, or Bun's 128 MiB default returns `413` first with no IGNIS envelope and no `core.request.body_too_large` code. A streaming route is held to the 5 MiB default unless given `BodyLimits.route`, `BodyLimits.stream()`, or `enable: false`.

## Method Not Allowed and Form Body Reader

- **Method not allowed (`405`).** Always installed by `RESTApplication.registerDefaultMiddlewares()` with no disable switch. A path that exists only under another method answers `405` with an `Allow` header, thrown through `getError()` so clients receive the standard JSON error envelope. A path no route serves stays `404`.
- **Form body reader.** For routes declaring `multipart/form-data` or `application/x-www-form-urlencoded`, `AbstractRESTController.buildRouteMiddlewares()` appends `FormBodyMiddleware.read` last before validation: `authenticate -> authorize -> application middleware -> (static-asset maxSize guard) -> FormBodyMiddleware.read -> validator`. It reads and caches the form via `RequestReader.readForm`; malformed forms return `400 core.request.body_malformed`. Neither `FormBodyMiddleware.hasFormBody` nor `FormBodyMiddleware.read` is exported from `@venizia/ignis`.

> [!WARNING]
> Custom middleware reading a form body ahead of the route validator must also call `RequestReader.readForm({ req: context.req })` so the stream is cached (see [Request Utility](/references/utilities/request#notes)).

## `AppErrorMiddleware` and `BaseAppErrorMiddleware`

Global Hono `onError` handler implementing `IProvider<ErrorHandler>`. `AppErrorMiddleware` extends browser-pure `BaseAppErrorMiddleware` to supply `Environment.ambient`, `ErrorPrettier.format`, and native gRPC URL formatting (`grpc://<host><path>`).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `logger` | `ILogger` | own scoped logger | Logger used for error output. |
| `rootKey` | `string` | `undefined` | Wraps error responses under `{ [rootKey]: payload }`. |
| `intentionalStackFrames` | `number` | `5` | Stack frames kept for deliberate `getError()` throws. |
| `unexpectedStackFrames` | `number` | `10` | Stack frames kept for unexpected throws. |
| `environment` | `() => string \| undefined` | `() => Environment.ambient` | Read per request to determine production mode. |
| `formatError` | `TErrorLogFormatter` | `ErrorPrettier.format` | Formats thrown errors for log lines (must never throw). |

### Log Level

Each failed request is logged once:

| Failure | Level |
| --- | --- |
| Error sets `logLevel` | That level |
| `401`, `403`, `404`, or `405` thrown with `getError` or `HTTPException` | `warn` |
| Any other error (including 5xx or third-party errors) | `error` |

Alerts that count `error` lines for refused requests must count `warn` lines too, or set `logLevel: 'error'` at the throw site.

### Error Handling Logic

#### 1. ZodError (Validation Errors)

Returns HTTP `422`. Picks the first issue carrying a non-empty `params.code` (falling back to `issues[0]`). `message` is that issue's message. `normalized.code` uses `params.code` or the raw Zod code. If `error.message` cannot be parsed as an issue array, `message` is `ValidationError` and `normalized.code` is `core.system_error`. `normalized.args` is always `{}`. Full issue details stay under `details.cause`.

```typescript
z.string().refine(isEmail, {
  message: 'Invalid email address',
  params: { code: 'user.email.invalid' },
});
```

#### 2. PostgreSQL Constraint Violations

SQLSTATE classes `22` (data exception), `23` (integrity constraint), and `44` (`WITH CHECK OPTION`) return HTTP `400`. Known codes use a specific message; others fall back to `"Invalid database request"`.

| SQLSTATE | `normalized.code` (`DatabaseErrorCodes`) |
| --- | --- |
| `22001` | `core.database.string_too_long` |
| `22003` | `core.database.numeric_out_of_range` |
| `22P02` | `core.database.invalid_text_representation` |
| `23502` | `core.database.not_null_violation` |
| `23503` | `core.database.foreign_key_violation` |
| `23505` | `core.database.unique_violation` |
| `23514` | `core.database.check_violation` |
| Any other class `22` | `core.database.invalid_input` |
| Any other class `23`, or class `44` | `core.database.constraint_violation` |

Compare with `DatabaseErrorCodes` from `@venizia/ignis`. The code names no table, column, or value. A typed error you throw with the driver error as `cause` keeps your own code.

Class `23` messages: `23505` (unique), `23503` (foreign key), `23502` (not null), `23514` (check), `23P01` (exclusion), `23000` (integrity), `23001` (restrict).

Class `22` messages: `22000` (data exception), `22001` (string too long), `22003` (numeric range), `22004` (null not allowed), `22007` (datetime format), `22008` (datetime overflow), `22009` (tz displacement), `22011` (substring), `22012` (division by zero), `22023` (invalid parameter), `22025` (invalid escape), `22026` (length mismatch), `22030` (duplicate JSON key), `22032` (invalid JSON), `22P01` (floating-point), `22P02` (invalid text), `22P03` (invalid binary), `22P05` (untranslatable char).

Class `44` message: `44000` (`WITH CHECK OPTION` violation).

Use `PostgresErrors.find({ error })` to inspect driver errors through `cause` chains. It returns an `IPostgresError` (`code`, and `constraint`, `table`, `column`, `schema`, `detail`, `message` when the server sent them), or `undefined` when the chain holds no Postgres error (it follows up to `PostgresErrors.MAX_DEPTH = 10` hops; safe against cycles and Proxies; normalizes node-postgres, postgres-js, and PGlite fields). The outermost error whose `code` is a 5-character SQLSTATE (digits and uppercase letters) wins; non-SQLSTATE codes such as `ECONNRESET` or numbers are skipped:

```typescript
import { PostgresErrorCodes, PostgresErrors } from '@venizia/ignis';

try {
  await userRepository.create({ data });
} catch (error) {
  const pgError = PostgresErrors.find({ error });

  if (pgError?.code === PostgresErrorCodes.UNIQUE_VIOLATION) {
    // pgError.constraint, pgError.table, pgError.column, pgError.schema, pgError.detail
  }

  throw error;
}
```

> [!TIP]
> SQLSTATE class `40` (`40001` serialization failure, `40P01` deadlock) returns HTTP `409 Conflict` with `CoreErrorCodes.DATABASE_CONFLICT` (`"database.conflict"`) and `"The request conflicted with a concurrent operation; please retry."`. Classes such as `42`, `53`, `0A`, `25`, and `28` remain HTTP `500`.

> [!WARNING]
> In production, `Detail:`, `Table:`, and `Constraint:` lines are stripped from messages, and `details.stack`/`details.cause` are omitted. Codes outside classes `22`, `23`, and `44` (such as `42703` undefined column) and connection failures return a generic `"Internal Server Error"` so SQL, schema names, and host/port never leak. Only `local`, `debug`, `development`, `dev`, and `sit` count as non-production (`EnvironmentNames.DEVELOPMENT_ENVS`, fail-closed).

#### 3. Generic Errors

Uses integer `statusCode` (`400`-`599`), otherwise HTTP `500`. In production, a 5xx keeps its status and `normalized.code`, replacing `message` with `"Internal Server Error"` and emptying `args`. Hono `HTTPException` reads `.status`: 4xx keeps its status and message; 5xx is sanitized as unexpected `500`. Values wrapped by `ApplicationError.fromUnknown` carry an internal unexpected-error marker so their message is also sanitized in production.

### Response Format

```json
{
  "message": "Error message",
  "statusCode": 500,
  "normalized": {
    "text": "Error message",
    "code": "core.system_error",
    "args": {}
  },
  "requestId": "abc-123",
  "details": {
    "url": "http://localhost:3000/users",
    "path": "/users",
    "stack": "...(non-production only)",
    "cause": "...(non-production only)"
  }
}
```

`details.stack` and `details.cause` appear only in a development environment (see the production warning above). Only deliberate `getError({ extra })` throws include `extra`. There is no top-level `messageCode`; read `normalized.code`.

## `notFoundHandler` and `notFoundLogger`

- `notFoundHandler()`: sets internal `ignis.unrouted` flag and returns JSON `404` (`{ message: 'URL NOT FOUND', statusCode: 404, requestId, path, url }`). Does not log.
- `notFoundLogger({ logger? })`: logs final unrouted `404` responses at `warn` level (`logger` defaults to `console`). Install it before any middleware that can replace a `404` (such as a `405`), so one request leaves one log line. An unrouted path is a client mistake, not a server fault, so error-level alerts do not fire on it.

## `RequestSpyMiddleware`

Registered automatically via `RequestTrackerComponent` (not exported from `@venizia/ignis`; `REQUEST_ID_KEY` is exported). Implements `IProvider<MiddlewareHandler>`; the component binds it as a singleton provider under `middlewares.RequestSpyMiddleware` and installs no `requestId()` of its own. To read the request ID in a handler, use `context.get(REQUEST_ID_KEY)` or the literal `'requestId'`.

| Ambient `NODE_ENV` | Body Logged |
| --- | --- |
| `local`, `debug`, `development`, `dev`, `sit` | yes |
| `uat`, `alpha`, `beta`, `staging`, `production`, other, or unset | no |

> [!WARNING]
> Body logging uses a fail-closed allow-list (`EnvironmentNames.DEVELOPMENT_ENVS`). The environment is read once in the constructor (unlike `AppErrorMiddleware`, which reads it per request). Log redaction only masks secret-shaped keys, so personal data such as `nationalId`, `cardNumber`, and `ssn` would be written verbatim outside development.

- Always logs a `[requestId][clientIp][=>]` line (method, path, query; plus body in development) and a `[<=]` line with the time taken.
- Masks OAuth callback query parameters `code` and `state`.
- Outside development, parses only `application/json` bodies (so malformed JSON still returns `400 core.request.body_malformed`).
- `parseBody` handling in development:

| Content-Type | Match | Behavior |
| --- | --- | --- |
| `application/json` | substring | `req.json()` |
| `multipart/form-data`, `application/x-www-form-urlencoded` | substring | `req.parseBody()` |
| `application/octet-stream` | exact | returns `req.raw.body` stream without draining |
| `text/*` | prefix | `req.raw.clone().text()` (or cached `req.text()` if already read) |
| Other | - | not read; returns `<N bytes, content-type>` |

- Client IP resolves from connection info, falling back to `x-real-ip`, `x-forwarded-for`, then `'unknown'` (never throws).
- `parseBody()` returns `null` when `Content-Type` is absent, `Content-Length` is `'0'`, or `req.raw.body` is absent. Only an explicit `'0'` short-circuits so chunked requests without `Content-Length` are not skipped. The spy never drains a body a handler streams on (such as an upload proxy).

## `EmojiFaviconMiddleware`

Serves an SVG favicon on `/favicon.ico` with `content-type: image/svg+xml`. Registered automatically with `configs.favicon ?? '🔥'`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `icon` | `string` | required (`'🔥'` when registered by `BaseApplication`) | Emoji character rendered inside the SVG. |

## Middleware Configuration via `IApplicationConfigs`

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `configs.favicon` | `string` | `'🔥'` | Emoji icon for `EmojiFaviconMiddleware.create()`. |
| `configs.error` | `{ rootKey?: string; environment?: string }` | `undefined` | `rootKey` wraps error responses. `environment` names the ambient environment for a host with none to read (a browser Worker); `BaseApplication` does not read it and uses `NODE_ENV`. |
| `configs.middlewares` | `{ cors?; bodyLimit? }` | `bodyLimit` 5 MiB | Framework-installed middleware options (read before `staticConfigure()`). |

## Custom Middlewares

Register additional Hono middlewares inside `setupMiddlewares()` using `defineMiddleware` from `hono/handler`:

```typescript
import type { MiddlewareHandler } from 'hono';
import { defineMiddleware } from 'hono/handler';

export const timingMiddleware = (): MiddlewareHandler => {
  return defineMiddleware(async (context, next) => {
    const start = performance.now();
    await next();
    context.header('x-elapsed-ms', (performance.now() - start).toFixed(2));
  });
};
```

`setupMiddlewares()` runs after `initialize()` and before the server starts, so these middlewares run after the defaults. For middlewares needing DI or scoped logging, implement `IProvider<MiddlewareHandler>`, register with `.toProvider(MyMiddleware).setScope(BindingScopes.SINGLETON)`, and resolve via `this.get({ key })` inside `setupMiddlewares()`: `get()` returns the `MiddlewareHandler` that `value()` produced.

## Performance Considerations

- `RequestSpyMiddleware` runs on every request (JSON parsing only outside development); for extreme traffic, consider sampling or external log aggregation.
- `AppErrorMiddleware` logs every failed request; pair high-volume error paths with sampling or external aggregation.

## See Also

- [Application Reference](./application.md) - Boot lifecycle and `setupMiddlewares()`
- [Providers Reference](./providers.md) - `IProvider` and `BaseProvider`
- [Components Reference](./components.md) - `RequestTrackerComponent`
- [REST Controllers Reference](./controllers.md) - Route middleware execution order
- [Application Guide](/guides/core-concepts/application/) - Configuring and starting an application
- [Hono Middleware Documentation](https://hono.dev/docs/guides/middleware)
