---
title: Logger
description: "Scoped, cached logging via LoggerFactory: console by default, Winston on the server, Pino by choice."
difficulty: beginner
---

# Logger

IGNIS gives every helper a scoped `ILogger`. `LoggerFactory` builds loggers from one provider: `ConsoleLogger` by default, `WinstonLogger` when `@venizia/ignis` starts an application (if `winston` is installed), or the provider you choose with `LoggerFactory.use`.

## Smallest example

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['UserService']);
logger.info('User created');
// Output: [UserService] User created
```

Every `BaseHelper` subclass gets `this.logger` from the same factory, pre-scoped to the helper.

## How it works

- **Typed against `ILogger`.** Consumers and `BaseHelper.logger` use `ILogger`, never a concrete provider class.
- **Provider-based.** `LoggerFactory.use({ provider, level })` picks the engine and optional level floor. The default provider is `ConsoleLogger`, which needs no extra install and runs in browsers. For higher throughput, use [Pino](/extensions/helpers/logger/pino).
- **Redaction by provider.** Winston, Pino, and `HfLogger` (with arguments) mask secrets in arguments through `LogFormat.message`; the message template itself is not masked. `@venizia/ignis` switches to `WinstonLogger` during `initialize()` only when `winston` is installed; on a server without `winston`, the logger stays on `ConsoleLogger` (the default provider), which masks nothing and passes arguments straight to `console.*`, where `%j`, `%s`, and `Error` rendering are the console's own.
- **Scoped and cached.** `LoggerFactory.getLogger(scopes)` filters empty strings, joins segments with `-`, and caches one delegating wrapper per scope. Existing wrappers follow `LoggerFactory.use()` automatically, even if created at import time.
- **Direct Winston cache.** `Logger.get(scope)` (from `@venizia/ignis-helpers/winston`) keeps its own cache separate from `LoggerFactory`. Passing a custom `winston.Logger` skips the cache and returns a fresh wrapper on every call.
- **Method scoping.** `.for(methodName)` returns a logger scoped to `<scope>-<methodName>`.
- **Level floor.** `APP_ENV_LOGGER_LEVEL` (default `debug`) is read by Winston and Pino only; `ConsoleLogger` ignores it. A valid `level` passed to `LoggerFactory.use` applies to all providers and overrides the debug gate.
- **`debug` is gated.** All providers share `LoggerDebugGate` unless `LoggerFactory.use({ level })` overrides it. See [Debug logging behavior](./reference/debug-and-env#debug-logging-behavior).

Five levels exist: `debug`, `info`, `warn`, `error`, and `emerg`, plus generic `.log(level, ...)`. See [Levels and scopes](./reference/levels-and-scopes).

### Winston transports

| Transport | Enabled when |
|---|---|
| Console | Always |
| Daily-rotating file | `APP_ENV_LOGGER_FOLDER_PATH` is set (non-blank) |
| UDP (`DgramTransport`) | All four `APP_ENV_LOGGER_DGRAM_*` variables are set |

Rotation and UDP belong to Winston (`@venizia/ignis-helpers/winston`). Output format follows `APP_ENV_LOGGER_FORMAT` (default `text` in Winston; NDJSON in Pino unless `text` with no folder path). Color appears only on the console in development `NODE_ENV` values. See [Color](./reference/debug-and-env#color).

For extreme hot paths, use [HfLogger](/extensions/helpers/logger/hf-logger). For all exports and options, see the [Logger reference](./reference).

## Common tasks

### Get a scoped logger

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const scoped = LoggerFactory.getLogger(['Payment', 'Stripe']); // [Payment-Stripe]
const single = LoggerFactory.getLogger(['MyService']); // [MyService]
```

### Scope logs to a method

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

interface ICreateUserInput {
  email: string;
}

class UserService {
  private readonly logger = LoggerFactory.getLogger(['UserService']);

  async createUser(data: ICreateUserInput): Promise<void> {
    this.logger.for('createUser').info('Creating user: %j', data);
    // Output: [UserService-createUser] Creating user: {"email":"..."}
  }
}
```

### Log an `Error` with `%s`

Pair an `Error` argument with `%s` so `LogFormat.message` (under Winston, Pino, and `HfLogger` with arguments) renders it through `ErrorPrettier` instead of dumping enumerable driver properties like `query` or `params`. Reserve `%j` and `%o` for plain data objects. Under `ConsoleLogger`, arguments pass straight to `console.*` with the console's own `%j`, `%s`, and `Error` rendering.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['UserService']);
const error = new Error('Unique constraint violation');

logger.error('Failed to create user: %s', error);
```

