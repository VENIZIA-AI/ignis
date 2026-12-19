---
title: Middlewares Reference
description: Technical reference for built-in middlewares in IGNIS
difficulty: intermediate
lastUpdated: 2026-06-14
---

# Middlewares Reference

IGNIS provides built-in middleware functions and a provider-based middleware class for handling common HTTP concerns: error handling, request logging, 404 responses, and favicon serving. These are registered automatically by `BaseApplication` during startup - you do not import or wire them manually.

**Files:**
- `packages/core-server/src/middlewares/app-error/app-error.middleware.ts`
- `packages/kernel/src/middlewares/app-error/app-error.middleware.ts`
- `packages/kernel/src/middlewares/not-found/not-found.middleware.ts`
- `packages/core-server/src/middlewares/request-spy/request-spy.middleware.ts`
- `packages/kernel/src/middlewares/emoji-favicon/emoji-favicon.middleware.ts`
- `packages/kernel/src/middlewares/form-body/form-body.middleware.ts`
- `packages/kernel/src/applications/rest.ts`
- `packages/kernel/src/middlewares/common/errors.ts`

## Prerequisites

Before reading this document, you should understand:
- [Hono middleware](https://hono.dev/docs/guides/middleware) basics
- [Application lifecycle](./application.md)
- [Providers](./providers.md) - `RequestSpyMiddleware` implements `IProvider`

## Quick Reference

| Middleware | Type | Exported from `@venizia/ignis` | Purpose |
|-----------|------|-------------------------------|---------|
| `AppErrorMiddleware` | `IProvider<ErrorHandler>` | no (its parent `BaseAppErrorMiddleware` is) | Global error handler (Zod, DB constraints, generic) |
| `notFoundHandler` | `NotFoundHandler` | yes | JSON 404 response for unknown routes |
| `RequestSpyMiddleware` | `IProvider<MiddlewareHandler>` | no | Request/response logging with timing |
| `EmojiFaviconMiddleware.create` | `MiddlewareHandler` | yes | Serves an emoji as SVG favicon |

## Default Registration Order

`BaseApplication.registerDefaultMiddlewares()` registers middleware in this order during `initialize()`:

```typescript
protected async registerDefaultMiddlewares() {
  const server = this.getServer();

  // First of all, from BaseApplication: the request frame. Everything that follows runs inside it.
  server.use(RequestFrameMiddleware.create());
  // The root router too, for a request sent straight to it. Through the server it keeps the frame above.
  this.getRootRouter().use(RequestFrameMiddleware.create());

  // The kernel's five, from RESTApplication.registerDefaultMiddlewares():
  // 0. CORS - first of all, so a 413 or a 400 the framework answers itself still carries the
  // headers. Only when configs.middlewares.cors is set and enable !== false.
  if (corsOptions && corsOptions.enable !== false) {
    server.use(path ?? '*', cors({ origin, allowMethods, allowHeaders, maxAge, credentials, exposeHeaders }));
  }

  // 1. Request id
  server.use(requestId({ generator: () => this.generateRequestId() }));

  // 2. Body limit - 5 MiB when configs.middlewares.bodyLimit is unset, and unless enable === false.
  // Ahead of every middleware a host adds after this one, the request spy included.
  // A route with its own limit (BodyLimits.route) is held to that one instead.
  if (bodyLimitOptions && bodyLimitOptions.enable !== false) {
    server.use(limiter);
  }

  // 3. Global error handler
  server.onError(new AppErrorMiddleware({ logger, rootKey }).value());

  // 4. Not-found handler
  server.notFound(notFoundHandler());

  // Then what only a listening server adds:
  // 5. RequestTrackerComponent (RequestSpyMiddleware; the requestId it reads is already installed)
  this.component(RequestTrackerComponent);

  // 6. Emoji favicon
  server.use(EmojiFaviconMiddleware.create({ icon: this.configs.favicon ?? '🔥' }));
}
```

Steps 0 to 4 live on the kernel's `RESTApplication`, so a browser Worker answers with the same
envelope. `BaseApplication` mounts the request frame, calls `super.registerDefaultMiddlewares()`, then adds steps 5 and 6.

> [!NOTE]
> `configs.middlewares.cors` and `configs.middlewares.bodyLimit` are the `IMiddlewareConfigs` keys the framework installs by itself - see [CORS](#cors-configs-middlewares-cors) and [Body limit](#body-limit-configs-middlewares-bodylimit) below. `IMiddlewareConfigs` has no other typed key; the framework reads nothing else. Install any other middleware in `setupMiddlewares()`, as in [User-Defined Middlewares](#user-defined-middlewares).

After `registerDefaultMiddlewares()`, the application calls user-defined `staticConfigure()`, `preConfigure()`, and so on. The user's `setupMiddlewares()` hook runs after `initialize()` but before the server starts.

## Set `configs.middlewares` in the constructor

`registerDefaultMiddlewares()` reads `configs.middlewares` **before `staticConfigure()` runs** - it is one of the first steps in the boot sequence, ahead of every hook you override. So `cors` and `bodyLimit` must be passed to the application constructor; a value assigned inside `staticConfigure()` or a later hook is read too late to take effect, and the application refuses to boot when it detects a changed `bodyLimit`. Use a factory that builds the `config` object when the value depends on the environment.

```typescript
// Right: read before staticConfigure() runs.
const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: { cors: { origin: ['https://app.example.com'] } },
  },
});

// Wrong: too late, the default stack is already installed.
class MyApplication extends BaseApplication {
  staticConfigure(): void {
    this.configs.middlewares = { cors: { origin: ['https://app.example.com'] } };
  }
}
```

## CORS (`configs.middlewares.cors`)

`RESTApplication.registerDefaultMiddlewares()` reads `configs.middlewares.cors` and, when it is set and `enable !== false`, installs Hono's `cors()` as the FIRST middleware, before the request id and the body limit. With no `cors` config nothing is installed.

```typescript
import { DurationUnits, HTTP, SizeUnits } from '@venizia/ignis-helpers/common';

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: {
      bodyLimit: { enable: true, maxSize: { value: 1, unit: SizeUnits.MEGABYTE } },
      cors: {
        enable: true,
        origin: ['https://app.example.com'],
        allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
        exposeHeaders: [HTTP.Headers.REQUEST_TRACING_ID],
        credentials: true,
        maxAge: { value: 1, unit: DurationUnits.DAY },
      },
    },
  },
});
```

| Option | Meaning |
|---|---|
| `origin` | Required: a string, a list or `(origin, context) => string \| null` |
| `path` | Where it applies. Default `'*'` |
| `allowMethods`, `allowHeaders`, `exposeHeaders`, `maxAge`, `credentials` | Passed to Hono's `cors()`; unset keys keep Hono's defaults |

A string or a list entry of `origin` may be a subdomain wildcard: see [Wildcard origins](#wildcard-origins).

Why first: a response the framework produces before your own middlewares run - a `413` from the body limit, a `400` for a body that cannot be parsed - would otherwise carry no `Access-Control-Allow-Origin`, and a browser reports it as a network error instead of a readable status. A preflight (`OPTIONS`) is answered by `cors()` itself with `204`, before the body limit sees it.

The application refuses to boot when `origin` is missing or empty, or when `credentials: true` is combined with the origin `'*'` (a browser rejects a wildcard origin on a credentialed request); list the origins instead.

### Wildcard origins

A string or a list entry may be a subdomain wildcard such as `https://*.example.com`, or end in `:*` for any port, as in `http://localhost:*`. One matcher handles every pattern (`Cors.matchOriginPattern`), so no app writes its own origin regex:

```typescript
cors: {
  origin: ['https://example.com', 'https://*.example.com', 'http://localhost:*', 'http://127.0.0.1:*'],
  credentials: true,
},
```

| Request `Origin` | `https://*.example.com` |
|---|---|
| `https://app.example.com`, `https://a.b.example.com` | matches |
| `https://example.com` (the apex) | no - list it next to the pattern |
| `https://evilexample.com`, `https://example.com.evil.net` | no |
| `http://app.example.com` | no - the scheme is matched exactly |
| `https://app.example.com:8443` | no - the port is matched exactly; write `https://*.example.com:8443` for that port, or `https://*.example.com:*` for any |

| Request `Origin` | `http://localhost:*` |
|---|---|
| `http://localhost`, `http://localhost:3000`, `http://localhost:65535` | matches - any port, or none |
| `https://localhost:3000` | no - the scheme is matched exactly |
| `http://localhost.evil.com:3000`, `http://sub.localhost:3000` | no - the host is exact |
| `http://localhost:abc`, `http://localhost:0`, `http://localhost:3000@evil.com` | no - what follows the colon must be a port number from 1 to 65535 |

The `:*` port also works on a subdomain wildcard (`https://*.example.com:*` matches `https://app.example.com` and `https://app.example.com:8443`). The `*` of a subdomain wildcard stands for the whole leftmost host label and nothing else. The host must be lower case; a subdomain wildcard needs at least two labels after the `*.`, and an IPv6 host is not supported. A pattern that breaks this (`https://*`, `https://*.com`, `https://app*.example.com`, `http://*:*`, `http://local*:*`, `*.example.com` with no scheme) makes the application refuse to boot. A matching origin is echoed back, so `credentials: true` is allowed with a pattern; the bare `'*'` with `credentials: true` is still refused.

> [!WARNING]
> `http://localhost:*` lets any page served from any port on the visitor's own machine call your API. Use it for development only, and keep it out of a production configuration.

> [!NOTE]
> A `cors()` you add yourself in `setupMiddlewares()` still works, but it runs after the framework's early exits, so those responses carry no CORS headers. Move the policy into `configs.middlewares.cors`.

## Body limit (`configs.middlewares.bodyLimit`)

`RESTApplication.registerDefaultMiddlewares()` installs Hono's `hono/body-limit` right after the request id - ahead of every middleware a host adds afterward, the request spy included. **Left unset, every route has a limit of 5 MiB** (`BodyLimits.DEFAULT_MAX_SIZE`). A configured `bodyLimit` replaces that default, and `enable: false` removes the limit. A route that takes larger bodies sets its own limit, see [A route's own limit](#a-route-s-own-limit).

```typescript
interface IBodyLimitOptions extends IBaseMiddlewareOptions {
  maxSize: ISize;
  onError?: (context: Context) => Response | Promise<Response>;
}
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `maxSize` | `ISize` | `BodyLimits.DEFAULT_MAX_SIZE` (5 MiB) when `bodyLimit` is unset | The ceiling. A value that is not finite or is negative, or an unknown unit, throws at boot. |
| `enable` | `boolean` | applies the limit unless `false` | A missing `enable` still applies the limit - fail-closed for a security control. |
| `path` | `string` | every path | Passed to `server.use(path, limiter)` when set. |
| `onError` | `(c: Context) => Response \| Promise<Response>` | throws `RequestErrors.BODY_TOO_LARGE` | Your own handler for the over-limit case. |

With a `path`, only the routes under it are limited: the 5 MiB default is replaced, not added.

```typescript
import { SizeUnits } from '@venizia/ignis-helpers/common';

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    // ...the rest of IApplicationConfigs
    middlewares: {
      bodyLimit: { enable: true, maxSize: { value: 10, unit: SizeUnits.MEGABYTE } },
    },
  },
});
```

`bodyLimit` follows the same rule as `cors`: set it in the constructor, see [Set `configs.middlewares` in the constructor](#set-configs-middlewares-in-the-constructor).

### A route's own limit

A route that reads its body itself, as it arrives, carries `BodyLimits.stream()`: the default limit steps aside and the request spy does not read the body. The marker limits nothing, so the route must bound what it reads; every gRPC route uses it and bounds each message (`limits.maxMessageSize`). As with `BodyLimits.route`, the marker counts for every handler matched on the request: a route of yours on the same path loses the default limit too.

An upload or an import that takes bodies over the default puts `BodyLimits.route({ maxSize })` in the route's `middleware`. The default limit stands aside for that route, and this one answers instead - larger or smaller than the default, declared length or chunked.

```typescript
import { BodyLimits } from '@venizia/ignis';
import { SizeUnits } from '@venizia/ignis-helpers/common';

