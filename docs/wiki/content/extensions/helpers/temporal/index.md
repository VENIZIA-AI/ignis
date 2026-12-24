---
title: Temporal
description: Parse, format, and shift calendar dates in an explicit time zone through a pluggable adapter
difficulty: beginner
---

# Temporal

A server in UTC and a laptop in `Asia/Ho_Chi_Minh` disagree on what "today" means whenever code calls local `Date` getters. **How do you parse, format, and shift calendar dates in one explicit time zone without locking your app to one date library?**

Think of `TemporalHelper` as a wall clock pinned to a named city. You supply a thin **adapter** that returns the UTC offset for a zone at an instant; `TemporalHelper` handles every pattern, calendar shift, and daylight-saving edge itself. Every date method accepts a `Date`, epoch milliseconds, or ISO 8601 string (`TTemporalInput`) and returns a `Date`.

Import from `@venizia/ignis-helpers/temporal`, `@venizia/ignis-helpers/core` (browser-safe), or `@venizia/ignis-helpers`.

## Quick start

```typescript
import { TemporalHelper, TemporalUnits } from '@venizia/ignis-helpers/temporal';

const temporal = new TemporalHelper({ tz: 'Asia/Ho_Chi_Minh' });

// Parse a payment gateway wall-clock timestamp with no offset.
const paidAt = temporal.parse({ value: '20260919120000', pattern: 'YYYYMMDDHHmmss' });
paidAt.toISOString(); // '2026-09-19T05:00:00.000Z'

temporal.format({ value: paidAt, pattern: 'DD/MM/YYYY HH:mm' }); // '19/09/2026 12:00'
temporal.add({ value: paidAt, amount: 1, unit: TemporalUnits.MONTH }); // 2026-10-19 12:00 +07:00
```

Defaults and limits to check before pasting:

- **Defaults to `'UTC'`, never the host zone.** Omitting `tz` computes in UTC; `TemporalHelper` never reads `APP_ENV_APPLICATION_TIMEZONE` or `TZ`.
- **Null and invalid values throw 400.** `toDate`, `parse`, `compare`, and `format` reject `null`, `undefined`, `NaN`, invalid dates (like `'2026-02-30'`), and instants outside years `1`-`9999`. Use `tryToDate`, `tryParse`, or `fallback` on `format`/`formatIntl` for nullable values.
- **Elapsed vs calendar units in `add`.** Hours and smaller accept finite numbers (including fractions such as `1.5` hours) as elapsed time. Days and larger require integers and move the zone's calendar, clamping shorter months (January 31 + 1 month = February 28).

## Pick an adapter

`@venizia/ignis-helpers` imports no third-party date library. On Bun `>= 1.5` (which ships global `Temporal`), `TemporalHelper` uses `NativeTemporalAdapter` automatically. On runtimes or browsers without global `Temporal`, it falls back to `IntlTemporalAdapter`.

| Adapter | Constructor | Requirements |
|---|---|---|
| `NativeTemporalAdapter` | `new NativeTemporalAdapter({ temporal? })` | Global `Temporal` (default when present) or polyfill passed as `temporal` |
| `IntlTemporalAdapter` | `new IntlTemporalAdapter()` | `Intl.DateTimeFormat` only (default otherwise) |
| `DayjsTemporalAdapter` | `new DayjsTemporalAdapter({ dayjs })` | Your `dayjs` with `utc` and `timezone` plugins extended |
| `LuxonTemporalAdapter` | `new LuxonTemporalAdapter({ DateTime })` | Your Luxon `DateTime` class |

```typescript
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { DayjsTemporalAdapter, TemporalHelper } from '@venizia/ignis-helpers/temporal';

dayjs.extend(utc);
dayjs.extend(timezone);

const temporal = new TemporalHelper({
  adapter: new DayjsTemporalAdapter({ dayjs }),
  tz: 'Asia/Ho_Chi_Minh',
});
```

> [!WARNING]
> Dayjs misreads historic local mean time offsets under one hour: `Europe/London` before 1848 reads as `-01:15` instead of `-00:01:15`, and 20 zones are off by up to 14.5 hours before 1914. Use `NativeTemporalAdapter` or `LuxonTemporalAdapter` for pre-1914 dates.

To write a custom adapter, implement `ITemporalAdapter`:

```typescript
import type { ITemporalAdapter } from '@venizia/ignis-helpers/temporal';

class FixedOffsetAdapter implements ITemporalAdapter {
  getOffsetMilliseconds(opts: { value: Date; tz: string }): number {
    return opts.tz === 'Asia/Ho_Chi_Minh' ? 7 * 3_600_000 : 0;
  }
}
```

## Common tasks

### Parse, format, and localize

