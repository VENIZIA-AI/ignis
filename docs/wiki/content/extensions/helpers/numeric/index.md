---
title: Numeric
description: Exact decimals on bigint, with the digit and the rounding named once
difficulty: beginner
---

# Numeric

`Numeric` is a decimal that stays exact: it holds a `bigint` count of its last digit, never a float, so `0.1 + 0.2` is `0.3`. It has no dependency.

```typescript
import { Numeric, NumericRounding } from '@venizia/ignis-helpers/numeric';

const Money = Numeric.define({ digit: 4, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const price = Money.parse({ input: '10.3333' });
const other = Money.parse({ input: '0.6667' });

price.add({ other }).toString(); // '11.0000'
```

`Numeric.define` sets the number of decimals (`digit`) and the rounding once. Every value made through it remembers both.

## Reading a value

| Call | Does |
|---|---|
| `Money.parse({ input })` | Reads text such as `'10.3333'`, `'-5'`, `'+7'`. No number, no exponent, no spaces, no separators |
| `Money.parse({ input, rounding })` | The same, and rounds decimals beyond `digit` once. Without `rounding`, extra decimals throw (extra zeros are fine: `'1.500'` at digit 2) |
| `Money.fromUnits({ units })` | A `bigint` count of the last digit: `10_000n` is `1.0000` at digit 4 |
| `Money.fromNumber({ input })` | A float, the explicit lossy entry: the number's shortest decimal text (`0.1 + 0.2` is `0.30000000000000004`), rounded once with the definition's rounding. `NaN` and `Infinity` throw |
| `value.toString()` | The text with exactly `digit` decimals, as PostgreSQL writes a `numeric` |
| `value.toJSON()` | The same text, so `JSON.stringify` never writes a float |
| `value.toNumber()` | The nearest float: the explicit lossy exit |
| `value.sign()` | `-1`, `0` or `1` |

`digit` is an integer from 0 to `Numeric.MAX_DIGIT` (128), in `define` and in every per-call override; a larger one throws. `rounding` is one of the modes below.

### Checked against PostgreSQL

`mul`, `ratio` and `round` with `HALF_AWAY_FROM_ZERO` and `DOWN` are tested against the results of PostgreSQL 17's `round()` and `trunc()` on 360 generated cases (the expected values are committed as JSON, so the suite needs no database).

### Bound the text you parse

Parsing costs time in proportion to the length of the input, and `digit` (at most 128) limits what a value keeps, not what `parse` reads. An app that parses text from a request bounds it in the schema first, for example `z.string().max(64)`.

### Errors

A refused call throws an `ApplicationError` with a stable code and status 400, because the caller's input is at fault:

| Code | When |
|---|---|
| `numeric.digit_invalid` | `digit` is not an integer from 0 to 128 |
| `numeric.rounding_invalid` | `rounding` is not one of the modes |
| `numeric.input_invalid` | `parse` got something that is not a decimal written as text |
| `numeric.too_many_decimals` | `parse` got more decimals than `digit` and no `rounding` |
| `numeric.units_invalid` | `fromUnits` got something that is not a bigint |
| `numeric.division_by_zero` | `ratio` with a zero `den` |
| `numeric.number_invalid` | `fromNumber` got `NaN`, `Infinity` or something that is not a number |
| `numeric.step_invalid` | a `step` is not above zero, or (`roundToStep`) has more decimals than the value |
| `numeric.tie_invalid` | `allocate` got a `tie` that is not one of `NumericAllocationTie` |
| `numeric.weight_invalid` | `allocate` got a negative weight |
| `numeric.no_weight` | `allocate` got a total that is not zero and no weight above zero |
| `numeric.amount_invalid` | `settle` got a negative part |
| `numeric.start_invalid` | `settle` got a `start` that is not one value per part, each zero or above and a multiple of `step` |
| `numeric.target_invalid` | `settle` got a target that is negative, not a multiple of `step`, or out of the parts' reach |

## One rounding, at the end

Every operation computes the exact answer, then rounds once to the digit of the **left** operand's definition with its rounding. A call passes `digit` or `rounding` to change either for that call only:

```typescript
price.add({ other });
price.add({ other, digit: 6 });
price.add({ other, rounding: NumericRounding.DOWN });
```

Operands of any digit are accepted. They are brought to the widest digit before the one rounding, so nothing is rounded twice.

| Call | Answers |
|---|---|
| `add({ other })`, `sub({ other })` | The sum or difference |
| `mul({ by })` | The product |
| `ratio({ num, den })` | `value * num / den` |
| `round({ digit, rounding? })` | The value at `digit` decimals |
| `roundToStep({ step, rounding? })` | The nearest multiple of `step`, at the value's digit |
| `neg()`, `abs()` | Exact, no rounding |
| `Money.sum({ values })` | The exact total of many values, rounded once. No values is zero |
| `compare({ other })`, `eq`, `min`, `max` | Compare the exact values across digits. `min` and `max` answer one of the two values as it is |

