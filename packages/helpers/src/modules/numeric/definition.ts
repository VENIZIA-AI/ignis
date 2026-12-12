import { getError } from '../error';
import { NumericRounding, type TNumericRounding } from './common/constants';
import { NumericErrors } from './common/errors';
import { NumericMath } from './common/math';
import type { Numeric, TNumericOverrides } from './numeric';

const DECIMAL_TEXT = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/** How a definition builds the value it answers: given by `Numeric.define`, so this file never imports the class itself. */
export type TNumericCreate = (opts: { units: bigint; definition: NumericDefinition }) => Numeric;

/**
 * A digit count and a rounding mode, set once: `const Money = Numeric.define({ digit: 4, rounding })`. Every value
 * made through it remembers both, and an operation on that value uses them unless the call overrides them.
 */
export class NumericDefinition {
  readonly digit: number;
  readonly rounding: TNumericRounding;
  readonly create: TNumericCreate;

  constructor(opts: { digit: number; rounding: TNumericRounding; create: TNumericCreate }) {
    this.create = opts.create;
    this.digit = NumericMath.assertDigit({ digit: opts.digit, scope: 'Numeric.define' });
    this.rounding = NumericMath.assertRounding({
      rounding: opts.rounding,
      scope: 'Numeric.define',
    });
  }

  /**
   * Reads a decimal written as text: an optional sign, digits, and an optional fraction (`'10.3333'`, `'-5'`).
   * No exponent, no spaces, no separators, no number. Decimals past `digit` are refused unless they are all
   * zeros (`'1.500'` at digit 2 is `1.50`) or the call passes `rounding`.
   */
  parse(opts: { input: string; rounding?: TNumericRounding }): Numeric {
    const { input, rounding } = opts;
    const match = typeof input === 'string' ? DECIMAL_TEXT.exec(input) : null;

    if (!match) {
      throw getError({
        error: NumericErrors.INPUT_INVALID,
        message: '[Numeric.parse] input is not a decimal written as text',
      });
    }

    const [, sign, whole = '', fraction = ''] = match;
    const exact = BigInt(`${whole}${fraction}`) * (sign === '-' ? -1n : 1n);
    const dropped = fraction.slice(this.digit);
    const isLossless = dropped === '' || /^0+$/.test(dropped);

    if (!isLossless && rounding === undefined) {
      throw getError({
        error: NumericErrors.TOO_MANY_DECIMALS,
        message: `[Numeric.parse] input has more than ${this.digit} decimals | pass rounding to round it`,
      });
    }

    const units = NumericMath.rescale({
      units: exact,
      from: fraction.length,
      to: this.digit,
      rounding:
        rounding === undefined
          ? NumericRounding.DOWN
          : NumericMath.assertRounding({ rounding, scope: 'Numeric.parse' }),
    });

    return this.create({ units, definition: this });
  }

  /** The value whose last digit is one unit: at digit 4, `10_000n` is `1.0000`. */
  fromUnits(opts: { units: bigint }): Numeric {
    if (typeof opts.units !== 'bigint') {
      throw getError({
        error: NumericErrors.UNITS_INVALID,
        message: '[Numeric.fromUnits] units must be a bigint',
      });
    }

    return this.create({ units: opts.units, definition: this });
  }

  /** The exact total of `values`, rounded once to `digit` (this definition's by default); no values is zero. */
  sum(opts: { values: readonly Numeric[] } & TNumericOverrides): Numeric {
    const { values } = opts;
    const digit = NumericMath.assertDigit({
      digit: opts.digit ?? this.digit,
      scope: 'Numeric.sum',
    });
    const rounding = NumericMath.assertRounding({
      rounding: opts.rounding ?? this.rounding,
      scope: 'Numeric.sum',
    });
    const scale = values.reduce((widest, value) => Math.max(widest, value.digit), digit);
    let total = 0n;

    for (const value of values) {
      total += NumericMath.rescale({
        units: value.units,
        from: value.digit,
        to: scale,
        rounding,
      });
    }

    const units = NumericMath.rescale({ units: total, from: scale, to: digit, rounding });

    return this.create({
      units,
      definition:
        digit === this.digit
          ? this
          : new NumericDefinition({ digit, rounding: this.rounding, create: this.create }),
    });
  }
}
