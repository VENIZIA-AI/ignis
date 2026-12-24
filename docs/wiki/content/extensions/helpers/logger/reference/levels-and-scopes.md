---
title: Logger - Levels and Scopes
description: "Five-level vocabulary, provider numeric rankings, gating order, LogLevels helpers, and .for() scoping."
difficulty: intermediate
---

# Logger - Levels and Scopes

Every `ILogger` exposes `debug`, `info`, `warn`, `error`, `emerg`, generic `log(level, message, ...args)`, and `.for(methodName)`.

## Level vocabulary

Severity runs `emerg` > `error` > `warn` > `info` > `debug`. A threshold admits its own level and every more severe level.

| Level | Typical use |
|---|---|
| `emerg` | Fatal process state (imminent shutdown, unrecoverable corruption) |
| `error` | Operation failed (pair `Error` arguments with `%s`) |
| `warn` | Unexpected but handled condition (retries, fallbacks) |
| `info` | Lifecycle or business milestones |
| `debug` | Developer diagnostics gated by `LoggerDebugGate` |

## Provider level numbering

| Provider | Direction | `emerg` / `error` / `warn` / `info` / `debug` |
|---|---|---|
| Winston | Lower is more severe | `0` / `0` / `1` / `2` / `3` |
| Pino | Higher is more severe | `70` / `50` / `40` / `30` / `20` |
| `HfLogger` | Higher is more severe | `4` / `3` / `2` / `1` / `0` |

Winston assigns `0` to both `emerg` and `error`, so a Winston transport cannot admit `emerg` while filtering out `error`. Default Winston colors live in [Transports](./transports#icustomloggeroptions).

## Level gating order

Three checks can drop a line:

1. **`LoggerFactory.use({ level })`** runs in front of every provider via `LoggerDelegator` and overrides `LoggerDebugGate`. Invalid values are ignored.
2. **`LoggerDebugGate`** gates `debug` in every provider (see [Debug logging behavior](./debug-and-env#debug-logging-behavior)).
3. **`APP_ENV_LOGGER_LEVEL`** (default `'debug'`) is read by Winston and Pino only; `ConsoleLogger` ignores it.

Formatting order differs between Winston and Pino; see [Differences from Winston](/extensions/helpers/logger/pino#differences-from-winston).

On unknown `level` strings passed to `log()` at runtime, `ConsoleLogger` and `HfLogger` fall back to `info`.

## `LogLevels` and `LoggerConfig.resolveLevel`

- `LogLevels.isEnabled({ level, threshold })` returns `true` if either string is unknown, so a typo never silently drops a line.
- `LoggerConfig.resolveLevel({ configured })` trims and lowercases input. Unset or blank returns `'debug'` silently; any other invalid string logs `console.warn` and falls back to `'debug'`.

## `.for()` scoping by provider

`.for(methodName)` appends `-${methodName}` to the current scope (or uses `methodName` when the parent scope is empty):

- `LoggerFactory` wrappers return cached child wrappers via `LoggerFactory.getLogger([childScope])`.
- Default-backed `WinstonLogger` and `PinoLogger` return cached children.
- Custom-backed `WinstonLogger` returns a fresh child keeping that custom Winston instance.
- `ConsoleLogger` returns a new instance on every call.
- `HfLogger` keeps a leading dash when the parent scope is empty (see [High-frequency reference](./high-frequency#hflogger-api)).

## See also

- [Debug and environment variables](./debug-and-env) - `DEBUG` gate and `APP_ENV_LOGGER_LEVEL`
- [Formatting](./formatting) - placeholders and `ErrorPrettier`
- [Logger reference](../reference) - factory methods and export summary
