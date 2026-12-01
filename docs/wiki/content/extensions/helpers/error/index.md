---
title: Error
description: ApplicationError, the getError factory, and a catalog pattern for machine-readable error codes
difficulty: beginner
---

# Error

`getError()` builds an `ApplicationError` carrying an HTTP status and a machine-readable code - the house rule is `getError`, never `new Error`.

## In one example

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';

throw getError({
  message: 'User not found',
  statusCode: HTTP.ResultCodes.RS_4.NotFound,
  messageCode: 'core.user.not_found',
});
```

The framework's `AppErrorMiddleware` catches `ApplicationError` instances and formats them into a consistent JSON response.

## Find what you need

| You want to | Go to |
|---|---|
| Throw a one-off error with a status code | [Throw a free-form error](#throw-a-free-form-error) |
| Throw from a `never` position, or refuse a missing capability | [Throw through the class](#throw-through-the-class) |
| Re-throw an error you already caught and shaped | [Recognize an already-shaped error in a catch block](#recognize-an-already-shaped-error-in-a-catch-block) |
| Wrap whatever a `catch` caught, even a string or `null` | [Wrap a caught value of any type](#wrap-a-caught-value-of-any-type) |
| Declare a reusable, i18n-ready error once | [Catalog a reusable error](#catalog-a-reusable-error) |
| Get autocomplete on `messageCode` | [Register catalog keys for messageCode autocomplete](#register-catalog-keys-for-messagecode-autocomplete) |
| Build a message code outside a catalog | [Build a code outside a catalog](#build-a-code-outside-a-catalog) |
| See the exact JSON shape a client receives | [Read the error response shape](#read-the-error-response-shape) |
| Read or rehydrate a server error in a browser app | [Consume the error response from a browser client](#consume-the-error-response-from-a-browser-client) |
| Look up what a specific input produces | [Every shape and its output](#every-shape-and-its-output) |
| Confirm you're checking errors the safe way | [How it works](#how-it-works) - `ApplicationError.isApplicationError()`, never `instanceof` |

## How it works

- **Three equivalent entry points.** `getError(opts)`, `new ApplicationError(opts)`, and the static `ApplicationError.getError(opts)` all build the same object from the same input. Use the class form only when a direct reference reads better.
- **Two input shapes.** Free-form covers one-off failures - most throw sites. Catalogued raises a failure declared once at module scope, so its code, status, and default text can't drift across the call sites that raise it.

  | Shape | Input |
  |---|---|
  | Free-form | `{ message, statusCode?, messageCode? }` |
  | Catalogued | `{ error: TErrorDefinition }` |

- **One message shape everywhere.** `message` is either the historical string (with sibling `messageCode?`/`messageArgs?`), or an object mirroring `normalized`: `{ text, code?, args? }`. Both resolve to the same `normalized`:

  ```typescript
  getError({ message: 'Only %{n} left', messageCode: 'stock.low', messageArgs: { n: 2 } }); // flat
  getError({ message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } } });     // nested
  getError({ error: StockErrors.LOW, messageArgs: { n: 2 } });                              // catalogued
  ```

  On the catalogued form, `message` is a **partial** override. `{ message: { args } }` amends just the args and keeps the definition's `text`/`code`.

- **Precedence resolves most-specific-first.** See the [full precedence table](#every-shape-and-its-output) below - a definition's own `message.code` beats a flat `messageCode`.
- **`messageCode` always resolves to something.** `MessageCode.resolve()` lower-cases it and falls back to `MessageCode.DEFAULT` (`'core.system_error'`) when none is given or empty. `error.normalized.code` is never `undefined`.
- **`normalized` is the single source - there's no flat duplicate.** It's `{ text, code, args }`. `text` defaults to `message`; `code` and `args` resolve per the precedence table.
- **`args` is always populated, so no consumer needs a null check.** One lookup renders any error: `translate(error.normalized.code, error.normalized.args)`.
- **`messageCode` and `messageArgs` are INPUTS only.** There's no `error.messageCode` field, and `extra` never mirrors `messageArgs`. Pass `transform` to build `normalized` yourself in place of the default.
- **Any key the input doesn't declare rides into `extra`.** Attach whatever context your clients need: `getError({ message, transaction: {...} })` lands at `error.extra.transaction`. Passing `extra` explicitly works too - the two merge, and the explicit one wins on a clash.
- **`extra` carries caller context only.** It's `undefined` when there is nothing to carry.
- **`cause` reaches the native `Error.cause`, not `extra`.** Wrap a lower-level failure with `getError({ message, cause: originalError })`, and every tool that reads `.cause` sees it.
- **`error` is refused on the free-form branch (`error?: never`).** This makes `getError({ message, error: caughtError })` fail to compile, so the mistake is caught before runtime - use `cause` instead.

> [!IMPORTANT]
> **Use `ApplicationError.isApplicationError()`, never `instanceof ApplicationError`.** There is one `ApplicationError` class, defined in `@venizia/ignis-inversion`. `helpers` re-exports it, so a browser app can raise and read the same errors the server does. But `instanceof` still fails across a package boundary: two installed copies of inversion (two versions nested by a package manager) give one source class two runtime constructors. `ApplicationError.isApplicationError()` tests shape, not identity, so it works everywhere. The shape is an `Error` with a numeric `statusCode` and a `normalized` whose `text` is a string; a plain `Error` that only carries a `statusCode`, as an HTTP client's does, is not an `ApplicationError`.

**Options shared by both forms**

| Option          | Type                                  | Description                                                                                                     |
| --------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `message`       | `string \| { text, code?, args? }`     | Required on the free-form branch; a **partial** override on the catalogued branch (definition supplies what's omitted) |
| `messageCode`   | `string`                               | Free-form only, sibling to a string `message`. Lowest precedence |
| `statusCode`    | `number`                               | Defaults to `400`, or the definition's `statusCode` for the catalogued form                                     |
| `messageArgs`   | `Record<string, unknown>`              | Interpolation values. Reaches `normalized.args` - never `extra`. Lowest precedence, same rule as `messageCode`  |
| `cause`         | `unknown`                              | The wrapped failure - reaches `Error.cause` |
| `extra`         | `Record<string, unknown>`              | Explicit context, merged with any swept keys - and it wins on a clash                                           |
| `transform`     | `TErrorNormalizeTransformFn`           | Builds `normalized` in place of the default |
| `logLevel`      | `error \| emerg \| warn \| info \| debug` | The level the error handler logs this at. Defaults to `warn` for a 401, 403 or 404, else `error` |
| _anything else_ | `unknown`                              | Rides into `extra` under its own name. `getError({ message, transaction })` lands at `error.extra.transaction`  |

Notes on the options:

- `messageCode`: `message.code` and the definition's `message.code` both win over it.
- `cause`: use it to wrap a caught error. `error` is refused on the free-form branch for exactly this case.
- `transform`: receives `{ message: TErrorNormalized, statusCode, extra? }`. `message` is the default normalized being replaced, so `s => ({ ...s.message, text: 'x' })` amends one field.
- `logLevel`: lower it for an expected failure (`getError({ message, statusCode: 409, logLevel: 'warn' })`), or raise it to `error` or `emerg`. A 401, 403 or 404 logs at `warn` without it. It steers the server log only, never the response.

> [!WARNING]
> Spreading a definition is not the same as passing it as `error`. `getError({ error: DEF })` consumes the whole definition under one known key. `getError({ ...DEF })` hands its fields over individually. `category` and `description` are not in the consumed set, so they ride into `error.extra` under their own names. From there they reach the client response.
>
> The `message`/`statusCode` half does resolve the same way, because a definition's `message` is `{ text, code, args? }`, exactly the shape the free-form input accepts. The metadata half is what leaks. Always use `{ error: DEF }`.

The consumed keys are `error`, `message`, `messageCode`, `statusCode`, `messageArgs`, `cause`, `extra`, `transform`, `logLevel`, and `name`. Anything else you pass to `getError` lands in `error.extra`. That is the feature the last table row describes, and the reason the spread form is a trap.

## Throw through the class

`ApplicationError.throw(opts)` throws what `getError(opts)` builds. `ApplicationError.throwNotSupported({ scope, feature })` refuses a capability:

```typescript
import { ApplicationError } from '@venizia/ignis-helpers/core';