Without `pattern`, `parse` requires strict ISO 8601; an explicit offset in the input overrides the helper's zone, while offset-free input reads as wall clock in the zone. Every date method accepts an optional per-call `tz` (unknown `tz` throws 500 in the constructor, 400 on a call).

```typescript
import { TemporalHelper } from '@venizia/ignis-helpers/temporal';

const temporal = new TemporalHelper({
  tz: 'Asia/Ho_Chi_Minh',
  locale: 'vi-VN',
  fallback: '--',
  names: {
    'vi-VN': {
      weekdaysShort: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], // Monday first
      monthsShort: ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'Th10', 'Th11', 'Th12'],
      meridiem: ['AM', 'PM'],
    },
  },
});

const paidAt = temporal.parse({ value: '2026-09-19T12:00:00' }); // 2026-09-19T05:00:00.000Z

temporal.format({ value: paidAt }); // '2026-09-19T12:00:00.000+07:00'
temporal.format({ value: paidAt, pattern: 'ddd D MMM, hh:mm A' }); // 'T7 19 Th9, 12:00 PM'
temporal.format({ value: paidAt, pattern: '[on] D/M/YYYY', tz: 'UTC' }); // 'on 19/9/2026'
temporal.format({ value: null, pattern: 'DD/MM/YYYY' }); // '--'
temporal.formatIntl({ value: paidAt, options: { weekday: 'long', hour: 'numeric' }, locale: 'en-US' }); // 'Saturday 12 PM'
```

`names` overrides `Intl` labels per locale (matching by language, so `'vi'` uses a `'vi-VN'` entry). Supported keys are `months`, `monthsShort`, `weekdays`, `weekdaysShort`, `weekdaysMin`, and `meridiem`. Lists must hold exact lengths (`12` months, `7` weekdays Monday-first, `2` meridiem strings) or the constructor throws 500.

### Calendar math, durations, and wall-clock bridges

ISO weeks start on Monday and quarters start on Jan/Apr/Jul/Oct 1. `diff` truncates toward zero and is symmetric (`diff(a, b) === -diff(b, a)`): hours and smaller measure elapsed time, days/weeks measure wall-clock days (a 23-hour spring-forward day is 1 day), and months/quarters/years anchor on the later day of the month.

```typescript
import {
  TemporalDurationStyles,
  TemporalHelper,
  TemporalInclusivities,
  TemporalUnits,
} from '@venizia/ignis-helpers/temporal';

const temporal = new TemporalHelper({ tz: 'Asia/Ho_Chi_Minh' });
const paidAt = temporal.parse({ value: '2026-09-19T12:00:00' }); // Saturday

const monthStart = temporal.startOf({ value: paidAt, unit: TemporalUnits.MONTH });
const monthEnd = temporal.endOf({ value: paidAt, unit: TemporalUnits.MONTH });
const nextWorkday = temporal.nextWeekday({ value: paidAt }); // Monday 2026-09-21 12:00

temporal.isBetween({
  value: paidAt,
  from: monthStart,
  to: monthEnd,
  inclusivity: TemporalInclusivities.INCLUSIVE,
}); // true

temporal.relative({ value: paidAt, base: '2026-09-19T08:00:00Z' }); // '3 hours ago'
temporal.formatDuration({ milliseconds: 7_500_000, style: TemporalDurationStyles.LONG, maxUnits: 1 }); // '2 hours'
temporal.formatDuration({ milliseconds: 4_500_000, pattern: 'mm:ss' }); // '75:00'

// Bridge a browser date picker using the host's local zone.
const pickerDate = temporal.toWallClock({ value: paidAt });
const storedInstant = temporal.fromWallClock({ value: pickerDate });
```

Watch these option behaviors:

- **In `formatDuration`, passing `pattern` ignores `style`, `maxUnits`, and `locale`.** Clock-face tokens are `DD D HH H mm m ss s SSS` with literals in `[brackets]`, and the largest token carries all larger units.
- **In `isValid`, passing a `Date` or `number` ignores `pattern` and `tz`.** Only strings run through `tryParse`.
- **`fromWallClock` and `toWallClock`** default `sourceTz` / `targetTz` to `TemporalHelper.getHostTz()` - the only place the helper reads the host zone.

### Daylight saving

| Situation | Resolution | Example (`America/New_York`) |
|---|---|---|
| Skipped wall time (spring forward) | Forward past the gap | `2026-03-08 02:30` -> `07:30Z` (03:30 EDT) |
| Repeated wall time (fall back) | Earlier instant | `2026-11-01 01:30` -> `05:30Z` (01:30 EDT) |
| `startOf` / `endOf` (<= 1 hour) inside a repeat | Each pass is its own unit | From `06:30Z` (2nd 01:30): `06:00Z`-`06:59:59.999Z` |
| `add` (>= 1 day) landing on a repeat | Earlier instant (`add(0)` unchanged) | Same wall time, earlier offset |

