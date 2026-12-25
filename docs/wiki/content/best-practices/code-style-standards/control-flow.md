# Control Flow & Organization

Why does a missing brace or an empty `catch` block create the hardest bugs to trace in production? Like guardrails on a mountain road, strict braces, exhaustive switches, and loud errors force failures to surface right where they happen.

## Braces, Switches, and Loops

- **Mandatory braces (`curly`):** Always use `{}` on `if`, `for`, `while`, and `do-while`.
- **Switch statements:** Wrap every `case` in `{}` (`unicorn/switch-case-braces`) and include a `default` branch (`default-case`, exempt in tests).
- **Named loop heads (`@venizia/no-call-in-loop-head`):** Assign calls to a `const` before `for...of` or `for...in` (`const entries = Object.entries(map); for (const [key, value] of entries)`).
- **Flat nesting (`max-depth: 3`):** Return early or extract a helper before a fourth nested block.

```typescript
import { Statuses } from '@venizia/ignis';
import { ConstClass, HTTP, type TConstValue } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

class AccountStatuses extends ConstClass {
  static readonly ACTIVATED = Statuses.ACTIVATED;
  static readonly SUSPENDED = Statuses.SUSPENDED;
}

type TAccountStatus = TConstValue<typeof AccountStatuses>;

const describeStatus = (opts: { status: TAccountStatus }): string => {
  const { status } = opts;

  switch (status) {
    case AccountStatuses.ACTIVATED: {
      return 'enabled';
    }
    case AccountStatuses.SUSPENDED: {
      return 'disabled';
    }
    default: {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: `[describeStatus] Unknown status: ${status} | Use AccountStatuses`,
      });
    }
  }
};
```

## Logging

Classes extending `BaseHelper` (services, controllers, repositories, helpers) inherit `this.logger`. Scope each call with `this.logger.for('methodName')` instead of typing `[methodName]` inside the message.

Outside `BaseHelper`, call `LoggerFactory.getLogger(['Scope'])` and type the field as `ILogger` (`@venizia/ignis-helpers/core`) - never a concrete provider class or `console` (`no-console`).

```typescript
import { BaseService } from '@venizia/ignis';

export class StorageBindingService extends BaseService {
  constructor() {
    super({ scope: StorageBindingService.name });
  }

  async syncRemote(opts: { key: string }): Promise<void> {
    const { key } = opts;
    this.logger.for('syncRemote').info('Starting sync | key: %s', key);

    try {
      await Promise.resolve();
    } catch (error) {
      this.logger.for('syncRemote').error('Sync failed | key: %s | error: %s', key, error);
      throw error;
    }
  }
}
```

Use `%s` for strings and `Error` instances, `%o` or `%j` for plain objects (never string concatenation). `ILogger` has five levels: `emerg`, `error`, `warn`, `info`, and `debug`.

> [!WARNING]
> Always log `Error` instances with `%s`, never `%j` - `message` and `stack` are non-enumerable, so `%j` drops them. Objects passed to `%s` inspect up to `APP_ENV_LOGGER_INSPECT_DEPTH` levels deep (default `5`; invalid or negative values fall back to `5`).
>
> Secret-looking keys, bearer tokens, and URL credentials are redacted to `[REDACTED]` automatically. `APP_ENV_LOGGER_DO_REDACT=false` disables key masking and credential/URL scrubbing (only cycle breaking and string length capping remain active) - never set it in production.

Never swallow an error in `catch` (`@venizia/no-silent-catch`). See [Async Style](./async-style).

## Standardized Errors

Throw with `getError({ ... })` or `ApplicationError.throw({ ... })` (`@venizia/ignis-helpers/core`) and `HTTP.ResultCodes.*` (`@venizia/ignis-helpers/common`). Never use `new Error(...)` (`@venizia/no-new-error`), `new ApplicationError(...)`, or raw status numbers (`@venizia/prefer-framework-api`).

- **Internal failures:** Format messages as `[Scope][method] what happened | what to do`.
- **Client-facing failures:** Reference a catalogued `TErrorDefinition` with a five-segment code (`<app>.<module>.<entity>.<action>.<reason>`), never inline codes.

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';

const assertConfigured = (opts: { apiKey?: string }): void => {
  const { apiKey } = opts;

  if (!apiKey) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[PaymentService][init] Missing apiKey | Set APP_ENV_PAYMENT_API_KEY',
    });
  }
};

const readMessage = (opts: { error: unknown }): string | undefined => {
  const { error } = opts;

  return ApplicationError.isApplicationError(error) ? error.normalized.text : undefined;
};
```

> [!NOTE]
> Check error identity with `ApplicationError.isApplicationError(error)`, never `instanceof ApplicationError` (`@venizia/prefer-framework-api` enforces this). Two ESM/CJS copies in a monorepo produce separate class identities, breaking `instanceof`. Read the normalized `{ text, code, args }` payload from `error.normalized`.

## Import Order

`bun fmt` sorts imports (`[fmt.sortImports]` in the starter `fmt.toml`), so never order them by hand. There is no blank line between the groups, except after `react`:

```typescript
import { UserService } from '#src/services';
import { z } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { QueryBuilder } from '../query';
import { AbstractRepository } from './base';
```

The order is `react`, then the project's own `#src/...` paths, then packages and Node built-ins (`node:` prefix required), then relative files.

Do not add decorative section separator banners (`// ---- Constants ----`) - split files that grow hard to scan instead.

## See Also

- [Error Handling](../error-handling) - Catalogued errors and error middleware
- [Async Style](./async-style) - Silent catch and promise rules
- [Logger Helper](../../extensions/helpers/logger/) - Providers and transports
