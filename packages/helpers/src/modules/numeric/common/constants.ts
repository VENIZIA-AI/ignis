import { ConstClass } from '#src/common/const-class';
import type { TConstValue } from '#src/common/types/index';

/**
 * How a value is rounded when a result has fewer digits than the exact answer. Only the last digit kept
 * decides, so the modes differ on the discarded part alone:
 *
 * - `HALF_UP`: the nearest value, a tie goes toward +infinity (`2.5` is `3`, `-2.5` is `-2`): what `Math.round` does.
 * - `HALF_AWAY_FROM_ZERO`: the nearest value, a tie goes away from zero (`-2.5` is `-3`): what PostgreSQL `numeric` does.
 * - `HALF_EVEN`: the nearest value, a tie goes to the even last digit (banker's rounding).
 * - `DOWN`: toward zero, the discarded part is cut off.
 * - `UP`: away from zero, any discarded part adds one in the last digit.
 */
export class NumericRounding extends ConstClass {
  static readonly HALF_UP = 'half-up';
  static readonly HALF_AWAY_FROM_ZERO = 'half-away-from-zero';
  static readonly HALF_EVEN = 'half-even';
  static readonly DOWN = 'down';
  static readonly UP = 'up';
}

/** One of the `NumericRounding` values: `'half-up'`, `'half-away-from-zero'`, `'half-even'`, `'down'` or `'up'`. */
export type TNumericRounding = TConstValue<typeof NumericRounding>;

/**
 * Which part takes a leftover unit in `NumericAllocation.allocate` when two remainders are equal: the
 * earlier part (`FIRST`) or the later one (`LAST`).
 */
export class NumericAllocationTie extends ConstClass {
  static readonly FIRST = 'first';
  static readonly LAST = 'last';
}

/** One of the `NumericAllocationTie` values: `'first'` or `'last'`. */
export type TNumericAllocationTie = TConstValue<typeof NumericAllocationTie>;