Under Winston, Pino, and `HfLogger` (with arguments), `%j` is still supported and safe: it runs through `Redact.toJSONSafe`, which masks secrets in arguments, bounds depth, and replaces circular or repeated references. The message template itself is not masked, and an `Error` with `%s` masks credentials in `message`, `cause`, `errors[]`, diagnostics (`hint`, `detail`, `table`, `constraint`), `stack`, `args`, and `extra`. `ErrorPrettier.summarize()` stays raw. `ConsoleLogger` masks nothing. See [Formatting](./reference/formatting) and [Redaction](/extensions/helpers/redaction/).

### Format errors explicitly with `ErrorPrettier`

Use `ErrorPrettier.format` when you want options like `includeStack: false`, `messageCode`, or `extra`. Use `ErrorPrettier.summarize` for a structured `IErrorSummary` object (`maxCauseDepth` default `5`, `maxStackFrames` default `10`).

```typescript
import { ErrorPrettier, LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['UserService']);
const error = new Error('Failed query');

logger.error('Failed to create user | %s', ErrorPrettier.format({ error, includeStack: false }));
const summary = ErrorPrettier.summarize({ error });
logger.error('Summary error name: %s', summary.name ?? 'Error');
```

### Switch output format and enable file rotation

```bash
APP_ENV_APPLICATION_NAME=my-service
APP_ENV_LOGGER_FORMAT=json
APP_ENV_LOGGER_FOLDER_PATH=./app_data/logs
APP_ENV_LOGGER_FILE_MAX_FILES=30d
```

See [Environment variables](./reference/debug-and-env#environment-variables) for all defaults and [Transports](./reference/transports) for programmatic options.

### Swap the logger on a helper

Assign your own `ILogger` (for example, a test spy) before or after the first read of `this.logger`.

```typescript
import type { ILogger } from '@venizia/ignis-helpers';

const swapLogger = (opts: { helper: { logger: ILogger }; spy: ILogger }): void => {
  opts.helper.logger = opts.spy;
};
```

Before assignment, `this.logger` resolves lazily and is stored as a non-enumerable property. Subclasses cannot redeclare `logger` as a field because it is an accessor on `BaseHelper` (`TS2610`).

### Choose the provider and the level

Call `LoggerFactory.use({ provider, level })` once at your entrypoint. Both fields are optional.

```typescript
import { LogLevels, LoggerFactory } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
```

- `ConsoleLogger` and `LoggerFactory` are exported from `@venizia/ignis-helpers/core` for browser bundles.
- `@venizia/ignis` calls `LoggerFactory.useUnlessChosen({ provider: WinstonLogger })` during `initialize()`.
- Existing loggers re-point on their next call because provider, level, and generation slots live on `globalThis`.
- `LoggerFactory.reset()` clears the provider, level, and debug override back to defaults.

In a browser app:

```typescript
import { LogLevels, LoggerFactory } from '@venizia/ignis-helpers/core';

LoggerFactory.use({ level: import.meta.env.DEV ? LogLevels.DEBUG : LogLevels.INFO });
```

In a React project, `react-hooks/rules-of-hooks` flags `LoggerFactory.use(...)` because it starts with `use`. Suppress it at the call site instead of detaching the method:

```typescript
import { LogLevels, LoggerFactory } from '@venizia/ignis-helpers/core';

// eslint-disable-next-line react-hooks/rules-of-hooks -- static method, not a React hook
LoggerFactory.use({ level: LogLevels.INFO });
```

### Forward logs over UDP (Winston)

Set all four `APP_ENV_LOGGER_DGRAM_*` variables. If any one is missing or falsy, UDP is skipped. An invalid port throws at startup.

```bash
APP_ENV_LOGGER_DGRAM_HOST=127.0.0.1
APP_ENV_LOGGER_DGRAM_PORT=5000
APP_ENV_LOGGER_DGRAM_LABEL=my-app
APP_ENV_LOGGER_DGRAM_LEVELS=error,warn,info
```

## See also

- [Logger reference](./reference) - architecture, API summary, and all sub-pages
- [Formatting](./reference/formatting) - `%s` vs `%j`, inspection depth, and `ErrorPrettier`
- [Pino provider](/extensions/helpers/logger/pino) - throughput provider setup and output modes
- [HfLogger guide](/extensions/helpers/logger/hf-logger) - ring-buffer logging for hot paths
- [Redaction](/extensions/helpers/redaction/) - secret masking and string truncation
