---
title: Logger - Reference
description: "Reference hub for LoggerFactory, ConsoleLogger, WinstonLogger, PinoLogger, HfLogger, and every logger export."
difficulty: intermediate
---

# Logger - Reference

Reference for `@venizia/ignis-helpers` logging. It covers provider selection, caching, import paths, and the full export summary. For a quick introduction, start with the [Logger overview](/extensions/helpers/logger/).

## Find what you need

| Topic | Page |
|---|---|
| Log levels, priorities, and `.for()` scoping | [Levels and scopes](./reference/levels-and-scopes) |
| `%s`, `%j`, `%o`, inspection depth, `ErrorPrettier`, and formatters | [Formatting](./reference/formatting) |
| Winston console, rotating file, and UDP transports | [Transports](./reference/transports) |
| `HfLogger`, `HfLogFlusher`, and the 256-byte ring format | [High-frequency logger](./reference/high-frequency) |
| `DEBUG` gate, ANSI color rules, and all `APP_ENV_LOGGER_*` variables | [Debug and environment variables](./reference/debug-and-env) |
| Common error messages and fixes | [Troubleshooting](./reference/troubleshooting) |
| Pino provider guide and peer packages | [Pino provider](/extensions/helpers/logger/pino) |
| Secret masking, URL scrubbing, and string truncation | [Redaction](/extensions/helpers/redaction/) |

## Architecture and ILogger

The logger module has four files at its root (`index.ts`, `abstract.ts`, `base.ts`, `console.ts`) and six folders:

- `common/` holds the contract, constants, and `LoggerDebugGate`.
- `factory/` holds `LoggerFactory` and its delegating wrapper.
- `formatting/` holds `LogFormat` and `ErrorPrettier`.
- `winston/` holds `WinstonLogger`, formatters, and `DgramTransport`.
- `pino/` holds `PinoLogger`, backing singleton, and destination planner.
- `hf/` holds `HfLogger`, `HfLogFlusher`, and the ring buffer.

```text
ILogger (interface)
  └─ AbstractLogger (abstract)
       ├─ ConsoleLogger          default provider, browser-safe
       ├─ HfLogger               ring-buffer logger for hot paths
       └─ BaseLogger (abstract)  scope, prefix, DEBUG gate, .for(), write()
            ├─ WinstonLogger     server provider (alias: Logger)
            └─ PinoLogger        throughput provider (/pino sub-path)
```

Key design rules:

- Consumers type against `ILogger`, never a concrete provider class.
- `LoggerFactory.use({ provider, level })` stores provider, level, and a generation counter on `globalThis` symbols (`ignis:logger-provider`, `ignis:logger-level`, `ignis:logger-generation`). Two module copies in one bundle share the same state.
- Every call on a factory-issued `LoggerDelegator` checks the generation counter and level slots on `globalThis`, so `use()` re-points existing loggers on their next line without rebuilding them.
- `ConsoleLogger` is the default provider. `@venizia/ignis` selects `WinstonLogger` at `initialize()` via `useUnlessChosen` when `winston` is installed and your app has not chosen a provider.
- The root barrel (`@venizia/ignis-helpers`) is provider-free. It never loads `winston` or `pino`.
- `LoggerFactory`, `ConsoleLogger`, `LogLevels`, `ILogger`, `ILoggerProvider`, and `TLogLevel` are also exported from `@venizia/ignis-helpers/core` for browser bundles.

### Which names follow `LoggerFactory.use()`

| Name | Role | Follows `use()`? |
|---|---|---|
| `LoggerFactory.getLogger()` | Cached `LoggerDelegator` wrapper | Yes |
| `BaseHelper.logger` | Lazy getter backed by `LoggerFactory.getLogger()` | Yes |
| `Logger` / `WinstonLogger` | Concrete Winston class (`Logger.get` has its own cache) | No |
| `ConsoleLogger` / `PinoLogger` | Concrete provider classes | Target providers |

## Quick reference

| Class | Extends | Use case |
|---|---|---|
| `LoggerFactory` | None | Provider/level choice and cached `ILogger` acquisition |
| `ConsoleLogger` | `AbstractLogger` | Default console provider, browser-safe |
| `WinstonLogger` (`Logger`) | `BaseLogger` | Server provider with console, rotating file, and UDP |
| `PinoLogger` | `BaseLogger` | Throughput provider on `/pino` with NDJSON output |
| `HfLogger` | `AbstractLogger` | Ring-buffer logger for hot paths |
| `HfLogFlusher` | None | Background drain for `HfLogger` |
| `DgramTransport` | `winston-transport.Transport` | Winston UDP transport |

