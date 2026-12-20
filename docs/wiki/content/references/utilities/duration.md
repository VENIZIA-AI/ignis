---
title: Duration Utility
description: A unit vocabulary and conversion from a duration to milliseconds and seconds
difficulty: beginner
---

# Duration Utility

A duration is `{ value, unit }` (`IDuration`). Time options across IGNIS accept one. `DurationUnits` defines the unit names, and `DurationMultipliers` converts an `IDuration` to milliseconds or whole seconds.

## Quick Example

```typescript
import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';

const gracePeriod: IDuration = { value: 30, unit: DurationUnits.DAY };

DurationMultipliers.toMilliseconds(gracePeriod); // 2_592_000_000
DurationMultipliers.requireSeconds({ duration: gracePeriod, name: 'gracePeriod' }); // 2_592_000
```

Everything here is browser-pure and runs unchanged in a Worker. Import from `@venizia/ignis-helpers/common` or from `@venizia/ignis-helpers`.

## Units

| Constant | Value | Milliseconds |
| --- | --- | --- |
| `DurationUnits.MILLISECOND` | `'millisecond'` | 1 |
| `DurationUnits.SECOND` | `'second'` | 1 000 |
| `DurationUnits.MINUTE` | `'minute'` | 60 000 |
| `DurationUnits.HOUR` | `'hour'` | 3 600 000 |
| `DurationUnits.DAY` | `'day'` | 86 400 000 |
| `DurationUnits.WEEK` | `'week'` | 604 800 000 |
| `DurationUnits.MONTH` | `'month'` | 2 592 000 000 |
| `DurationUnits.YEAR` | `'year'` | 31 536 000 000 |

- `TDurationUnit` is the union of these eight string values.
- `IDuration` is `{ value: number; unit: TDurationUnit }` (`value` may be fractional).
- `DurationMultipliers` also exposes each unit length as a static constant (`MILLISECOND`, `SECOND`, `MINUTE`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`) and the lookup map `BY_UNIT`.

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `DurationUnits.isValid` | `isValid(value: unknown): value is TDurationUnit` | required | Returns `true` when `value` is one of the eight unit names. |
| `DurationUnits.values` | `values(): readonly TDurationUnit[]` | none | Returns all eight unit names in order, smallest first. |
| `DurationMultipliers.toMilliseconds` | `toMilliseconds(opts: IDuration \| null): number \| null` | required | Converts a duration to rounded whole milliseconds. Returns `null` for `null`, an unknown unit, or a non-finite value. |
| `DurationMultipliers.requireMilliseconds` | `requireMilliseconds(opts: { duration: IDuration; name: string }): number` | required | Returns milliseconds for a required option. Throws on `null`, unknown unit, negative `value`, or non-safe integer result. |
| `DurationMultipliers.requireSeconds` | `requireSeconds(opts: { duration: IDuration; name: string }): number` | required | Same as `requireMilliseconds`, rounded to nearest whole second. A positive duration never becomes `0`. |

## Handling `null` from `toMilliseconds`

`toMilliseconds` checks `DurationUnits.isValid(opts.unit)` before reading `BY_UNIT`, so prototype names such as `'constructor'` or `'toString'` return `null` instead of `Object.prototype` members. It never throws, so callers that want custom errors can check for `null` directly:

```typescript
import { DurationMultipliers } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

const ttl = DurationMultipliers.toMilliseconds(config.cacheTTL);

if (ttl === null) {
  throw getError({ message: `[cache] Unreadable TTL: ${JSON.stringify(config.cacheTTL)}` });
}
```

- Zero is a valid duration: `{ unit: 'day', value: 0 }` converts to `0`.
- Negative values convert in `toMilliseconds` so callers can interpret them, whereas `requireMilliseconds` and `requireSeconds` reject negative values.

## Rounding and Error Behavior

- `requireMilliseconds` never rounds a positive duration down to `0` (`0.4 ms` becomes `1 ms`), because many libraries interpret `0` as "no timeout". A duration of `0` still returns `0`.
- `requireSeconds` rounds to the nearest whole second, with a floor of `1` for any positive duration (`200 ms` becomes `1` second). A duration of `0` returns `0`.
- On invalid input, `requireMilliseconds` and `requireSeconds` throw:
  `[DurationMultipliers.requireMilliseconds] <name> must be { value: a non-negative number, unit: one of millisecond, second, minute, hour, day, week, month, year } | value: <json>`

> [!WARNING] Nominal month and year lengths
> `MONTH` is always 30 days and `YEAR` is always 365 days. Use them only to size a window (grace period, cache TTL, near-expiry horizon), never for calendar arithmetic. Adding `MONTH` to January 31 lands on March 1 in a leap year and March 2 otherwise. Use [`TemporalHelper`](/extensions/helpers/temporal/) for calendar dates.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [TemporalHelper](/extensions/helpers/temporal/) - Calendar date parsing, formatting, and time-zone arithmetic.
- [Execution](./promise.md) - `Execution.sleep()` and `Execution.withTimeout()`.
- [Retry](./retry.md) - Retry budgets and backoff delays using `IDuration`.
