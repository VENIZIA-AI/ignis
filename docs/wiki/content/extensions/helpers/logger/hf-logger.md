---
title: HfLogger - High-Frequency Logging Guide
description: "Ring-buffer logging for hot paths: setup, ILogger surface, flusher lifecycle, lap accounting, and limits."
difficulty: advanced
---

# HfLogger - High-Frequency Logging Guide

`HfLogger` is a fixed-layout ring-buffer logger for hot paths where standard logging is too expensive. A call writes a 256-byte binary entry into a lazily allocated 16 MB buffer, and `HfLogFlusher` drains entries off the hot path.

It implements `ILogger` (`AbstractLogger`), so you can pass it anywhere an `ILogger` is expected. It does not use Winston or Pino transports. However, `debug()` still checks the shared `LoggerDebugGate`, and calls with arguments run `LogFormat.message` (so `APP_ENV_LOGGER_INSPECT_DEPTH`, `APP_ENV_LOGGER_DO_REDACT`, and `APP_ENV_LOGGER_MAX_STRING_LENGTH` apply on that slow path).

> [!IMPORTANT]
> Use `HfLogger` only when profiling shows logging itself in a hot path (100k+ events/sec). For normal services, use the standard scoped logger from `LoggerFactory`.

## Mental model

One module-wide ring buffer holds `65,536` entries of `256` bytes each (`16 MB`), allocated lazily on the first `HfLogger.get()` call.

The ring never blocks and never grows. When it fills before the flusher drains, the next write overwrites the oldest entry. Every overwrite is counted and reported in `batch.dropped`.

Each entry stores an `8`-byte timestamp, `1`-byte level code, `1`-byte scope length, up to `32` scope UTF-8 bytes, `1`-byte message length, and up to `213` message UTF-8 bytes. See [Ring buffer entry layout](./reference/high-frequency#ring-buffer-entry-layout).

## Setup

Pre-encode static messages once at startup and reuse the byte buffers on the hot path:

```typescript
import { HfLogFlusher, HfLogger } from '@venizia/ignis-helpers';

// Initialization phase (once, before the hot path runs)
const orderLogger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');
const MSG_ORDER_FILLED = HfLogger.encodeMessage('Order filled');

const flusher = new HfLogFlusher();
flusher.start(100);

// Hot path (pre-encoded bytes)
orderLogger.log('info', MSG_ORDER_SENT);
orderLogger.log('info', MSG_ORDER_FILLED);

// Shutdown or batch boundary
await flusher.flush();
flusher.stop();
```

## Choosing the right call path

Each call path has a different cost:

```typescript
import { HfLogger } from '@venizia/ignis-helpers';

const logger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');

// Fastest: pre-encoded bytes
logger.log('info', MSG_ORDER_SENT);

// Fast: no-args string call uses the 4096-entry FIFO encode cache
logger.info('Order sent');

// Slow path: args run LogFormat.message (inspection + redaction) and encode uncached
logger.info('Order sent: %s', 'ord_123');

// Gated: returns before encoding when LoggerDebugGate is closed
logger.debug('Verbose diagnostic');

// Sub-scope: calls HfLogger.get('OrderEngine-fill')
logger.for('fill').info('Order filled');
```

| Path | When to use | Measured enqueue cost |
|---|---|---|
| Pre-encoded bytes (`log(level, bytes)`) | Per-tick or per-packet hot path | `59.4 ns/op` |
| No-args string (`info('Order sent')`) | Small fixed vocabulary | `66.0 ns/op` |
| With arguments (`info('Order %s', id)`) | Control-flow events off the hot path | Uncached formatting + encode |

Enqueue latency above is a 1M-iteration median measuring enqueue only (no flush I/O), with `0.0 MB` heap growth on the bytes path.

## Rules for safe usage

1. **Use a fixed message vocabulary.** `HfLogger.encodeMessage` and no-args string calls share a FIFO cache capped at `4096` entries. Dynamic strings add encoding overhead and evict older cached entries.
2. **Size the flush interval.** Keep `writeRate * intervalMs / 1000 < 65,536` with headroom so the writer does not lap the flusher.
3. **One process, one thread.** The write index is not atomic or shared. Each worker thread that imports `HfLogger` gets its own ring.
4. **Run one flusher per process.** Each `HfLogFlusher` maintains its own read cursor, so two flushers emit duplicate entries.
5. **Flush before exit.** Unflushed entries live only in memory. Call `await flusher.flush()` and `flusher.stop()` during shutdown.

## The flusher and lap accounting

```typescript
import { HfLogFlusher } from '@venizia/ignis-helpers';
import type { THfSinkBatch } from '@venizia/ignis-helpers';

const shipToAggregator = async (lines: string[]): Promise<void> => {
  await Promise.resolve(lines.length);
};

const customFlusher = new HfLogFlusher({
  batchSize: 512,
  sink: (batch: THfSinkBatch) => {
    if (batch.dropped > 0) {
      console.warn('HfLogFlusher lapped: %s entries overwritten', batch.dropped);
    }

    return shipToAggregator(batch.lines);
  },
});

customFlusher.start(100);
await customFlusher.flush();
customFlusher.stop();
```

A custom sink may be sync or `async`. When it returns a promise/thenable, the flusher awaits it and logs any rejection to `console.error` without aborting the drain.

The default sink writes to stdout (or appends to `filePath` when provided) and prepends a warning line whenever `batch.dropped > 0`:

```text
2026-07-18T09:41:03.200Z [warn] HfLogFlusher ring lapped - 342 entries overwritten before they could be read
```

## Limits

- **Single-thread only.** Write index is a plain counter; workers get separate rings.
- **Overwrites when lapped.** Oldest unflushed entries are overwritten and counted in `dropped`.
- **Silent byte truncation.** Scope over `32` UTF-8 bytes and message over `213` UTF-8 bytes are cut at a byte boundary, which can split multibyte characters into `U+FFFD`.
- **Empty parent scope.** `HfLogger.get('').for('run')` creates scope `'-run'`.
- **Unknown level fallback.** An invalid runtime `level` passed to `log()` is written as `info`.
- **One flusher per process.** Multiple flushers read the same ring independently.
- **4096-entry FIFO encode cache.** Dynamic strings on the no-args path evict older entries.

## See also

- [High-frequency reference](./reference/high-frequency) - full API tables and ring buffer layout
- [Logger overview](/extensions/helpers/logger/) - standard scoped logging
- [Performance best practices](/best-practices/performance-optimization) - general performance guidance
