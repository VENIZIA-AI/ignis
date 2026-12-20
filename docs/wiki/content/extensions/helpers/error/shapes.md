---
title: Error Shapes
description: Input shapes, precedence rules, HTTP response formats, and AppErrorMiddleware options
difficulty: intermediate
---

# Error Shapes

Reference for every `getError()` input shape, precedence order, HTTP response format emitted by `AppErrorMiddleware`, and middleware option. For an introduction, see [Error](./).

## Every shape and its output

The catalogued examples below all use this definition:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TErrorDefinition } from '@venizia/ignis-helpers/core';

const DEF: TErrorDefinition = {
  message: {
    text: 'A category named "%{name}" already exists.',
    code: 'server.commerce.category.duplicate',
    args: { name: '?' },
  },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
};
```

### Free-form, flat

| Input | `message` | `statusCode` | `normalized` |
|---|---|---|---|
| `{ message: 'Broke' }` | `Broke` | `400` | `{ text: 'Broke', code: 'core.system_error', args: {} }` |
| `{ message: 'Broke', messageCode: 'a.b' }` | `Broke` | `400` | `{ text: 'Broke', code: 'a.b', args: {} }` |
| `{ message: 'Only %{n} left', messageArgs: { n: 2 } }` | `Only %{n} left` | `400` | `{ text: 'Only %{n} left', code: 'core.system_error', args: { n: 2 } }` |
| `{ message: 'Only %{n} left', messageCode: 'stock.low', messageArgs: { n: 2 }, statusCode: 409 }` | `Only %{n} left` | `409` | `{ text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } }` |

### Free-form, object

`text` is the only required field. Each row produces the same `normalized` as its flat twin:

| Input | `normalized` |
|---|---|
| `{ message: { text: 'Broke' } }` | `{ text: 'Broke', code: 'core.system_error', args: {} }` |
| `{ message: { text: 'Broke', code: 'a.b' } }` | `{ text: 'Broke', code: 'a.b', args: {} }` |
| `{ message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } } }` | `{ text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } }` |

### Catalogued

Omit a field and the definition supplies it:

| Input | `message` | `statusCode` | `normalized.code` | `normalized.args` |
|---|---|---|---|---|
| `{ error: DEF }` | definition text | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, messageArgs: { name: 'Ticket' } }` | definition text | `409` | `server.commerce.category.duplicate` | `{ name: 'Ticket' }` |
| `{ error: DEF, message: { args: { name: 'Ticket' } } }` | definition text | `409` | `server.commerce.category.duplicate` | `{ name: 'Ticket' }` |
| `{ error: DEF, message: { text: 'Custom' } }` | `Custom` | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, message: { code: 'override.code' } }` | definition text | `409` | `override.code` | `{ name: '?' }` |
| `{ error: DEF, message: 'Custom' }` | `Custom` | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, statusCode: 410 }` | definition text | `410` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ ...DEF }` (spread) | definition text | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |

The spread row matches only because `DEF` has no metadata fields. Adding `category` or `description` moves them into `extra`. Always pass `{ error: DEF }`.

### Context and cause

| Input | Output |
|---|---|
| `{ message, extra: { categoryId: 42 } }` | `extra: { categoryId: 42 }` |
| `{ message, userId: 7, transaction: { id: 12 } }` | `extra: { userId: 7, transaction: { id: 12 } }` |
| `{ message, userId: 7, extra: { userId: 9 } }` | `extra: { userId: 9 }` (explicit wins) |
| `{ message, cause: err }` | `Error.cause = err`; `extra` stays `undefined` |
| `{ message, error: caughtError }` | Refused by type (`error?: never` on `TErrorByField`); use `cause` |

### Transform

`transform` receives `{ message: TErrorNormalized, statusCode, extra? }` and returns a complete `TErrorNormalized`. It can replace `text`, `code`, and `args`. In the HTTP response, the **template** stays `error.message` (`normalized.text` does not replace it), while transformed `normalized.args` do fill its placeholders in `message`.

```typescript
import { getError } from '@venizia/ignis-helpers/core';