ApplicationError.throwNotSupported({ scope: 'ReportStore', feature: 'transactions' });
// 501, core.not_supported: "[ReportStore] transactions is not supported."
```

- Both return `never`.
- Both build a plain `ApplicationError`, also when called on a subclass.
- Neither writes a log line.
- `CoreErrorCodes.NOT_SUPPORTED` is the code, from `@venizia/ignis-helpers/core`.

## Every shape and its output

Every row below is the real output, and the catalogued rows all use this definition:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';

const DEF = {
  message: {
    text: 'A category named "%{name}" already exists.',
    code: 'server.commerce.category.duplicate',
    args: { name: '?' },
  },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
} as const satisfies TErrorDefinition;
```

**Free-form, flat** - the historical shape, unchanged:

| Input | `message` | `statusCode` | `normalized` |
|-------|-----------|--------------|--------------|
| `{ message: 'Broke' }` | `Broke` | `400` | `{ text: 'Broke', code: 'core.system_error', args: {} }` |
| `{ message: 'Broke', messageCode: 'a.b' }` | `Broke` | `400` | `{ text: 'Broke', code: 'a.b', args: {} }` |
| `{ message: 'Only %{n} left', messageArgs: { n: 2 } }` | `Only %{n} left` | `400` | `{ text: 'Only %{n} left', code: 'core.system_error', args: { n: 2 } }` |
| `{ message, messageCode: 'stock.low', messageArgs: { n: 2 }, statusCode: 409 }` | `Only %{n} left` | `409` | `{ text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } }` |

