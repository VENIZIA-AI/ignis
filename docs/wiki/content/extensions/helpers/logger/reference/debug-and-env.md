---
title: Logger - Debug and Environment Variables
description: "Shared LoggerDebugGate rules, ANSI color rules, and the complete APP_ENV_LOGGER_* environment variable reference."
difficulty: intermediate
---

# Logger - Debug and Environment Variables

This page owns the `debug` gate rules, console ANSI color rules, and the `APP_ENV_LOGGER_*` environment variables shared across logger providers.

## Debug logging behavior

Every provider (`ConsoleLogger`, `WinstonLogger`, `PinoLogger`, and `HfLogger`) shares `LoggerDebugGate`. Without an override from `LoggerFactory.use({ level })`, `debug` emits only when **both** conditions hold:

1. `DEBUG` is set, non-blank, and not a false word (`false`, `0`, `no`, `off`, `n`, `disabled`, case-insensitive). Namespace patterns such as `app:*` keep the gate open.
2. `NODE_ENV` is unset or empty (`''`), **or** it matches `EnvironmentNames.COMMON_ENVS` or an entry added via `APP_ENV_EXTRA_LOG_ENVS`.

`EnvironmentNames.COMMON_ENVS` contains: `local`, `debug`, `development`, `dev`, `sit`, `uat`, `alpha`, `beta`, `staging`, `production`.

```bash
DEBUG=true
NODE_ENV=development
APP_ENV_EXTRA_LOG_ENVS=qa,preview
```

In a browser (no `process`), the gate defaults to closed.

> [!IMPORTANT]
> `LoggerDebugGate.isOpen()` evaluates the environment once, on the first unforced `debug` call. Changing `DEBUG` or `NODE_ENV` at runtime has no effect.

`LoggerFactory.use({ level })` overrides the gate across all module copies via a `globalThis` slot: `LogLevels.DEBUG` opens it, and any higher valid level (`info`, `warn`, `error`, `emerg`) closes it regardless of `DEBUG` or `NODE_ENV`.

## Color

ANSI color codes are turned off outside development environments so deployed logs stay free of escape sequences. `LoggerConfig.resolveColorize()` evaluates rules in this order (first match wins):

| Rule | Result |
|---|---|
| `APP_ENV_LOGGER_COLOR` is a true word (`true`, `1`, `yes`, `on`, `y`, `enabled`) | On (`true`) |
| `APP_ENV_LOGGER_COLOR` is a false word (`false`, `0`, `no`, `off`, `n`, `disabled`) | Off (`false`) |
| `APP_ENV_LOGGER_COLOR` is any other value or unset | Treated as unset; falls through |
| `NO_COLOR` is set and non-empty | Off (`false`) |
| `NODE_ENV` is `local`, `debug`, `development`, `dev`, `sit`, or unset (`undefined`) | Provider decides (`undefined`) |
| Anything else, including `""`, `production`, `staging`, `uat`, and unrecognized names | Off (`false`) |

Matching against `DEVELOPMENT_ENVS` is case-sensitive, so uppercase names such as `DEV` or `DEVELOPMENT` return `false`.

To force color on in a production terminal:

```bash
APP_ENV_LOGGER_COLOR=true
```

Provider behavior when `resolveColorize()` returns `undefined`:

- Winston defaults `undefined` to `true` (colorized console in `text` mode).
- `pino-pretty` keeps its own terminal detection (no color when stdout is not a TTY).
- File and UDP transports never colorize in any environment.

## Environment variables

### Core configuration