## Import paths

```typescript
// Provider-neutral core (root barrel)
import {
  AbstractLogger,
  BaseLogger,
  ConsoleLogger,
  ErrorPrettier,
  HfLogFlusher,
  HfLogger,
  LogFormat,
  LogLevels,
  LoggerConfig,
  LoggerDebugGate,
  LoggerFactory,
  LoggerFormats,
} from '@venizia/ignis-helpers';
import type { IErrorSummary, ILogger, ILoggerProvider, TLogLevel, TLoggerFormat } from '@venizia/ignis-helpers';

// Browser-pure subset
import { ConsoleLogger as BrowserConsoleLogger, LoggerFactory as BrowserLoggerFactory } from '@venizia/ignis-helpers/core';

// Winston provider (optional peers: winston, winston-transport, winston-daily-rotate-file)
import {
  DgramTransport,
  Logger,
  WinstonFormatFactory,
  WinstonLogger,
  WinstonLoggerFactory,
  applicationLogFormatter,
} from '@venizia/ignis-helpers/winston';
import type {
  ICustomLoggerOptions,
  IDgramTransportOptions,
  IFileTransportOptions,
} from '@venizia/ignis-helpers/winston';

// Pino provider (optional peers: pino, pino-pretty, pino-roll)
import { PinoBackingLogger, PinoDestination, PinoLogger } from '@venizia/ignis-helpers/pino';
```

## Creating an instance

### Using `LoggerFactory.getLogger`

`LoggerFactory.getLogger(scopes)` filters out empty strings, joins the rest with `-`, and caches one `LoggerDelegator` per scope.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['MyService']);
logger.info('Service initialized');
// Output: [MyService] Service initialized

const scoped = LoggerFactory.getLogger(['Payment', '', 'Stripe']);
scoped.info('Charge created');
// Output: [Payment-Stripe] Charge created
```

### Using `Logger.get` directly

`Logger.get(scope, customLogger?)` returns a `WinstonLogger` and keeps its own cache separate from `LoggerFactory`. Passing a custom `winston.Logger` skips the cache and returns a fresh wrapper on every call.

```typescript
import { Logger, WinstonLoggerFactory } from '@venizia/ignis-helpers/winston';

const defaultScoped = Logger.get('MyService');
const sameScoped = Logger.get('MyService');
// defaultScoped === sameScoped

const customWinston = WinstonLoggerFactory.defineCustomLogger({
  transports: {
    info: { file: { prefix: 'custom', folder: './logs' } },
    error: { file: { prefix: 'custom-error', folder: './logs' } },
  },
});