**Free-form, object** - `text` is the only required field. Each row is identical to its flat twin above:

| Input | `normalized` |
|-------|--------------|
| `{ message: { text: 'Broke' } }` | `{ text: 'Broke', code: 'core.system_error', args: {} }` |
| `{ message: { text: 'Broke', code: 'a.b' } }` | `{ text: 'Broke', code: 'a.b', args: {} }` |
| `{ message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } } }` | `{ text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } }` |

**Catalogued** - omit a field and the definition supplies it:

| Input | `message` | `statusCode` | `normalized.code` | `normalized.args` |
|-------|-----------|--------------|-------------------|-------------------|
| `{ error: DEF }` | the definition's text | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, messageArgs: { name: 'Vé' } }` | the definition's text | `409` | `server.commerce.category.duplicate` | `{ name: 'Vé' }` |
| `{ error: DEF, message: { args: { name: 'Vé' } } }` | the definition's text | `409` | `server.commerce.category.duplicate` | `{ name: 'Vé' }` |
| `{ error: DEF, message: { text: 'Custom' } }` | `Custom` | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, message: { code: 'override.code' } }` | the definition's text | `409` | `override.code` | `{ name: '?' }` |
| `{ error: DEF, message: 'Custom' }` | `Custom` | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ error: DEF, statusCode: 410 }` | the definition's text | `410` | `server.commerce.category.duplicate` | `{ name: '?' }` |
| `{ ...DEF }` (spread) | the definition's text | `409` | `server.commerce.category.duplicate` | `{ name: '?' }` |

The spread row matches only because this `DEF` carries nothing but `message` and `statusCode`. Add `category` or `description` to it and the spread moves them into `extra`, where the `{ error: DEF }` form leaves them behind.

**Context and cause:**