| Variable | Default | Read by / effect |
|---|---|---|
| `APP_ENV_APPLICATION_NAME` | `'APP'` | Label prefix in Winston, Pino `name`, and Pino log file path |
| `DEBUG` | `''` (off) | Enables `debug` when not blank or a false word |
| `NODE_ENV` | unset | Controls `LoggerDebugGate` (`COMMON_ENVS` or unset/empty) and Color (`DEVELOPMENT_ENVS` or unset) |
| `APP_ENV_EXTRA_LOG_ENVS` | `''` | Comma-separated extra `NODE_ENV` values allowed for `debug` |
| `APP_ENV_LOGGER_FORMAT` | `'text'` (Winston) / NDJSON (Pino) | Winston accepts `'text'` or `'json'`; Pino uses `pino-pretty` only for `'text'` with no folder path |
| `APP_ENV_LOGGER_LEVEL` | `'debug'` | Floor read by Winston and Pino only; `ConsoleLogger` ignores it |
| `APP_ENV_LOGGER_FOLDER_PATH` | unset | Enables rotating file logging; off when unset or blank (overrides Pino `text` mode) |
| `APP_ENV_LOGGER_INSPECT_DEPTH` | `5` | Object depth for `%s`, `%j`, `%o`, `%O`, and no-placeholder args; non-negative integer only |
| `APP_ENV_LOGGER_DO_REDACT` | `'true'` | Key masking switch; only literal `'false'` turns masking off (see [Redaction](/extensions/helpers/redaction/)) |
| `APP_ENV_LOGGER_MAX_STRING_LENGTH` | `2048` | Max string length before truncation; `0` disables capping (see [Redaction](/extensions/helpers/redaction/)) |
| `APP_ENV_LOGGER_COLOR` | unset | Explicit ANSI color override; see [Color](#color) |
| `NO_COLOR` | unset | Any non-empty value disables console color unless `APP_ENV_LOGGER_COLOR` overrides it |

When `APP_ENV_LOGGER_FOLDER_PATH` is unset, the startup banner still prints `LogPath: ./` and the server startup log prints the current working directory even though file logging stays off.

> [!WARNING]
> Only the literal string `false` disables `APP_ENV_LOGGER_DO_REDACT`. Any other value keeps masking enabled. Never disable redaction in production because passwords, tokens, and connection URLs will reach log sinks.

### File rotation

| Variable | Default | Description |
|---|---|---|
| `APP_ENV_LOGGER_FILE_FREQUENCY` | `'1h'` | Rotation frequency (Pino maps `'1h'` to hourly and `'1d'`/`'24h'` to daily) |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | `'100m'` | Max file size before rotation |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | `'5d'` | Retention period or file count (Pino converts `Nd` to file count) |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | `'YYYYMMDD_HH'` | Filename date pattern (Winston only; ignored by `pino-roll`) |

### UDP transport

Used by Winston's default transport resolver only.

| Variable | Default | Description |
|---|---|---|
| `APP_ENV_LOGGER_DGRAM_HOST` | unset | UDP aggregator host |
| `APP_ENV_LOGGER_DGRAM_PORT` | unset | Integer from `1` to `65535`; invalid value throws at startup |
| `APP_ENV_LOGGER_DGRAM_LABEL` | unset | Label identifying the log source |
| `APP_ENV_LOGGER_DGRAM_LEVELS` | `''` (empty) | Comma-separated levels to send over UDP |

### When environment variables are read

- **At module load:** `APP_ENV_APPLICATION_NAME` (root package load), plus Winston's default `APP_ENV_LOGGER_FORMAT` and `APP_ENV_LOGGER_FILE_*` constants (on `/winston` load). Loading `/winston` also initializes the default Winston logger eagerly, reading `APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_LOGGER_DGRAM_*`, `APP_ENV_LOGGER_LEVEL`, `APP_ENV_LOGGER_COLOR`, `NO_COLOR`, and `NODE_ENV` (and again only on explicit `defineCustomLogger()` or `resolveDefaultTransportOptions()` calls).
- **On first unforced `debug` call:** `DEBUG`, `NODE_ENV`, and `APP_ENV_EXTRA_LOG_ENVS`.
- **When Pino's backing singleton is built (first log call or explicit build):** `APP_ENV_LOGGER_LEVEL`, `APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_LOGGER_FORMAT`, `APP_ENV_LOGGER_FILE_*`, `APP_ENV_LOGGER_COLOR`, `NO_COLOR`, and `NODE_ENV`.
- **On every call:** `APP_ENV_LOGGER_INSPECT_DEPTH`, `APP_ENV_LOGGER_DO_REDACT`, `APP_ENV_LOGGER_MAX_STRING_LENGTH`, and `ErrorPrettier`'s `APP_ENV_LOGGER_FORMAT` lookup.

### Example `.env`

```bash
APP_ENV_APPLICATION_NAME=my-service
DEBUG=true
NODE_ENV=development
APP_ENV_LOGGER_FORMAT=json
APP_ENV_LOGGER_LEVEL=info
APP_ENV_LOGGER_FOLDER_PATH=./app_data/logs
APP_ENV_LOGGER_INSPECT_DEPTH=5
APP_ENV_LOGGER_MAX_STRING_LENGTH=2048

# File rotation
APP_ENV_LOGGER_FILE_FREQUENCY=24h
APP_ENV_LOGGER_FILE_MAX_SIZE=500m
APP_ENV_LOGGER_FILE_MAX_FILES=30d

# UDP transport (Winston)
APP_ENV_LOGGER_DGRAM_HOST=127.0.0.1
APP_ENV_LOGGER_DGRAM_PORT=5000
APP_ENV_LOGGER_DGRAM_LABEL=my-app
APP_ENV_LOGGER_DGRAM_LEVELS=error,warn,info
```

## See also

- [Redaction](/extensions/helpers/redaction/) - `APP_ENV_LOGGER_DO_REDACT` and `APP_ENV_LOGGER_MAX_STRING_LENGTH` details
- [Transports](./transports) - Winston file and UDP setup
- [Pino provider](/extensions/helpers/logger/pino) - how Pino maps env vars to `pino-roll` and `pino-pretty`
- [Troubleshooting](./troubleshooting) - fixing common configuration errors
