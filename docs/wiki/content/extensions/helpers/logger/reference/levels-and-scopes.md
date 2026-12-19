---
title: Logger - Levels and Scopes
description: "Log level vocabulary, provider numeric rankings, gating rules, LogLevels helpers, and .for() method scoping."
difficulty: intermediate
---

# Logger - Levels and Scopes

Every `ILogger` exposes five levels with direct methods (`debug`, `info`, `warn`, `error`, `emerg`), a generic `log(level, message, ...args)` method, and `.for(methodName)` for method-level scoping.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['OrderService']);
logger.debug('Payload size: %s', 42);
logger.info('Order created');
logger.warn('Retrying payment gateway');
logger.error('Payment failed');
logger.emerg('Database pool exhausted');
logger.log('warn', 'Fallback path used');
```

## Level vocabulary

Severity runs `emerg` > `error` > `warn` > `info` > `debug` in every provider. A threshold admits its own level and every level more severe than it.

| Level | Meaning | Typical use |
|---|---|---|
| `emerg` | Fatal process state | Out of memory, unrecoverable corruption, imminent shutdown |
| `error` | Operation failed | Caught failures; pair an `Error` argument with `%s` |
| `warn` | Unexpected but handled | Retries, fallbacks, deprecated usage |
| `info` | Business or lifecycle event | Request milestones, boot phases, state transitions |
| `debug` | Developer diagnostics | Values and timings gated by `LoggerDebugGate` |

## Provider level numbering

Each provider maps the five names to its own numbers. Read these numbers only when inspecting a specific provider.

| Provider | Direction | `emerg` / `error` / `warn` / `info` / `debug` |
|---|---|---|
| Winston | Lower is more severe | `0` / `0` / `1` / `2` / `3` |
| Pino | Higher is more severe | `70` / `50` / `40` / `30` / `20` |
| `HfLogger` | Higher is more severe | `4` / `3` / `2` / `1` / `0` |

Winston assigns `0` to both `emerg` and `error`, so a Winston transport cannot admit `emerg` while filtering out `error`.

## Winston default colors

`WinstonLoggerFactory.defineCustomLogger` registers these default colors unless you pass custom `colors`:

| Level | Priority | Color |
|---|---|---|
| `error` | `0` | `red` |
| `emerg` | `0` | `red` |
| `warn` | `1` | `yellow` |
| `info` | `2` | `green` |
| `debug` | `3` | `blue` |

## How level gating works

Three checks can filter a log line:

1. **`LoggerFactory.use({ level })`** sits in front of all providers via `LoggerDelegator`. A valid `level` drops lines below it and overrides `LoggerDebugGate`. Invalid values are ignored.
2. **`LoggerDebugGate`** gates `debug` in every provider (`ConsoleLogger`, `WinstonLogger`, `PinoLogger`, and `HfLogger`). See [Debug logging behavior](./debug-and-env#debug-logging-behavior).
3. **`APP_ENV_LOGGER_LEVEL`** (default `debug`) is read by `WinstonLoggerFactory.defineCustomLogger` and `PinoBackingLogger.buildOptions`. `ConsoleLogger` ignores `APP_ENV_LOGGER_LEVEL`.

On `WinstonLogger`, `isLevelEnabled(level)` runs before formatting, so filtered lines skip `LogFormat.message`. On `PinoLogger`, `LogFormat.message` runs before the call reaches the backing pino instance.

## `LogLevels` helper

`LogLevels` exposes the level constants, the severity `ORDER` array, validation, and threshold comparison.

```typescript
import { LogLevels } from '@venizia/ignis-helpers';
import type { TLogLevel } from '@venizia/ignis-helpers';

const level: TLogLevel = LogLevels.INFO;
const valid = LogLevels.isValid('warn'); // true
const invalid = LogLevels.isValid('trace'); // false
const passes = LogLevels.isEnabled({ level: 'warn', threshold: 'info' }); // true
const blocked = LogLevels.isEnabled({ level: 'debug', threshold: 'info' }); // false
```

`LogLevels.isEnabled({ level, threshold })` returns `true` if either string is unknown, so a typo never silently hides a line. `LoggerConfig.resolveLevel({ configured })` trims and lowercases input: unset or blank strings return `'debug'` silently, while non-blank invalid strings log a warning to `console.warn` and fall back to `'debug'`.

## Method-scoped logging with `.for()`

`.for(methodName)` appends `-${methodName}` to the current scope (or uses `methodName` directly when the parent scope is empty).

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

- `LoggerFactory` wrappers return cached child wrappers from `LoggerFactory.getLogger([childScope])`.
- Default-backed `WinstonLogger` and `PinoLogger` return cached children.
- Custom-backed `WinstonLogger` returns a fresh child holding the same custom Winston instance.
- `ConsoleLogger` creates a new `ConsoleLogger` for each call.
- `HfLogger` calls `HfLogger.get(\`${this.scope}-${methodName}\`)`. If the parent scope is empty, `HfLogger.for('run')` keeps a leading dash (`-run`).

## See also

- [Logger reference](../reference) - factory methods and full API summary
- [Debug and environment variables](./debug-and-env) - `DEBUG` gate and `APP_ENV_LOGGER_LEVEL`
- [Formatting](./formatting) - placeholders and `ErrorPrettier`
