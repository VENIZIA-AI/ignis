---
title: Logger - High-Frequency Reference
description: "API tables, flusher options, line format, edge cases, and 256-byte ring buffer layout for HfLogger."
difficulty: advanced
---

# Logger - High-Frequency Reference

API and binary-layout reference for `HfLogger` and `HfLogFlusher`. For setup, safe-usage rules, and custom sink wiring, see the [HfLogger guide](/extensions/helpers/logger/hf-logger).

## `HfLogger` API

| Method | Signature | Behavior |
|---|---|---|
| `HfLogger.get` | `(scope: string) => HfLogger` | Returns cached logger; allocates the 16 MiB ring buffer on first call |
| `HfLogger.encodeMessage` | `(message: string) => Uint8Array` | UTF-8 encodes using a shared FIFO cache capped at `4,096` entries |
| `debug` / `info` / `warn` / `error` / `emerg` | `(message: string, ...args: unknown[]) => void` | No args uses the encode cache; with args runs `LogFormat.message` uncached |
| `log` (bytes) | `(level: TLogLevel, messageBytes: Uint8Array) => void` | Writes pre-encoded bytes directly into the ring |
| `log` (string) | `(level: TLogLevel, message: string, ...args: unknown[]) => void` | Uses the same fast/slow path as direct level methods |
| `for` | `(methodName: string) => ILogger` | Returns `HfLogger.get(\`${this.scope}-${methodName}\`)` |

Edge cases and limits:

- `debug()` and `log('debug', ...)` return before encoding or writing when `LoggerDebugGate.isOpen()` is `false`.
- Calls with `args.length > 0` run `LogFormat.message` (so `APP_ENV_LOGGER_INSPECT_DEPTH`, `APP_ENV_LOGGER_DO_REDACT`, and `APP_ENV_LOGGER_MAX_STRING_LENGTH` apply). The message template itself is never masked; arguments and `Error` `args`/`extra` are masked.
- Scopes over `32` UTF-8 bytes (`HF_SCOPE_MAX_BYTES`) and messages over `213` UTF-8 bytes (`HF_MESSAGE_MAX_BYTES`) are silently truncated at a byte boundary, which can split multibyte characters into `U+FFFD`.
- An unrecognized `level` passed to `log()` at runtime falls back to `info` (`1`).
- An empty parent scope produces a leading dash: `HfLogger.get('').for('run')` creates scope `'-run'`.

> [!WARNING]
> Do not pass dynamic per-event strings to `HfLogger.encodeMessage()` or no-argument `ILogger` methods. Once the 4,096-entry FIFO cache fills, every new string evicts the oldest cached entry.

## `HfLogFlusher` API

| Method | Signature | Behavior |
|---|---|---|
| `new HfLogFlusher` | `(options?: IHfLogFlusherOptions) => HfLogFlusher` | Creates a flusher with its own read cursor |
| `flush` | `() => Promise<void>` | Drains backlog in batches, yielding with `setImmediate` between them |
| `start` | `(intervalMs?: number) => void` | Calls `stop()`, then starts an unref'd `setInterval` (default `100` ms) |
| `stop` | `() => void` | Clears the active interval |

Calling `flush()` while a drain is active returns the in-flight promise.

### `IHfLogFlusherOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `sink` | `THfSink` | stdout / file sink | Custom batch handler; overrides `filePath` |
| `filePath` | `string` | `undefined` | Appends rendered output via `fs.appendFileSync` instead of stdout |
| `batchSize` | `number` | `1024` | Entries per batch; non-integer or `< 1` logs `console.warn` and falls back to `1024` |

`THfSink` receives `THfSinkBatch` (`{ lines: Array<string>; dropped: number }`). It is typed `=> void` so both sync and `async` functions assign cleanly. At runtime, returned thenables are awaited inside `try`/`catch`; thrown errors and rejections log to `console.error` without aborting the drain.

## Line format

Default sink format:

```text
<ISO timestamp> [<level name>] <scope> <message>
```

When `dropped > 0`, the default sink prepends:

```text
<ISO timestamp> [warn] HfLogFlusher ring lapped - <N> entries overwritten before they could be read
```

## Ring buffer entry layout

One module-wide `ArrayBuffer` holds `65,536` slots of `256` bytes (`16,777,216` bytes / 16 MiB), allocated lazily on the first `HfLogger.get()` call.

| Offset | Size | Field |
|---|---|---|
| `0-7` | `8` bytes | Timestamp (`float64` from `performance.timeOrigin + performance.now()`) |
| `8` | `1` byte | Level code (`0`=debug, `1`=info, `2`=warn, `3`=error, `4`=emerg) |
| `9` | `1` byte | Scope byte length (`0`-`32`) |
| `10-41` | `32` bytes | Scope UTF-8 bytes |
| `42` | `1` byte | Message byte length (`0`-`213`) |
| `43-255` | `213` bytes | Message UTF-8 bytes |

Slots wrap with `writeIndex & (BUFFER_SIZE - 1)`. When `writeIndex - flushIndex > 65,536`, overwritten entries are counted in `dropped` on the next batch.

## See also

- [HfLogger guide](/extensions/helpers/logger/hf-logger) - usage rules and examples
- [Formatting](./formatting) - `LogFormat.message` behavior for calls with arguments
- [Logger reference](../reference) - architecture and all logger exports
