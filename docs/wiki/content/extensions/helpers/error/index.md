---
title: Error
description: ApplicationError, the getError factory, and machine-readable error codes
difficulty: beginner
---

# Error

`getError()` builds an `ApplicationError` with an HTTP status code and a machine-readable code. Use `getError()`, never `new Error()`.

## In one example

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';

throw getError({
  message: 'User not found',
  statusCode: HTTP.ResultCodes.RS_4.NotFound,
  messageCode: 'core.user.not_found',
});
```

`AppErrorMiddleware` catches `ApplicationError` instances and returns a consistent JSON response.

## Find what you need

| You want to | Go to |
|---|---|
| Throw a one-off error with a status code | [Throw a free-form error](./tasks#throw-a-free-form-error) |
| Throw from a `never` position or refuse a capability | [Throw through the class](#throw-through-the-class) |
| Check or re-throw an error in a `catch` block | [Recognize an already-shaped error](./tasks#recognize-an-already-shaped-error-in-a-catch-block) |
| Wrap any caught value, including strings or `null` | [Wrap a caught value of any type](./tasks#wrap-a-caught-value-of-any-type) |
| Fill template placeholders for a plain `.message` reader | [Store the filled text](./tasks#store-the-filled-text-where-a-plain-reader-shows-it) |
| Read or rehydrate an error response in a browser | [Consume the error response](./tasks#consume-the-error-response-from-a-browser-client) |
| Declare a reusable catalog error and get autocomplete | [Catalog a reusable error](./tasks#catalog-a-reusable-error) |
| Build or validate a message code | [Build and validate a message code](./tasks#build-and-validate-a-message-code) |
| Inspect input shapes, precedence, and transforms | [Every shape and its output](./shapes#every-shape-and-its-output) |
| Read the HTTP response shape and middleware options | [Error shapes](./shapes#read-the-error-response-shape) |

## How it works

Three entry points build the same `ApplicationError` from the same input: `getError(opts)`, `new ApplicationError(opts)`, and `ApplicationError.getError(opts)`.

Two input shapes are accepted:

| Shape | Input | When to use |
|---|---|---|
| Free-form | `{ message, statusCode?, messageCode? }` | One-off failures at a throw site |
| Catalogued | `{ error: TErrorDefinition }` | Reusable errors declared once at module scope |

`message` can be a string (with optional sibling `messageCode` and `messageArgs`) or an object `{ text, code?, args? }`. On the catalogued form, `message` is a partial override: `{ message: { args } }` replaces only `args` and keeps the definition's `text` and `code`.

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';
import type { TErrorDefinition } from '@venizia/ignis-helpers';

const StockErrors = {
  LOW: {
    message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 0 } },
    statusCode: HTTP.ResultCodes.RS_4.Conflict,
  },
} as const satisfies Record<string, TErrorDefinition>;

getError({ message: 'Only %{n} left', messageCode: 'stock.low', messageArgs: { n: 2 } });
getError({ message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } } });
getError({ error: StockErrors.LOW, messageArgs: { n: 2 } });
```

Key behaviors:

- `normalized` is the single resolved object: `{ text, code, args }`. There is no flat `error.messageCode` property and no `extra.messageArgs` mirror.
- `MessageCode.resolve()` lower-cases non-empty strings and falls back to `MessageCode.DEFAULT` (`'core.system_error'`) when absent, empty, or not a string. `normalized.code` is always a string.
- `normalized.args` always defaults to `{}`, so callers can render with `translate(error.normalized.code, error.normalized.args)` without null checks.
- `messageCode` and `messageArgs` are inputs only. Use `transform` to replace the resolved `normalized` object.
- Unknown input keys ride into `extra` under their own names. Explicit `extra` merges with swept keys and wins on a key clash. `extra` is `undefined` when empty.
- `cause` is forwarded to native `Error.cause`, not `extra`. Passing `undefined` leaves `cause` unset.
- On the free-form branch, `error` is typed `error?: never`, while the catalogued branch requires a `TErrorDefinition`. Pass a caught error in `cause`, not `error`.

> [!IMPORTANT]
> **Use `ApplicationError.isApplicationError(error)`, never `instanceof ApplicationError`.** `ApplicationError` lives in `@venizia/ignis-inversion` and is re-exported by `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`. Across package boundaries (such as two nested copies installed by a package manager), `instanceof` returns `false`. `isApplicationError()` checks shape instead: an `Error` with a numeric `statusCode` and a non-null `normalized` object whose `text` is a string. A plain `Error` that only carries `statusCode` does not match.

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `error` | `TErrorDefinition` | required (catalogued) | Reusable error definition |
| `message` | `string \| { text, code?, args? }` | required (free-form) / definition's `message` | Template text or partial override |
| `messageCode` | `string` | `'core.system_error'` | Free-form code; lowest precedence |
| `statusCode` | `number` | `400` / definition's `statusCode` | HTTP status code |
| `messageArgs` | `Record<string, unknown>` | `{}` | Interpolation values for `normalized.args` |
| `cause` | `unknown` | `undefined` | Wrapped failure stored on `Error.cause` |
| `extra` | `Record<string, unknown>` | `undefined` | Context merged over unknown keys (wins on clash) |
| `transform` | `TErrorNormalizeTransformFn` | none | Builds `normalized` in place of the default |
| `logLevel` | `error \| emerg \| warn \| info \| debug` | `undefined` | Server log level (`warn` for 401/403/404/405, else `error`) |
| *any other key* | `unknown` | none | Swept into `extra` under its own name |