| Input | Output |
|-------|--------|
| `{ message, extra: { categoryId: 42 } }` | `extra: { categoryId: 42 }` |
| `{ message, userId: 7, transaction: { id: 12 } }` | `extra: { userId: 7, transaction: { id: 12 } }` - swept |
| `{ message, userId: 7, extra: { userId: 9 } }` | `extra: { userId: 9 }` - explicit wins |
| `{ message, cause: err }` | `Error.cause = err`; `extra` stays `undefined` |
| `{ message, error: caughtError }` | **does not compile** - use `cause` |

**Transform** - `message` in the snapshot IS the default being replaced:

```typescript
getError({
  message: { text: 'Only %{n} left', code: 'stock.low', args: { n: 2 } },
  transform: snapshot => ({ ...snapshot.message, text: 'Chỉ còn 2 vé.' }),
});
// error.message           -> 'Only %{n} left'   (the raw text stays)
// error.normalized.text   -> 'Chỉ còn 2 vé.'
// error.normalized.code   -> 'stock.low'
// error.normalized.args   -> { n: 2 }
```

**Precedence,** most specific first - note a definition's `message.code` beats a flat `messageCode`:

| Resolves | Order |
|----------|-------|
| `normalized.code` | `message.code` -> the definition's `message.code` -> `messageCode` -> `MessageCode.DEFAULT` |
| `normalized.args` | `message.args` -> `messageArgs` -> the definition's `message.args` -> `{}` |
| `normalized.text` | `message.text` (or a string `message`) -> the definition's `message.text` -> `''` |
| `statusCode` | `statusCode` -> the definition's `statusCode` -> `400` |

## Common tasks

### Throw a free-form error

The most common shape - a `message` and a status.

```typescript
throw getError({
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
  message: 'Username already exists',
});
```

### Recognize an already-shaped error in a catch block

```typescript
import { ApplicationError } from '@venizia/ignis-helpers';

try {
  await someOperation();
} catch (error) {
  if (ApplicationError.isApplicationError(error)) {
    throw error; // already shaped - surface as-is
  }
  throw getError({
    message: 'Operation failed',
    statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
  });
}
```

### Wrap a caught value of any type

A `catch` variable is `unknown`: it can be an `Error`, a string, `null` or anything else that was thrown. `ApplicationError.fromUnknown({ error })` turns it into an `ApplicationError` and never throws, so the `catch` block cannot fail on the way out.

```typescript
import { ApplicationError } from '@venizia/ignis-helpers';

try {
  await someOperation();
} catch (error) {
  throw ApplicationError.fromUnknown({ error });
}
```

| The caught value | The result |
|---|---|
| An `ApplicationError` (also one from another installed copy of the package) | The same instance, untouched |
| Anything else | A new `ApplicationError` with the original as `cause` |

The new error is built from three reads, each guarded so a throwing getter or a Proxy reads as absent:

- **`statusCode`.** The value's `statusCode` when it is an integer from 400 to 599, else its `status` (what Hono's `HTTPException` and an HTTP client's error carry) when it is an integer from 400 to 499. Anything else, such as `200`, `404.5`, `'404'` or a `status` of `502`, gives `500` and an unexpected error (see below).
- **Message.** The value's `message` when it is a non-blank string. Otherwise the fixed text `An unknown value was thrown`. The value is never turned into text with `String()`, so a thrown object or symbol is not printed. A control character in the message, such as a newline, is escaped as `\u000a`, so the message stays on one line.
- **`cause`.** The original value, as thrown. A thrown `undefined` leaves `cause` unset.

> [!WARNING]
> What a client reads depends on the value. A value that carries a valid HTTP status (above) keeps that status and its message: whoever threw it chose to answer with it. Outside the development environments (`local`, `debug`, `development`, `dev`, `sit`) a 5xx keeps the status, and its message is `Internal Server Error`. Any other value (a driver error, a string, an error with no status) becomes a 500 that the error middleware answers as an UNEXPECTED error: `Internal Server Error` in production, with nothing from the value in the response. Its real message (one line, control characters escaped), the original as `cause` and the stack stay in the log only. Outside production the message is shown, as for any unexpected error. To answer a client with a message you chose, build the error yourself with `getError`.

