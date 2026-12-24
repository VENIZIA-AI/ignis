---
title: Error
description: ApplicationError, the getError factory, and machine-readable error codes
difficulty: beginner
---

# Error

`getError()` builds an `ApplicationError` with an HTTP status code and a machine-readable `normalized` payload. Use `getError()` instead of `new Error()` or `new ApplicationError()`.

## In one example

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';

throw getError({
  message: 'User not found',
  statusCode: HTTP.ResultCodes.RS_4.NotFound,
  messageCode: 'server.core.user.read.not_found',
});
```

`AppErrorMiddleware` catches `ApplicationError` instances and returns a consistent JSON response.

## How it works

Three entry points return the same `ApplicationError`: `getError(opts)`, `new ApplicationError(opts)`, and `ApplicationError.getError(opts)`.

Two input shapes are accepted:

| Shape | Input | Purpose |
|---|---|---|
| Free-form | `{ message, statusCode?, messageCode? }` | One-off failures at a throw site |
| Catalogued | `{ error: TErrorDefinition }` | Reusable errors declared once at module scope |

`message` can be a string (with sibling `messageCode` and `messageArgs`) or an object `{ text, code?, args? }`. On the catalogued form, `message` is a partial override, so `{ message: { args } }` keeps the definition's `text` and `code`.

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TErrorDefinition } from '@venizia/ignis-helpers/core';

const StockErrors = {
  RESERVE_LOW: {
    message: { text: 'Only %{n} left', code: 'server.core.stock.reserve.low', args: { n: 0 } },
    statusCode: HTTP.ResultCodes.RS_4.Conflict,
  },
} as const satisfies Record<string, TErrorDefinition>;

getError({
  message: 'Only %{n} left',
  messageCode: 'server.core.stock.reserve.low',
  messageArgs: { n: 2 },
});

getError({ error: StockErrors.RESERVE_LOW, messageArgs: { n: 2 } });
```

Key behaviors:

- `normalized` always holds `{ text, code, args }`. There is no flat `error.messageCode` or `extra.messageArgs`.
- `MessageCode.resolve()` lower-cases non-empty strings and falls back to `'core.system_error'` when absent, empty, or not a string.
- `normalized.args` defaults to `{}`.
- Unknown input keys are swept into `extra`; explicit `extra` wins on key clashes. `extra` is `undefined` when empty.
- `cause` maps to native `Error.cause`, not `extra`. Passing `error` on the free-form branch is a type error (`error?: never`).

> [!IMPORTANT]
> Use `ApplicationError.isApplicationError(error)`, never `instanceof ApplicationError`. Across package boundaries, `instanceof` can return `false`. `isApplicationError()` checks for an `Error` with a numeric `statusCode` and a non-null `normalized` object whose `text` is a string.

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `error` | `TErrorDefinition` | required (catalogued) | Reusable error definition |
| `message` | `string \| { text, code?, args? }` | required (free-form) / definition's `message` | Template text or partial override |
| `messageCode` | `string` | `'core.system_error'` | Free-form code (lowest precedence) |
| `statusCode` | `number` | `400` / definition's `statusCode` | HTTP status code |
| `messageArgs` | `Record<string, unknown>` | `{}` | Placeholder values for `normalized.args` |
| `cause` | `unknown` | `undefined` | Wrapped failure stored on `Error.cause` |
| `extra` | `Record<string, unknown>` | `undefined` | Context merged over unknown keys |
| `transform` | `TErrorNormalizeTransformFn` | none | Replaces the resolved `normalized` object |
| `logLevel` | `error \| emerg \| warn \| info \| debug` | `undefined` | Server log level override (`warn` for 401/403/404/405, else `error`) |
| *other keys* | `unknown` | none | Swept into `extra` under their own names |

`name` is consumed so it does not land in `extra`, though nothing applies it to the instance.

> [!WARNING]
> Pass a catalog definition as `getError({ error: DEF })`, never `getError({ ...DEF })`. Spreading sweeps `category` and `description` into `error.extra`, exposing them in client responses.

### Browser-safe imports

- `@venizia/ignis-inversion`: `ApplicationError`, `getError`, `fromError`, `MessageCode`, `MessageTemplate`, `CoreErrorCodes`, `ErrorScopes`, `ErrorLogLevels`, and all error types (does not import `reflect-metadata` at entry).
- `@venizia/ignis-helpers/core`: re-exports the same error module without server-only modules.
- `@venizia/ignis-helpers/common`: re-exports `HTTP`, `Redact`, and `REDACTED`.

## Throw through the class

`ApplicationError.throw(opts)` throws what `getError(opts)` builds. `ApplicationError.throwNotSupported({ scope, feature })` throws a `501` with `CoreErrorCodes.NOT_SUPPORTED` (`'core.not_supported'`).

```typescript
import { ApplicationError } from '@venizia/ignis-helpers/core';

ApplicationError.throwNotSupported({ scope: 'ReportStore', feature: 'transactions' });
// 501, core.not_supported: "[ReportStore] transactions is not supported."
```

Both return `never`, always throw a plain `ApplicationError` (even on subclasses), and log nothing. `CoreErrorCodes` also exposes `CoreErrorCodes.DATABASE_CONFLICT` (`'database.conflict'`).

## Read the error response shape

See [Error shapes: Read the error response shape](./shapes#read-the-error-response-shape) for HTTP response fields, classification order, redaction, and middleware options.

## Store the filled text where a plain reader shows it

See [Error tasks: Store the filled text](./tasks#store-the-filled-text-where-a-plain-reader-shows-it) for `toFilledText()`, `MessageTemplate.render()`, and the BullMQ recipe.

## Wrap a caught value of any type

See [Error tasks: Wrap a caught value of any type](./tasks#wrap-a-caught-value-of-any-type) for `ApplicationError.fromUnknown()`.

## See also

- [Error shapes](./shapes)
- [Error tasks](./tasks)
- [Middlewares](/references/base/middlewares)
