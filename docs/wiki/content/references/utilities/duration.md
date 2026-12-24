---
title: Duration Utility
description: Converting IDuration values to milliseconds and whole seconds, with rounding and safety limits
difficulty: beginner
---

# Duration Utility

Time options across IGNIS take an `IDuration` (`{ value: number; unit: TDurationUnit }`, where `value` may be fractional). `DurationUnits` defines the eight unit names and `DurationMultipliers` converts them to milliseconds or whole seconds.

Import from `@venizia/ignis-helpers/common` or `@venizia/ignis-helpers`. Both are browser-pure and run unchanged in a Worker.

```typescript
import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';

const gracePeriod: IDuration = { value: 30, unit: DurationUnits.DAY };

DurationMultipliers.toMilliseconds(gracePeriod); // 2_592_000_000
DurationMultipliers.requireSeconds({ duration: gracePeriod, name: 'gracePeriod' }); // 2_592_000
```

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `DurationMultipliers.toMilliseconds` | `toMilliseconds(opts: IDuration \| null): number \| null` | required | Rounds to whole milliseconds. Never throws; returns `null` for `null`, unknown unit, or non-finite value. |
| `DurationMultipliers.requireMilliseconds` | `requireMilliseconds(opts: { duration: IDuration; name: string }): number` | required | Throws on invalid, negative, or non-safe integer results. |
| `DurationMultipliers.requireSeconds` | `requireSeconds(opts: { duration: IDuration; name: string }): number` | required | Same checks as `requireMilliseconds`, rounded to nearest whole second. |

`DurationUnits.isValid(value)` and `DurationUnits.values()` validate and list the eight unit names (`millisecond` through `year`).

## Edge Cases and Rounding

- **Prototype keys return `null`:** `toMilliseconds` checks `DurationUnits.isValid(opts.unit)` before reading `BY_UNIT`, so `'constructor'` or `'toString'` cannot read `Object.prototype`.
- **Zero vs negative:** `{ value: 0, unit: 'day' }` returns `0` in all three methods. `toMilliseconds` converts negative values; `requireMilliseconds` and `requireSeconds` reject them.
- **Floor of `1` for positive values:** `requireMilliseconds` turns `0.4 ms` into `1 ms`, and `requireSeconds` turns `200 ms` into `1` second, because many libraries treat `0` as "no timeout".
- **Safe-integer check:** `requireMilliseconds` and `requireSeconds` throw when the rounded millisecond result fails `Number.isSafeInteger`.
- **Error prefix:** Both `requireMilliseconds` and `requireSeconds` throw `[DurationMultipliers.requireMilliseconds] <name> must be { value: a non-negative number, unit: one of millisecond, second, minute, hour, day, week, month, year } | value: <json>`.

> [!WARNING] Nominal month and year lengths
> `MONTH` is always 30 days and `YEAR` is always 365 days. Use them only to size a window (grace period, cache TTL, near-expiry horizon), never for calendar arithmetic. Adding `MONTH` to January 31 lands on March 1 in a leap year and March 2 otherwise. Use [`TemporalHelper`](/extensions/helpers/temporal/) for calendar dates.

## See also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [TemporalHelper](/extensions/helpers/temporal/) - Calendar dates and time-zone arithmetic.
- [Execution](./promise.md) - `Execution.sleep()` and `Execution.withTimeout()`.
