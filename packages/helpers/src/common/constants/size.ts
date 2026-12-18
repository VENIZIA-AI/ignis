import { type IUnit, type TConstValue } from '../types/index.ts';
import { ConstClass } from '#src/common/const-class';
import { getError } from '@venizia/ignis-inversion';

/** The size units a size can be expressed in, smallest first. A kilobyte is 1024 bytes. */
export class SizeUnits extends ConstClass {
  static readonly BYTE = 'byte';
  static readonly KILOBYTE = 'kilobyte';
  static readonly MEGABYTE = 'megabyte';
  static readonly GIGABYTE = 'gigabyte';
  static readonly TERABYTE = 'terabyte';
}

/** One of the `SizeUnits` values, e.g. `'megabyte'`. */
export type TSizeUnit = TConstValue<typeof SizeUnits>;

/** A size: a `value` counted in `unit`. The value may be fractional. */
export interface ISize extends IUnit<TSizeUnit> {}

/** Converts an {@link ISize} to whole bytes. A unit is a power of 1024. */
export class SizeMultipliers {
  private static readonly BY_UNIT: Record<TSizeUnit, number> = {
    [SizeUnits.BYTE]: 1,
    [SizeUnits.KILOBYTE]: 1024,
    [SizeUnits.MEGABYTE]: 1024 ** 2,
    [SizeUnits.GIGABYTE]: 1024 ** 3,
    [SizeUnits.TERABYTE]: 1024 ** 4,
  };

  /** `null` rather than a throw, so a caller that wants an error raises its own with its own context. The result is whole bytes. */
  static toBytes(opts: ISize | null): number | null {
    if (!opts || !SizeUnits.isValid(opts.unit)) {
      return null;
    }

    if (!Number.isFinite(opts.value)) {
      return null;
    }

    const bytes = Math.round(opts.value * this.BY_UNIT[opts.unit]);

    // A product past the safe range (or Infinity) is no size: as a limit it would mean no limit.
    return Number.isSafeInteger(bytes) ? bytes : null;
  }

  /**
   * The bytes of a size an option must carry: a throw instead of `null`, because a limit that quietly
   * turns into "no limit" is worse than a refused start. `name` is the option's path, for the message.
   * `statusCode` is for a size read while serving a request: the caller did not choose it, so it is the server's 500, not a 400.
   */
  static requireBytes(opts: { size: ISize; name: string; statusCode?: number }): number {
    const { size, name, statusCode } = opts;
    const bytes = this.toBytes(size);

    if (bytes === null || bytes < 0) {
      throw getError({
        statusCode,
        message: `[SizeMultipliers.requireBytes] ${name} must be { value: a non-negative number, unit: one of ${SizeUnits.values().join(', ')} } | value: ${JSON.stringify(size)}`,
      });
    }

    return bytes;
  }
}
