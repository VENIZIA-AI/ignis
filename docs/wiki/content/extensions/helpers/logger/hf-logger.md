---
title: HfLogger - High-Frequency Logging Guide
description: "Ring-buffer logging for hot paths: setup, safe-usage rules, and custom sink wiring."
difficulty: advanced
---

# HfLogger - High-Frequency Logging Guide

`HfLogger` writes log entries into a fixed-layout, in-memory ring buffer so hot loops avoid Winston and Pino overhead. It implements `ILogger`, and `HfLogFlusher` drains entries off the hot path.

Use `HfLogger` only when profiling shows logging inside a hot path. For standard services, use `LoggerFactory` (see [Logger](/extensions/helpers/logger/)).

## Mental model

The first `HfLogger.get()` call allocates one module-wide ring buffer. Writes never block and never grow the buffer: when the writer laps the flusher, the next write overwrites the oldest unread slot and increments `batch.dropped`.

For byte layout, truncation limits, API tables, and line format, see the [High-frequency reference](./reference/high-frequency).

## Setup

Pre-encode static messages once at startup and reuse the byte buffers in the hot loop:

```typescript
import { HfLogFlusher, HfLogger } from '@venizia/ignis-helpers';

const orderLogger = HfLogger.get('OrderEngine');
const MSG_ORDER_SENT = HfLogger.encodeMessage('Order sent');

const flusher = new HfLogFlusher();
flusher.start(100);

// Hot path: write pre-encoded bytes directly into the ring
orderLogger.log('info', MSG_ORDER_SENT);

// Shutdown or batch boundary
await flusher.flush();
flusher.stop();
```

No-argument string calls (such as `orderLogger.info('Order sent')`) share an encode cache with `HfLogger.encodeMessage`. Calls with extra arguments run `LogFormat.message` uncached and belong off the hot path.

## Rules for safe usage

1. **Keep messages fixed.** Pre-encode static text or use a small fixed set of no-argument strings. Dynamic strings add encoding work and evict entries from the 4,096-entry FIFO cache.
2. **Size the flush interval.** Keep `writeRate * intervalMs / 1000 < 65,536` with headroom so the writer does not lap the flusher.
3. **Stay on one thread.** The write index is not atomic or shared; each worker thread gets its own ring buffer.
4. **Run one flusher per process.** Each `HfLogFlusher` keeps its own read cursor, so two flushers emit duplicate lines.
5. **Flush before exit.** Unflushed entries stay only in memory. Call `await flusher.flush()` and `flusher.stop()` during shutdown.

## Custom sink and lap accounting

Pass a `sink` to `HfLogFlusher` to deliver batches anywhere instead of stdout or a file. Returning a promise works because the flusher awaits thenables inside a `try`/`catch` and logs failures to `console.error`.

```typescript
import { HfLogFlusher, type THfSinkBatch } from '@venizia/ignis-helpers';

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

## See also

- [High-frequency reference](./reference/high-frequency) - API tables, ring layout, and edge cases
- [Logger](/extensions/helpers/logger/) - standard scoped logging
