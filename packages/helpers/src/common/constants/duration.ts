import { type IUnit, type TConstValue } from '../types/index.ts';
import { ConstClass } from '#src/common/const-class';
import { getError } from '@venizia/ignis-inversion';

/** The time units a duration can be expressed in, smallest first. */
export class DurationUnits extends ConstClass {
  static readonly MILLISECOND = 'millisecond';
  static readonly SECOND = 'second';
  static readonly MINUTE = 'minute';
  static readonly HOUR = 'hour';
  static readonly DAY = 'day';
  static readonly WEEK = 'week';
  static readonly MONTH = 'month';
  static readonly YEAR = 'year';
}

/** One of the `DurationUnits` values, e.g. `'second'`. */
export type TDurationUnit = TConstValue<typeof DurationUnits>;

/** A duration: a `value` counted in `unit`. The value may be fractional. */
export interface IDuration extends IUnit<TDurationUnit> {}

/**
 * Converts an {@link IDuration} to whole milliseconds.
 *
 * A month is 30 days and a year 365, nominal. These size a WINDOW (a grace period, a cache TTL, a near-expiry horizon) and
 * must never compute a calendar date: adding `MONTH` to 31 January lands on 1 March in a leap year and 2 March otherwise.
 * Use a date library for calendar arithmetic.
 */
export class DurationMultipliers {
  static readonly MILLISECOND = 1;
  static readonly SECOND = 1000 * this.MILLISECOND;
  static readonly MINUTE = 60 * this.SECOND;
  static readonly HOUR = 60 * this.MINUTE;
  static readonly DAY = 24 * this.HOUR;
  static readonly WEEK = 7 * this.DAY;
  static readonly MONTH = 30 * this.DAY;
  static readonly YEAR = 365 * this.DAY;

  static readonly BY_UNIT: Record<string, number> = {
    [DurationUnits.MILLISECOND]: this.MILLISECOND,
    [DurationUnits.SECOND]: this.SECOND,
    [DurationUnits.MINUTE]: this.MINUTE,
    [DurationUnits.HOUR]: this.HOUR,
    [DurationUnits.DAY]: this.DAY,
    [DurationUnits.WEEK]: this.WEEK,
    [DurationUnits.MONTH]: this.MONTH,
    [DurationUnits.YEAR]: this.YEAR,
  };

  /**
   * `null` for an unknown unit or a non-finite value, rather than a throw, so a caller that wants an error raises its own.
   * The unit is checked against {@link DurationUnits.isValid} first: a plain-object read alone would answer
   * `'constructor'` or `'toString'` with a member of `Object.prototype`, not `undefined`.
   */
  static toMilliseconds(opts: IDuration | null): number | null {
    if (!opts || typeof opts.unit !== 'string' || !DurationUnits.isValid(opts.unit)) {
      return null;
    }

    return Number.isFinite(opts.value) ? Math.round(opts.value * this.BY_UNIT[opts.unit]) : null;
  }

  /**
   * The milliseconds of a duration an option must carry: a throw instead of `null`, because a timeout that quietly turns
   * into "none" is worse than a refused start. `name` is the option's path, for the message.
   * A positive value never rounds down to 0 (a library often reads 0 as "none"), so 0.4 ms is 1 ms.
   */
  static requireMilliseconds(opts: { duration: IDuration; name: string }): number {
    const { duration, name } = opts;
    const milliseconds = this.toMilliseconds(duration);

    if (milliseconds === null || duration.value < 0 || !Number.isSafeInteger(milliseconds)) {
      throw getError({
        message: `[DurationMultipliers.requireMilliseconds] ${name} must be { value: a non-negative number, unit: one of ${DurationUnits.values().join(', ')} } | value: ${JSON.stringify(duration)}`,
      });
    }

    if (milliseconds === 0) {
      return duration.value > 0 ? 1 : 0;
    }

    return milliseconds;
  }

  /**
   * Whole seconds, for an option a library reads in seconds: rounded to the nearest second, and a positive duration never
   * becomes 0, so 200 ms is 1 second. Same refusal as {@link requireMilliseconds}.
   */
  static requireSeconds(opts: { duration: IDuration; name: string }): number {
    const milliseconds = this.requireMilliseconds(opts);

    return milliseconds === 0 ? 0 : Math.max(1, Math.round(milliseconds / this.SECOND));
  }
}
