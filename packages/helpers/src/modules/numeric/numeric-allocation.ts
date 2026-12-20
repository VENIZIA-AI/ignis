import { getError } from '../error/index.ts';
import { NumericAllocationTie, type TNumericAllocationTie } from './common/constants.ts';
import { NumericErrors } from './common/errors.ts';
import { NumericMath } from './common/math.ts';
import type { Numeric } from './numeric.ts';

/** Splits an amount into parts that add up to it exactly, unit for unit. */
export class NumericAllocation {
  /**
   * Shares `total` by `weights` with the largest remainder method, in the digit of `total`'s definition: each
   * part gets its exact share cut down to a unit, then the units left go one each to the largest remainders,
   * `tie` deciding between equal ones. The parts add up to `total` exactly; a negative total is shared as its
   * absolute value and every part negated. Weights may have any digit and must not be negative. All-zero
   * weights share a zero total as zeros and refuse any other.
   */
  static allocate(opts: {
    total: Numeric;
    weights: readonly Numeric[];
    tie: TNumericAllocationTie;
  }): Numeric[] {
    const { total, weights, tie } = opts;

    if (!NumericAllocationTie.isValid(tie)) {
      throw getError({
        error: NumericErrors.TIE_INVALID,
        message: `[NumericAllocation.allocate] tie must be one of ${NumericAllocationTie.values().join(', ')}`,
      });
    }

    const scale = weights.reduce((widest, weight) => {
      return Math.max(widest, weight.digit);
    }, 0);
    const shares = weights.map((weight) => {
      if (weight.units < 0n) {
        throw getError({
          error: NumericErrors.WEIGHT_INVALID,
          message: '[NumericAllocation.allocate] a weight must not be negative',
        });
      }

      return weight.units * NumericMath.pow10({ digit: scale - weight.digit });
    });
    const weightSum = shares.reduce((sum, share) => {
      return sum + share;
    }, 0n);
    const sign = total.units < 0n ? -1n : 1n;
    const amount = total.units * sign;

    if (weightSum === 0n && amount !== 0n) {
      throw getError({
        error: NumericErrors.NO_WEIGHT,
        message: '[NumericAllocation.allocate] a total that is not zero needs a weight above zero',
      });
    }

    if (weightSum === 0n) {
      return shares.map(() => {
        return total.definition.fromUnits({ units: 0n });
      });
    }

    const parts = shares.map((share) => {
      return (amount * share) / weightSum;
    });
    const rests = shares.map((share) => {
      return (amount * share) % weightSum;
    });
    let left =
      amount -
      parts.reduce((sum, part) => {
        return sum + part;
      }, 0n);
    const order = rests
      .map((_, index) => {
        return index;
      })
      .sort((a, b) => {
        const restA = rests[a] ?? 0n;
        const restB = rests[b] ?? 0n;

        if (restA !== restB) {
          return restA > restB ? -1 : 1;
        }

        return tie === NumericAllocationTie.FIRST ? a - b : b - a;
      });

    // The units left are fewer than the parts with a remainder, so a zero weight never takes one.
    for (const index of order) {
      if (left === 0n) {
        break;
      }

      parts[index] = (parts[index] ?? 0n) + 1n;
      left -= 1n;
    }

    return parts.map((units) => {
      return total.definition.fromUnits({ units: units * sign });
    });
  }

