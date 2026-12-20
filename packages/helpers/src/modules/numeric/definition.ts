import { getError } from '../error/index.ts';
import { NumericRounding, type TNumericRounding } from './common/constants.ts';
import { NumericErrors } from './common/errors.ts';
import { NumericMath } from './common/math.ts';
import type { Numeric, TNumericOverrides } from './numeric.ts';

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
    const scale = values.reduce((widest, value) => {
      return Math.max(widest, value.digit);
    }, digit);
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

    return this.create({ units, definition: this.atDigit({ digit }) });
  }

  /**
   * Reads a float, the explicit lossy entry: the number's shortest decimal text (`0.1 + 0.2` is
   * `'0.30000000000000004'`) is parsed and rounded once to `digit` with this definition's rounding.
   * `NaN`, `Infinity` and anything that is not a number throw.
   */
  fromNumber(opts: { input: number }): Numeric {
    const { input } = opts;

    if (typeof input !== 'number' || !Number.isFinite(input)) {
      throw getError({
        error: NumericErrors.NUMBER_INVALID,
        message: '[Numeric.fromNumber] input must be a finite number',
      });
    }

    return this.parse({
      input: NumericDefinition.toPlainText({ value: input }),
      rounding: this.rounding,
    });
  }

  /** This definition when `digit` is its own, else one with the same rounding at `digit`. */
  atDigit(opts: { digit: number }): NumericDefinition {
    if (opts.digit === this.digit) {
      return this;
    }

    return new NumericDefinition({
      digit: opts.digit,
      rounding: this.rounding,
      create: this.create,
    });
  }

  /** `String(number)` writes an exponent past 1e21 and below 1e-6, which `parse` refuses: this writes it out. */
  private static toPlainText(opts: { value: number }): string {
    const [mantissa = '', exponent = '0'] = String(opts.value).split('e');
    const isNegative = mantissa.startsWith('-');
    const [whole = '', fraction = ''] = (isNegative ? mantissa.slice(1) : mantissa).split('.');
    const digits = `${whole}${fraction}`;
    const point = whole.length + Number(exponent);
    let text = `${digits.slice(0, point)}.${digits.slice(point)}`;

    if (point <= 0) {
      text = `0.${'0'.repeat(-point)}${digits}`;
    } else if (point >= digits.length) {
      text = `${digits}${'0'.repeat(point - digits.length)}`;
    }

    return isNegative ? `-${text}` : text;
  }
}
