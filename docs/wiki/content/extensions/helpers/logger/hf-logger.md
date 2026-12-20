---
title: HfLogger - High-Frequency Logging Guide
description: "When to use HfLogger, setup, call paths, safe-usage rules, and custom sink wiring for hot-path logging."
difficulty: advanced
---

# HfLogger - High-Frequency Logging Guide

`HfLogger` is a fixed-layout ring-buffer logger for hot paths where standard logging is too expensive. It implements `ILogger` (`AbstractLogger`) without Winston or Pino transports: calls write into an in-memory ring buffer, and `HfLogFlusher` drains entries off the hot path.

> [!IMPORTANT]
> Use `HfLogger` only when profiling shows logging itself in a hot path (100k+ events/sec). For normal services, use the standard scoped logger from `LoggerFactory`.

## Mental model

One module-wide ring buffer is allocated lazily on the first `HfLogger.get()` call. It never blocks and never grows: when it fills before the flusher drains, the next write overwrites the oldest entry and counts the overwrite in `batch.dropped`.

For the 256-byte entry layout, capacity, API signatures, flusher options, line format, and measured enqueue costs, see the [High-frequency reference](./reference/high-frequency).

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

```typescript
import { HfLogger } from '@venizia/ignis-helpers';

const logger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');

// Fastest: pre-encoded bytes (per-tick or per-packet hot path)
logger.log('info', MSG_ORDER_SENT);

// Fast: no-args string call uses the shared encode cache (small fixed vocabulary)
logger.info('Order sent');

// Slow path: args run LogFormat.message (off the hot path only)
logger.info('Order sent: %s', 'ord_123');

// Gated: returns before encoding when LoggerDebugGate is closed
logger.debug('Verbose diagnostic');

// Sub-scope: calls HfLogger.get('OrderEngine-fill')
logger.for('fill').info('Order filled');
```

See [Measured enqueue cost](./reference/high-frequency#measured-enqueue-cost) for benchmark numbers and [HfLogger API](./reference/high-frequency#hflogger-api) for exact behavior on each path.

## Rules for safe usage

1. **Use a fixed message vocabulary.** Pre-encode static messages or keep no-args strings to a small fixed set; dynamic strings add encoding overhead and evict older cached entries.
2. **Size the flush interval.** Keep `writeRate * intervalMs / 1000 < 65,536` with headroom so the writer does not lap the flusher. Overwritten entries are counted in `batch.dropped`.
3. **One process, one thread.** The write index is not atomic or shared; each worker thread that imports `HfLogger` gets its own ring.
4. **Run one flusher per process.** Each `HfLogFlusher` maintains its own read cursor, so two flushers emit duplicate entries.
5. **Flush before exit.** Unflushed entries live only in memory. Call `await flusher.flush()` and `flusher.stop()` during shutdown.

See the [High-frequency reference](./reference/high-frequency) for edge-case limits: silent byte truncation, the encode cache cap, empty parent scope behavior, and unknown level fallback.

## Custom sink and lap accounting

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

See [HfLogFlusher API](./reference/high-frequency#hflogflusher-api) for options and async sink error handling, and [Line format](./reference/high-frequency#line-format) for default stdout/file output and lap warning lines.

## See also

- [High-frequency reference](./reference/high-frequency) - API tables, options, line format, layout, and measured costs
- [Logger overview](/extensions/helpers/logger/) - standard scoped logging
- [Performance best practices](/best-practices/performance-optimization) - general performance guidance
