---
title: Logger - Transports
description: "Winston console, daily-rotating file, and UDP (DgramTransport) transports and ICustomLoggerOptions."
difficulty: intermediate
---

# Logger - Transports

`WinstonLoggerFactory.defineCustomLogger` configures Winston transports. It always registers a Console transport and optionally adds rotating file and UDP (`DgramTransport`) transports under the `info` and `error` groups.

For Pino destinations (`pino-pretty` and `pino-roll`), see the [Pino provider guide](/extensions/helpers/logger/pino). For all environment variables, see [Environment variables](./debug-and-env#environment-variables).

Formatting runs in two stages unless you pass a custom `formatter`:

1. Shared preparation on the logger (`prep`: label, timestamp, errors, `deepSplat`).
2. Per-transport assembly (`console` may colorize in `text` mode; `file` never carries ANSI color codes).

## Daily-rotating file transport

Enable file logging via `APP_ENV_LOGGER_FOLDER_PATH` (see [File rotation variables](./debug-and-env#file-rotation)) or pass `file` options programmatically:

```typescript
import { WinstonLoggerFactory } from '@venizia/ignis-helpers/winston';

const customLogger = WinstonLoggerFactory.defineCustomLogger({
  transports: {
    info: {
      file: {
        prefix: 'my-app',
        folder: './logs',
        frequency: '24h',
        maxSize: '500m',
        maxFiles: '30d',
        datePattern: 'YYYYMMDD',
      },
    },
    error: {
      file: {
        prefix: 'my-app-error',
        folder: './logs',
        maxFiles: '90d',
      },
    },
  },
});
```

Generated filenames match `{folder}/{prefix}-info-%DATE%.log` (level `info`) and `{folder}/{prefix}-error-%DATE%.log` (level `error`). The `error` file transport is also registered as a Winston exception handler.

### `IFileTransportOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `prefix` | `string` | required | Filename prefix |
| `folder` | `string` | required | Output directory |
| `frequency` | `string` | `APP_ENV_LOGGER_FILE_FREQUENCY`, else `'1h'` | Rotation frequency |
| `maxSize` | `string` | `APP_ENV_LOGGER_FILE_MAX_SIZE`, else `'100m'` | Max file size before rotation |
| `maxFiles` | `string` | `APP_ENV_LOGGER_FILE_MAX_FILES`, else `'5d'` | Retention period or file count |
| `datePattern` | `string` | `APP_ENV_LOGGER_FILE_DATE_PATTERN`, else `'YYYYMMDD_HH'` | Date pattern in filename |

## UDP transport (`DgramTransport`)

`DgramTransport` sends matching log levels as UDP datagrams formatted as `${timestamp} [${label}] ${level} ${message}` (it does not use Winston's `formatter` or JSON assembly).

```typescript
import { DgramTransport } from '@venizia/ignis-helpers/winston';

const transport = new DgramTransport({
  label: 'my-app',
  host: '127.0.0.1',
  port: 5000,
  levels: ['error', 'warn', 'info'],
  socketOptions: { type: 'udp4' },
});
```

Use `DgramTransport.fromPartial` when options come from optional config. It returns `null` if any required field is falsy or empty (including `port: 0`, empty `host`, empty `label`, empty `levels`, or missing `socketOptions`).

```typescript
import { DgramTransport } from '@venizia/ignis-helpers/winston';

const maybeTransport = DgramTransport.fromPartial({
  label: 'my-app',
  host: '127.0.0.1',
  port: 5000,
  levels: ['error', 'warn'],
  socketOptions: { type: 'udp4' },
});
```

> [!WARNING]
> Setting `APP_ENV_LOGGER_DGRAM_PORT` to a value outside `1` to `65535` or a non-integer throws an error when `resolveDefaultTransportOptions()` runs. Unset or blank leaves UDP disabled.

`transports.error.dgram` is registered **only** as an exception handler so error lines are not sent twice. Ordinary `error`-level log calls go out through `transports.info.dgram` when `'error'` is included in `levels`.

On socket or send errors, `DgramTransport` logs to `console.error`, closes the socket, and clears it so the next log call reconnects. It never re-emits `'error'`, so a failed UDP send cannot crash the process.

### `IDgramTransportOptions`

Extends `winston-transport`'s `TransportStreamOptions`:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `label` | `string` | required | Source label in the datagram |
| `host` | `string` | required | Destination UDP host |
| `port` | `number` | required | Destination UDP port |
| `levels` | `string[]` | required | Levels to forward over UDP |
| `socketOptions` | `dgram.SocketOptions` | required | Passed to `dgram.createSocket` |

See [UDP transport variables](./debug-and-env#udp-transport) for env-based setup.

## `ICustomLoggerOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `levels` | `Record<string \| symbol, number>` | `{ error: 0, emerg: 0, warn: 1, info: 2, debug: 3 }` | Winston level priorities |
| `colors` | `Record<string \| symbol, string>` | `{ error: 'red', emerg: 'red', warn: 'yellow', info: 'green', debug: 'blue' }` | Winston level colors |
| `formatter` | `winston.Logform.Format` | `undefined` | Full override applied once to all transports |
| `format` | `TLoggerFormat` | `APP_ENV_LOGGER_FORMAT`, else `'text'` | Output shape when `formatter` is unset |
| `level` | `TLogLevel` | `APP_ENV_LOGGER_LEVEL`, else `'debug'` | Logger-level floor |
| `colorize` | `boolean` | `LoggerConfig.resolveColorize() ?? true` | Console color in `text` mode; ignored when `formatter` is set |
| `transports` | `{ info: ...; error: ... }` | required | Optional `file` and `dgram` per group |

Uncaught exceptions end the process with exit code `1` (`exitOnError: true`) after Winston writes to the exception handlers (console, `error.file`, and `error.dgram`).

## `WinstonLoggerFactory.resolveDefaultTransportOptions()`

Builds the default `transports` object from `APP_ENV_LOGGER_*` environment variables at call time:

```typescript
import { WinstonLoggerFactory } from '@venizia/ignis-helpers/winston';

const transports = WinstonLoggerFactory.resolveDefaultTransportOptions();
const logger = WinstonLoggerFactory.defineCustomLogger({ transports });
```

## See also

- [Debug and environment variables](./debug-and-env) - env tables and color rules
- [Formatting](./formatting) - `WinstonFormatFactory` and `LogFormat`
- [Pino provider](/extensions/helpers/logger/pino) - `pino-roll` and `pino-pretty` destinations
- [Winston documentation](https://github.com/winstonjs/winston) - underlying library