### Multiply and divide

`mul` and `ratio` take `Numeric` operands of any digit and round once at the end. `ratio` multiplies before it divides, in one rounding, so a share is never rounded twice:

```typescript
const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
const Whole = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const price = Cents.parse({ input: '19.99' });
const pct = Cents.parse({ input: '7.5' });

// A percent: amount * pct / 100.
price.ratio({ num: pct, den: Whole.parse({ input: '100' }) }).toString(); // '1.50'

// The tax inside a tax-inclusive amount: amount * rate / (1 + rate).
const gross = Cents.parse({ input: '100' });
const rate = Cents.parse({ input: '0.08' });
const tax = gross.ratio({ num: rate, den: Whole.parse({ input: '1' }).add({ other: rate, digit: 2 }) });

tax.toString(); // '7.41'
gross.sub({ other: tax }).toString(); // '92.59', so net + tax is the gross exactly
```

The `1 + rate` above passes `digit: 2`, because the left operand `1` has digit 0 and its result would round the rate away.

### Round to a digit or to a step

`round({ digit })` names the digit of the result. `roundToStep({ step })` rounds to a multiple of a `Numeric` step above zero, and keeps the value's digit, so the step cannot have more decimals than the value (`0.050` is fine at digit 2, `0.005` throws):

```typescript
Cents.parse({ input: '12.37' }).roundToStep({ step: Cents.parse({ input: '0.05' }) }).toString(); // '12.35'
Money.parse({ input: '1.2345' }).round({ digit: 2 }).toString(); // '1.23'
```

## Split an amount

`NumericAllocation` splits an amount into parts that add up to it exactly. Both methods work in the digit of a definition: `allocate` in the total's, `settle` in the step's.

### allocate

`NumericAllocation.allocate({ total, weights, tie })` shares `total` by `weights` with the largest remainder method. Each part gets its exact share cut down to a unit of the total's digit; the units left go one each to the largest remainders, and `tie` (`NumericAllocationTie.FIRST` or `LAST`) picks between equal remainders. There is no default tie.

```typescript
import { NumericAllocation, NumericAllocationTie } from '@venizia/ignis-helpers/numeric';

const ones = ['1', '1', '1'].map((input) => Whole.parse({ input }));

NumericAllocation.allocate({ total: Cents.parse({ input: '100' }), weights: ones, tie: NumericAllocationTie.FIRST });
// 33.34, 33.33, 33.33
```

- Weights may have any digit and must not be negative. A zero weight never receives a unit.
- A negative total is shared as its absolute value and every part is negated.
- All-zero weights (or none) share a zero total as zeros and refuse any other total.

### settle

`NumericAllocation.settle({ parts, step, target?, start? })` brings `parts` to multiples of `step` that add up to `target` exactly, for example amounts paid in whole units. `step` is a `Numeric` above zero in the digit of the result: a step of one whole unit at digit 4 is `Money.parse({ input: '1' })`, `10_000n` units. The step's definition gives the digit and the rounding.

1. Each part (any digit, none negative) is rounded to a multiple of `step`.
2. `target` defaults to the exact sum of the parts, rounded to `step`. A given target must be zero or above and a multiple of `step`.
3. The difference goes to the largest part by exact value, the later one on a tie. A part that is zero never receives. A negative difference takes from the largest parts in that order and never takes a part below its `start`.

`start` is one floor per part, each zero or above and a multiple of `step` (zero by default); a part that rounds below its floor is raised to it. A target the parts cannot reach throws `numeric.target_invalid`.

```typescript
const one = Money.parse({ input: '1' });
const parts = ['33.3333', '33.3333', '33.3334'].map((input) => Money.parse({ input }));

NumericAllocation.settle({ parts, step: one });
// 33.0000, 33.0000, 34.0000
```

## Rounding modes

`NumericRounding` decides what happens to the part that is dropped:

| Mode | Rule | 2.5 | -2.5 |
|---|---|---|---|
| `HALF_UP` | Nearest; a tie goes toward +infinity (what `Math.round` does) | 3 | -2 |
| `HALF_AWAY_FROM_ZERO` | Nearest; a tie goes away from zero (what PostgreSQL does) | 3 | -3 |
| `HALF_EVEN` | Nearest; a tie goes to the even digit | 2 | -2 |
| `DOWN` | Toward zero | 2 | -2 |
| `UP` | Away from zero | 3 | -3 |

`HALF_UP` and `HALF_AWAY_FROM_ZERO` differ only on a negative tie. There is no default rounding: you name one when you define, so the difference is a decision, not a surprise.