### Catalog a reusable error

Declare it once; every call site raises it by reference instead of retyping the code and status.

```typescript
import { ErrorScopes, getError, HTTP } from '@venizia/ignis-helpers';
import type { TErrorDefinition } from '@venizia/ignis-helpers';

const CategoryErrors = {
  CREATE_DUPLICATE_NAME: {
    message: {
      text: 'A category named "%{name}" already exists.',
      code: 'server.commerce.category.create.duplicate_name',
    },
    statusCode: HTTP.ResultCodes.RS_4.Conflict,
    category: ErrorScopes.VALIDATION,
  },
} as const satisfies Record<string, TErrorDefinition>;

throw getError({ error: CategoryErrors.CREATE_DUPLICATE_NAME, messageArgs: { name: 'Vé' } });
// Equivalent, using the catalogued form's partial override instead:
throw getError({ error: CategoryErrors.CREATE_DUPLICATE_NAME, message: { args: { name: 'Vé' } } });
```

`ErrorScopes` groups a failure by intent - `AUTH`, `VALIDATION`, `BUSINESS`, `SYSTEM`, `INTEGRATION`. `statusCode` can't do this job: a `409` is a business conflict in one place and a validation clash in another.

> [!WARNING]
> `category` is catalog **metadata only** - it does not reach the error response. `getError` reads `message.text`, `message.code` and `statusCode` off a definition and ignores the rest. Use it to group and filter catalogs (ops dashboards, translator exports). Don't expect a client to receive it.

### Register catalog keys for `messageCode` autocomplete

Augment the module the file already imports from. `IErrorKeyRegistry` is declared in `@venizia/ignis-inversion` and re-exported by `helpers`. Merging follows the re-export, so either name populates the same registry.

```typescript
import type { TRegisterErrors } from '@venizia/ignis-helpers';

declare module '@venizia/ignis-helpers' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof CategoryErrors> {}
}
```

> [!WARNING]
> TypeScript only treats `declare module` as an **augmentation** when the file imports that module. Name a module the file never imports and it silently becomes an inert ambient declaration - no error, no keys registered, autocomplete quietly empty.

Declare `message.code` as a literal string, not through `MessageCode.build()` - `build()` returns `string`, which would widen the registry to `Record<string, true>` and destroy the autocomplete.

### Build a code outside a catalog

`MessageCode.build()` validates at import time instead of shipping a malformed code into production.

```typescript
import { MessageCode } from '@venizia/ignis-helpers';

const NOT_FOUND = MessageCode.build({ parts: ['core', 'user', 'not_found'] });
// 'core.user.not_found' - throws if a segment isn't lower snake_case, or fewer than 2 parts
```

### Read the error response shape

`AppErrorMiddleware` (from `@venizia/ignis`) routes every thrown value into one of five shapes. All five carry `message`, `statusCode`, `normalized` and `details`. Only an intentional error can carry `extra`. The code lives at `normalized.code` - there is no flat `messageCode` on the response.

