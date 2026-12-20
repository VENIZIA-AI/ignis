---
title: Error Tasks
description: Common tasks for throwing, wrapping, cataloging, formatting, and consuming IGNIS errors
difficulty: beginner
---

# Error Tasks

Practical recipes for `getError()`, `ApplicationError`, error catalogs, message codes, and browser clients. For the mental model, see [Error](./). For response shapes, see [Error shapes](./shapes).

## Throw a free-form error

Use `getError()` with a `message` and an `HTTP.ResultCodes` constant:

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';

throw getError({
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
  message: 'Username already exists',
});
```

## Recognize an already-shaped error in a catch block

Check with `ApplicationError.isApplicationError()` (see [How it works](./#how-it-works) for why `instanceof` fails across package boundaries), and pass the original failure as `cause` when re-throwing a new error:

```typescript
import { ApplicationError, getError, HTTP } from '@venizia/ignis-helpers';

const run = async (someOperation: () => Promise<void>) => {
  try {
    await someOperation();
  } catch (error) {
    if (ApplicationError.isApplicationError(error)) {
      throw error;
    }

    throw getError({
      message: 'Operation failed',
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      cause: error,
    });
  }
};
```

## Wrap a caught value of any type

A `catch` value is `unknown`. `ApplicationError.fromUnknown({ error })` turns any value into an `ApplicationError` without throwing:

```typescript
import { ApplicationError } from '@venizia/ignis-helpers/core';

const run = async (someOperation: () => Promise<void>) => {
  try {
    await someOperation();
  } catch (error) {
    throw ApplicationError.fromUnknown({ error });
  }
};
```

| Caught value | Result |
|---|---|
| An `ApplicationError` (any package copy) | The same instance, untouched |
| Anything else | A new `ApplicationError` with the original as `cause` |

For non-`ApplicationError` values, three guarded reads run (a throwing getter or Proxy trap reads as absent):

- **`statusCode`:** the value's integer `statusCode` in `400..599`, else its integer `status` in `400..499` (Hono `HTTPException` or HTTP client errors). Anything else becomes `500` and marks the error as unexpected.
- **`message`:** the value's non-blank string `message`, else `'An unknown value was thrown'`. Control characters (`< 0x20`, C1 `0x7f..0x9f`, `U+2028`, and `U+2029`) are escaped as `\uXXXX` so the message stays on one line.
- **`cause`:** the original thrown value (`undefined` leaves `cause` unset).

> [!WARNING]
> A wrapped value with a valid HTTP status keeps that status and message (outside `DEVELOPMENT_ENVS`, a 5xx keeps its status and answers `'Internal Server Error'`). Any other value is marked unexpected with a non-enumerable symbol, so the middleware answers `'Internal Server Error'` in production and keeps the real message, `cause`, and stack in logs only. Build the error with `getError()` to send a chosen message.

## Store the filled text where a plain reader shows it

`error.message` stays the template, so readers that only inspect `.message` (such as a job queue's failure reason) show raw `%{key}` placeholders. Call `toFilledText()` at the boundary where you hand the error over:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

const error = getError({
  message: { text: 'Only %{available} left of %{sku}.', code: 'stock.unavailable' },
  messageArgs: { available: 2, sku: 'TRA-01' },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
});

error.toFilledText(); // 'Only 2 left of TRA-01.'
error.message; // 'Only %{available} left of %{sku}.'
```

For a BullMQ processor, which stores `job.failedReason = error.message` (`handle` is your job handler):

```typescript
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';
import type { Job } from 'bullmq';

const createProcessor = (handle: (job: Job) => Promise<unknown>) => {
  return async (job: Job) => {
    try {
      const result = await handle(job);

      return result;
    } catch (error) {
      if (ApplicationError.isApplicationError(error)) {
        throw getError({
          message: error.toFilledText(),
          statusCode: error.statusCode,
          cause: error,
        });
      }

      throw error;
    }
  };
};
```

Filled text puts every arg value inline, outside the `args` map that loggers redact by key. `MessageTemplate.render({ text, args })` performs the same fill and also returns `{ text, missing }`.

> [!WARNING]
> `toFilledText()` exists only on real `ApplicationError` instances, not on plain JSON bodies from an HTTP response. Rebuild first with `fromError({ error: body }).toFilledText()`, or call `MessageTemplate.render({ text: body.normalized?.text ?? '', args: body.normalized?.args }).text`. Build test fixtures and mocks with `getError()`, not object literals.

## Consume the error response from a browser client

