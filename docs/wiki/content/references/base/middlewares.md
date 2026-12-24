---
title: Middlewares Reference
description: Technical reference for built-in middlewares, CORS, body limits, error handling, request spy, and custom middleware
difficulty: intermediate
---

# Middlewares Reference

Technical reference for IGNIS built-in middlewares, installed automatically during `initialize()`.

## Built-in Middlewares

| Middleware / Helper | Exported from `@venizia/ignis` | Purpose |
| --- | --- | --- |
| `RequestFrameMiddleware` | Yes | Opens a scoped execution frame for every request. |
| `Cors` | No (`configs.middlewares.cors`) | Installs Hono `cors()`. |
| `BodyLimits` | Yes | Default 5 MiB limit and per-route overrides (`BodyLimits.route`, `BodyLimits.stream`). |
| `notFoundLogger` | Yes | Logs final unrouted `404` responses at `warn` level. |
| `notFoundHandler` | Yes | Returns JSON `404` for unmatched routes. |
| `AppErrorMiddleware` | No (`BaseAppErrorMiddleware` is exported) | Global `onError` handler (Zod, Postgres SQLSTATE, generic). |
| `RequestSpyMiddleware` | No (`REQUEST_ID_KEY` is exported) | Access log and development-only body logging. |
| `EmojiFaviconMiddleware` | Yes | Serves an emoji SVG on `/favicon.ico`. |

Registration order: `RequestFrameMiddleware` (on `server` and `rootRouter`) -> `Cors` -> `requestId()` -> `BodyLimits` -> `notFoundLogger` -> `methodNotAllowed` (`405`) -> `server.onError(AppErrorMiddleware)` -> `server.notFound(notFoundHandler())` -> `RequestTrackerComponent` (`RequestSpyMiddleware`) -> `EmojiFaviconMiddleware` (`configs.favicon ?? '🔥'`).

> [!WARNING] Unknown middleware keys and constructor timing
> `cors` and `bodyLimit` are the only `IMiddlewareConfigs` keys read automatically. Because of the index signature, an unknown key such as `middlewares: { csrf: ... }` compiles and is **silently ignored**. Always pass `configs.middlewares` in the constructor: mutating `bodyLimit` in `staticConfigure()` or `preConfigure()` throws, whereas a late `cors` assignment is **silently ignored**.

## CORS (`configs.middlewares.cors`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `origin` | `string \| string[] \| ((origin, context) => string \| null)` | required | Allowed origin(s) or wildcard pattern(s). Boot fails if empty or if `credentials: true` is paired with bare `'*'`. |
| `enable` | `boolean` | `true` | Only `false` disables CORS. |
| `path` | `string` | `'*'` | Path pattern where CORS applies. |
| `allowMethods`, `allowHeaders`, `exposeHeaders`, `credentials` | Hono `cors()` options | Hono defaults | Passed through to Hono's `cors()`. |
| `maxAge` | `IDuration` | Hono default | Preflight cache duration (whole seconds). |

Add `HTTP.Headers.REQUEST_TRACING_ID` (`x-request-id`) to `exposeHeaders` so browsers can read it. `Cors.matchOriginPattern` supports subdomain wildcards (`https://*.example.com`, excluding apex and requiring lowercase with >= 2 labels after `*.`) and port wildcards (`http://localhost:*`, port `1`-`65535`). IPv6 wildcards and invalid patterns refuse to boot.

> [!WARNING] Port wildcard risk
> `http://localhost:*` allows any page on any port on the visitor's machine to call your API. Use it for development only.

## Body limit (`configs.middlewares.bodyLimit`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `maxSize` | `ISize` | `BodyLimits.DEFAULT_MAX_SIZE` (5 MiB) | Ceiling size. Invalid or negative sizes throw at boot. |
| `enable` | `boolean` | `true` | Only `false` disables the limit. |
| `path` | `string` | all paths | Replaces the default globally: paths outside `path` become **unlimited**. |
| `onError` | `(context: Context) => Response \| Promise<Response>` | throws `RequestErrors.BODY_TOO_LARGE` (`413`) | Custom over-limit handler. |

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

- **`BodyLimits.route({ maxSize, onError? })`**: per-route middleware replacing the default limit (`maxSize` may be a fixed `ISize` or `(context) => ISize | Promise<ISize>`). Exceeding the limit returns `413 core.request.body_too_large`.
- **`BodyLimits.stream()`**: per-route marker opting out of the default limit and preventing `RequestSpyMiddleware` from buffering the body; the route must enforce its own bound. Both markers affect every handler matching that path.

> [!WARNING] Host body cap
> Raise `configs.server.maxRequestBodySize` above your largest route limit, or Bun's default (128 MiB) returns `413` first without an IGNIS JSON envelope or `core.request.body_too_large`.

## Method Not Allowed and Form Body Reader

