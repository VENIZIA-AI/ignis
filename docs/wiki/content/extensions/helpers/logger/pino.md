---
title: Pino Provider
description: "Throughput logger provider: setup, peer ranges, output modes, and Winston differences."
difficulty: intermediate
---

# Pino Provider

`PinoLogger` implements `ILogger` on `pino` via `@venizia/ignis-helpers/pino`. It writes NDJSON to stdout by default and supports one destination.

## Registration

```typescript
import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
```

`@venizia/ignis` keeps Pino instead of selecting Winston. Direct Winston calls (`Logger.get`, `WinstonLoggerFactory.defineCustomLogger`) bypass `LoggerFactory.use()`.

## Optional peers

| Peer | Range | Needed when |
|---|---|---|
| `pino` | `^10.4.0` | Always |
| `pino-pretty` | `^13.2.0` | `APP_ENV_LOGGER_FORMAT === 'text'` and no folder path |
| `pino-roll` | `^4.0.0` | `APP_ENV_LOGGER_FOLDER_PATH` is non-blank |

A missing `pino` fails on import; missing `pino-pretty` or `pino-roll` throws before spawning a worker thread.

## Output modes

`APP_ENV_LOGGER_FOLDER_PATH` takes priority over `APP_ENV_LOGGER_FORMAT`. `'text'` matching is strict and case-sensitive (no trim).

| Condition | Output |
|---|---|
| `APP_ENV_LOGGER_FOLDER_PATH` non-blank | Single rotating file via `pino-roll` |
| No folder path, `APP_ENV_LOGGER_FORMAT === 'text'` | Pretty lines via `pino-pretty` |
| Anything else | NDJSON to stdout |

Color follows [Color](./reference/debug-and-env#color); when `undefined`, `pino-pretty` suppresses color on non-TTY stdout.

### `pino-roll` mapping

| Variable | Behavior |
|---|---|
| `APP_ENV_LOGGER_FILE_FREQUENCY` | Unset/`'1h'` -> `'hourly'`; `'1d'`/`'24h'` -> `'daily'`; `""` or invalid warns and uses `'hourly'` |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | Blank/unset defaults to `'100m'` |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | Unset -> `'5d'` (`120` hourly / `5` daily); `'<n>d'` scales; `'<n>'` is literal count; invalid non-empty warns and uses `'5d'` |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | Ignored |

Files write to `path.join(folderPath, Defaults.APPLICATION_NAME)` with `mkdir: true`.

## Differences from Winston

Shared behavior matches [Logger](/extensions/helpers/logger/) (`[Scope] `, `LogFormat.message`, [Redaction](/extensions/helpers/redaction/), five levels, `LoggerDebugGate`). Differences:

| Aspect | Winston | Pino |
|---|---|---|
| JSON fields | `level` (string), `message`, `label`, `timestamp` (ISO) | `level` (number), `msg`, `name`, `time` (epoch ms), `pid`, `hostname` |
| Text mode | Built-in | `pino-pretty` peer |
| File mode | Split info/error files with date pattern | Single `pino-roll` file |
| Level gating order | Checks `isLevelEnabled` before formatting | Formats before calling Pino |
| UDP | `DgramTransport` | Unsupported |
| Console + file | Yes | No (one destination) |
| Exception file | Yes (`exceptionHandlers`) | No |

## Replacing the backing instance

`PinoLogger.get(scope)` takes no custom-instance parameter. Use `PinoBackingLogger.set({ instance })` (closes the default transport created by `PinoBackingLogger.get()`, not externally built destinations, so callers own calling `destination.end()` on replacement or shutdown):

```typescript
import { PinoBackingLogger, PinoDestination } from '@venizia/ignis-helpers/pino';
import pino from 'pino';

const plan = PinoDestination.resolvePlan();
const destination = PinoDestination.build({ plan });
const instance = pino(PinoBackingLogger.buildOptions(), destination);

PinoBackingLogger.set({ instance });
```

## See also

- [Logger](/extensions/helpers/logger/) - overview and provider selection
- [Debug and environment variables](./reference/debug-and-env) - `DEBUG` gate, color, and env vars
- [Redaction](/extensions/helpers/redaction/) - secret masking and string capping
