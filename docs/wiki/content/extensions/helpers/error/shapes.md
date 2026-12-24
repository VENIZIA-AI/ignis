---
title: Error Shapes
description: Input shapes, precedence rules, HTTP response formats, and BaseAppErrorMiddleware options
difficulty: intermediate
---

# Error Shapes

Reference for `getError()` input shapes, precedence, HTTP responses emitted by `BaseAppErrorMiddleware` / `AppErrorMiddleware`, and middleware options. For the mental model, see [Error](./).

## Every shape and its output

Catalogued examples use:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TErrorDefinition } from '@venizia/ignis-helpers/core';

const DEF: TErrorDefinition = {
  message: {
    text: 'A category named "%{name}" already exists.',
    code: 'server.commerce.category.create.duplicate_name',
    args: { name: '?' },
  },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
};
```

### Free-form

`{ message: 'Broke' }` and `{ message: { text: 'Broke' } }` produce the same `normalized`:

| Input | `statusCode` | `normalized` |
|---|---|---|
| `{ message: 'Broke' }` | `400` | `{ text: 'Broke', code: 'core.system_error', args: {} }` |
| `{ message: 'Broke', messageCode: 'server.core.item.read.failed' }` | `400` | `{ text: 'Broke', code: 'server.core.item.read.failed', args: {} }` |
| `{ message: 'Only %{n} left', messageArgs: { n: 2 } }` | `400` | `{ text: 'Only %{n} left', code: 'core.system_error', args: { n: 2 } }` |
| `{ message: { text: 'Only %{n} left', code: 'server.core.stock.reserve.low', args: { n: 2 } }, statusCode: 409 }` | `409` | `{ text: 'Only %{n} left', code: 'server.core.stock.reserve.low', args: { n: 2 } }` |

### Catalogued

| Input | `message` | `statusCode` | `normalized.code` | `normalized.args` |
|---|---|---|---|---|
| `{ error: DEF }` | definition text | `409` | `server.commerce.category.create.duplicate_name` | `{ name: '?' }` |
| `{ error: DEF, messageArgs: { name: 'Ticket' } }` | definition text | `409` | `server.commerce.category.create.duplicate_name` | `{ name: 'Ticket' }` |
| `{ error: DEF, message: { args: { name: 'Ticket' } } }` | definition text | `409` | `server.commerce.category.create.duplicate_name` | `{ name: 'Ticket' }` |
| `{ error: DEF, message: { text: 'Custom' } }` | `Custom` | `409` | `server.commerce.category.create.duplicate_name` | `{ name: '?' }` |
| `{ error: DEF, message: { code: 'server.custom.override.code.failed' } }` | definition text | `409` | `server.custom.override.code.failed` | `{ name: '?' }` |
| `{ error: DEF, message: 'Custom' }` | `Custom` | `409` | `server.commerce.category.create.duplicate_name` | `{ name: '?' }` |
| `{ error: DEF, statusCode: 410 }` | definition text | `410` | `server.commerce.category.create.duplicate_name` | `{ name: '?' }` |

Always pass `{ error: DEF }`, never `{ ...DEF }`; see the warning in [Error](./#options).

### Context and cause

| Input | Result |
|---|---|
| `{ message, extra: { categoryId: 42 } }` | `extra: { categoryId: 42 }` |
| `{ message, userId: 7 }` | `extra: { userId: 7 }` |
| `{ message, userId: 7, extra: { userId: 9 } }` | `extra: { userId: 9 }` (explicit wins) |
| `{ message, cause: err }` | `Error.cause = err`; `extra` stays `undefined` |
| `{ message, error: caughtError }` | Type error (`error?: never` on `TErrorByField`) |

### Transform

`transform` receives `{ message: TErrorNormalized, statusCode, extra? }` and returns a complete `TErrorNormalized`. In HTTP responses, the top-level `message` still renders from `error.message` filled with the transformed `normalized.args`, while `normalized.text` keeps what `transform` returned.

```typescript
import { getError } from '@venizia/ignis-helpers/core';

