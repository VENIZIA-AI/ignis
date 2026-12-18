---
title: Duration Utility
description: A unit vocabulary and conversion from a duration to milliseconds and seconds
difficulty: beginner
lastUpdated: 2026-12-18
---

# Duration Utility

A duration is `{ value, unit }` (`IDuration`). Every time option of IGNIS takes one. This turns it into milliseconds or seconds.

## In one example

```typescript
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';

const gracePeriod = { value: 30, unit: DurationUnits.DAY };

DurationMultipliers.toMilliseconds(gracePeriod); // 2_592_000_000
DurationMultipliers.requireSeconds({ duration: gracePeriod, name: 'gracePeriod' }); // 2_592_000
```

Everything here is browser-pure, so it works unchanged in a Worker. Import from `@venizia/ignis-helpers/common`, or from the root barrel if you already depend on it.

## Units

| Constant | Value | Milliseconds |
|---|---|---|
| `DurationUnits.MILLISECOND` | `'millisecond'` | 1 |
| `DurationUnits.SECOND` | `'second'` | 1 000 |
| `DurationUnits.MINUTE` | `'minute'` | 60 000 |
| `DurationUnits.HOUR` | `'hour'` | 3 600 000 |
| `DurationUnits.DAY` | `'day'` | 86 400 000 |
| `DurationUnits.WEEK` | `'week'` | 604 800 000 |
| `DurationUnits.MONTH` | `'month'` | 2 592 000 000 |
| `DurationUnits.YEAR` | `'year'` | 31 536 000 000 |

`TDurationUnit` is the union of those eight values. `IDuration` is `{ value: number; unit: TDurationUnit }`. `DurationMultipliers` also exposes each length as a constant (`MILLISECOND`, `SECOND`, `MINUTE`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`) and the table `BY_UNIT`.

## Functions

| Function | Signature | What it does |
|---|---|---|
| `DurationUnits.isValid` | `isValid(value: unknown): value is TDurationUnit` | `true` when `value` is one of the eight names. `DurationUnits.values()` lists them. |
| `DurationMultipliers.toMilliseconds` | `toMilliseconds(opts: IDuration \| null): number \| null` | Converts a duration to milliseconds, rounded. `null` for an unknown unit or a non-finite value. |
| `DurationMultipliers.requireMilliseconds` | `requireMilliseconds(opts: { duration: IDuration; name: string }): number` | The milliseconds of an option a component must have. Throws an error that names `name` for a negative, non-finite or unsafe duration. A positive value never rounds down to 0. |
| `DurationMultipliers.requireSeconds` | `requireSeconds(opts: { duration: IDuration; name: string }): number` | The same, in whole seconds, for a library that reads seconds. A positive duration is at least 1. |

## A month is 30 days and a year is 365

These size a **window** - a grace period, a cache TTL, a near-expiry horizon. They are not calendar arithmetic.

Adding `MONTH` to 31 January lands on 1 March in a leap year and 2 March otherwise. For a real calendar date, use [`TemporalHelper`](/extensions/helpers/temporal/): its `add()` moves a month on the calendar of a time zone.

## `toMilliseconds` answers `null`, never throws

An unknown unit or a `NaN` value returns `null`. A caller that wants an error raises its own, with its own context, or calls `requireMilliseconds`:

```typescript
const ttl = DurationMultipliers.toMilliseconds(config.cacheTTL);

if (ttl === null) {
  throw getError({ message: `[cache] Unreadable TTL: ${JSON.stringify(config.cacheTTL)}` });
}
```

Zero is a real duration, not an absent one - `{ unit: 'day', value: 0 }` converts to `0`. A negative value converts too, so a caller deciding what a negative window means keeps that decision.
