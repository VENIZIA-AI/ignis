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
}

/** One of the `DurationUnits` values, e.g. `'second'`. */
export type TDurationUnit = TConstValue<typeof DurationUnits>;

/** A duration: a `value` counted in `unit`. The value may be fractional. */
export interface IDuration extends IUnit<TDurationUnit> {}

/** Converts an {@link IDuration} to whole milliseconds. */
export class DurationMultipliers {
  static readonly SECOND = 1000;

  private static readonly BY_UNIT: Record<TDurationUnit, number> = {
    [DurationUnits.MILLISECOND]: 1,
    [DurationUnits.SECOND]: this.SECOND,
    [DurationUnits.MINUTE]: 60 * this.SECOND,
    [DurationUnits.HOUR]: 3600 * this.SECOND,
    [DurationUnits.DAY]: 86_400 * this.SECOND,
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

    if (milliseconds === null || milliseconds < 0 || !Number.isSafeInteger(milliseconds)) {
      throw getError({
        message: `[DurationMultipliers.requireMilliseconds] ${name} must be { value: a non-negative number, unit: one of ${DurationUnits.values().join(', ')} } | value: ${JSON.stringify(duration)}`,
      });
    }

    return milliseconds === 0 && duration.value > 0 ? 1 : milliseconds;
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
