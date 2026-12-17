---
title: Timing
description: A logging wrapper that measures how long a task takes, and the clock in seconds
difficulty: beginner
lastUpdated: 2026-10-30
---

# Timing

`Timing` measures and logs how long a code block takes to run, built on `performance.now()` (millisecond resolution). `BaseApplication` uses `Timing.measure` internally to time component, controller, and datasource registration during startup.

The old function names (`executeWithPerformanceMeasure`, `hrTime`) and the class `PerformanceUtility` are removed; `bun run devz codemod namespace-functions` and `class-renames` move your calls. `getCheckpoint` and `getExecuted` are removed with no replacement: read `performance.now()`.

## In one example

```typescript
import { Timing } from '@venizia/ignis-helpers';

await Timing.measure({
  logger: this.logger,
  scope: this.registerComponents.name,
  description: 'Register application components',
  task: async () => {
    // ... logic to register components
  },
});
```

```
[RegisterComponents] START | Register application components ...
[RegisterComponents] DONE | Register application components | Took: 12.3456 (ms)
```

## Methods

| Method | Signature | What it does |
|--------|-----------|---------------|
| `Timing.measure` | `measure<R>(opts): Promise<R>` | Runs `task` and logs `START` and `DONE` with the elapsed time |
| `Timing.seconds` | `seconds(): number` | The clock of `performance.now()` in seconds, to nine decimals: for measuring, not for dates |

## Notes

- **`measure` resolves to whatever `task` returns**, sync or async.
- **`opts`** is `{ logger?: ILogger; level?: string; description?: string; args?: unknown; scope: string; task: () => R | Promise<R> }`. `R` is inferred from `task`.
- **Defaults:** `logger` falls back to `console`, `level` to `'debug'`, `description` to `'Executing'`.
- **`args`, when provided, are logged as JSON (`%j`)** on both the `START` and `DONE` lines - handy for correlating a specific call's timing.
- **`task` is wrapped in `Promise.resolve()`**, so a plain synchronous function works exactly like an `async` one.

## See also

- [Utilities Overview](/references/utilities/) - all utility functions
- [Logger](/extensions/helpers/logger/) - the `ILogger` type accepted by `Timing.measure`

**Files:**

- [`packages/helpers/src/modules/timing/timing.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/timing/timing.ts)
