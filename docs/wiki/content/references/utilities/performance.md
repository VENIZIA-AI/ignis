---
title: Timing
description: A logging wrapper that measures how long a task takes, and a monotonic clock in seconds
difficulty: beginner
---

# Timing

`Timing` measures and logs how long a task takes using `performance.now()` (millisecond resolution). `BaseApplication` uses `Timing.measure` during startup to time component, controller, and datasource registration.

## Quick Example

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
```

Logged output:

```text
[registerComponents] START | Register application components ...
[registerComponents] DONE | Register application components | Took: 12.3456 (ms)
```

Import `Timing` from `@venizia/ignis-helpers` or `@venizia/ignis-helpers/core` (browser-pure).

## Methods

| Method | Signature | Default | Description |
| --- | --- | --- | --- |
| `Timing.measure` | `measure<R>(opts): Promise<R>` | required | Runs `task` and logs `START` and `DONE` with elapsed milliseconds. |
| `Timing.seconds` | `seconds(): number` | none | Reads `performance.now() / 1000` rounded to nine decimals. Starts at `0` in each worker thread. |

## `Timing.measure` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `string` | required | Prefix label logged in `[%s]`. |
| `task` | `() => TValueOrPromise<R>` | required | Sync or async function to measure; `R` is inferred from `task`. |
| `logger` | `ILogger` | `console` | Logger whose `level` method receives the log lines. |
| `level` | `string` | `'debug'` | Method name looked up dynamically on `logger` via `Reflect.get(logger, level)`. |
| `description` | `string` | `'Executing'` | Human-readable label shown in `START` and `DONE` lines. |
| `args` | `unknown` | `undefined` | Optional context logged with `%j` on both `START` and `DONE` lines. |

## Behavior and Limits

- **Always logs `DONE`:** The elapsed time is logged in a `finally` block, so `DONE` is written even when `task()` throws or rejects. The return value or error passes through unchanged.
- **Preserves `this` on the logger:** The method resolved via `Reflect.get(logger, level)` is invoked with `method.call(logger, ...)`.
- **Truthy check on `args`:** `if (args)` decides whether to include `| Args: %j`. Falsy values (`0`, `''`, `false`) omit `Args`.
- **Not a calendar clock:** `Timing.seconds()` uses `performance.now()`, which is monotonic for measuring intervals and cannot represent wall-clock dates.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes, including `Execution.sleep()`.
- [Duration](./duration.md) - `IDuration` units and conversions.
- [Logger](/extensions/helpers/logger/) - The `ILogger` contract accepted by `Timing.measure`.
