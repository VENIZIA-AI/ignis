---
title: Logger - Troubleshooting
description: "Common logger errors, silent drops, and exact fixes."
difficulty: intermediate
---

# Logger - Troubleshooting

## Debug logs not appearing

**Cause:** `LoggerDebugGate` is closed or cached from the first unforced `debug` call (browser defaults to closed).

**Fix:** Set `DEBUG=true` (or a namespace pattern like `app:*`) with an allowed `NODE_ENV` and restart the process, or call `LoggerFactory.use({ level: LogLevels.DEBUG })`. See [Debug logging behavior](./debug-and-env#debug-logging-behavior).

## `Invalid logger format` error

Messages: `[defineLogger] Invalid logger format | format: {format} | valids: json,text` or `[defineCustomLogger] Invalid logger format | format: {format} | valids: json,text`.

**Cause:** Winston received a `format` (or `APP_ENV_LOGGER_FORMAT`) other than `'json'` or `'text'` (including at import time of `@venizia/ignis-helpers/winston`).

**Fix:** Set `APP_ENV_LOGGER_FORMAT` to `'json'` or `'text'`.

## `[resolveLoggerLevel] Invalid logger level` warning

**Cause:** `APP_ENV_LOGGER_LEVEL` (or `LoggerConfig.resolveLevel`) received a value outside `error`, `emerg`, `warn`, `info`, `debug`. It logs `console.warn` and falls back to `'debug'`.

**Fix:** Use one of the five valid names. Note that `LoggerFactory.use({ level })` ignores invalid values silently and never opens `debug`.

## UDP transport not sending logs

**Cause:** `DgramTransport.fromPartial()` returned `null` for missing/falsy options, or `'error'` is only on `error.dgram` (exception handler). See [UDP transport](./transports#udp-transport-dgramtransport).

**Fix:** Set all four `APP_ENV_LOGGER_DGRAM_*` variables with non-empty values, include `'error'` in `APP_ENV_LOGGER_DGRAM_LEVELS` for normal error logs, and confirm the receiver is reachable.

## `APP_ENV_LOGGER_DGRAM_PORT must be a whole number from 1 to 65535`

**Cause:** `APP_ENV_LOGGER_DGRAM_PORT` is non-integer or outside `1` to `65535`.

**Fix:** Set a whole number from `1` to `65535`, or unset/blank the variable to disable UDP.

## Log label shows `APP`

**Cause:** `APP_ENV_APPLICATION_NAME` is unset when the root package loads (`Defaults.APPLICATION_NAME` falls back to `'APP'`).

**Fix:** Set `APP_ENV_APPLICATION_NAME` before process startup.

## Console logs have no color in production

**Cause:** `NODE_ENV` is outside `DEVELOPMENT_ENVS` (including `""`), `NO_COLOR` is non-empty, or `pino-pretty` sees non-TTY stdout.

**Fix:** Set `APP_ENV_LOGGER_COLOR=true`. See [Color](./debug-and-env#color).

## Long strings are not truncated

**Cause:** `APP_ENV_LOGGER_MAX_STRING_LENGTH` is `0`, `""`, or whitespace-only (`Number(...)` evaluates to `0`, disabling capping instead of defaulting to `2048`).

**Fix:** Unset `APP_ENV_LOGGER_MAX_STRING_LENGTH` for the `2048` default, or set a positive integer.

## See also

- [Debug and environment variables](./debug-and-env) - gate rules, color, and env vars
- [Transports](./transports) - Winston transport options
- [Levels and scopes](./levels-and-scopes) - level gating across providers