this.defineRoute({
  configs: {
    ...routeConfig,
    middleware: [BodyLimits.route({ maxSize: { value: 50, unit: SizeUnits.MEGABYTE } })],
  },
  handler,
});
```

A route whose limit depends on the request (the user, the tenant, the plan) puts `BodyLimits.route({ maxSize })` in its `middleware`, with `maxSize` a function. It takes the Hono context and answers an `ISize`, or a `Promise` of one. It runs once per request, before the body is read, and the default limit stands aside for the route as it does for `BodyLimits.route`. A resolver that throws sends its own error to the client, and the body is not read.

Raise `configs.server.maxRequestBodySize` to at least the largest route limit: Bun's own limit (default 128 MiB) answers first when it is lower. The static-asset upload route sets its own limit from `serverUpload.maxSize`, see [the upload route](/extensions/components/static-asset/api).

Over the limit, and with no `onError`, the request answers `413` with `core.request.body_too_large` (`RequestErrors.BODY_TOO_LARGE`). Compression, CSRF and an IP allow list are not options: install Hono's own middleware in `setupMiddlewares()`, as in [User-Defined Middlewares](#user-defined-middlewares).

## Method not allowed

`RESTApplication.registerDefaultMiddlewares()` always installs Hono's `hono/method-not-allowed` after the body limit. A path that exists only under another method answers `405` with an `Allow` header and the same JSON error envelope as the `404`; a path no route serves stays `404`. There is no option to switch it off.

> [!WARNING]
> `serverUpload.maxSize` on a static-asset upload route bounds a declared `Content-Length` early, and the route now also carries its own body limit (`maxFiles` files of `maxSize` plus multipart framing), so a chunked request with none is counted too. Raise `configs.server.maxRequestBodySize` above the largest limit, or Bun's own limit (default 128 MiB) answers `413` first, with no IGNIS envelope and no `core.request.body_too_large` code. A route that streams a body through is held to the 5 MiB default: give it `BodyLimits.route({ maxSize })`, or `enable: false` for an application that must not limit.

## Form body reader

A route whose `request.body.content` declares `multipart/form-data` or `application/x-www-form-urlencoded` gets one more middleware appended, after every application middleware and after the static-asset length guard, and before the route's own validator:

```
authenticate -> authorize -> application middleware -> (static-asset maxSize guard) -> FormBodyMiddleware.read -> validator
```

`FormBodyMiddleware.read` reads the form through `RequestReader.readForm` (from `@venizia/ignis-helpers`) and caches the result, so the validator that runs next reads the same `FormData` instead of the stream, and never gets a chance to throw its own generic parse failure. Read here, a malformed form is `400 core.request.body_malformed` - the same code `RequestSpyMiddleware`'s own JSON check throws, and the one `Multipart.read` throws when a handler parses a form by hand. See [Error Handling Logic](#error-handling-logic) for what a Hono `HTTPException` your own code throws (or a validator's) renders as.

`AbstractRESTController.buildRouteMiddlewares` decides whether to append it, with `FormBodyMiddleware.hasFormBody({ content })` reading `restConfig.request?.body?.content`. Neither `FormBodyMiddleware.hasFormBody` nor `FormBodyMiddleware.read` is exported from `@venizia/ignis` - they run for every declared form route automatically.

> [!WARNING]
> Middleware that reads a form body itself - an upload guard running before the route's own validator - is not covered by this reader. Call `RequestReader.readForm({ req: context.req })` there too; see [Request Utility](/references/utilities/request#notes).

## AppErrorMiddleware

Global error handler registered via `server.onError()`. Handles ZodError validation errors, PostgreSQL constraint violations, and generic errors. Like `RequestSpyMiddleware`, it is an `IProvider` - build it, then call `value()` for the handler.

**Not exported from `@venizia/ignis`** - registered automatically by `BaseApplication`. The
browser-pure parent `BaseAppErrorMiddleware` is exported, and takes the same options.

### Signature

`AppErrorMiddleware` extends `BaseAppErrorMiddleware` and overrides nothing. It exists to supply
the host reads as defaults: the ambient environment name through `Environment.ambient`,
`ErrorPrettier` as the log formatter, and the URL a log line names for a native gRPC call. None can
live in the kernel.

```typescript
class AppErrorMiddleware extends BaseAppErrorMiddleware {
  constructor(opts?: {
    logger?: ILogger;
    rootKey?: string;
    intentionalStackFrames?: number;
    unexpectedStackFrames?: number;
    environment?: () => string | undefined;
    formatError?: TErrorLogFormatter;
  });
}
```

| Option | Type | Default | Meaning |
|--------|------|---------|---------|
| `logger` | `ILogger` | own scoped logger | Overrides the middleware's own logger - `BaseApplication` passes its own so error lines stay in its scope |
| `rootKey` | `string` | none | Wraps the error response object under this key |
| `intentionalStackFrames` | `number` | `5` | Stack frames kept for a deliberate `getError()` throw |
| `unexpectedStackFrames` | `number` | `10` | Stack frames kept for an unexpected throw |
| `environment` | `() => string \| undefined` | `() => Environment.ambient` | How this host reads its environment name. A function, because `NODE_ENV` has to be read per request |
| `formatError` | `TErrorLogFormatter` | `ErrorPrettier.format` | How a thrown error is rendered into the log line |

`value(): ErrorHandler` comes from `BaseAppErrorMiddleware`, which extends `BaseHelper` and
implements `IProvider<ErrorHandler>`.

### Log level

Each failed request is logged once.

| Failure | Level |
|---------|-------|
| the error sets `logLevel` | that level |
| 401, 403 or 404 thrown with `getError` or `HTTPException` | `warn` |
| any other, a 5xx or an error of another library included | `error` |

An alert that counts `error` lines for refused requests must count `warn` lines too, or the throw site sets `logLevel: 'error'`.

### Error Handling Logic

#### 1. ZodError (Validation Errors)

When `error.name === 'ZodError'`, returns HTTP `422 Unprocessable Entity`.

`message` and `normalized.code` come from one **primary issue**. The handler picks the first issue that carries a non-empty `params.code`, and falls back to `issues[0]` when no issue has one. So a domain code you attached anywhere in the schema wins over the position of the failure. `message` is that issue's message; `normalized.code` is its `params.code` if present, otherwise its raw Zod code. The full per-field list stays under `details.cause`. `normalized.args` is always `{}` - a Zod issue carries no interpolation values.

```json
{
  "message": "Invalid email address",
  "statusCode": 422,
  "normalized": {
    "text": "Invalid email address",
    "code": "user.email.invalid",
    "args": {}
  },
  "requestId": "abc-123",
  "details": {
    "url": "http://localhost:3000/users",
    "path": "/users",
    "stack": "...(non-production only)",
    "cause": [
      {
        "path": "email",
        "message": "Invalid email address",
        "code": "invalid_string",
        "expected": "string",
        "received": "undefined"
      }
    ]
  }
}
```

To emit a stable, domain-specific `normalized.code`, attach `params.code` to a custom check:

```typescript
z.string().refine(isEmail, {
  message: 'Invalid email address',
  params: { code: 'user.email.invalid' }
});
// produces "normalized": { "code": "user.email.invalid", ... }
```

> [!NOTE]
> When `error.message` cannot be parsed as the expected Zod issue array (a malformed or unrecognized `ZodError`), no issue-derived code exists. `normalized.code` still resolves to `MessageCode.DEFAULT` (`"core.system_error"`) via `MessageCode.resolve(undefined)`. No error response from this middleware is ever missing `normalized.code`.

#### 2. PostgreSQL Constraint Violations

Database errors in SQLSTATE class `22` (data exception), `23` (integrity constraint), and `44` (WITH CHECK OPTION violation) are detected by class. They return HTTP `400 Bad Request`. A known code uses its specific message; any other in-class code uses `"Invalid database request"` as a fallback.

`normalized.code` tells a client what went wrong, so it can show its own translated text:

| SQLSTATE | `normalized.code` |
|---|---|
| `22001` | `core.database.string_too_long` |
| `22003` | `core.database.numeric_out_of_range` |
| `22P02` | `core.database.invalid_text_representation` |
| `23502` | `core.database.not_null_violation` |
| `23503` | `core.database.foreign_key_violation` |
| `23505` | `core.database.unique_violation` |
| `23514` | `core.database.check_violation` |
| any other class `22` | `core.database.invalid_input` |
| any other class `23`, and class `44` | `core.database.constraint_violation` |

Compare with `DatabaseErrorCodes` from `@venizia/ignis`. The code names no table, column or value. A typed error you throw with the driver error as `cause` keeps your own code.

Codes with a specific message, by class:

**Class `23` - Integrity**

| Code | Meaning |
|---|---|
| `23505` | unique |
| `23503` | foreign key |
| `23502` | not null |
| `23514` | check |
| `23P01` | exclusion |
| `23000` | integrity |
| `23001` | restrict |

**Class `22` - Data exception**

| Code | Message for |
|---|---|
| `22000` | data exception |
| `22001` | string too long |
| `22003` | numeric range |
| `22004` | null not allowed |
| `22007` | datetime format |
| `22008` | datetime overflow |
| `22009` | tz displacement |
| `22011` | substring |
| `22012` | division by zero |
| `22023` | invalid parameter |
| `22025` | invalid escape |
| `22026` | length mismatch |
| `22030` | duplicate JSON key |
| `22032` | invalid JSON |
| `22P01` | floating-point |
| `22P02` | invalid text |
| `22P03` | invalid binary |
| `22P05` | untranslatable char |

**Class `44` - View check**

| Code | Message for |
|---|---|
| `44000` | WITH CHECK OPTION violation |

##### Finding the Postgres error yourself

The handler looks through `cause` for the driver error, because an ORM wraps it (sometimes more than once). The helper it uses is public, so your code finds the same error the same way:

```typescript
import { PostgresErrorCodes, PostgresErrors } from '@venizia/ignis';

