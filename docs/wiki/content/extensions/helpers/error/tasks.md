---
title: Error Tasks
description: Common tasks for throwing, wrapping, cataloging, formatting, and consuming IGNIS errors
difficulty: beginner
---

# Error Tasks

Recipes for `getError()`, `ApplicationError`, error catalogs, message codes, and browser clients. See [Error](./) for the overview and [Error shapes](./shapes) for response formats.

## Throw a free-form error

See [In one example](./#in-one-example) for the minimal `getError()` call with `HTTP.ResultCodes`.

## Recognize an already-shaped error in a catch block

Check with `ApplicationError.isApplicationError()` and forward unknown failures as `cause`:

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

`ApplicationError.fromUnknown({ error })` turns any `unknown` value into an `ApplicationError` without throwing:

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

- An `ApplicationError` (any package copy) is returned untouched.
- Any other value is wrapped with the original as `cause` (`undefined` leaves `cause` unset). Guarded reads treat throwing getters or Proxy traps as absent:
  - `statusCode`: integer `statusCode` in `400..599`, else integer `status` in `400..499`; otherwise `500` with an internal unexpected marker.
  - `message`: non-blank string `message`, else `'An unknown value was thrown'`. Control characters (`< 0x20`, `0x7f..0x9f`, `U+2028`, `U+2029`) are escaped as `\uXXXX`.

> [!WARNING]
> A wrapped value with a valid HTTP status keeps that status and message (in production, 5xx still returns `'Internal Server Error'`). Any other value is marked unexpected, so production answers `'Internal Server Error'` and keeps its real message, `cause`, and stack in logs only.

## Store the filled text where a plain reader shows it

`error.message` stays a template so logs redact values in `args` by key. Call `toFilledText()` when handing the error to a reader that only shows `.message`:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

const error = getError({
  message: { text: 'Only %{available} left of %{sku}.', code: 'server.core.stock.reserve.unavailable' },
  messageArgs: { available: 2, sku: 'TRA-01' },
  statusCode: HTTP.ResultCodes.RS_4.Conflict,
});

error.toFilledText(); // 'Only 2 left of TRA-01.'
error.message; // 'Only %{available} left of %{sku}.'
```

For a BullMQ processor, which persists `job.failedReason = error.message`:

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
          messageCode: error.normalized.code,
          cause: error,
        });
      }

      throw error;
    }
  };
};
```

Filled text puts arg values inline outside `args`, so key-based redaction no longer applies. `MessageTemplate.render({ text, args })` performs the same fill and returns `{ text, missing }`.

> [!WARNING]
> Plain JSON bodies from HTTP responses do not have `toFilledText()`. Rebuild with `fromError({ error: body }).toFilledText()`, or call `MessageTemplate.render({ text: body.normalized?.text ?? '', args: body.normalized?.args }).text`.

## Consume the error response from a browser client

Import `fromError` from `@venizia/ignis-inversion`. Responses are bare by default; unwrap `{ error }` only if `configs.error.rootKey` is `'error'`.

```typescript
import { fromError } from '@venizia/ignis-inversion';
import type { TResponsedError } from '@venizia/ignis-inversion';

const fetchData = async (url: string) => {
  const response = await globalThis.fetch(url, { signal: AbortSignal.timeout(5_000) });

  if (!response.ok) {
    const parsed: unknown = await response.json();

    if (typeof parsed !== 'object' || parsed === null) {
      throw fromError({ error: { message: `HTTP ${response.status}`, statusCode: response.status } });
    }

    const body: TResponsedError = parsed;

    throw fromError({ error: body });
  }

  return response.json();
};
```

Translate the caught error with `error.normalized.code` and `error.normalized.args`.

| Wire field | Destination in `ApplicationError` |
|---|---|
| `normalized` | `normalized` (`code` passed through `MessageCode.resolve()`) |
| `message` | `normalized.text` only when `normalized.text` is missing |
| `statusCode` | `statusCode` (`400` when absent) |
| `extra` | `extra`, verbatim |
| `requestId` | `extra.requestId` (when defined and not already set in `extra`) |
| `details` | Dropped |

Passing `null` or `undefined` to `fromError({ error })` throws a `TypeError`. Non-JSON proxy errors cause `response.json()` to throw; verify the parsed body is a non-null object before calling `fromError()`.

## Catalog a reusable error

Declare errors once at module scope with `as const satisfies` so `message.code` stays a literal string for registry augmentation:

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
```

`ErrorScopes` defines `AUTH`, `VALIDATION`, `BUSINESS`, `SYSTEM`, and `INTEGRATION`. `category` and `description` are metadata only and are ignored by `getError({ error: DEF })`.

## Register catalog keys for messageCode autocomplete

Augment the module that the file already imports (`IErrorKeyRegistry` lives in `@venizia/ignis-inversion` and is re-exported by `@venizia/ignis-helpers`; uses `CategoryErrors` from above):

```typescript
import type { TRegisterErrors } from '@venizia/ignis-helpers';

declare module '@venizia/ignis-helpers' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof CategoryErrors> {}
}
```

> [!WARNING]
> TypeScript ignores `declare module` unless the file imports that module. Also declare `message.code` as a literal string, not `MessageCode.build()`, which returns `string` and disables autocomplete.

## Build and validate a message code

`MessageCode` enforces dot-separated lower snake_case segments (`/^[a-z0-9]+(_[a-z0-9]+)*$/`) with at least 2 segments at runtime. Application error codes should use 5 segments (`<app>.<module>.<entity>.<action>.<reason>`).

```typescript
import { MessageCode } from '@venizia/ignis-helpers/core';

const NOT_FOUND = MessageCode.build({
  parts: ['server', 'core', 'user', 'read', 'not_found'],
});

MessageCode.isValid(NOT_FOUND); // true
MessageCode.isValid('InvalidCode'); // false
MessageCode.resolve('USER.NOT_FOUND'); // 'user.not_found'
MessageCode.resolve(undefined); // 'core.system_error'
```

- `build({ parts })` throws on fewer than 2 segments or any non-snake_case segment.
- `isValid(code)` accepts `unknown`, never throws, and returns `boolean`.
- `resolve(code)` lower-cases non-empty strings and falls back to `'core.system_error'`.

## See also

- [Error overview](./)
- [Error shapes](./shapes)
- [HTTP.ResultCodes](../types/reference#http-resultcodes)
