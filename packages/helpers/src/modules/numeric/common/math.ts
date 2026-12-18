import { getError } from '../../error/index.ts';
import { NumericRounding, type TNumericRounding } from './constants.ts';
import { NumericErrors } from './errors.ts';

/** The bigint arithmetic every `Numeric` operation is built from; it is not exported from the module. */
export class NumericMath {
  /** The most decimals a value may keep; a larger `digit` throws. */
  static readonly MAX_DIGIT = 128;

  /** 10 ** 0 to 10 ** 128, built once: every operation indexes it instead of raising. */
  private static readonly POWERS: readonly bigint[] = Object.freeze(
    Array.from({ length: NumericMath.MAX_DIGIT + 1 }, (_, digit) => {
      return 10n ** BigInt(digit);
    }),
  );

  /** A value read from long text can carry more than `MAX_DIGIT` decimals, so the table is a fast path, not a bound. */
  static pow10(opts: { digit: number }): bigint {
    return NumericMath.POWERS[opts.digit] ?? 10n ** BigInt(opts.digit);
  }

  /** A digit is how many decimals a value keeps: an integer from 0 to `MAX_DIGIT`. */
  static assertDigit(opts: { digit: unknown; scope: string }): number {
    const { digit, scope } = opts;

    if (
      typeof digit !== 'number' ||
      !Number.isInteger(digit) ||
      digit < 0 ||
      digit > NumericMath.MAX_DIGIT
    ) {
      throw getError({
        error: NumericErrors.DIGIT_INVALID,
        message: `[${scope}] digit must be an integer from 0 to ${NumericMath.MAX_DIGIT}`,
      });
    }

    return digit;
  }

  static assertRounding(opts: { rounding: unknown; scope: string }): TNumericRounding {
    const { rounding, scope } = opts;

    if (!NumericRounding.isValid(rounding)) {
      throw getError({
        error: NumericErrors.ROUNDING_INVALID,
        message: `[${scope}] rounding must be one of ${NumericRounding.values().join(', ')}`,
      });
    }

    return rounding;
  }

  /** `numerator / denominator` rounded once; a zero denominator throws. */
  static divide(opts: {
    numerator: bigint;
    denominator: bigint;
    rounding: TNumericRounding;
  }): bigint {
    const { rounding } = opts;

    if (opts.denominator === 0n) {
      throw getError({
        error: NumericErrors.DIVISION_BY_ZERO,
        message: '[Numeric] division by zero',
      });
    }

    const isFlipped = opts.denominator < 0n;
    const numerator = isFlipped ? -opts.numerator : opts.numerator;
    const denominator = isFlipped ? -opts.denominator : opts.denominator;
    const quotient = numerator / denominator;
    const remainder = numerator % denominator;

    if (remainder === 0n) {
      return quotient;
    }

    const direction = numerator < 0n ? -1n : 1n;
    const twice = (remainder < 0n ? -remainder : remainder) * 2n;
    const isTie = twice === denominator;
    const isPastHalf = twice > denominator;

    switch (rounding) {
      case NumericRounding.DOWN: {
        return quotient;
      }
      case NumericRounding.UP: {
        return quotient + direction;
      }
      case NumericRounding.HALF_AWAY_FROM_ZERO: {
        return isTie || isPastHalf ? quotient + direction : quotient;
      }
      case NumericRounding.HALF_UP: {
        // A tie goes toward +infinity: up for a positive value, back toward zero for a negative one.
        return isPastHalf || (isTie && direction > 0n) ? quotient + direction : quotient;
      }
      default: {
        // HALF_EVEN: a tie goes to the even neighbour.
        const isOdd = quotient % 2n !== 0n;

        return isPastHalf || (isTie && isOdd) ? quotient + direction : quotient;
      }
    }
  }

  /** The same value with `to` digits instead of `from`; dropping digits rounds once. */
  static rescale(opts: {
    units: bigint;
    from: number;
    to: number;
    rounding: TNumericRounding;
  }): bigint {
    const { units, from, to, rounding } = opts;

    if (to === from) {
      return units;
    }

    if (to > from) {
      return units * NumericMath.pow10({ digit: to - from });
    }

    return NumericMath.divide({
      numerator: units,
      denominator: NumericMath.pow10({ digit: from - to }),
      rounding,
    });
  }
}