- **`methodNotAllowed` (`405`)**: always installed with no disable switch. A path served only by another method returns `405` with an `Allow` header in the standard error envelope.
- **`FormBodyMiddleware.read`**: appended last before validation on routes declaring `multipart/form-data` or `application/x-www-form-urlencoded` (not exported). Malformed forms return `400 core.request.body_malformed`.

> [!WARNING] Custom form-body middleware
> Middleware reading a form body ahead of validation must call `RequestReader.readForm({ req: context.req })` so the stream is cached.

## `AppErrorMiddleware` and `BaseAppErrorMiddleware`

Global `onError` handler. `AppErrorMiddleware` extends browser-pure `BaseAppErrorMiddleware` with `Environment.ambient`, `ErrorPrettier.format`, and native gRPC URL formatting. For the full response JSON shape, precedence order, `ZodError` handling, generic `5xx` sanitization, environment boundary, and log levels, see [Error Shapes](/extensions/helpers/error/shapes).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `logger` | `ILogger` | own scoped logger | Error logger. |
| `rootKey` | `string` | `undefined` | Wraps error responses under `{ [rootKey]: payload }`. |
| `intentionalStackFrames` | `number` | `5` | Stack frames kept for deliberate `getError()` throws. |
| `unexpectedStackFrames` | `number` | `10` | Stack frames kept for unexpected throws. |
| `environment` | `() => string \| undefined` | `() => Environment.ambient` | Read per request to determine production mode. |
| `formatError` | `TErrorLogFormatter` | `ErrorPrettier.format` | Formats thrown errors for logs (must never throw). |

### PostgreSQL constraint violations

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

Use `PostgresErrors.find({ error })` (walks up to `MAX_DEPTH = 10` `cause` hops; cycle- and Proxy-safe; normalizes node-postgres, postgres-js, and PGlite fields). The outermost error with a 5-character SQLSTATE code wins.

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

SQLSTATE class `40` (`40001` serialization failure, `40P01` deadlock) returns HTTP `409 Conflict` with `"The request conflicted with a concurrent operation; please retry."`. Classes outside `22`, `23`, `40`, and `44` remain HTTP `500`.

> [!WARNING] Production database error stripping
> In production (any environment outside `local`, `debug`, `development`, `dev`, `sit`), `Detail:`, `Table:`, and `Constraint:` lines are stripped and `details.stack`/`details.cause` are omitted. See [Error Shapes](/extensions/helpers/error/shapes#environment-boundary-fail-closed).

## `notFoundHandler` and `notFoundLogger`

- `notFoundHandler()`: marks `ignis.unrouted` and returns JSON `404` (`{ message: 'URL NOT FOUND', statusCode: 404, requestId, path, url }`). Does not log.
- `notFoundLogger({ logger? })`: logs final unrouted `404` responses at `warn` level (`logger` defaults to `console`; pass `{}` when omitting `logger`). Installed ahead of `methodNotAllowed` so a `405` logs once.

## `RequestSpyMiddleware`

Registered via `RequestTrackerComponent` under `middlewares.RequestSpyMiddleware`. Read the request ID via `context.get(REQUEST_ID_KEY)` (`'requestId'`).

- Logs `[requestId][clientIp][=>]` and `[<=]` timing lines; masks OAuth query params `code` and `state`.
- Client IP comes from connection info (`@hono/bun`), falling back to `x-real-ip`, `x-forwarded-for`, then `'unknown'`.
- Parses and logs bodies **only** in `EnvironmentNames.DEVELOPMENT_ENVS` (`local`, `debug`, `development`, `dev`, `sit`); outside development, parses only `application/json` (for malformed-JSON `400 core.request.body_malformed`). Never drains streamed bodies.

> [!WARNING] Body logging and redaction
> `RequestSpyMiddleware` reads `NODE_ENV` once in its constructor (fail-closed). Log redaction masks only secret-shaped keys, not personal data such as `nationalId`, `cardNumber`, or `ssn`.

## `EmojiFaviconMiddleware` and Config Keys

- `EmojiFaviconMiddleware.create({ icon })`: serves an SVG favicon on `/favicon.ico` (`configs.favicon ?? '🔥'`).
- `configs.error`: `{ rootKey?: string; environment?: string }` (`BaseApplication` reads `NODE_ENV` and ignores `environment`).

## Custom Middlewares

Register Hono middlewares in `setupMiddlewares()` (they run after built-in defaults):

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

For DI or scoped logging, implement `IProvider<MiddlewareHandler>`, bind with `.toProvider(MyMiddleware).setScope(BindingScopes.SINGLETON)`, and resolve via `this.get({ key })`.

## See also

- [Error Shapes](/extensions/helpers/error/shapes)
- [Application Reference](./application.md)
- [REST Controllers Reference](./controllers.md)
