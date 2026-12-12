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
| `value.toString()` | The text with exactly `digit` decimals, as PostgreSQL writes a `numeric` |
| `value.toJSON()` | The same text, so `JSON.stringify` never writes a float |
| `value.toNumber()` | The nearest float: the explicit lossy exit |
| `value.sign()` | `-1`, `0` or `1` |

`digit` is an integer from 0 to `Numeric.MAX_DIGIT` (128), in `define` and in every per-call override; a larger one throws. `rounding` is one of the modes below.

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
| `numeric.division_by_zero` | a division by zero |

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
| `neg()`, `abs()` | Exact, no rounding |
| `Money.sum({ values })` | The exact total of many values, rounded once. No values is zero |
| `compare({ other })`, `eq`, `min`, `max` | Compare the exact values across digits. `min` and `max` answer one of the two values as it is |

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
