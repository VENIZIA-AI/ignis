---
title: Pino Provider
description: "Throughput logger provider: NDJSON output, one-line registration via LoggerFactory.use, optional peers, and differences from Winston."
difficulty: intermediate
---

# Pino Provider

`PinoLogger` is the throughput provider behind `ILogger`, exported from `@venizia/ignis-helpers/pino`. The default provider is `ConsoleLogger`, and `@venizia/ignis` selects `WinstonLogger` at startup unless your application chooses another provider.

| Provider | Default output | Typical throughput (per line) |
|---|---|---|
| Winston | Colorized console, rotating info/error files, UDP | ~1.2 to 1.6 us/line |
| Pino | Newline-delimited JSON (NDJSON) | ~0.5 to 0.6 us/line |

Measured per log line on the same machine; exact latency depends on hardware and destination.

## Registration

Call `LoggerFactory.use` once at your entrypoint:

```typescript
// src/index.ts
import { LogLevels, LoggerFactory } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
```

Because your app chose a provider, `@venizia/ignis` keeps Pino and does not select Winston. Every `BaseHelper.logger` and `LoggerFactory.getLogger()` wrapper (including wrappers captured at import time) switches to Pino on its next call.

`Logger.get(...)` and `WinstonLoggerFactory.defineCustomLogger(...)` name Winston explicitly and do not follow `LoggerFactory.use()`.

## Installing peers

The root barrel (`@venizia/ignis-helpers`) never imports `pino`. Install only the optional peers you need:

| Peer | Needed when |
|---|---|
| `pino` | Always when importing `@venizia/ignis-helpers/pino` |
| `pino-pretty` | `APP_ENV_LOGGER_FORMAT=text` **and** `APP_ENV_LOGGER_FOLDER_PATH` is unset or blank |
| `pino-roll` | `APP_ENV_LOGGER_FOLDER_PATH` is set (non-blank) |

A missing peer throws an install-hint error before any worker thread spawns.

## Output modes

`APP_ENV_LOGGER_FOLDER_PATH` takes priority over `APP_ENV_LOGGER_FORMAT`.

| Condition | Output |
|---|---|
| `APP_ENV_LOGGER_FOLDER_PATH` is set (non-blank) | Single rotating file via `pino-roll` (wins over `text` format) |
| No folder path, and `APP_ENV_LOGGER_FORMAT=text` | Pretty lines via `pino-pretty` worker thread |
| No folder path, and unset, `json`, or any other value | NDJSON to stdout |

Text color follows the [Color rules](./reference/debug-and-env#color). When those rules return `undefined`, `pino-pretty` still suppresses color if stdout is not a terminal.

### `pino-roll` environment mapping

| Variable | `pino-roll` behavior |
|---|---|
| `APP_ENV_LOGGER_FILE_FREQUENCY` | `'1h'` -> hourly (default); `'1d'`/`'24h'` -> daily; anything else warns and uses hourly |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | Max file size (default `'100m'`) |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | Default `'5d'` (120 hourly / 5 daily); `'Nd'` scales; int is count; invalid warns |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | Not supported (ignored by `pino-roll`) |

`APP_ENV_LOGGER_LEVEL` sets the floor (default `'debug'`). `emerg` is registered as custom level `70`, above `error` (`50`). See [Environment variables](./reference/debug-and-env#environment-variables).

## Same as Winston vs different

Shared behavior:

- `[Scope] ` message prefix
- Argument formatting via `LogFormat.message` and [Redaction](/extensions/helpers/redaction/)
- Five-level vocabulary (`debug`, `info`, `warn`, `error`, `emerg`)
- Shared `LoggerDebugGate` rule for `debug()`

Intentional differences (Pino stays Pino-native):

| Aspect | Winston | Pino |
|---|---|---|
| JSON fields | `level` (string), `message`, `label`, `timestamp` (ISO) | `level` (number), `msg`, `name`, `time` (epoch ms), `pid`, `hostname` |
| Text mode | Built-in console formatter | `pino-pretty` optional peer |
| File mode | Split info/error files with date pattern | Single `pino-roll` file, no date pattern |
| Level gating order | Checks `isLevelEnabled` before `LogFormat.message` | Runs `LogFormat.message` before calling Pino |
| UDP | `DgramTransport` | Not supported |
| Console + file together | Yes | No (one destination) |
| Uncaught-exception file | Yes (`exceptionHandlers`) | No |

## Replacing the backing instance

Use `PinoBackingLogger.set({ instance })` to inject a custom pino instance (for example, an in-memory stream in tests). Replacing an active transport flushes and closes its worker stream.

```typescript
import { PinoBackingLogger, PinoDestination } from '@venizia/ignis-helpers/pino';
import pino from 'pino';

const plan = PinoDestination.resolvePlan();
const destination = PinoDestination.build({ plan });
const instance = pino(PinoBackingLogger.buildOptions(), destination);

PinoBackingLogger.set({ instance });
```

## See also

- [Logger overview](/extensions/helpers/logger/) - standard usage and provider selection
- [Logger reference](./reference) - architecture, `ILoggerProvider`, and full API summary
- [Debug and environment variables](./reference/debug-and-env) - color rules, `DEBUG` gate, and all env vars
- [Redaction](/extensions/helpers/redaction/) - secret masking and string truncation
