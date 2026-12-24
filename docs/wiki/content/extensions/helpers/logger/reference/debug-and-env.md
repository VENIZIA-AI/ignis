---
title: Logger - Debug and Environment Variables
description: "Shared LoggerDebugGate rules, ANSI color precedence, APP_ENV_LOGGER_* defaults, and read timing."
difficulty: intermediate
---

# Logger - Debug and Environment Variables

Canonical reference for `debug` gating, ANSI color, and `APP_ENV_LOGGER_*` environment variables.

## Debug logging behavior

Every provider shares `LoggerDebugGate`. Without `LoggerFactory.use({ level })`, `debug` emits only when **both** hold:

1. `DEBUG` is non-blank and not a false word (`false`, `0`, `no`, `off`, `n`, `disabled`, case-insensitive). Patterns like `app:*` keep it open.
2. `NODE_ENV` is unset, `''`, in `COMMON_ENVS` (`local`, `debug`, `development`, `dev`, `sit`, `uat`, `alpha`, `beta`, `staging`, `production`), or in `APP_ENV_EXTRA_LOG_ENVS`.

In a browser (no `process`), the gate defaults to closed.

> [!IMPORTANT]
> Cached on first read. `LoggerDebugGate.isOpen()` reads the environment once, on the first unforced `debug` call. Later changes to `DEBUG`, `NODE_ENV`, or `APP_ENV_EXTRA_LOG_ENVS` have no effect.

`LoggerFactory.use({ level })` overrides the gate via `globalThis` slot `ignis:logger-debug-forced`: `debug` opens it; any higher valid level closes it.

## Color

`LoggerConfig.resolveColorize()` evaluates top-down (first match wins):

| Rule | Result |
|---|---|
| `APP_ENV_LOGGER_COLOR` is a true word (`true`, `1`, `yes`, `on`, `y`, `enabled`, case-insensitive) | `true` |
| `APP_ENV_LOGGER_COLOR` is a false word (`false`, `0`, `no`, `off`, `n`, `disabled`, case-insensitive) | `false` |
| `APP_ENV_LOGGER_COLOR` is anything else or unset | Falls through |
| `NO_COLOR` is non-empty | `false` |
| `NODE_ENV` is `local`, `debug`, `development`, `dev`, `sit`, or unset (`undefined`) | `undefined` (provider decides) |
| Anything else (`""`, `production`, `staging`, `uat`, unrecognized names) | `false` |

`DEVELOPMENT_ENVS` matching is case-sensitive (`DEV` returns `false`). `NODE_ENV=""` disables color, unlike `LoggerDebugGate`.

When `undefined`: Winston defaults to `true` in console `text` mode; `pino-pretty` disables color for non-TTY stdout; file and UDP never colorize.

## Environment variables

### Core

| Variable | Default | Effect |
|---|---|---|
| `APP_ENV_APPLICATION_NAME` | `'APP'` | Winston label, Pino `name`, Pino file prefix |
| `DEBUG` | `''` | Opens `LoggerDebugGate` when non-blank and not a false word |
| `NODE_ENV` | unset | Gates `LoggerDebugGate` and color |
| `APP_ENV_EXTRA_LOG_ENVS` | `''` | Comma-separated extra `NODE_ENV` values for `debug` |
| `APP_ENV_LOGGER_FORMAT` | `'text'` (Winston) / NDJSON (Pino) | Winston: `'text'` or `'json'`; Pino: `pino-pretty` only on strict `'text'` without folder path |
| `APP_ENV_LOGGER_LEVEL` | `'debug'` | Winston and Pino only; `ConsoleLogger` ignores it |
| `APP_ENV_LOGGER_FOLDER_PATH` | unset | Non-blank enables rotating files (overrides Pino `'text'`) |
| `APP_ENV_LOGGER_INSPECT_DEPTH` | `5` | Non-negative integer depth for `LogFormat.message` |
| `APP_ENV_LOGGER_DO_REDACT` | `'true'` | Only literal `'false'` turns off masking and text/URL scrubbing (and string capping for non-`%j` objects; see [Formatting](./formatting#placeholder-behavior)) |
| `APP_ENV_LOGGER_MAX_STRING_LENGTH` | `2048` | Max string length; `0`, `""`, or whitespace-only disables capping |
| `APP_ENV_LOGGER_COLOR` | unset | Color override; see [Color](#color) |
| `NO_COLOR` | unset | Non-empty disables color unless overridden |

When `APP_ENV_LOGGER_FOLDER_PATH` is unset, the startup banner prints `LogPath: ./` (`Log folder: <cwd>` on server) even though file logging stays off.

> [!WARNING]
> Only the literal string `false` disables redaction. Any other value keeps `APP_ENV_LOGGER_DO_REDACT` enabled. Never disable redaction in production: passwords, tokens, and connection URLs will reach log sinks.

### File rotation

| Variable | Default | Effect |
|---|---|---|
| `APP_ENV_LOGGER_FILE_FREQUENCY` | `'1h'` | Rotation frequency (see [Pino mapping](/extensions/helpers/logger/pino#pino-roll-mapping)) |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | `'100m'` | Max file size before rotation |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | `'5d'` | Retention period or file count |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | `'YYYYMMDD_HH'` | Filename date pattern (Winston only) |

### UDP transport (Winston)

| Variable | Default | Effect |
|---|---|---|
| `APP_ENV_LOGGER_DGRAM_HOST` | unset | Destination host |
| `APP_ENV_LOGGER_DGRAM_PORT` | unset | Integer `1`-`65535`; invalid throws in `resolveDefaultTransportOptions()` |
| `APP_ENV_LOGGER_DGRAM_LABEL` | unset | Source label |
| `APP_ENV_LOGGER_DGRAM_LEVELS` | `''` | Comma-separated levels to forward |

### Read timing

- **Module load:** `APP_ENV_APPLICATION_NAME` (root). Importing `/winston` reads `APP_ENV_LOGGER_FORMAT` and `APP_ENV_LOGGER_FILE_*`, and eagerly builds the default logger (reading `APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_LOGGER_DGRAM_*`, `APP_ENV_LOGGER_LEVEL`, `APP_ENV_LOGGER_COLOR`, `NO_COLOR`, `NODE_ENV`).
- **First unforced `debug` call:** `DEBUG`, `NODE_ENV`, `APP_ENV_EXTRA_LOG_ENVS`.
- **First Pino log call / explicit build:** `APP_ENV_LOGGER_LEVEL`, `APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_LOGGER_FORMAT`, `APP_ENV_LOGGER_FILE_*` (and `APP_ENV_LOGGER_COLOR`, `NO_COLOR`, `NODE_ENV` when `APP_ENV_LOGGER_FORMAT === 'text'` with no folder path).
- **Every call:** `APP_ENV_LOGGER_INSPECT_DEPTH`, `APP_ENV_LOGGER_DO_REDACT`, `APP_ENV_LOGGER_MAX_STRING_LENGTH`, and `APP_ENV_LOGGER_FORMAT` (inside `ErrorPrettier.format` when `format` is omitted).

## See also

- [Transports](./transports) - Winston file and UDP options
- [Pino provider](/extensions/helpers/logger/pino) - Pino env mapping and peers
- [Troubleshooting](./troubleshooting) - common config errors