Import `fromError` from `@venizia/ignis-inversion` (see [Browser-safe imports](./#browser-safe-imports) for what browser bundles include).

The default response body is **bare**. Destructure `{ error }` only when `configs.error.rootKey` is set to `'error'`:

```typescript
import { fromError } from '@venizia/ignis-inversion';
import type { TResponsedError } from '@venizia/ignis-inversion';

const fetchData = async (url: string, translate: (code: string, args: Record<string, unknown>) => string) => {
  const response = await fetch(url);

  if (!response.ok) {
    const body: TResponsedError = await response.json();

    // Reading only:
    const label = translate(body.normalized?.code ?? 'core.system_error', body.normalized?.args ?? {});
    console.error(label);

    // Or rehydrating so ApplicationError.isApplicationError() is true:
    throw fromError({ error: body });
  }

  return response.json();
};
```

Use `ApplicationError.isApplicationError()` to check rehydrated errors; see [How it works](./#how-it-works).

### How `fromError()` maps wire fields

| Wire field | Where it lands |
|---|---|
| `normalized` | `normalized`, with `code` lower-cased by `MessageCode.resolve()` (defaults to `'core.system_error'`) |
| `message` | `normalized.text` only when `normalized.text` is missing |
| `statusCode` | `statusCode` (`400` when absent) |
| `extra` | `extra`, verbatim |
| `requestId` | `extra.requestId` (when defined and not already set in `extra`) |
| `details` | Dropped |

Every field of `TResponsedError` is optional so gateways, proxies, and older servers still parse cleanly. Passing `null` or `undefined` as `error` throws a `TypeError`.

For standard HTTP status constants, see [HTTP.ResultCodes](../types/reference#http-resultcodes).

## Catalog a reusable error

Declare each error once at module scope so its code, status, and default text cannot drift across call sites:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { ErrorScopes, getError } from '@venizia/ignis-helpers/core';
import type { TErrorDefinition } from '@venizia/ignis-helpers/core';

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

export const throwDuplicateCategory = (name: string): never => {
  throw getError({ error: CategoryErrors.CREATE_DUPLICATE_NAME, messageArgs: { name } });
};

export const throwDuplicateWithMessage = (name: string): never => {
  throw getError({ error: CategoryErrors.CREATE_DUPLICATE_NAME, message: { args: { name } } });
};
```

`ErrorScopes` groups failures by intent: `AUTH`, `VALIDATION`, `BUSINESS`, `SYSTEM`, and `INTEGRATION`. `as const satisfies` keeps `message.code` as a literal string so registry augmentation works below.

> [!WARNING]
> `category` and `description` are catalog metadata only. `getError({ error: DEF })` ignores them, so they never reach the client response. Do not spread definitions into `getError({ ...DEF })`; see [How it works](./#how-it-works).

## Register catalog keys for messageCode autocomplete

Augment the module that your file already imports (`CategoryErrors` is declared in the section above). `IErrorKeyRegistry` is declared in `@venizia/ignis-inversion` and re-exported by `@venizia/ignis-helpers`, so declaration merging populates the same registry:

```typescript
import type { TRegisterErrors } from '@venizia/ignis-helpers';

declare module '@venizia/ignis-helpers' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof CategoryErrors> {}
}
```

> [!WARNING]
> TypeScript treats `declare module` as an augmentation only when the file imports that module. Naming a module the file never imports creates an inert declaration with no error and no autocomplete.

Declare `message.code` as a literal string, not through `MessageCode.build()`. `build()` returns `string`, which widens the registry and removes autocomplete.

## Build and validate a message code

`MessageCode` enforces dot-separated lower snake_case segments with at least two parts (`/^[a-z0-9]+(_[a-z0-9]+)*$/`):

```typescript
import { MessageCode } from '@venizia/ignis-helpers/core';

const NOT_FOUND = MessageCode.build({ parts: ['core', 'user', 'not_found'] }); // 'core.user.not_found'
MessageCode.isValid(NOT_FOUND); // true
MessageCode.isValid('InvalidCode'); // false
MessageCode.resolve('USER.NOT_FOUND'); // 'user.not_found'
MessageCode.resolve(undefined); // 'core.system_error'
```

- `MessageCode.build({ parts })` throws when called (at import time when declared at module scope) if there are fewer than 2 segments or any segment is not lower snake_case.
- `MessageCode.isValid(code)` accepts `unknown`, never throws, and returns `boolean`.
- `MessageCode.resolve(code)` lower-cases non-empty strings and falls back to `MessageCode.DEFAULT` (`'core.system_error'`).

## See also

- [Error overview](./): how `getError()` and `ApplicationError` work
- [Error shapes](./shapes): precedence tables, response shape, and middleware options
- [HTTP.ResultCodes](../types/reference#http-resultcodes): full status code constant table
- [Redaction](../redaction/): masking secrets in logged or returned error data
- [Middlewares](/references/base/middlewares): `AppErrorMiddleware` and database errors