try {
  await userRepository.create({ data });
} catch (error) {
  const pgError = PostgresErrors.find({ error });

  if (pgError?.code === PostgresErrorCodes.UNIQUE_VIOLATION) {
    // pgError.constraint is 'users_email_key', pgError.table is 'users', ...
  }

  throw error;
}
```

`PostgresErrors.find({ error })` returns an `IPostgresError`, or `undefined` when there is no Postgres error in the chain.

| Field | Meaning |
|-------|---------|
| `code` | The 5-character SQLSTATE, always set. Compare it with `PostgresErrorCodes`. |
| `constraint`, `table`, `column`, `schema`, `detail` | What the server sent for that error. A field the server did not send is absent. |
| `message` | The `message` of that error. |

- **Rules.** The outermost error whose `code` is a SQLSTATE (five characters of digits and upper-case letters) wins. A `code` that is anything else, such as `ECONNRESET` or a number, is skipped and the walk continues.
- **Bound.** The walk follows at most `PostgresErrors.MAX_DEPTH` (10) `cause` hops. An error 11 hops down is not found.
- **Safe.** It never throws: a `cause` cycle, a getter that throws, a Proxy and a value that is not an object all give `undefined`.
- **Drivers.** node-postgres, postgres-js and PGlite are read into the same fields (postgres-js spells them `constraint_name`, `table_name`, `column_name` and `schema_name`).

:::tip Transient conflicts return 409, not 400/500
Class `40` (`40001` serialization failure, `40P01` deadlock) is transient/retryable. It returns **409 Conflict** with `normalized.code: "database.conflict"` and a safe "please retry" message - the client can safely retry the same request. Programming/infra classes (`42` syntax, `53` resources, `0A`, `25`, `28`) remain 500.
:::

:::warning Production sanitizes database internals
In **production** the message is the base message only - `Detail:`/`Table:`/`Constraint:` are stripped (they echo row values and schema names), and `details.stack`/`details.cause` are omitted. Codes outside class 22/23/44 (e.g. `42703` undefined column) and connection failures return a generic `"Internal Server Error"`, so SQL, schema names, and connection host/port never leak.
:::

#### 3. Generic Errors

All other errors use the `statusCode` property from the error when it is an integer from 400 to 599, otherwise HTTP `500 Internal Server Error`. In production, as defined below, a 5xx keeps its status and `normalized.code`, and its message is `Internal Server Error` with empty `args`; the thrown message stays in the log. A Hono `HTTPException` - thrown by `@hono/zod-openapi`'s own request validator, or by your own code - carries its status on `.status`, not `.statusCode`; the handler reads that too, so a validator's or your own `HTTPException` with a 4xx status renders as that status and keeps its own message, sanitized environment or not. A 5xx `HTTPException` stays an unexpected `500` whose message never reaches the client, the same as any other unclassified error.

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

An intentional `getError(...)` throw also carries `extra` when the throw site attached context of its own; every other branch never does. There is no top-level `messageCode` - the code always lives at `normalized.code`.

When `rootKey` is provided (e.g., `rootKey: 'error'`), the response is wrapped:

```json
{
  "error": {
    "message": "Error message",
    "statusCode": 500,
    "normalized": {
      "text": "Error message",
      "code": "core.system_error",
      "args": {}
    },
    "requestId": "abc-123",
    "details": { ... }
  }
}
```

**Production behavior:** `stack` and `cause` are omitted unless the ambient environment is a
development one. The test is fail-closed and identical to the one `RequestSpyMiddleware` uses: only
`local`, `debug`, `development`, `dev` and `sit` count as non-production. `uat`, `alpha`, `beta`,
`staging`, an unrecognized name and an unset `NODE_ENV` are all sanitized as production. Read
"production" that way everywhere on this page.

### Custom Errors

Throw any error with a `statusCode` property and the handler picks it up:

```typescript
class NotFoundError extends Error {
  statusCode = 404;

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

// In a controller
@get({ configs: GetUserConfig })
async getUser(context: TRouteContext) {
  const user = await this.userRepository.findById(id);
  if (!user) {
    throw new NotFoundError(`User ${id} not found`);
  }
  return context.json(user, HTTP.ResultCodes.RS_2.Ok);
}
```


## notFoundHandler

Returns a JSON 404 response when no route matches. Registered via `server.notFound()`.

**Exported from `@venizia/ignis`**, though you rarely need it - `BaseApplication` registers it for
you.

### Signature

```typescript
function notFoundHandler(): NotFoundHandler

function notFoundLogger(opts: { logger?: ILogger }): MiddlewareHandler
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `logger` | `ILogger \| undefined` | `notFoundLogger` only: the logger (defaults to `console`) |

### Response Format

```json
{
  "message": "URL NOT FOUND",
  "statusCode": 404,
  "requestId": "abc-123",
  "path": "/unknown",
  "url": "http://localhost:3000/unknown"
}
```

The handler only answers. `notFoundLogger` logs a final 404 at warn level with the request ID, path, and full URL; install it before any middleware that may replace the 404 (a 405), so one request leaves one line. An unrouted path is a
client mistake, not a server fault - alerting tuned to error level should not fire on it.


## RequestSpyMiddleware

A provider-based middleware class that logs incoming request details and outgoing response timing. It extends `BaseHelper` and implements `IProvider<MiddlewareHandler>`.

**Not exported from `@venizia/ignis`** - registered automatically via `RequestTrackerComponent` by `BaseApplication`.

### Class Definition

```typescript
export class RequestSpyMiddleware extends BaseHelper implements IProvider<MiddlewareHandler> {
  static readonly REQUEST_ID_KEY = REQUEST_ID_KEY; // 'requestId'

  private isDebugMode: boolean;

  constructor() {
    super({ scope: 'SpyMW' });
    const env = Environment.ambient?.toLowerCase();
    this.isDebugMode = !!env && EnvironmentNames.DEVELOPMENT_ENVS.has(env);
  }

  async parseBody(opts: { req: TContext['req'] }): Promise<unknown>;
  value(): MiddlewareHandler;
}
```

### How It Is Registered

`RequestSpyMiddleware` is not registered directly. Instead, `BaseApplication.registerDefaultMiddlewares()` registers a `RequestTrackerComponent`, which:

1. Binds `RequestSpyMiddleware` as a singleton provider under `middlewares.RequestSpyMiddleware`
2. Resolves the middleware via `IProvider.value()` and registers it with `server.use()`

The component does **not** install `requestId()`. The kernel's `RESTApplication` already did, one
step earlier, using `RequestIdGenerator` rather than `crypto.randomUUID`.

### Request Logging

Every request logs the request id, client IP, method, path and query. **The body is extra, and the
gate on it is fail-closed.** It is logged only when the ambient environment is one IGNIS recognises
as a development environment.

| Ambient `NODE_ENV` | Body logged |
|--------------------|-------------|
| `local`, `debug`, `development`, `dev`, `sit` | yes |
| `uat`, `alpha`, `beta`, `staging`, `production` | no |
| any other name, or unset | no |

The set is `EnvironmentNames.DEVELOPMENT_ENVS`. The environment is read once, in the constructor.

In a development environment, the line carries query and body:

```
[requestId][clientIp][=>] METHOD   /path | query: {...} | body: {...}
```

Everywhere else the body is dropped:

```
[requestId][clientIp][=>] METHOD   /path | query: {...}
```

> [!WARNING]
> The older rule was `env !== 'production'`, and it is gone on purpose. That test enabled body
> logging for an unset `NODE_ENV` and for every pre-production name carrying real user data.
> Redaction is no defence: it masks secret-shaped keys, so `nationalId`, `cardNumber` and `ssn`
> were written verbatim. Do not reintroduce the negated test.

### Response Logging

After the handler completes:

```
[requestId][clientIp][<=] METHOD   /path | Took: 12.34 (ms)
```

### Body Parsing

`value()` calls `parseBody` for every request in a development environment. Outside development it
calls `parseBody` only when `Content-Type` includes `application/json` - the table below applies in
full only in development; elsewhere only the `application/json` row is reachable from this
middleware. A form body outside development is read by [Form body reader](#form-body-reader) instead,
just ahead of the route's own validator, or not at all on a route with no declared form body.

The `parseBody` method itself parses the request body based on `Content-Type`:

| Content-Type | Match | Parse Method |
|-------------|-------|-------------|
| `application/json` | substring | `req.json()` |
| `multipart/form-data` | substring | `req.parseBody()` |
| `application/x-www-form-urlencoded` | substring | `req.parseBody()` |
| `application/octet-stream` | exact | `req.raw.body`, returned as the raw stream |
| `text/*` | prefix | `req.raw.clone().text()` |
| Other | - | not read; returns `<N bytes, content-type>` |

For `text/*`, the handler still reads the original body. A body a middleware already read comes from Hono's cache, `req.text()`.

Returns `null` when there is no `Content-Type` header, when `Content-Length` is exactly `'0'`, or
when `req.raw.body` is absent. Only an explicit `'0'` short-circuits: a chunked request carries no
`Content-Length`, and gating on the header's presence would skip every streamed body.

A parse failure throws HTTP 400 with code `core.request.body_malformed`.

The spy never drains a body the handler may stream on. A handler that forwards `req.raw.body` - an upload proxy - receives it untouched.

### IP Detection

The middleware resolves the client IP from the connection info, then falls back to the `x-real-ip`
and `x-forwarded-for` headers, and finally to the literal string `'unknown'`. It is best-effort and
never fatal. A unix socket, some proxies and any in-process call yield no connection info, and
refusing to serve over that would turn a logging gap into an outage.

### Accessing the Request ID

The middleware class is not exported from `@venizia/ignis`, but the key is: import `REQUEST_ID_KEY`,
or read the context variable by its literal value `'requestId'`.

```typescript
import { get, OpenAPIResponse, TRouteContext } from '@venizia/ignis';
import { z } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers';

const ExampleConfig = {
  method: HTTP.Methods.GET,
  path: '/example',
  responses: OpenAPIResponse.json({
    schema: z.object({ requestId: z.string() }),
  }),
} as const;

@get({ configs: ExampleConfig })
async example(context: TRouteContext) {
  const requestId = context.get('requestId');
  return context.json({ requestId }, HTTP.ResultCodes.RS_2.Ok);
}
```


## EmojiFaviconMiddleware

A simple middleware that serves an emoji as an SVG favicon on `/favicon.ico`.

**Exported from `@venizia/ignis`**, though you rarely need it - `BaseApplication` registers it for
you. To change the icon, set `configs.favicon`.

### Signature

```typescript
class EmojiFaviconMiddleware {
  static create(opts: { icon: string }): MiddlewareHandler;
}
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `icon` | `string` | Emoji character to use as favicon |

### Behavior

- Only intercepts requests to `/favicon.ico`
- Returns an SVG with `content-type: image/svg+xml`
- All other requests pass through via `next()`

**Default icon:** The application uses `this.configs.favicon ?? '🔥'` when registering.


## Middleware Configuration via IApplicationConfigs

Several middleware behaviors are configured through `IApplicationConfigs`:

```typescript
interface IApplicationConfigs {
  favicon?: string;                    // Emoji for EmojiFaviconMiddleware.create (default: '🔥')
  error?: { rootKey?: string; environment?: string }; // Root key wrapper for AppErrorMiddleware; ambient environment name
  middlewares?: IMiddlewareConfigs;    // cors and bodyLimit are installed by the framework - see CORS and Body limit
  // ...
}
```

## User-Defined Middlewares

The `setupMiddlewares()` abstract method on `AbstractApplication` is called after `initialize()` and before the server starts. Use this hook to register additional Hono middlewares via `this.getServer()`:

```typescript
export class MyApplication extends BaseApplication {
  async setupMiddlewares() {
    const server = this.getServer();

    // CORS and the body limit are configured in `configs.middlewares`. Compression, CSRF and an IP allow list are Hono's own middleware:
    server.use('/api/*', csrf({ origin: 'https://app.example.com' }));
    server.use(compress({ encoding: 'gzip' }));
    server.use('/admin/*', ipRestriction(getConnInfo, { allowList: ['10.0.0.0/8'] }));

    // Route-specific
    server.use('/api/admin/*', adminAuthMiddleware());
  }
}
```

The `IMiddlewareConfigs` type defines the shape for configurable middleware options:

```typescript
interface IMiddlewareConfigs {
  cors?: ICORSOptions;
  bodyLimit?: IBodyLimitOptions;
  [extra: string | symbol]: unknown;
}
```

Each option interface extends `IBaseMiddlewareOptions`:

```typescript
interface IBaseMiddlewareOptions {
  enable?: boolean; // Default true: only false switches the middleware off
  path?: string;
  [extra: string | symbol]: unknown;
}
```


## Creating Custom Middleware

IGNIS uses Hono's middleware system. Create custom middleware using the `defineMiddleware` factory from `hono/handler`.

### Basic Middleware

```typescript
import { defineMiddleware } from 'hono/handler';
import type { MiddlewareHandler } from 'hono';

export const myMiddleware = (): MiddlewareHandler => {
  return defineMiddleware(async (context, next) => {
    // Before request handling
    console.log('Before:', context.req.path);

    await next();

    // After request handling
    console.log('After:', context.req.path);
  });
};
```

### Middleware with Options

```typescript
interface MyMiddlewareOptions {
  enabled: boolean;
  prefix?: string;
}

export const myMiddleware = (opts: MyMiddlewareOptions): MiddlewareHandler => {
  const { enabled, prefix = 'LOG' } = opts;

  return defineMiddleware(async (context, next) => {
    if (enabled) {
      console.log(`[${prefix}]`, context.req.path);
    }
    await next();
  });
};
```

### Provider-Based Middleware

For middleware requiring dependency injection, implement `IProvider<MiddlewareHandler>`:

```typescript
import { BaseHelper } from '@venizia/ignis-helpers';
import { IProvider } from '@venizia/ignis-inversion';
import { defineMiddleware } from 'hono/handler';
import type { MiddlewareHandler } from 'hono';

export class MyMiddleware extends BaseHelper implements IProvider<MiddlewareHandler> {
  constructor() {
    super({ scope: MyMiddleware.name });
  }

  value(): MiddlewareHandler {
    return defineMiddleware(async (context, next) => {
      this.logger.info('Processing request:', context.req.path);
      await next();
    });
  }
}
```

Register it with `.toProvider()` (the same pattern `RequestTrackerComponent` uses for `RequestSpyMiddleware`). Then use the resolved handler inside `setupMiddlewares()`: `get()` returns the produced `MiddlewareHandler`, because the container calls `value()` for provider bindings.

```typescript
export class MyApplication extends BaseApplication {
  preConfigure() {
    this.bind({ key: BindingKey.build<unknown>({ key: 'middlewares.MyMiddleware' }) })
      .toProvider(MyMiddleware)
      .setScope(BindingScopes.SINGLETON);
  }

  async setupMiddlewares() {
    const myMiddleware = this.get({ key: BindingKey.build<MiddlewareHandler>({ key: 'middlewares.MyMiddleware' }) });
    this.getServer().use(myMiddleware);
  }
}
```


## Performance Considerations

### Request Spy in Production

`RequestSpyMiddleware` logs every request. Body logging is off outside a development environment, and the middleware only parses a JSON body there - see [Body Parsing](#body-parsing). It still runs on every request either way. For ultra-high-traffic workloads consider sampling strategies or externalizing log aggregation.

### Error Logging Volume

Error handlers log every error. For high error rates, consider:
- Sampling (log 1 in N errors)
- Error aggregation services (Sentry, Rollbar)
- Rate-limited logging


## See Also

- **Related References:**
  - [Application](./application.md) - Application lifecycle and initialization
  - [Providers](./providers.md) - Provider pattern (`RequestSpyMiddleware` implements `IProvider`)
  - [Components](./components.md) - `RequestTrackerComponent`

- **Guides:**
  - [Application Guide](/guides/core-concepts/application/)

- **External Resources:**
  - [Hono Middleware Documentation](https://hono.dev/docs/guides/middleware)
