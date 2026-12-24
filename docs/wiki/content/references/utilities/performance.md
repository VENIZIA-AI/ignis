---
title: Timing
description: Logging wrapper that measures task duration, and a monotonic clock in seconds
difficulty: beginner
---

# Timing

`Timing` uses `performance.now()` (millisecond resolution). Import it from `@venizia/ignis-helpers` or `@venizia/ignis-helpers/core` (browser-pure).

```typescript
import { Timing } from '@venizia/ignis-helpers';

await Timing.measure({
  logger: this.logger,
  scope: this.registerComponents.name,
  description: 'Register application components',
  task: async () => {
    // ... register components
  },
});
// [registerComponents] START | Register application components ...
// [registerComponents] DONE | Register application components | Took: 12.3456 (ms)
```

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Timing.measure` | `measure<R>(opts): Promise<R>` | required | Runs `task` and logs `START` and `DONE` with elapsed ms. |
| `Timing.seconds` | `seconds(): number` | none | Reads `performance.now() / 1000` rounded to 9 decimals. Starts at `0` in each worker thread. |

## `Timing.measure` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Prefix label logged in `[%s]`. |
| `task` | `() => TValueOrPromise<R>` | required | Sync or async function to measure; `R` is inferred. |
| `logger` | `ILogger` | `console` | Logger whose `level` method receives the lines. |
| `level` | `string` | `'debug'` | Method resolved via `Reflect.get(logger, level)`. |
| `description` | `string` | `'Executing'` | Label shown in `START` and `DONE` lines. |
| `args` | `unknown` | `undefined` | Context logged with `%j` on `START` and `DONE`. |

## Edge Cases

- **Silent by default with an IGNIS logger:** With default `level: 'debug'`, an IGNIS `ILogger` (such as `this.logger`) logs nothing unless `DEBUG` is enabled or `LoggerFactory.use({ level })` opens debug. Omitting `logger` falls back to raw `console`, whose `console.debug` is not gated by `LoggerDebugGate`.
- **Always logs `DONE`:** Runs in a `finally` block even when `task()` throws or rejects; the return value or error passes through unchanged.
- **Preserves `this`:** Invokes the resolved log method with `method.call(logger, ...)`.
- **Truthy check on `args`:** `0`, `''`, and `false` omit `| Args: %j`.
- **Not a calendar clock:** `Timing.seconds()` is monotonic for intervals only, not wall-clock dates.

## See also

- [Utilities Overview](/references/utilities/) - All utility classes, including `Execution.sleep()`.
- [Duration](./duration.md) - `IDuration` units and conversions.
- [Logger](/extensions/helpers/logger/) - The `ILogger` contract.