| What was thrown                           | Status  | `normalized.code`                                        | `message`                                                             | `extra`                                               |
| ----------------------------------------- | ------- | ------------------------------------------------------ | --------------------------------------------------------------------- | ----------------------------------------------------- |
| `ZodError` (validation)                   | 422     | the first issue's `params.code`, else its raw Zod code | that issue's message; per-field list in `details.cause`               | never                                                 |
| DB client error (SQLSTATE class 22/23/44) | 400     | a [`core.database.*` code](/references/base/middlewares#_2-postgresql-constraint-violations) | a fixed, safe summary - never the driver's text                       | never                                                 |
| Transient DB conflict (40001/40P01)       | 409     | `database.conflict`                                    | a fixed retry message                                                 | never                                                 |
| `getError(...)` - intentional             | its own | its own                                                | its own, with each `%{key}` filled from `normalized.args`; `Internal Server Error` for a 5xx in production | when the throw site attached `extra` or unknown keys  |
| Anything else                             | 500     | `core.system_error`                                    | `Internal Server Error` in production; the raw message in development | never                                                 |

Only the intentional branch reports what the throw site wrote. The other four **replace** the message - a driver error can carry SQL, schema, and constraint names. `normalized` is built from that replacement, so it can never leak what `message` just scrubbed.

`rootKey` (e.g. `new AppErrorMiddleware({ logger, rootKey: 'error' }).value()`) nests any of these under that key.

A `statusCode` outside 400-599 answers 500.

The handler is fail-closed on environment. It exposes `stack` and `cause` in `details` only for `Environment.DEVELOPMENT_ENVS`: `local`, `debug`, `development`, `dev`, `sit`. Everything else - including `alpha`, `staging`, a typo, or an unset `NODE_ENV` - gets the sanitized shape:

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

`extra` is absent entirely when the throw site attached no context of its own.

> [!IMPORTANT]
> **`messageCode` and `extra.messageArgs` are GONE from the response.** They duplicated `normalized.code` and `normalized.args`. Read `normalized` - it is the only source. A client still reading either must migrate: `translate(error.messageCode, error.extra?.messageArgs)` becomes `translate(error.normalized.code, error.normalized.args)`.
>
> Note the two `details`. The inner one is context the throw site attached - it went through `extra`. The outer one is the middleware's own request info. They're unrelated despite sharing a name.

> [!NOTE]
> `message` is ready to show: the middleware fills each `%{key}` with `String(args[key])` from `normalized.args`. `normalized.text` keeps the template, so a client that translates `code` + `args` formats it itself. A `transform` changes only `normalized.text`.
>
> A key with no arg stays as written. Outside production, the middleware logs one warning naming the code and the missing keys. `Error.message` and the log line keep the template, so an arg value never leaves the redacted `args` map.

### Store the filled text where a plain reader shows it

`error.message` stays the template, so a reader that only knows `.message` - a job queue's failure reason, a third-party log - shows `%{key}`. Fill it where you hand the error over:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';

const error = getError({
  message: { text: 'Only %{available} left of %{sku}.', code: 'stock.unavailable' },
  messageArgs: { available: 2, sku: 'TRA-01' },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
});

error.toFilledText(); // 'Only 2 left of TRA-01.'
error.message; // 'Only %{available} left of %{sku}.' - unchanged
```

For a BullMQ processor, which stores `job.failedReason = error.message`:

```typescript
const processor = async (job: Job) => {
  try {
    return await handle(job);
  } catch (error) {
    throw ApplicationError.isApplicationError(error) ? new Error(error.toFilledText(), { cause: error }) : error;
  }
};
```

Fill only where you choose to. A filled text carries every arg value inline, outside the `args` map a log redacts by key. `MessageTemplate.render({ text, args })` is the same fill, and also returns the keys it found no arg for.

> [!WARNING]
> `toFilledText()` is a method, so it exists only on a real `ApplicationError`. An error body read from a response is a plain object: `(body as ApplicationError).toFilledText()` compiles, then throws `toFilledText is not a function`. Rebuild it first with `fromError({ error: body }).toFilledText()`, or fill the shape directly with `MessageTemplate.render({ text: body.normalized?.text ?? '', args: body.normalized?.args }).text`. A response `message` is already filled by the server, so a client rarely needs either.
>
> For the same reason, an object literal typed `ApplicationError` - a test fixture, a mock - no longer compiles. Build it with `getError(...)`.

### Consume the error response from a browser client

The error layer lives in `@venizia/ignis-inversion`, not in helpers, precisely so a browser app can
share it. Its only dependency is `reflect-metadata`; it ships ES modules only, and pulls in no server module. A frontend
throws its own failures with the same `getError` the server uses, and reads the server's with the
same field names.

**Reading is all most clients need.** `normalized` is on every error response:

- `getError` always builds one.
- A foreign error gets one synthesized.
- A `ZodError` builds its own.

So there's no null-check and no parsing step: one lookup handles every case.

```ts
const { error } = await response.json(); // `error` is the rootKey, if one is configured

translate(error.normalized.code, error.normalized.args);
```

**Rehydrating** is for the client that wants one `catch` block for both a server failure and a
locally thrown one. `fromError` inverts the response the middleware emitted:

```ts
import { ApplicationError, fromError } from '@venizia/ignis-inversion';

const { error } = await response.json();
throw fromError({ error }); // now an ApplicationError - ApplicationError.isApplicationError() is true
```

| Wire field   | Where it lands                                                                    |
| ------------ | --------------------------------------------------------------------------------- |
| `normalized` | `normalized`, verbatim - `text`, `code` and `args` round-trip unchanged           |
| `message`    | `normalized.text`, but only when `normalized` is missing entirely                 |
| `statusCode` | `statusCode`; `400` when the payload carries none                                 |
| `extra`      | `extra`, verbatim                                                                 |
| `requestId`  | `extra.requestId` - it is the identifier a support ticket quotes, so it survives   |
| `details`    | dropped - `url` and `path` the client already knows, and `stack` is the server's   |

Every field of `TResponsedError` is optional by design: a client parses what a gateway, a proxy or an
older server actually sent. A body that is not an IGNIS error at all still yields an
`ApplicationError`, degraded to `MessageCode.DEFAULT` and status `400`. No call site branches on
a parse failure.

> [!TIP]
> Same rule here: prefer `ApplicationError.isApplicationError()` over `instanceof ApplicationError`. See the [callout above](#how-it-works) for why - a browser app bundles its own copy of the class, so `instanceof` fails across the boundary.

**Common status codes**

| Scenario                 | Status | `HTTP.ResultCodes` path    |
| ------------------------ | ------ | -------------------------- |
| Invalid input            | 400    | `RS_4.BadRequest`          |
| Missing/invalid auth     | 401    | `RS_4.Unauthorized`        |
| Insufficient permissions | 403    | `RS_4.Forbidden`           |
| Resource not found       | 404    | `RS_4.NotFound`            |
| Duplicate resource       | 409    | `RS_4.Conflict`            |
| Server failure           | 500    | `RS_5.InternalServerError` |

## See also

- [Controllers](/references/base/controllers) - throwing errors in route handlers
- [Services](/references/base/services) - error handling in business logic
- [Middlewares](/references/base/middlewares) - the `AppErrorMiddleware` handler
- [Environment](/extensions/helpers/env/) - `Environment.DEVELOPMENT_ENVS`, the error-detail boundary
- [Helpers Overview](/extensions/helpers/) - all available helpers

**Files:**

- [`packages/helpers/src/modules/error/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/error/index.ts) - module barrel
- [`packages/kernel/src/base/models/common/schemas.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/models/common/schemas.ts) - `ErrorSchema`, `TErrorOutput` (the RESPONSE schema, for OpenAPI)
- [`packages/inversion/src/modules/error/app-error.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/app-error.ts) - `ApplicationError` (with `fromError`, `fromUnknown` and `ApplicationError.isApplicationError`), `getError`, `fromError`
- [`packages/inversion/src/modules/error/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/common/types.ts) - `TError`, `TErrorDefinition`, `TErrorNormalized`, `TResponsedError`, `IErrorKeyRegistry`, `TRegisterErrors`
- [`packages/inversion/src/modules/error/definition.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/definition.ts) - `ErrorScopes`, `TErrorScope`
- [`packages/inversion/src/modules/error/message-code.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/inversion/src/modules/error/message-code.ts) - `MessageCode`
