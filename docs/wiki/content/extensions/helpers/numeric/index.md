---
title: Numeric
description: Exact fixed-point decimals on bigint with explicit precision and rounding
difficulty: beginner
---

# Numeric

Floating-point math turns `0.1 + 0.2` into `0.30000000000000004`, which breaks invoice totals, tax splits, and ledger balances. **How do you run decimal math in TypeScript without losing a cent to binary floats?**

Think of `Numeric` as counting integer minor units on a `bigint` abacus. You set decimal precision (`digit`) and rounding (`rounding`) once, and every value keeps both. `Numeric` has zero runtime dependencies and exports only from `@venizia/ignis-helpers/numeric` (not the package root or `/core`).

## Quick start

```typescript
import { Numeric, NumericRounding } from '@venizia/ignis-helpers/numeric';

const Money = Numeric.define({ digit: 4, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const price = Money.parse({ input: '10.3333' });
const fee = Money.parse({ input: '0.6667' });

price.add({ other: fee }).toString(); // '11.0000'
```

Defaults and limits to watch:

- **No default `digit` or `rounding`.** Both are required in `Numeric.define`. `digit` must be an integer from `0` to `Numeric.MAX_DIGIT` (`128`).
- **Bound untrusted text before `parse`.** `digit` caps stored precision, not the length of text `parse` scans. Limit request strings in your schema first (for example `z.string().max(64)`).
- **Strict text format.** `parse` accepts optional `+/-`, digits, and optional `.digits` (no spaces, separators, exponents, `.5`, or `5.`). Extra non-zero decimals past `digit` throw unless you pass `rounding` (trailing zeros such as `'1.500'` at digit `2` are accepted).

### `Numeric.define` options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `digit` | `number` | required | Decimal places to keep (`0`-`128`) |
| `rounding` | `TNumericRounding` | required | Mode from `NumericRounding` |

## Create and convert values

| Call | Behavior |
|---|---|
| `Money.parse({ input, rounding? })` | Reads decimal text; rounds extra decimals once only when `rounding` is passed |
| `Money.fromUnits({ units })` | Builds from a `bigint` count of the last digit (`10_000n` is `'1.0000'` at digit `4`) |
| `Money.fromNumber({ input })` | Explicit lossy float entry; converts shortest decimal text and rounds once with the definition's rounding. Rejects `NaN` and `Infinity` |
| `toString()` / `toJSON()` | Text with exactly `digit` decimals (PostgreSQL `numeric` format); `JSON.stringify` never writes a float |
| `toNumber()` | Explicit lossy float exit; units past `2^53` lose precision |
| `sign()` | Returns `-1`, `0`, or `1` |

## Arithmetic and rounding

Operations align operands of any digit to the widest digit, compute the exact answer, and round **once** at the end using the **left** operand's `digit` and `rounding`. Pass `digit` or `rounding` to override either for one call.

| Call | Behavior |
|---|---|
| `add({ other })`, `sub({ other })`, `mul({ by })` | Sum, difference, product |
| `ratio({ num, den })` | Exact `value * num / den` in one rounding; throws on zero `den` |
| `round({ digit, rounding? })` | Rounds to `digit` decimals |
| `roundToStep({ step, rounding? })` | Nearest multiple of positive `step`, keeping `value.digit`; throws if `step` has more significant decimals than `value.digit` |
| `neg()`, `abs()` | Exact sign change, no rounding |
| `Money.sum({ values })` | Exact sum rounded once; empty list returns zero |
| `compare({ other })`, `eq`, `min`, `max` | Exact cross-digit comparison; `min`/`max` return the winning operand unchanged |

`ratio` multiplies before dividing so percentages and tax-inclusive splits round once:

```typescript
import { Numeric, NumericRounding } from '@venizia/ignis-helpers/numeric';

const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
const Whole = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const gross = Cents.parse({ input: '100' });
const rate = Cents.parse({ input: '0.08' });
// Override digit: 2 because left operand (1) has digit 0.
const divisor = Whole.parse({ input: '1' }).add({ other: rate, digit: 2 });
const tax = gross.ratio({ num: rate, den: divisor }); // '7.41'

gross.sub({ other: tax }).toString(); // '92.59'
Cents.parse({ input: '12.37' }).roundToStep({ step: Cents.parse({ input: '0.05' }) }).toString(); // '12.35'
```

