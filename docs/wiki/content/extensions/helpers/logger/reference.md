---
title: Logger - Reference
description: "Architecture, entry points, LoggerFactory API, direct Winston cache, and export summary."
difficulty: intermediate
---

# Logger - Reference

Reference hub for logging in `@venizia/ignis-helpers`. For setup and common tasks, start with [Logger](/extensions/helpers/logger/).

## Sub-pages

| Topic | Page |
|---|---|
| Levels, provider rankings, `.for()` | [Levels and scopes](./reference/levels-and-scopes) |
| Placeholders, depth, `ErrorPrettier`, formats | [Formatting](./reference/formatting) |
| Winston console, file, and UDP transports | [Transports](./reference/transports) |
| `HfLogger`, `HfLogFlusher`, ring layout | [High-frequency reference](./reference/high-frequency) |
| `DEBUG` gate, color, `APP_ENV_LOGGER_*` | [Debug and environment variables](./reference/debug-and-env) |
| Common errors and silent drops | [Troubleshooting](./reference/troubleshooting) |
| Pino setup, peers, output modes | [Pino provider](/extensions/helpers/logger/pino) |
| Secret masking and string capping | [Redaction](/extensions/helpers/redaction/) |

## Architecture

```text
ILogger (interface)
  └─ AbstractLogger (abstract)
       ├─ ConsoleLogger          default provider, browser-safe
       ├─ HfLogger               ring-buffer logger for hot paths
       └─ BaseLogger (abstract)  scope, prefix, DEBUG gate, .for(), write()
            ├─ WinstonLogger     server provider (alias: Logger)
            └─ PinoLogger        throughput provider (/pino)
```

- `provider`, `level`, and `generation` live on `globalThis` symbols (`ignis:logger-provider`, `ignis:logger-level`, `ignis:logger-generation`), so multiple module copies stay in sync.
- `LoggerFactory.getLogger(scopes)` returns a cached `LoggerDelegator` checking generation and level on every call.
- The root barrel never imports `winston` or `pino`.
- At startup, `ServerLoggerStartup.selectDefault()` dynamically imports `@venizia/ignis-helpers/winston` and calls `LoggerFactory.useUnlessChosen({ provider: WinstonLogger })`. Missing `winston` keeps `ConsoleLogger` silently; other load errors log a warning and keep `ConsoleLogger`.

| Name | Follows `LoggerFactory.use()`? |
|---|---|
| `LoggerFactory.getLogger()` / `BaseHelper.logger` | Yes |
| `Logger` / `WinstonLogger` | No (separate cache) |
| `ConsoleLogger` / `PinoLogger` | Target providers |

## `LoggerFactory` methods

| Method | Signature | Behavior |
|---|---|---|
| `use` | `({ provider?, level? }) => void` | Sets provider/level across all factory wrappers |
| `useUnlessChosen` | `({ provider }) => void` | Sets provider only when none is chosen |
| `isChosen` | `() => boolean` | `true` after `use` or `useUnlessChosen` |
| `currentProvider` | `() => ILoggerProvider` | Chosen provider or `ConsoleLogger` |
| `currentLevel` | `() => TLogLevel \| undefined` | Factory level override, if set |
| `currentGeneration` | `() => number` | Counter bumped on provider change or reset |
| `reset` | `() => void` | Clears provider, level, and debug override; re-points to `ConsoleLogger` |
| `getLogger` | `(scopes: string[]) => ILogger` | Filters empty parts, joins with `'-'`, returns cached wrapper |

Invalid `level` passed to `use({ level })` is ignored and never opens `debug`. A valid `level` forces the debug gate (`debug` opens it; higher levels close it).

## Direct Winston cache (`Logger.get`)

`Logger.get(scope, customLogger?)` keeps its own cache separate from `LoggerFactory`. Passing a custom `winston.Logger` skips the cache and returns a fresh wrapper per call; `.for()` preserves that instance.

```typescript
import { Logger, WinstonLoggerFactory } from '@venizia/ignis-helpers/winston';

const customWinston = WinstonLoggerFactory.defineCustomLogger({
  transports: { info: {}, error: {} },
});

const loggerA = Logger.get('MyService', customWinston);
const loggerB = Logger.get('MyService', customWinston);
// loggerA !== loggerB
```

## Export summary

Entry points under `@venizia/ignis-helpers`: root (`.`), browser-pure (`/core`), Winston (`/winston`), and Pino (`/pino`).

| Export | Entry | Role |
|---|---|---|
| `ILogger`, `ILoggerProvider`, `TLogLevel` | root, `/core` | Contracts and level union |
| `AbstractLogger`, `BaseLogger` | root | Base classes (`instanceof`; scope prefix, `DEBUG` gate, `.for()`) |
| `ConsoleLogger` | root, `/core` | Default provider; masks nothing; ignores `APP_ENV_LOGGER_LEVEL` |
| `LoggerFactory` | root, `/core` | Global provider/level state and cached wrapper |
| `LoggerDebugGate` | root | Shared `debug` gate (`evaluate`, `isOpen`, `force`, `readEnvironment`, `FALSE_WORDS`) |
| `LoggerConfig` | root | `resolveLevel`, `resolveColorize` |
| `LogLevels` | root, `/core` | Constants, `SCHEME_SET`, `ORDER`, `isValid`, `isEnabled` |
| `LoggerFormats`, `TLoggerFormat` | root | `ConstClass` (`JSON`, `TEXT`, `values`, `isValid`) |
| `LogFormat` | root | `LogFormat.message({ message, args, inspectOptions? })` |
| `ErrorPrettier`, `IErrorSummary` | root | `format(...)`, `summarize(...)` |
| `HfLogger`, `HfLogFlusher`, `HF_SCOPE_MAX_BYTES`, `HF_MESSAGE_MAX_BYTES` | root | Ring-buffer logger, batch drainer, byte caps (types: `IHfLogFlusherOptions`, `THfLogLevel`, `THfSink`, `THfSinkBatch`) |
| `WinstonLogger` / `Logger` | `/winston` | Winston-backed `BaseLogger` |
| `WinstonLoggerFactory` | `/winston` | `defineCustomLogger`, `resolveDefaultTransportOptions`, `defaultLogger` |
| `WinstonFormatFactory`, `applicationLogFormatter` | `/winston` | Format builders and pre-built format |
| `DgramTransport` | `/winston` | UDP transport (`fromPartial`) |
| `ICustomLoggerOptions`, `IDgramTransportOptions`, `IFileTransportOptions` | `/winston` | Option types |
| `PinoLogger`, `PinoBackingLogger`, `PinoDestination` | `/pino` | Pino provider, backing singleton, destination plan |
| `PINO_CUSTOM_LEVELS`, `PinoFrequencies` | `/pino` | `emerg: 70` and roll frequencies (types: `IPinoLoggerOptions`, `TDestinationPlan`, `TFrequency`, `TPinoCustomLevelName`, `TPinoInstance`) |

## Color

See [Color](./reference/debug-and-env#color).

## See also

- [Logger](/extensions/helpers/logger/) - overview and common tasks
- [Pino provider](/extensions/helpers/logger/pino) - setup and output modes
- [HfLogger guide](/extensions/helpers/logger/hf-logger) - hot-path usage rules
