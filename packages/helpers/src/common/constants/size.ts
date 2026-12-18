import { type TConstValue } from '../types/index.ts';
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

/**
 * Written spellings that resolve to a unit. Member names are the spelling, upper-cased - so
 * {@link resolve} upper-cases its input and reads one property, with no second table to keep in step.
 *
 * Every spelling is binary: `KB` and `KIB` are both 1024 bytes, the way the limits this replaces were written.
 */
export class SizeAliases {
  static readonly B = SizeUnits.BYTE;
  static readonly BYTE = SizeUnits.BYTE;
  static readonly BYTES = SizeUnits.BYTE;

  static readonly K = SizeUnits.KILOBYTE;
  static readonly KB = SizeUnits.KILOBYTE;
  static readonly KIB = SizeUnits.KILOBYTE;
  static readonly KILOBYTE = SizeUnits.KILOBYTE;
  static readonly KILOBYTES = SizeUnits.KILOBYTE;

  static readonly M = SizeUnits.MEGABYTE;
  static readonly MB = SizeUnits.MEGABYTE;
  static readonly MIB = SizeUnits.MEGABYTE;
  static readonly MEGABYTE = SizeUnits.MEGABYTE;
  static readonly MEGABYTES = SizeUnits.MEGABYTE;

  static readonly G = SizeUnits.GIGABYTE;
  static readonly GB = SizeUnits.GIGABYTE;
  static readonly GIB = SizeUnits.GIGABYTE;
  static readonly GIGABYTE = SizeUnits.GIGABYTE;
  static readonly GIGABYTES = SizeUnits.GIGABYTE;

  static readonly T = SizeUnits.TERABYTE;
  static readonly TB = SizeUnits.TERABYTE;
  static readonly TIB = SizeUnits.TERABYTE;
  static readonly TERABYTE = SizeUnits.TERABYTE;
  static readonly TERABYTES = SizeUnits.TERABYTE;

  /** Resolves a written unit - `'mb'`, `'megabytes'`, `'MiB'` - to its canonical name, or `null`. */
  static resolve(input: string): TSizeUnit | null {
    if (typeof input !== 'string') {
      return null;
    }

    // The table is declared below because it is derived FROM this class; it is read at call time,
    // never at class-evaluation time.
    /* eslint-disable @typescript-eslint/no-use-before-define */
    return ALIAS_LOOKUP.get(input) ?? ALIAS_LOOKUP.get(input.trim().toUpperCase()) ?? null;
    /* eslint-enable @typescript-eslint/no-use-before-define */
  }
}

/** Derived from the class once, never hand-listed, so the two cannot drift. Each spelling is stored upper and lower. */
const ALIAS_LOOKUP: Map<string, TSizeUnit> = new Map(
  Object.entries(SizeAliases)
    .filter((entry): entry is [string, TSizeUnit] => {
      return SizeUnits.isValid(entry[1]);
    })
    .flatMap(([spelling, unit]): Array<[string, TSizeUnit]> => {
      return [
        [spelling, unit],
        [spelling.toLowerCase(), unit],
      ];
    }),
);

/** A size: a `value` counted in `unit`. The value may be fractional. */
export interface ISize {
  unit: TSizeUnit;
  value: number;
}

/** `25mb`, `1.5 KB`, `300 bytes`. One number, optional space, one unit. */
const SIZE_PATTERN = /^([+-]?\d+(?:\.\d+)?)\s*([a-z]+)$/i;

/** Converts an {@link ISize} to bytes and back. A unit is a power of 1024. */
export class SizeMultipliers {
  static readonly BYTE = 1;
  static readonly KILOBYTE = 1024 * this.BYTE;
  static readonly MEGABYTE = 1024 * this.KILOBYTE;
  static readonly GIGABYTE = 1024 * this.MEGABYTE;
  static readonly TERABYTE = 1024 * this.GIGABYTE;

  static readonly BY_UNIT: Record<string, number> = {
    [SizeUnits.BYTE]: this.BYTE,
    [SizeUnits.KILOBYTE]: this.KILOBYTE,
    [SizeUnits.MEGABYTE]: this.MEGABYTE,
    [SizeUnits.GIGABYTE]: this.GIGABYTE,
    [SizeUnits.TERABYTE]: this.TERABYTE,
  };

  /** The multiplier of a known unit, `null` for anything else - inherited property names included. */
  private static multiplierOf(unit: unknown): number | null {
    return typeof unit === 'string' && SizeUnits.isValid(unit) ? this.BY_UNIT[unit] : null;
  }

  /**
   * `null` rather than a throw, so a caller that wants an error raises its own with its own context.
   * Every method here answers the same way. The result is whole bytes.
   */
  static toBytes(opts: ISize | null): number | null {
    if (!opts) {
      return null;
    }

    const multiplier = this.multiplierOf(opts.unit);

    if (multiplier === null || !Number.isFinite(opts.value)) {
      return null;
    }

    return Math.round(opts.value * multiplier);
  }

  /**
   * The bytes of a size an option must carry: a throw instead of `null`, because a limit that quietly
   * turns into "no limit" is worse than a refused start. `name` is the option's path, for the message.
   */
  static require(opts: { size: ISize; name: string }): number {
    const { size, name } = opts;
    const bytes = this.toBytes(size);

    if (bytes === null || bytes < 0) {
      throw getError({
        message: `[SizeMultipliers.require] ${name} must be { value: a non-negative number, unit: one of ${SizeUnits.values().join(', ')} } | value: ${JSON.stringify(size)}`,
      });
    }

    return bytes;
  }

  /** The inverse of {@link toBytes}. Fractional on purpose - rounding here would silently lose 1.5 KB asked for in kilobytes. */
  static fromBytes(opts: { bytes: number; unit: TSizeUnit }): number | null {
    const multiplier = this.multiplierOf(opts?.unit);

    if (multiplier === null || !Number.isFinite(opts.bytes)) {
      return null;
    }

    return opts.bytes / multiplier;
  }

  /** Unit to unit, through bytes. Fractional, for the reason {@link fromBytes} gives. */
  static convert(opts: { value: number; from: TSizeUnit; to: TSizeUnit }): number | null {
    const source = this.multiplierOf(opts?.from);
    const target = this.multiplierOf(opts?.to);

    if (source === null || target === null || !Number.isFinite(opts.value)) {
      return null;
    }

    return (opts.value * source) / target;
  }

  /** Reads a written size - `'25mb'`, `'1.5 KB'`, `'300 bytes'` - into {@link ISize}. Aliases are on {@link SizeAliases}. */
  static parse(input: string): ISize | null {
    if (typeof input !== 'string') {
      return null;
    }

    const matched = SIZE_PATTERN.exec(input.trim());

    if (!matched) {
      return null;
    }

    const unit = SizeAliases.resolve(matched[2]);
    const value = Number(matched[1]);

    if (!unit || !Number.isFinite(value)) {
      return null;
    }

    return { unit, value };
  }

  /** `'25mb'` straight to bytes - the shape a limit is usually configured in. */
  static parseToBytes(input: string): number | null {
    return this.toBytes(this.parse(input));
  }
}