### `NumericRounding` modes

| Mode | Rule | `2.5` | `-2.5` |
|---|---|---|---|
| `HALF_UP` | Nearest; ties toward +infinity (like `Math.round`) | `3` | `-2` |
| `HALF_AWAY_FROM_ZERO` | Nearest; ties away from zero (like PostgreSQL `round`) | `3` | `-3` |
| `HALF_EVEN` | Nearest; ties to even digit | `2` | `-2` |
| `DOWN` | Toward zero | `2` | `-2` |
| `UP` | Away from zero | `3` | `-3` |

## Split and settle (`NumericAllocation`)

`NumericAllocation` splits amounts so parts always add back to the exact total.

### `allocate`

Largest-remainder split in `total.digit`. Truncates each share, then distributes leftover units one each to the largest remainders.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `total` | `Numeric` | required | Amount to split (sets result `digit`) |
| `weights` | `readonly Numeric[]` | required | Non-negative weights of any digit |
| `tie` | `TNumericAllocationTie` | required | Tie-breaker: `NumericAllocationTie.FIRST` or `LAST` |

Zero weights never receive a unit. Negative totals split by magnitude, then negate every part. Empty or all-zero weights return zeros only when `total` is zero; otherwise `allocate` throws `numeric.no_weight`.

### `settle`

Rounds non-negative `parts` to multiples of positive `step` summing to `target`, in `step`'s `digit` and `rounding`.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `parts` | `readonly Numeric[]` | required | Non-negative values of any digit |
| `step` | `Numeric` | required | Positive step; sets result `digit` and `rounding` |
| `target` | `Numeric` | exact sum of `parts`, rounded to `step` | Non-negative multiple of `step` |
| `start` | `readonly Numeric[]` | `0` per part | Non-negative floor per part (multiples of `step`) |

Positive differences go to the largest non-zero part (later index on tie). Negative differences subtract from the largest parts without dropping below each part's `start`. Unreachable targets throw `numeric.target_invalid`.

```typescript
import {
  Numeric,
  NumericAllocation,
  NumericAllocationTie,
  NumericRounding,
} from '@venizia/ignis-helpers/numeric';

const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
const Whole = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const weights = ['1', '1', '1'].map((input) => {
  return Whole.parse({ input });
});
NumericAllocation.allocate({
  total: Cents.parse({ input: '100' }),
  weights,
  tie: NumericAllocationTie.FIRST,
}); // 33.34, 33.33, 33.33

const parts = ['33.33', '33.33', '33.34'].map((input) => {
  return Cents.parse({ input });
});
NumericAllocation.settle({ parts, step: Cents.parse({ input: '1' }) }); // 33.00, 33.00, 34.00
```

## Errors

Every rejected call throws an `ApplicationError` with HTTP status `400` and a code from `NumericErrors`:

| Code | Trigger |
|---|---|
| `numeric.digit_invalid` | `digit` not an integer `0`-`128` |
| `numeric.rounding_invalid` | Unknown `NumericRounding` mode |
| `numeric.input_invalid` | `parse` input is not decimal text |
| `numeric.too_many_decimals` | `parse` has extra non-zero decimals without `rounding` |
| `numeric.units_invalid` | `fromUnits` value is not a `bigint` |
| `numeric.division_by_zero` | `ratio` received zero `den` |
| `numeric.number_invalid` | `fromNumber` received `NaN`, `Infinity`, or non-number |
| `numeric.step_invalid` | `step` <= 0, or (`roundToStep`) has more significant decimals than `value.digit` |
| `numeric.tie_invalid` | Unknown `NumericAllocationTie` value |
| `numeric.weight_invalid` | `allocate` received negative weight |
| `numeric.no_weight` | `allocate` received non-zero `total` with no positive weight |
| `numeric.amount_invalid` | `settle` received negative part |
| `numeric.start_invalid` | `settle` `start` length mismatch, negative value, or non-multiple of `step` |
| `numeric.target_invalid` | `settle` target is negative, non-multiple of `step`, or unreachable |

## See also

- [Helpers Overview](/extensions/helpers/) - all available helpers
- [Models](/guides/core-concepts/persistent/models) - database schemas with decimal columns
- [Error Handling](/best-practices/error-handling) - handling `ApplicationError` codes