const error = getError({
  message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } },
  transform: (snapshot) => {
    return { ...snapshot.message, text: 'Only 2 items remaining.' };
  },
});
// error.message         -> 'Only %{n} left'
// error.normalized.text -> 'Only 2 items remaining.'
// error.normalized.code -> 'stock.low'
// error.normalized.args -> { n: 2 }
```

### Precedence

Most specific first:

| Field | Resolution order |
|---|---|
| `normalized.code` | `message.code` -> definition `message.code` -> `messageCode` -> `'core.system_error'` |
| `normalized.args` | `message.args` -> `messageArgs` -> definition `message.args` -> `{}` |
| `normalized.text` | `message.text` (or string `message`) -> definition `message.text` -> `''` |
| `statusCode` | `statusCode` -> definition `statusCode` -> `400` |

## Read the error response shape

`AppErrorMiddleware` (from `@venizia/ignis`, extending the browser-pure `BaseAppErrorMiddleware` in `@venizia/ignis-kernel`) maps every thrown value into a JSON response. Every branch carries `message`, `statusCode`, `normalized`, `requestId`, and `details`.

Read `normalized.code` and `normalized.args`; the response has no flat `messageCode` or `extra.messageArgs`.

| Thrown value | Status | `normalized.code` | `message` | `extra` |
|---|---|---|---|---|
| `ZodError` | 422 | First issue with `params.code`, else issue 0 `code` | Primary issue message | never |
| `ApplicationError` (not wrapped as unexpected) | its own | its own | Template filled from `normalized.args`; generic for 5xx in prod | when attached |
| DB client error (SQLSTATE 22, 23, 44) | 400 | [`core.database.*`](/references/base/middlewares#_2-postgresql-constraint-violations) | Fixed summary; dev envs add `Detail`, `Table`, `Constraint` | not attached |
| Transient DB conflict (40001, 40P01) | 409 | `database.conflict` | Fixed retry message | not attached |
| Foreign error with `statusCode`, or Hono 4xx `HTTPException` | its own (400-599) | Its `messageCode`, else `core.system_error` | Its `message`; generic for 5xx in prod | if present on error |
| Marked unexpected (from `fromUnknown`) or anything else | 500 | `core.system_error` | `'Internal Server Error'` in prod; raw `message` in dev envs | not attached |

For every non-`ZodError` branch, `renderExtra()` still runs on `error.extra` if the thrown object carries that property (filtered to correlation IDs for 5xx in production). `fromUnknown()` and the DB handlers do not attach `extra`.

### Classification rules

The handler checks in this order:

1. `error.name === 'ZodError'` routes to `ZodErrorHandler` (`422`).
2. `ApplicationError.isApplicationError(error)` without the internal unexpected marker routes to **intentional**. An `ApplicationError` carrying a Postgres error as `cause` keeps its own status and code.
3. SQLSTATE class `22`, `23`, or `44` routes to **database client** (`400`).
4. SQLSTATE `40001` (serialization failure) or `40P01` (deadlock) routes to **database retryable** (`409`).
5. Errors marked unexpected by `ApplicationError.fromUnknown()` route to **unexpected** (`500`).
6. A foreign error with `statusCode`, or a Hono `HTTPException` (`getResponse` plus a numeric `4xx` `status`), routes to **intentional**. A non-integer status or one outside `400..599` becomes `500`. A Hono `5xx` `HTTPException` stays **unexpected** (`500`).
7. Everything else routes to **unexpected** (`500`).

### Environment boundary (fail-closed)

The handler reads `context.env?.NODE_ENV` first, then the `environment` option (`() => Environment.ambient` on the server), and compares case-insensitively against `EnvironmentNames.DEVELOPMENT_ENVS`: `local`, `debug`, `development`, `dev`, `sit`.

Anything else, including `staging`, `alpha`, `beta`, `uat`, a typo, or an unset/empty `NODE_ENV`, is treated as production.

- If the `environment` option is set and both `context.env?.NODE_ENV` and `environment()` return falsy/empty, the middleware logs an `error` line (`INVALID ENV IDENTIFIER`).
- If the `environment` option is absent (browser default), it logs at `debug` and still sanitizes as production.

What differs in production:

- **Unexpected errors and intentional 5xx errors:** `message` becomes `'Internal Server Error'`. Intentional 5xx errors keep `statusCode` and `normalized.code`, while `normalized.text` becomes `'Internal Server Error'` and `normalized.args` becomes `{}`.
- **DB client errors:** only the fixed base message is returned. Outside production, `Detail`, `Table`, and `Constraint` lines are appended when the driver provides them.
- **ZodError:** the per-field issue list (`path`, `message`, `code`, `expected`, `received`) is returned in `details.cause` in **every** environment. Only `details.stack` and the raw unparsed error (when `error.message` cannot be parsed as an issue list) are suppressed in production.
- **`details.stack` and `details.cause` (non-Zod):** included only in `DEVELOPMENT_ENVS`.
- **`extra`:** for a 5xx in production, only `requestId` (string, up to 128 chars) and `upstreamRequestIds` (array of up to 32 such strings) are kept. Otherwise, `extra` passes through `Redact.toJSONSafe({ value: error.extra, force: isProduction })`; `BigInt` values stringify and nested `stack` keys are dropped in production. Unrenderable values become `'[unrenderable]'`.
- **`normalized.args`:** in production, masked with `Redact.secrets({ value: normalized.args, force: true })` even when `APP_ENV_LOGGER_DO_REDACT=false`.

See [Redaction](../redaction/) for which keys and strings are masked.

### Example response

```json
{
  "message": "Only 2 left of V1.",
  "statusCode": 409,
  "normalized": {
    "text": "Only %{available} left of %{variantId}.",
    "code": "server.core.stock_reservation.reserve.unavailable",
    "args": { "variantId": "V1", "available": 2 }
  },
  "extra": {
    "details": { "locationId": "L9" }
  },
  "requestId": "abc-123-def",
  "details": { "url": "http://localhost:3000/reservations", "path": "/reservations" }
}
```

The inner `extra.details` is context attached by the throw site. The outer `details` is request metadata added by the middleware. `extra` is omitted when empty.

For an intentional error, `message` is filled from `error.message` and `normalized.args`. A placeholder with no matching arg stays as `%{key}` and logs one `warn` line outside production. `normalized.text` keeps the template (or whatever `transform` returned).

### Log levels

- A valid `error.logLevel` always wins.
- Otherwise, `401`, `403`, `404`, and `405` on an `ApplicationError` or Hono `HTTPException` log at `warn`.
- Everything else (including malformed `logLevel` values and foreign errors with those statuses) logs at `error`.

## Middleware options

`BaseApplication` installs `AppErrorMiddleware` automatically (`rootKey` comes from `configs.error.rootKey`). `AppErrorMiddleware` is not exported from `@venizia/ignis`; the browser-pure parent `BaseAppErrorMiddleware` is exported from `@venizia/ignis` and `@venizia/ignis-kernel` with these options:

| Option | Type | Default | Description |
|---|---|---|---|
| `logger` | `ILogger` | own scoped logger | Overrides the middleware logger |
| `rootKey` | `string` | none | Wraps the response JSON under this key |
| `intentionalStackFrames` | `number` | `5` | Max stack frames logged for intentional errors |
| `unexpectedStackFrames` | `number` | `10` | Max stack frames logged for unexpected errors |
| `environment` | `() => string \| undefined` | `() => Environment.ambient` (server) / none (base) | Per-request `NODE_ENV` reader |
| `formatError` | `TErrorLogFormatter` | `ErrorPrettier.format` (server) / built-in (base) | Formats errors for the log line |

## See also

- [Error overview](./): how `getError()` and `ApplicationError` work
- [Error tasks](./tasks): common tasks, catalogs, and browser client usage
- [Redaction](../redaction/): secret masking rules
- [Environment](../env/): `Environment.DEVELOPMENT_ENVS`
- [Middlewares](/references/base/middlewares): `AppErrorMiddleware` registration and PostgreSQL SQLSTATE codes