## Replace the dayjs IGNIS used to export

`@venizia/ignis-helpers` no longer exports `dayjs` or sets its default zone on load. Pick one of two paths.

**Keep dayjs.** Install with `bun add dayjs`, configure the five plugins IGNIS loaded, and import from your module:

```typescript
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import isoWeek from 'dayjs/plugin/isoWeek';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import weekday from 'dayjs/plugin/weekday';

dayjs.extend(customParseFormat);
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(weekday);
dayjs.extend(isoWeek);
dayjs.tz.setDefault('Asia/Ho_Chi_Minh');

export { dayjs };
```

> [!WARNING]
> Keep customParseFormat. Without it, `dayjs(value, format)` silently ignores the format: `dayjs('09/10/2026', 'DD/MM/YYYY')` reads as September 10 instead of October 9.

**Or move to `TemporalHelper`** (pass `DayjsTemporalAdapter` if you want the same offset source):

| Removed | Replacement |
|---|---|
| `isWeekday(date)` | `temporal.isWeekday({ value })` |
| `getNextWeekday({ date })` | `temporal.nextWeekday({ value })` |
| `getPreviousWeekday({ date })` | `temporal.previousWeekday({ value })` |
| `getDateTz({ date, timezone })` | `temporal.format({ value, tz })` (`dddd` for weekday) or `temporal.parts({ value, tz })` |
| `getDateTz({ ..., timeOffset })` | `temporal.add({ value, amount: timeOffset, unit: TemporalUnits.HOUR })` |
| `sleep()`, `hrTime()` | `Execution.sleep({ duration })` and `Timing.seconds()` from `@venizia/ignis-helpers` |

The removed weekday functions read the server's zone; `TemporalHelper` reads its configured zone.

## Reference

### Constructor options

`new TemporalHelper(opts?)`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `adapter` | `ITemporalAdapter` | `NativeTemporalAdapter` if global `Temporal` exists, else `IntlTemporalAdapter` | UTC offset source |
| `tz` | `string` | `'UTC'` (`DEFAULT_TEMPORAL_TZ`) | Default IANA zone, checked at construction |
| `locale` | `string` | `'en-US'` (`DEFAULT_TEMPORAL_LOCALE`) | Default BCP 47 locale |
| `names` | `Record<string, ITemporalLocaleNames>` | `{}` | Custom month, weekday, and meridiem labels |
| `fallback` | `string` | `undefined` | String returned by `format` and `formatIntl` for non-dates |
| `scope` | `string` | `'TemporalHelper'` | Logger scope |

### Methods

All methods take one options object. Date methods accept an optional per-call `tz`.

| Method | Returns | Summary |
|---|---|---|
| `getTz()`, `getLocale()`, `now()` | `string`, `string`, `Date` | Zone, locale, and current instant |
| `toDate({ value, tz? })`, `tryToDate({ value, tz? })` | `Date` / `Date \| null` | Parse `TTemporalInput` (`tryToDate` returns `null` on bad value; bad `tz` still throws) |
| `parts({ value, tz? })` | `IZonedTemporalParts` | Wall-clock fields (`month` 1-12), ISO `dayOfWeek` (1-7), `offsetMinutes` (`+` east of UTC, e.g. `420` for `+07:00`; fractional when offsets carry seconds) |
| `parse({ value, pattern?, tz? })`, `tryParse(...)` | `Date` / `Date \| null` | Strict pattern or ISO 8601 parse (`tryParse` still throws on bad pattern/`tz`) |
| `isValid({ value, pattern?, tz? })` | `boolean` | Valid instant in years `1`-`9999` (`pattern`/`tz` ignored for non-strings) |
| `format({ value, pattern?, tz?, locale?, fallback? })` | `string` | Pattern format (default `YYYY-MM-DDTHH:mm:ss.SSSZ`) |
| `formatIntl({ value, options?, tz?, locale?, fallback? })` | `string` | `Intl.DateTimeFormatOptions` without `timeZone` |
| `add` / `subtract` `({ value, amount, unit, tz? })` | `Date` | Shift by `TemporalUnits` (`MILLISECOND`, `SECOND`, `MINUTE`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `QUARTER`, `YEAR`) |
| `set({ value, year?, month?, day?, hour?, minute?, second?, millisecond?, tz? })` | `Date` | Replace wall-clock fields; clamps `day` to month length |
| `startOf` / `endOf` `({ value, unit, tz? })` | `Date` | First instant or last ms of `unit` |
| `isWeekday` / `nextWeekday` / `previousWeekday` `({ value, tz? })` | `boolean` / `Date` | Monday-Friday checks and steps in the zone |
| `diff({ value, other, unit, tz? })` | `number` | Whole units from `other` to `value`, truncated toward zero |
| `compare`, `isBefore`, `isAfter`, `isSame`, `isSameOrBefore`, `isSameOrAfter` | `-1 \| 0 \| 1` / `boolean` | Compare instants or `startOf(unit)` when `unit` is passed |
| `isBetween({ value, from, to, unit?, inclusivity?, tz? })` | `boolean` | Order-independent range; `inclusivity` defaults to `'()'` (`TemporalInclusivities`) |
| `relative({ value, base?, unit?, numeric?, style?, tz?, locale? })` | `string` | `Intl.RelativeTimeFormat` (`base` now, `numeric` `'always'`, `style` `'long'`; rejects `millisecond`) |
| `durationParts({ milliseconds })` | `ITemporalDurationParts` | Splits safe-integer ms (`isNegative`, `days` 24h, `hours`, `minutes`, `seconds`, `milliseconds`) |
| `formatDuration({ milliseconds, style?, pattern?, maxUnits?, locale? })` | `string` | Formats duration (`style` `'compact'`; without `pattern`, `\|ms\| < 1000` returns `'0s'` with no `-`; `pattern` skips `style`/`maxUnits` validation and ignores `style`, `maxUnits`, `locale`) |
| `clone({ locale?, tz? })` | `TemporalHelper` | Clones helper keeping `adapter`, `names`, `fallback`, `scope` |
| `fromWallClock` / `toWallClock` | `Date` | Moves wall clock between zones (`sourceTz`/`targetTz` default to host zone) |
| `TemporalHelper.getHostTz()` | `string` | Runtime's local IANA zone |

