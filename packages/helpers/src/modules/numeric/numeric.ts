import { getError } from '../error';
import { NumericRounding, type TNumericRounding } from './common/constants';
import { NumericMath } from './common/math';

/** What a single call may change: the digits of its result, and how the one rounding at the end goes. */
export type TNumericOverrides = { digit?: number; rounding?: TNumericRounding };

const DECIMAL_TEXT = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/**
 * A digit count and a rounding mode, set once: `const Money = Numeric.define({ digit: 4, rounding })`. Every value
 * made through it remembers both, and an operation on that value uses them unless the call overrides them.
 */
export class NumericDefinition {
  readonly digit: number;
  readonly rounding: TNumericRounding;

  constructor(opts: { digit: number; rounding: TNumericRounding }) {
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
      throw getError({ message: '[Numeric.parse] input is not a decimal written as text' });
    }

    const [, sign, whole = '', fraction = ''] = match;
    const exact = BigInt(`${whole}${fraction}`) * (sign === '-' ? -1n : 1n);
    const dropped = fraction.slice(this.digit);
    const isLossless = dropped === '' || /^0+$/.test(dropped);

    if (!isLossless && rounding === undefined) {
      throw getError({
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

    return new Numeric({ units, definition: this });
  }

  /** The value whose last digit is one unit: at digit 4, `10_000n` is `1.0000`. */
  fromUnits(opts: { units: bigint }): Numeric {
    if (typeof opts.units !== 'bigint') {
      throw getError({ message: '[Numeric.fromUnits] units must be a bigint' });
    }

    return new Numeric({ units: opts.units, definition: this });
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

    return new Numeric({
      units,
      definition:
        digit === this.digit ? this : new NumericDefinition({ digit, rounding: this.rounding }),
    });
  }
}

/**
 * An exact decimal on a bigint: `units` counted in the last digit of its definition. It never holds a float, so
 * `10.3333` stays `10.3333` and a sum is the sum.
 *
 * Every operation rounds once, at the end, at the digit of the left operand's definition with its rounding;
 * a call passes `{ digit, rounding }` to change either for that call. Operands may have different digits:
 * they are compared and added at their widest digit before the one rounding.
 */
export class Numeric {
  /** The most decimals a value may keep (128): `digit` in `define` and in every call must be an integer from 0 to this. */
  static readonly MAX_DIGIT = NumericMath.MAX_DIGIT;

  readonly units: bigint;
  readonly definition: NumericDefinition;

  constructor(opts: { units: bigint; definition: NumericDefinition }) {
    this.units = opts.units;
    this.definition = opts.definition;
  }

  /** Sets the digit count and the rounding once; the answer builds values (`parse`, `fromUnits`) and sums. */
  static define(opts: { digit: number; rounding: TNumericRounding }): NumericDefinition {
    return new NumericDefinition(opts);
  }

  get digit(): number {
    return this.definition.digit;
  }

  get rounding(): TNumericRounding {
    return this.definition.rounding;
  }

  /** The value as text with exactly `digit` decimals, as PostgreSQL writes a `numeric` (`'10.3300'`, `'-0.5'` at digit 1). */
  toString(): string {
    const isNegative = this.units < 0n;
    const magnitude = (isNegative ? -this.units : this.units)
      .toString()
      .padStart(this.digit + 1, '0');
    const whole = magnitude.slice(0, magnitude.length - this.digit);
    const fraction = magnitude.slice(magnitude.length - this.digit);
    const text = this.digit > 0 ? `${whole}.${fraction}` : whole;

    return isNegative ? `-${text}` : text;
  }

  /** `JSON.stringify` writes the decimal text, never a float. */
  toJSON(): string {
    return this.toString();
  }

  /** The nearest float, the explicit lossy exit: beyond 2^53 units the last digits are not exact. */
  toNumber(): number {
    return Number(this.toString());
  }

  /** -1, 0 or 1. */
  sign(): -1 | 0 | 1 {
    if (this.units === 0n) {
      return 0;
    }

    return this.units < 0n ? -1 : 1;
  }

  neg(): Numeric {
    return new Numeric({ units: -this.units, definition: this.definition });
  }

  abs(): Numeric {
    return this.units < 0n ? this.neg() : this;
  }

  add(opts: { other: Numeric } & TNumericOverrides): Numeric {
    return this.combine({ other: opts.other, sign: 1n, overrides: opts });
  }

  sub(opts: { other: Numeric } & TNumericOverrides): Numeric {
    return this.combine({ other: opts.other, sign: -1n, overrides: opts });
  }

  /** -1, 0 or 1: how this value compares to `other`, exactly, whatever their digits. */
  compare(opts: { other: Numeric }): -1 | 0 | 1 {
    const scale = Math.max(this.digit, opts.other.digit);
    const mine = this.units * NumericMath.pow10({ digit: scale - this.digit });
    const theirs = opts.other.units * NumericMath.pow10({ digit: scale - opts.other.digit });

    if (mine === theirs) {
      return 0;
    }

    return mine < theirs ? -1 : 1;
  }

  eq(opts: { other: Numeric }): boolean {
    return this.compare(opts) === 0;
  }

  /** The smaller of the two, as it is (its own digit); `this` when they are equal. */
  min(opts: { other: Numeric }): Numeric {
    return this.compare(opts) <= 0 ? this : opts.other;
  }

  /** The larger of the two, as it is (its own digit); `this` when they are equal. */
  max(opts: { other: Numeric }): Numeric {
    return this.compare(opts) >= 0 ? this : opts.other;
  }

  private combine(opts: { other: Numeric; sign: bigint; overrides: TNumericOverrides }): Numeric {
    const { other, sign, overrides } = opts;
    const digit = NumericMath.assertDigit({
      digit: overrides.digit ?? this.digit,
      scope: 'Numeric',
    });
    const rounding = NumericMath.assertRounding({
      rounding: overrides.rounding ?? this.rounding,
      scope: 'Numeric',
    });
    const scale = Math.max(this.digit, other.digit);
    const mine = this.units * NumericMath.pow10({ digit: scale - this.digit });
    const theirs = other.units * NumericMath.pow10({ digit: scale - other.digit });
    const units = NumericMath.rescale({
      units: mine + sign * theirs,
      from: scale,
      to: digit,
      rounding,
    });

    return new Numeric({
      units,
      definition:
        digit === this.digit
          ? this.definition
          : new NumericDefinition({ digit, rounding: this.rounding }),
    });
  }
}
