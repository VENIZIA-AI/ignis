---
title: Logger - Troubleshooting
description: "Common logger errors, silent-drop causes, and exact fixes."
difficulty: intermediate
---

# Logger - Troubleshooting

Quick fixes for common logging issues.

## Debug logs not appearing

**Cause:** `LoggerDebugGate` requires both a non-blank, non-false `DEBUG` value and a `NODE_ENV` that is unset, empty, in `COMMON_ENVS`, or in `APP_ENV_EXTRA_LOG_ENVS`. In a browser there is no `process`, so the gate is closed. The environment is read once on the first unforced `debug` call.

**Fix:**

1. Set `DEBUG=true` (or a namespace pattern like `app:*`), or call `LoggerFactory.use({ level: LogLevels.DEBUG })`.
2. Ensure `NODE_ENV` is unset, empty, one of `local`, `debug`, `development`, `dev`, `sit`, `uat`, `alpha`, `beta`, `staging`, `production`, or listed in `APP_ENV_EXTRA_LOG_ENVS`.
3. Restart the process after changing `DEBUG` or `NODE_ENV`.

```bash
DEBUG=true NODE_ENV=development bun run server:dev
```

## `Invalid logger format` error

Messages:

- `[defineLogger] Invalid logger format | format: {format} | valids: json,text`
- `[defineCustomLogger] Invalid logger format | format: {format} | valids: json,text`

**Cause:** `format` (or `APP_ENV_LOGGER_FORMAT`) passed to Winston is not `'json'` or `'text'`.

**Fix:** Set `APP_ENV_LOGGER_FORMAT` to `'json'` or `'text'`.

```bash
APP_ENV_LOGGER_FORMAT=text
```

## `[resolveLoggerLevel] Invalid logger level` warning

**Cause:** `APP_ENV_LOGGER_LEVEL` (or `LoggerConfig.resolveLevel({ configured })`) received a value outside `error`, `emerg`, `warn`, `info`, `debug`. It logs to `console.warn` and falls back to `'debug'`.

**Fix:** Set `APP_ENV_LOGGER_LEVEL` to one of the five valid names. Note that `LoggerFactory.use({ level })` silently ignores invalid values and never opens `debug`.

## UDP transport not sending logs

**Cause:** `DgramTransport.fromPartial()` returns `null` if any required field is falsy or empty (`label`, `host`, `port`, non-empty `levels`, or `socketOptions`). `port: 0` and empty strings disable it silently.

**Fix:**

1. Set all four `APP_ENV_LOGGER_DGRAM_*` variables with non-empty values.
2. Put `'error'` in `APP_ENV_LOGGER_DGRAM_LEVELS` if you want ordinary `error`-level log calls forwarded (`error.dgram` only handles uncaught exceptions).
3. Verify the UDP aggregator is reachable from your host.

## `APP_ENV_LOGGER_DGRAM_PORT must be a whole number from 1 to 65535`

**Cause:** `APP_ENV_LOGGER_DGRAM_PORT` is set to a non-integer or a number outside `1` to `65535`. Unlike missing variables, an invalid port throws when Winston builds default transports.

**Fix:** Set a whole port number from `1` to `65535`, or unset/blank the variable to disable UDP.

## Log label shows `APP` instead of your service name

**Cause:** `APP_ENV_APPLICATION_NAME` is unset, so `Defaults.APPLICATION_NAME` falls back to `'APP'`.

**Fix:** Set `APP_ENV_APPLICATION_NAME` before startup (it is read at module load).

```bash
APP_ENV_APPLICATION_NAME=my-service
```

## Console logs have no color in production

**Cause:** `LoggerConfig.resolveColorize()` turns color off when `NODE_ENV` is outside `local`, `debug`, `development`, `dev`, `sit` (including `production`, `staging`, `uat`, and empty string `""`), or when `NO_COLOR` is non-empty. Under Pino, `pino-pretty` also turns color off when stdout is not a terminal.

**Fix:** Set `APP_ENV_LOGGER_COLOR=true` to force ANSI color on. See [Color](./debug-and-env#color).

## Long strings are not truncated

**Cause:** `APP_ENV_LOGGER_MAX_STRING_LENGTH` is set to `0` or to an empty string (`""`). Because `Number('')` evaluates to `0`, a blank value disables string capping instead of falling back to `2048`.

**Fix:** Unset `APP_ENV_LOGGER_MAX_STRING_LENGTH` to keep the `2048` default, or set a positive integer.

## See also

- [Debug and environment variables](./debug-and-env) - gate rules, color rules, and all env vars
- [Transports](./transports) - Winston transport options
- [Levels and scopes](./levels-and-scopes) - level gating across providers
