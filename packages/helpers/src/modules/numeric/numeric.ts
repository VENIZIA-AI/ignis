import { getError } from '../error/index.ts';
import { NumericDefinition } from './definition.ts';
import { type TNumericRounding } from './common/constants.ts';
import { NumericErrors } from './common/errors.ts';
import { NumericMath } from './common/math.ts';

/** What a single call may change: the digits of its result, and how the one rounding at the end goes. */
export type TNumericOverrides = { digit?: number; rounding?: TNumericRounding };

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
    return new NumericDefinition({
      digit: opts.digit,
      rounding: opts.rounding,
      create: (created) => {
        return new Numeric(created);
      },
    });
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

  /** The exact product, rounded once. */
  mul(opts: { by: Numeric } & TNumericOverrides): Numeric {
    const { by } = opts;
    const { digit, rounding } = this.resolve({ overrides: opts, scope: 'Numeric.mul' });
    const units = NumericMath.rescale({
      units: this.units * by.units,
      from: this.digit + by.digit,
      to: digit,
      rounding,
    });

    return this.build({ units, digit });
  }

  /**
   * `this * num / den`, rounded once: a share, a percent (`den` 100) or the tax inside a gross amount
   * (`num` the rate, `den` 1 + the rate). A zero `den` throws.
   */
  ratio(opts: { num: Numeric; den: Numeric } & TNumericOverrides): Numeric {
    const { num, den } = opts;
    const { digit, rounding } = this.resolve({ overrides: opts, scope: 'Numeric.ratio' });
    const units = NumericMath.divide({
      numerator: this.units * num.units * NumericMath.pow10({ digit: den.digit + digit }),
      denominator: den.units * NumericMath.pow10({ digit: this.digit + num.digit }),
      rounding,
    });

    return this.build({ units, digit });
  }

  /** The value at `digit` decimals, rounded once with `rounding` (this value's by default). */
  round(opts: { digit: number; rounding?: TNumericRounding }): Numeric {
    const { digit, rounding } = this.resolve({ overrides: opts, scope: 'Numeric.round' });
    const units = NumericMath.rescale({ units: this.units, from: this.digit, to: digit, rounding });

    return this.build({ units, digit });
  }

  /**
   * The nearest multiple of `step` by `rounding` (this value's by default), at this value's digit:
   * `12.37` to a step of `0.05` is `12.35`. A step that is not above zero, or that has more decimals than
   * this value can write, throws.
   */
  roundToStep(opts: { step: Numeric; rounding?: TNumericRounding }): Numeric {
    const { step } = opts;
    const { rounding } = this.resolve({ overrides: opts, scope: 'Numeric.roundToStep' });
    const scale = Math.max(this.digit, step.digit);
    const grain = NumericMath.pow10({ digit: scale - this.digit });
    const size = step.units * NumericMath.pow10({ digit: scale - step.digit });

    if (size <= 0n || size % grain !== 0n) {
      throw getError({
        error: NumericErrors.STEP_INVALID,
        message: `[Numeric.roundToStep] step must be above zero and have at most ${this.digit} decimals`,
      });
    }

    const count = NumericMath.divide({
      numerator: this.units * grain,
      denominator: size,
      rounding,
    });

    return this.build({ units: (count * size) / grain, digit: this.digit });
  }

  private resolve(opts: { overrides: TNumericOverrides; scope: string }): {
    digit: number;
    rounding: TNumericRounding;
  } {
    const { overrides, scope } = opts;

    return {
      digit: NumericMath.assertDigit({ digit: overrides.digit ?? this.digit, scope }),
      rounding: NumericMath.assertRounding({
        rounding: overrides.rounding ?? this.rounding,
        scope,
      }),
    };
  }

  private build(opts: { units: bigint; digit: number }): Numeric {
    return new Numeric({
      units: opts.units,
      definition: this.definition.atDigit({ digit: opts.digit }),
    });
  }

  private combine(opts: { other: Numeric; sign: bigint; overrides: TNumericOverrides }): Numeric {
    const { other, sign, overrides } = opts;
    const { digit, rounding } = this.resolve({ overrides, scope: 'Numeric' });
    const scale = Math.max(this.digit, other.digit);
    const mine = this.units * NumericMath.pow10({ digit: scale - this.digit });
    const theirs = other.units * NumericMath.pow10({ digit: scale - other.digit });
    const units = NumericMath.rescale({
      units: mine + sign * theirs,
      from: scale,
      to: digit,
      rounding,
    });

    return this.build({ units, digit });
  }
}