### Pattern tokens

Samples format `2026-09-19T05:04:03.021Z` in `Asia/Ho_Chi_Minh` (`en-US`).

| Token | Meaning | Parse | Example |
|---|---|---|---|
| `YYYY` / `YY` | 4-digit year / 2-digit year (`00`-`68` -> 2000-2068, `69`-`99` -> 1969-1999) | Yes | `2026` / `26` |
| `MM` / `M`, `DD` / `D` | Month and day, padded / unpadded | Yes | `09`/`9`, `19`/`19` |
| `HH` / `H`, `mm` / `m`, `ss` / `s`, `SSS` | 24h time and milliseconds | Yes | `12`, `04`, `03`, `021` |
| `Z` / `ZZ` | Offset with / without colon (seconds when present; parses `Z`) | Yes | `+07:00` / `+0700` |
| `MMMM` / `MMM` | Long / short Gregorian month name | No | `September` / `Sep` |
| `dddd` / `ddd` / `dd` | Long / short / narrow weekday name | No | `Saturday` / `Sat` / `S` |
| `hh` / `h`, `A` / `a` | 12-hour clock and meridiem | No | `12`, `PM` / `pm` |
| `L` / `LL`, `Q` | Locale numeric / long date; quarter (`1`-`4`) | No | `09/19/2026`, `September 19, 2026`, `3` |
| `[text]` / `T` | Literal (`T` is the only bare letter allowed) | Yes | `at` / `T` |

Unknown letter runs (such as `yyyy`), unclosed `[`, and write-only tokens in `parse` throw 500. Omitted parse fields default to `1970-01-01 00:00:00.000`.

### Errors

| Situation | Status | Prefix |
|---|---|---|
| Unknown `tz` in constructor / on a call | 500 / 400 | `[TemporalHelper] unknown time zone` |
| Invalid `names` list length in constructor | 500 | `[TemporalHelper] names['...']` |
| Bad input, pattern mismatch, invalid calendar date, null, `NaN`, or outside years `1`-`9999` | 400 | `[TemporalHelper]` |
| Unknown unit, bad `amount`, bad `set` field, unknown `inclusivity`, or `relative` with `millisecond` | 400 | `[TemporalHelper]` |
| Bad pattern token, unclosed `[`, or write-only token in `parse` | 500 | `[TemporalPattern]` |
| Malformed `locale` | 400 | `[TemporalLocale] invalid locale` |
| Non-safe-integer `milliseconds`, bad `maxUnits`, or unknown duration `style` | 400 | `[TemporalDuration]` |
| Bad clock-face duration `pattern` or unclosed `[` | 500 | `[TemporalDuration]` |
| Missing `Temporal` in `NativeTemporalAdapter` or missing `tz` plugin in `DayjsTemporalAdapter` | 500 | `[NativeTemporalAdapter]` / `[DayjsTemporalAdapter]` |
| Adapter called directly with unusable zone | 400 | `[<AdapterName>]` |

## See also

- [UID](/extensions/helpers/uid/) - `UUIDHelper.inspect()` reads creation timestamps from UUID v7
- [Duration](/references/utilities/duration) - fixed-length durations for timeouts and TTLs
- [Helpers Overview](/extensions/helpers/) - all available helpers
