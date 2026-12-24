---
title: Logger - Transports
description: "Winston console, daily-rotating file, and UDP (DgramTransport) transports and ICustomLoggerOptions."
difficulty: intermediate
---

# Logger - Transports

`WinstonLoggerFactory.defineCustomLogger` (from `@venizia/ignis-helpers/winston`) always registers a Console transport and optionally adds rotating file and UDP (`DgramTransport`) transports under `info` and `error`. Optional peers in `@venizia/ignis-helpers`: `winston` (`^3.19.0`), `winston-daily-rotate-file` (`^5.0.0`), and `winston-transport` (`^4.9.0`).

For Pino destinations, see [Pino provider](/extensions/helpers/logger/pino). For environment variables, see [Environment variables](./debug-and-env#environment-variables).

## Daily-rotating file transport

Enable via `APP_ENV_LOGGER_FOLDER_PATH` or pass `file` options:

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

Files match `{folder}/{prefix}-info-%DATE%.log` (level `info`) and `{folder}/{prefix}-error-%DATE%.log` (level `error`). The `error` file transport also registers as a Winston exception handler.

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

`DgramTransport` sends matching levels as UDP datagrams formatted as `${timestamp} [${label}] ${level} ${message}` (no colon after level; ignores Winston's `formatter`).

```typescript
import { DgramTransport } from '@venizia/ignis-helpers/winston';

const transport = DgramTransport.fromPartial({
  label: 'my-app',
  host: '127.0.0.1',
  port: 5000,
  levels: ['error', 'warn'],
  socketOptions: { type: 'udp4' },
});
```

- `DgramTransport.fromPartial` returns `null` if `label`, `host`, `port`, `levels` (non-empty), or `socketOptions` is missing or falsy (including `port: 0`).
- `transports.error.dgram` registers **only** as an exception handler so ordinary `error` lines are not sent twice. Include `'error'` in `levels` on `transports.info.dgram` to ship normal error logs.
- On socket or send errors, `DgramTransport` logs to `console.error`, closes and clears the socket, and reconnects on the next line. It never re-emits `'error'`.

> [!WARNING]
> Setting `APP_ENV_LOGGER_DGRAM_PORT` to a non-integer or a number outside `1` to `65535` throws when `resolveDefaultTransportOptions()` runs. Unset or blank leaves UDP disabled.

### `IDgramTransportOptions`

Extends `winston-transport`'s `TransportStreamOptions`:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `label` | `string` | required | Source label in each datagram |
| `host` | `string` | required | Destination UDP host |
| `port` | `number` | required | Destination UDP port |
| `levels` | `string[]` | required | Levels to forward |
| `socketOptions` | `dgram.SocketOptions` | required | Passed to `dgram.createSocket` |

## `ICustomLoggerOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `levels` | `Record<string \| symbol, number>` | `{ error: 0, emerg: 0, warn: 1, info: 2, debug: 3 }` | Winston level priorities |
| `colors` | `Record<string \| symbol, string>` | `{ error: 'red', emerg: 'red', warn: 'yellow', info: 'green', debug: 'blue' }` | Winston level colors |
| `formatter` | `winston.Logform.Format` | `undefined` | Overrides all per-transport formats; ignores `colorize` |
| `format` | `TLoggerFormat` | `APP_ENV_LOGGER_FORMAT`, else `'text'` | Output shape when `formatter` is unset |
| `level` | `TLogLevel` | `APP_ENV_LOGGER_LEVEL`, else `'debug'` | Logger-level floor |
| `colorize` | `boolean` | `LoggerConfig.resolveColorize() ?? true` | Console color in `text` mode |
| `transports` | `{ info: ...; error: ... }` | required | Optional `file` and `dgram` per group |

Uncaught exceptions exit with code `1` (`exitOnError: true`) after Winston writes to its exception handlers (console, `error.file`, and `error.dgram`, for at most 3 seconds).

Use `WinstonLoggerFactory.resolveDefaultTransportOptions()` to build the default `transports` object from `APP_ENV_LOGGER_*` environment variables at call time.

## See also

- [Debug and environment variables](./debug-and-env) - env defaults and color rules
- [Formatting](./formatting) - `WinstonFormatFactory` and `LogFormat`
- [Pino provider](/extensions/helpers/logger/pino) - `pino-roll` and `pino-pretty` destinations