  /**
   * Brings `parts` to multiples of `step` that add up to `target` exactly, in the digit of `step`'s
   * definition and with its rounding. Each part is rounded to a multiple of `step`; the difference to
   * `target` then goes to the largest part (by its exact value, the later one on a tie). A negative difference
   * takes from the largest parts in that order, never below a part's `start` (zero by default); a positive
   * one never goes to a part that is zero. `target` defaults to the exact sum of `parts` rounded to `step`.
   *
   * @param opts.parts - Values of any digit, none negative.
   * @param opts.step - Above zero, in the digit the result has: a step of 1 at digit 4 is `10_000n` units.
   * @param opts.start - One floor per part, each zero or above and a multiple of `step`; a part rounded below
   *   its floor is raised to it.
   */
  static settle(opts: {
    parts: readonly Numeric[];
    step: Numeric;
    target?: Numeric;
    start?: readonly Numeric[];
  }): Numeric[] {
    const { parts, step, target, start } = opts;
    const { definition } = step;

    if (step.units <= 0n) {
      throw getError({
        error: NumericErrors.STEP_INVALID,
        message: '[NumericAllocation.settle] step must be above zero',
      });
    }

    if (
      parts.some((part) => {
        return part.units < 0n;
      })
    ) {
      throw getError({
        error: NumericErrors.AMOUNT_INVALID,
        message: '[NumericAllocation.settle] a part must not be negative',
      });
    }

    const floors = NumericAllocation.toFloors({ start, count: parts.length, step });
    const counts = parts.map((part, index) => {
      return NumericAllocation.max({
        a: NumericAllocation.stepsIn({ units: part.units, digit: part.digit, step }),
        b: floors[index] ?? 0n,
      });
    });
    const wanted =
      target === undefined
        ? NumericAllocation.stepsIn({ ...NumericAllocation.exactSum({ parts, step }), step })
        : NumericAllocation.targetSteps({ target, step });
    // Largest first by exact value, the later part first on a tie.
    const ranked = parts
      .map((part, index) => {
        return { part, index };
      })
      .sort((a, b) => {
        return b.part.compare({ other: a.part }) || b.index - a.index;
      });
    let difference =
      wanted -
      counts.reduce((sum, count) => {
        return sum + count;
      }, 0n);

    if (difference > 0n) {
      const receiver = ranked.find(({ part }) => {
        return part.units > 0n;
      });

      if (receiver !== undefined) {
        counts[receiver.index] = (counts[receiver.index] ?? 0n) + difference;
        difference = 0n;
      }
    }

    for (const { index } of ranked) {
      if (difference >= 0n) {
        break;
      }

      const room = (counts[index] ?? 0n) - (floors[index] ?? 0n);
      const taken = room < -difference ? room : -difference;

      counts[index] = (counts[index] ?? 0n) - taken;
      difference += taken;
    }

    if (difference !== 0n) {
      throw getError({
        error: NumericErrors.TARGET_INVALID,
        message: '[NumericAllocation.settle] the parts cannot reach the target within their floors',
      });
    }

    return counts.map((count) => {
      return definition.fromUnits({ units: count * step.units });
    });
  }

  /** How many steps `units` at `digit` is, rounded once with the step's rounding. */
  private static stepsIn(opts: { units: bigint; digit: number; step: Numeric }): bigint {
    const { units, digit, step } = opts;
    const scale = Math.max(digit, step.digit);

    return NumericMath.divide({
      numerator: units * NumericMath.pow10({ digit: scale - digit }),
      denominator: step.units * NumericMath.pow10({ digit: scale - step.digit }),
      rounding: step.rounding,
    });
  }

  /** How many steps `value` is exactly; `undefined` when it is not a whole number of steps. */
  private static exactSteps(opts: { value: Numeric; step: Numeric }): bigint | undefined {
    const { value, step } = opts;
    const scale = Math.max(value.digit, step.digit);
    const units = value.units * NumericMath.pow10({ digit: scale - value.digit });
    const size = step.units * NumericMath.pow10({ digit: scale - step.digit });

    return units % size === 0n ? units / size : undefined;
  }

  private static exactSum(opts: { parts: readonly Numeric[]; step: Numeric }): {
    units: bigint;
    digit: number;
  } {
    const { parts, step } = opts;
    const digit = parts.reduce((widest, part) => {
      return Math.max(widest, part.digit);
    }, step.digit);
    const units = parts.reduce((sum, part) => {
      return sum + part.units * NumericMath.pow10({ digit: digit - part.digit });
    }, 0n);

    return { units, digit };
  }

  private static targetSteps(opts: { target: Numeric; step: Numeric }): bigint {
    const steps = NumericAllocation.exactSteps({ value: opts.target, step: opts.step });

    if (steps === undefined || steps < 0n) {
      throw getError({
        error: NumericErrors.TARGET_INVALID,
        message: '[NumericAllocation.settle] target must be zero or above and a multiple of step',
      });
    }

    return steps;
  }

  private static toFloors(opts: {
    start: readonly Numeric[] | undefined;
    count: number;
    step: Numeric;
  }): bigint[] {
    const { start, count, step } = opts;

    if (start === undefined) {
      return Array.from({ length: count }, () => {
        return 0n;
      });
    }

    if (start.length !== count) {
      throw getError({
        error: NumericErrors.START_INVALID,
        message: '[NumericAllocation.settle] start must hold one value per part',
      });
    }

    return start.map((value) => {
      const steps = NumericAllocation.exactSteps({ value, step });

      if (steps === undefined || steps < 0n) {
        throw getError({
          error: NumericErrors.START_INVALID,
          message:
            '[NumericAllocation.settle] each start must be zero or above and a multiple of step',
        });
      }

      return steps;
    });
  }

  private static max(opts: { a: bigint; b: bigint }): bigint {
    return opts.a > opts.b ? opts.a : opts.b;
  }
}