Precedence for `messageArgs` is `message.args`, then `messageArgs`, then the definition's `message.args`. See the full precedence table in [Error shapes](./shapes#precedence).

The consumed keys are `error`, `message`, `messageCode`, `statusCode`, `messageArgs`, `cause`, `extra`, `transform`, `logLevel`, and `name`. `name` is consumed so it does not land in `extra`, though nothing applies it to the error instance.

> [!WARNING]
> Pass a catalog definition as `getError({ error: DEF })`, never `getError({ ...DEF })`. Spreading hands `category` and `description` over as unknown keys, so they land in `error.extra` and reach the client response.

### Browser-safe imports

The error layer lives in `@venizia/ignis-inversion`, whose only runtime dependency is `reflect-metadata` (not imported by its entry file, so browser apps that only throw errors do not bundle it). It ships ES modules only.

- `@venizia/ignis-inversion`: `ApplicationError`, `getError`, `fromError`, `MessageCode`, `MessageTemplate`, `CoreErrorCodes`, `ErrorScopes`, `ErrorLogLevels`, and all error types.
- `@venizia/ignis-helpers/core`: re-exports the same error module without server-only modules.
- `@venizia/ignis-helpers/common`: re-exports `HTTP`, `Redact`, and `REDACTED`.

## Throw through the class

`ApplicationError.throw(opts)` throws what `getError(opts)` builds. `ApplicationError.throwNotSupported({ scope, feature })` throws a `501` with `CoreErrorCodes.NOT_SUPPORTED` (`'core.not_supported'`):

```typescript
import { ApplicationError } from '@venizia/ignis-helpers/core';

ApplicationError.throwNotSupported({ scope: 'ReportStore', feature: 'transactions' });
// 501, core.not_supported: "[ReportStore] transactions is not supported."
```

- Both return `never`.
- Both always throw a plain `ApplicationError`, even when called on a subclass.
- Neither writes a log line.

`CoreErrorCodes` also exposes `CoreErrorCodes.DATABASE_CONFLICT` (`'database.conflict'`).

## Read the error response shape

See [Error shapes: Read the error response shape](./shapes#read-the-error-response-shape) for the full HTTP response format, handler branches, redaction rules, and middleware options.

## Store the filled text where a plain reader shows it

See [Error tasks: Store the filled text](./tasks#store-the-filled-text-where-a-plain-reader-shows-it) for `toFilledText()`, `MessageTemplate.render()`, and the BullMQ example.

## Wrap a caught value of any type

See [Error tasks: Wrap a caught value of any type](./tasks#wrap-a-caught-value-of-any-type) for `ApplicationError.fromUnknown()`.

## See also

- [Error shapes](./shapes): input shapes, precedence, HTTP response shape, and middleware options
- [Error tasks](./tasks): common patterns, catalogs, `fromUnknown`, `toFilledText`, and browser consumption
- [Redaction](../redaction/): how `extra` and `normalized.args` are masked
- [Environment](../env/): `Environment.DEVELOPMENT_ENVS`
- [Controllers](/references/base/controllers): throwing errors in route handlers
- [Services](/references/base/services): error handling in business logic
- [Middlewares](/references/base/middlewares): `AppErrorMiddleware` and PostgreSQL error codes
- [Helpers overview](/extensions/helpers/): all available helpers

**Files:**

- [`packages/helpers/src/modules/error/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/error/index.ts): module barrel
- [`packages/kernel/src/models/common/schemas.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/models/common/schemas.ts): `ErrorSchema`, `TErrorOutput` (OpenAPI response schema)
- [`packages/inversion/src/modules/error/app-error.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/app-error.ts): `ApplicationError`, `getError`, `fromError`
- [`packages/inversion/src/modules/error/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/common/types.ts): `TError`, `TErrorDefinition`, `TErrorNormalized`, `TResponsedError`, `IErrorKeyRegistry`, `TRegisterErrors`
- [`packages/inversion/src/modules/error/core-error-codes.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/core-error-codes.ts): `CoreErrorCodes`
- [`packages/inversion/src/modules/error/definition.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/definition.ts): `ErrorScopes`, `TErrorScope`
- [`packages/inversion/src/modules/error/message-code.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/message-code.ts): `MessageCode`
- [`packages/inversion/src/modules/error/message-template.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/message-template.ts): `MessageTemplate`
- [`packages/kernel/src/middlewares/app-error/app-error.middleware.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/middlewares/app-error/app-error.middleware.ts): `BaseAppErrorMiddleware`