const customA = Logger.get('MyService', customWinston);
const customB = Logger.get('MyService', customWinston);
// customA !== customB (fresh wrapper each call, same Winston instance)
```

Calling `.for(methodName)` on a custom-backed `WinstonLogger` preserves that custom Winston instance.

### Choosing the provider and level

`LoggerFactory.use({ provider, level })` accepts any `ILoggerProvider` (a class with `static get(scope: string): ILogger`) and an optional `TLogLevel`.

```typescript
import { LogLevels, LoggerFactory } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
```

| Method | Signature | Behavior |
|---|---|---|
| `use` | `({ provider?, level? }) => void` | Sets provider and/or level across all factory wrappers |
| `useUnlessChosen` | `({ provider }) => void` | Sets provider only when none is chosen yet |
| `isChosen` | `() => boolean` | Returns `true` after `use` or `useUnlessChosen` sets a provider |
| `currentProvider` | `() => ILoggerProvider` | Returns the chosen provider or `ConsoleLogger` |
| `currentLevel` | `() => TLogLevel \| undefined` | Returns the factory level override, if set |
| `currentGeneration` | `() => number` | Returns the counter bumped on provider change or reset |
| `reset` | `() => void` | Clears provider, level, and debug override; re-points to console |
| `getLogger` | `(scopes: string[]) => ILogger` | Returns the cached `LoggerDelegator` for the joined scopes |

An invalid `level` passed to `use({ level })` is ignored and never opens `debug`. A valid `level` overrides the shared debug gate: `LogLevels.DEBUG` opens it, and any higher level closes it.

## API summary

| Export | Kind | Summary |
|---|---|---|
| `ILogger` | interface | `debug`, `info`, `warn`, `error`, `emerg`, `log`, and `for` |
| `ILoggerProvider` | interface | Static provider contract: `get(scope: string): ILogger` |
| `AbstractLogger` | abstract class | `ILogger` as a class for `instanceof` across all providers |
| `BaseLogger` | abstract class | Scope prefix, `LoggerDebugGate` check, `.for()`, abstract `write()` |
| `ConsoleLogger` | class | Default browser-safe provider; ignores `APP_ENV_LOGGER_LEVEL` |
| `LoggerFactory` | class | Provider/level state on `globalThis` and cached `LoggerDelegator` |
| `LoggerDebugGate` | class | Shared `debug` gate (`evaluate`, `isOpen`, `force`, `readEnvironment`) |
| `LoggerConfig` | class | `resolveLevel` and `resolveColorize` helpers |
| `LogLevels` | class | `ERROR`, `EMERG`, `WARN`, `INFO`, `DEBUG`, `ORDER`, `isValid`, `isEnabled` |
| `LoggerFormats` | class | `JSON`, `TEXT`, and `isValid` |
| `TLogLevel` | type | Union of `LogLevels` values |
| `TLoggerFormat` | type | `'json' \| 'text'` |
| `LogFormat` | class | `LogFormat.message({ message, args, inspectOptions? })` |
| `ErrorPrettier` | class | `format(...)` and `summarize(...)` for readable error output |
| `IErrorSummary` | interface | Structured return shape of `ErrorPrettier.summarize` |
| `HfLogger` | class | Ring-buffer `ILogger` (`get`, `encodeMessage`, `log` byte overload) |
| `HfLogFlusher` | class | Batch drainer for `HfLogger` (`flush`, `start`, `stop`) |
| `WinstonLogger` / `Logger` | class (`/winston`) | Winston-backed `BaseLogger` (`Logger` is its alias) |
| `WinstonLoggerFactory` | class (`/winston`) | `defineCustomLogger`, `resolveDefaultTransportOptions`, `defaultLogger` |
| `WinstonFormatFactory` | class (`/winston`) | `prep`, `deepSplat`, `textLine`, `json`, `pretty`, `log`, `assembly`, `applicationLogFormatter` |
| `applicationLogFormatter` | const (`/winston`) | Pre-built format using `APP_ENV_APPLICATION_NAME` |
| `DgramTransport` | class (`/winston`) | Custom Winston UDP transport (`fromPartial`) |
| `IFileTransportOptions` | interface (`/winston`) | Rotating file transport options |
| `IDgramTransportOptions` | interface (`/winston`) | UDP transport options |
| `ICustomLoggerOptions` | interface (`/winston`) | Options for `WinstonLoggerFactory.defineCustomLogger` |
| `PinoLogger` | class (`/pino`) | Pino-backed `BaseLogger` |
| `PinoBackingLogger` | class (`/pino`) | `buildOptions`, `get`, `set` for the shared pino instance |
| `PinoDestination` | class (`/pino`) | `mapFrequency`, `mapMaxFilesToCount`, `resolvePlan`, `build` |

## Color

ANSI color rules moved to [Color in Debug and environment variables](/extensions/helpers/logger/reference/debug-and-env#color).

## What each level means

Level definitions, provider numbering, and `LogLevels` helpers moved to [Levels and scopes](./reference/levels-and-scopes).

## Message Formatting

`%s`, `%j`, `%o`, `ErrorPrettier`, and Winston formatters moved to [Formatting](./reference/formatting).

## Transports

Console, daily-rotating file, and UDP transports moved to [Transports](./reference/transports).

## Debug Logging Behavior

The shared `DEBUG` gate moved to [Debug logging behavior](./reference/debug-and-env#debug-logging-behavior).

## High-Frequency Logger

`HfLogger`, `HfLogFlusher`, and the ring layout moved to [High-frequency logger](./reference/high-frequency).

## Environment Variables

The `APP_ENV_LOGGER_*` tables moved to [Environment variables](./reference/debug-and-env#environment-variables).

## Troubleshooting

Common errors and fixes moved to [Troubleshooting](./reference/troubleshooting).

## See also

- [Logger overview](/extensions/helpers/logger/) - introduction and common tasks
- [Pino provider](/extensions/helpers/logger/pino) - setup, output modes, and differences from Winston
- [HfLogger guide](/extensions/helpers/logger/hf-logger) - rules and limits for hot-path logging
- [Redaction](/extensions/helpers/redaction/) - `Redact` methods and masked key rules