const error = getError({
  message: { text: 'Only %{n} left', code: 'server.core.stock.reserve.low', args: { n: 2 } },
  transform: (snapshot) => {
    return { ...snapshot.message, text: 'Only 2 items remaining.' };
  },
});
// error.message         -> 'Only %{n} left'
// error.normalized.text -> 'Only 2 items remaining.'
```

### Precedence

| Field | Order (most specific first) |
|---|---|
| `normalized.code` | `message.code` -> definition `message.code` -> `messageCode` -> `'core.system_error'` |
| `normalized.args` | `message.args` -> `messageArgs` -> definition `message.args` -> `{}` |
| `normalized.text` | `message.text` (or string `message`) -> definition `message.text` -> `''` |
| `statusCode` | `statusCode` -> definition `statusCode` -> `400` |

## Read the error response shape

Every HTTP error response carries `message`, `statusCode`, `normalized`, `requestId`, and `details` (plus `extra` when non-empty).

| Thrown value | Status | `normalized.code` | `message` |
|---|---|---|---|
| `ZodError` | 422 | First issue `params.code`, else issue 0 `code`, else `'core.system_error'` (lowercased via `MessageCode.resolve()`) | Primary issue message (or `'ValidationError'`) |
| `ApplicationError` (not marked unexpected) | its own | its own | Template filled from `normalized.args`; generic for 5xx in prod |
| DB client error (SQLSTATE 22, 23, 44) | 400 | [`core.database.*`](/references/base/middlewares#_2-postgresql-constraint-violations) | Fixed summary; dev envs add `Detail`, `Table`, `Constraint` |
| DB retryable conflict (40001, 40P01) | 409 | `database.conflict` | Fixed retry message |
| Foreign error with `statusCode`, or Hono 4xx `HTTPException` | its own (400-599) | Its `messageCode`, else `core.system_error` | Its `message`; generic for 5xx in prod |
| Marked unexpected (from `fromUnknown`) or anything else | 500 | `core.system_error` | `'Internal Server Error'` in prod; raw `message` in dev envs |

Client `extra` sanitization runs for every non-`ZodError` branch when `error.extra` is defined.

### Classification order

1. `error.name === 'ZodError'` -> `ZodErrorHandler` (`422`).
2. `ApplicationError.isApplicationError(error)` without the internal unexpected marker -> intentional (a Postgres error in `cause` does not override it).
3. SQLSTATE class `22`, `23`, or `44` -> database client (`400`).
4. SQLSTATE `40001` or `40P01` -> database retryable (`409`).
5. Marked unexpected by `ApplicationError.fromUnknown()` -> unexpected (`500`).
6. Foreign error with `statusCode`, or Hono 4xx `HTTPException` (`getResponse` + numeric 4xx `status`) -> intentional. Non-integer statuses or values outside `400..599` become `500`. Hono 5xx `HTTPException` stays unexpected.
7. Everything else -> unexpected (`500`).

### Environment boundary (fail-closed)

The middleware reads `context.env?.NODE_ENV`, then the `environment` option (`() => Environment.ambient` on server), and checks case-insensitively against `EnvironmentNames.DEVELOPMENT_ENVS` (`local`, `debug`, `development`, `dev`, `sit`). Anything else - including `staging`, `uat`, `alpha`, `beta`, a typo, or unset `NODE_ENV` - is treated as production.

When `NODE_ENV` is absent: if `environment` is set (server default), it logs an `error` line (`INVALID ENV IDENTIFIER`); if absent (browser default), it logs at `debug`. Both sanitize as production.

In production:

- **Unexpected and intentional 5xx errors:** `message` becomes `'Internal Server Error'`. Intentional 5xx keeps `statusCode` and `normalized.code`, sets `normalized.text` to `'Internal Server Error'`, and clears `normalized.args` to `{}`.
- **DB client errors:** only the fixed base message is returned (no `Detail`, `Table`, or `Constraint`).
- **ZodError:** `details.cause` keeps the issue list (`path`, `message`, `code`, `expected`, `received`) in every environment; `details.stack` and raw unparsed errors are suppressed in production.
- **`details.stack` and `details.cause` (non-Zod):** returned only in `DEVELOPMENT_ENVS`.
- **`extra`:** for 5xx in production, only `requestId` (string, max 128 chars) and `upstreamRequestIds` (array of max 32 such strings) survive. Otherwise, `extra` passes through `Redact.toJSONSafe({ value: error.extra, force: isProduction })`, `BigInt` values stringify, nested `stack` keys are dropped in production, and unrenderable values become `'[unrenderable]'`.
- **`normalized.args`:** masked with `Redact.secrets({ value, force: true })` even when `APP_ENV_LOGGER_DO_REDACT=false`.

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
  "extra": { "details": { "locationId": "L9" } },
  "requestId": "abc-123-def",
  "details": { "url": "http://localhost:3000/reservations", "path": "/reservations" }
}
```

For intentional errors, missing placeholder keys stay as `%{key}` and log one `warn` line outside production.

### Log levels

A valid `error.logLevel` always wins. Otherwise, `401`, `403`, `404`, and `405` on an `ApplicationError` or Hono 4xx `HTTPException` log at `warn`. Everything else - including malformed `logLevel` values and foreign errors - logs at `error`.

## Middleware options

`BaseApplication` installs `AppErrorMiddleware` automatically (`rootKey` comes from `configs.error.rootKey`). `AppErrorMiddleware` is not exported from `@venizia/ignis`; its browser-pure parent `BaseAppErrorMiddleware` is exported from `@venizia/ignis` and `@venizia/ignis-kernel`.

| Option | Type | Default | Description |
|---|---|---|---|
| `logger` | `ILogger` | own scoped logger | Overrides the middleware logger |
| `rootKey` | `string` | none | Wraps the response JSON under this key |
| `intentionalStackFrames` | `number` | `5` | Max stack frames logged for intentional errors |
| `unexpectedStackFrames` | `number` | `10` | Max stack frames logged for unexpected errors |
| `environment` | `() => string \| undefined` | `() => Environment.ambient` (server) / none (base) | Per-request `NODE_ENV` reader |
| `formatError` | `TErrorLogFormatter` | `ErrorPrettier.format` (server) / built-in (base) | Formats errors for logs |

## See also

- [Error overview](./)
- [Error tasks](./tasks)
- [Redaction](../redaction/)
