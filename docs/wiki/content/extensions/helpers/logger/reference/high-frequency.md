---
title: Logger - High-Frequency Reference
description: "API tables, flusher options, line format, and 256-byte ring buffer layout for HfLogger and HfLogFlusher."
difficulty: advanced
---

# Logger - High-Frequency Reference

`HfLogger` is an `ILogger` implementation backed by a fixed-layout 16 MB ring buffer for hot paths. For usage rules and when to choose it, read the [HfLogger guide](/extensions/helpers/logger/hf-logger).

Measured enqueue latency (1M-iteration median, enqueue only without flush I/O): `59.4 ns/op` on the pre-encoded bytes path and `66.0 ns/op` on a cached no-args string call, with `0.0 MB` heap growth.

```typescript
import { HfLogFlusher, HfLogger } from '@venizia/ignis-helpers';

const logger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');

const flusher = new HfLogFlusher();
flusher.start(100);

logger.log('info', MSG_ORDER_SENT);
logger.info('Order sent');

await flusher.flush();
flusher.stop();
```

## `HfLogger` API

| Method | Signature | Behavior |
|---|---|---|
| `HfLogger.get` | `(scope: string) => HfLogger` | Returns a cached logger; allocates the ring buffer lazily on first call |
| `HfLogger.encodeMessage` | `(message: string) => Uint8Array` | Pre-encodes UTF-8 bytes using a FIFO cache capped at `4096` entries |
| `debug` / `info` / `warn` / `error` / `emerg` | `(message: string, ...args: unknown[]) => void` | No args uses the encode cache; with args runs `LogFormat.message` uncached |
| `log` (bytes) | `(level: TLogLevel, messageBytes: Uint8Array) => void` | Writes pre-encoded bytes directly into the ring |
| `log` (string) | `(level: TLogLevel, message: string, ...args: unknown[]) => void` | Uses the same fast/slow path as the direct level methods |
| `for` | `(methodName: string) => ILogger` | Returns `HfLogger.get(\`${this.scope}-${methodName}\`)` |

Behavioral details:

- `debug()` and `log('debug', ...)` return before encoding or writing when `LoggerDebugGate.isOpen()` is `false`.
- Calls with `args.length > 0` run `LogFormat.message`, so `APP_ENV_LOGGER_INSPECT_DEPTH`, `APP_ENV_LOGGER_DO_REDACT`, and `APP_ENV_LOGGER_MAX_STRING_LENGTH` apply on that path.
- Scope over `32` UTF-8 bytes and message over `213` UTF-8 bytes are truncated silently at a byte boundary.
- An unrecognized `level` string passed to `log()` at runtime falls back to `info` (level code `1`).
- If the parent scope is empty (`''`), `.for('run')` produces `'-run'` (unlike `BaseLogger` and `ConsoleLogger`).

Supported levels: `debug` (`0`), `info` (`1`), `warn` (`2`), `error` (`3`), `emerg` (`4`).

## `HfLogFlusher` API

| Method | Signature | Behavior |
|---|---|---|
| `new HfLogFlusher` | `(options?: IHfLogFlusherOptions) => HfLogFlusher` | Creates a flusher with its own read cursor |
| `flush` | `() => Promise<void>` | Drains the backlog in batches, yielding with `setImmediate` between them |
| `start` | `(intervalMs?: number) => void` | Starts an unref'd `setInterval` drain loop (default `100` ms) |
| `stop` | `() => void` | Clears the active interval |

Calling `flush()` while a drain is in progress returns the existing promise. Calling `start()` again calls `stop()` first and starts a new interval.

### `IHfLogFlusherOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `sink` | `THfSink` | stdout / file sink | Custom batch handler; overrides `filePath` |
| `filePath` | `string` | `undefined` | Appends batches via `fs.appendFileSync` instead of stdout |
| `batchSize` | `number` | `1024` | Entries rendered per batch; invalid values warn and fall back to `1024` |

A custom `sink` receives `THfSinkBatch`: `{ lines: Array<string>; dropped: number }`. `THfSink` is typed `=> void` so both sync and `async` functions are assignable. At runtime, the flusher detects returned promises/thenables and awaits them inside `try/catch`; thrown errors and promise rejections are logged to `console.error` without aborting the drain.

```typescript
import { HfLogFlusher } from '@venizia/ignis-helpers';
import type { THfSinkBatch } from '@venizia/ignis-helpers';

const handleBatch = async (batch: THfSinkBatch): Promise<void> => {
  if (batch.dropped > 0) {
    console.warn('Dropped entries: %s', batch.dropped);
  }

  await Promise.resolve(batch.lines.length);
};

const flusher = new HfLogFlusher({
  batchSize: 512,
  sink: (batch) => {
    return handleBatch(batch);
  },
});
```

## Line format

The default sink renders each entry as:

```text
<ISO timestamp> [<level name>] <scope> <message>
```

Example: `2026-07-18T09:41:03.128Z [info] OrderEngine Order sent`

When `dropped > 0`, the default sink prepends a warning line ahead of the batch:

```text
<ISO timestamp> [warn] HfLogFlusher ring lapped - <N> entries overwritten before they could be read
```

## Ring buffer entry layout

One module-wide `ArrayBuffer` holds `65,536` entries of `256` bytes each (`16 MB`), allocated lazily on the first `HfLogger.get()` call.

| Offset | Size | Field |
|---|---|---|
| `0-7` | `8` bytes | Timestamp (`float64` epoch ms) |
| `8` | `1` byte | Level code (`0`=debug, `1`=info, `2`=warn, `3`=error, `4`=emerg) |
| `9` | `1` byte | Scope length (`0-32`) |
| `10-41` | `32` bytes | Scope UTF-8 bytes |
| `42` | `1` byte | Message length (`0-213`) |
| `43-255` | `213` bytes | Message UTF-8 bytes |

The explicit length bytes ensure reads decode only valid bytes with no padding or stale tail. The write slot wraps with `writeIndex & (BUFFER_SIZE - 1)`. When the producer laps the flusher, overwritten entries are counted and reported in `dropped` on the next batch.

> [!WARNING]
> Do not pass dynamic per-event strings to `HfLogger.encodeMessage()` or no-args `ILogger` methods. Doing so runs UTF-8 encoding on the hot path and evicts entries once the 4096-entry FIFO cache fills.

## See also

- [HfLogger guide](/extensions/helpers/logger/hf-logger) - hot-path rules and limitations
- [Logger reference](../reference) - overview of all logger classes
- [Formatting](./formatting) - `LogFormat.message` behavior for with-args calls
