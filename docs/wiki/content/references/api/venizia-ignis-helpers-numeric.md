---
title: "@venizia/ignis-helpers/numeric"
description: "Every export of @venizia/ignis-helpers/numeric, from the built declarations (generated)."
---

# `@venizia/ignis-helpers/numeric`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

7 exports, 7 with TSDoc.

## `Numeric`

*class*

An exact decimal on a bigint: `units` counted in the last digit of its definition. It never holds a float, so
`10.3333` stays `10.3333` and a sum is the sum.

Every operation rounds once, at the end, at the digit of the left operand's definition with its rounding;
a call passes `{ digit, rounding }` to change either for that call. Operands may have different digits:
they are compared and added at their widest digit before the one rounding.

```ts
export declare class Numeric {
    /** The most decimals a value may keep (128): `digit` in `define` and in every call must be an integer from 0 to this. */
    static readonly MAX_DIGIT = 128;
    readonly units: bigint;
    readonly definition: NumericDefinition;
    constructor(opts: {
        units: bigint;
        definition: NumericDefinition;
    });
    /** Sets the digit count and the rounding once; the answer builds values (`parse`, `fromUnits`) and sums. */
    static define(opts: {
        digit: number;
        rounding: TNumericRounding;
    }): NumericDefinition;
    get digit(): number;
    get rounding(): TNumericRounding;
    /** The value as text with exactly `digit` decimals, as PostgreSQL writes a `numeric` (`'10.3300'`, `'-0.5'` at digit 1). */
    toString(): string;
    /** `JSON.stringify` writes the decimal text, never a float. */
    toJSON(): string;
    /** The nearest float, the explicit lossy exit: beyond 2^53 units the last digits are not exact. */
    toNumber(): number;
    /** -1, 0 or 1. */
    sign(): -1 | 0 | 1;
    neg(): Numeric;
    abs(): Numeric;
    add(opts: {
        other: Numeric;
    } & TNumericOverrides): Numeric;
    sub(opts: {
        other: Numeric;
    } & TNumericOverrides): Numeric;
    /** -1, 0 or 1: how this value compares to `other`, exactly, whatever their digits. */
    compare(opts: {
        other: Numeric;
    }): -1 | 0 | 1;
    eq(opts: {
        other: Numeric;
    }): boolean;
    /** The smaller of the two, as it is (its own digit); `this` when they are equal. */
    min(opts: {
        other: Numeric;
    }): Numeric;
    /** The larger of the two, as it is (its own digit); `this` when they are equal. */
    max(opts: {
        other: Numeric;
    }): Numeric;
    private combine;
}
```

Source: `packages/helpers/src/modules/numeric/numeric.ts`

## `NumericDefinition`

*class*

A digit count and a rounding mode, set once: `const Money = Numeric.define({ digit: 4, rounding })`. Every value
made through it remembers both, and an operation on that value uses them unless the call overrides them.

```ts
export declare class NumericDefinition {
    readonly digit: number;
    readonly rounding: TNumericRounding;
    readonly create: TNumericCreate;
    constructor(opts: {
        digit: number;
        rounding: TNumericRounding;
        create: TNumericCreate;
    });
    /**
     * Reads a decimal written as text: an optional sign, digits, and an optional fraction (`'10.3333'`, `'-5'`).
     * No exponent, no spaces, no separators, no number. Decimals past `digit` are refused unless they are all
     * zeros (`'1.500'` at digit 2 is `1.50`) or the call passes `rounding`.
     */
    parse(opts: {
        input: string;
        rounding?: TNumericRounding;
    }): Numeric;
    /** The value whose last digit is one unit: at digit 4, `10_000n` is `1.0000`. */
    fromUnits(opts: {
        units: bigint;
    }): Numeric;
    /** The exact total of `values`, rounded once to `digit` (this definition's by default); no values is zero. */
    sum(opts: {
        values: readonly Numeric[];
    } & TNumericOverrides): Numeric;
}
```

Source: `packages/helpers/src/modules/numeric/definition.ts`

## `NumericErrors`

*const*

Codes a caller branches on when a `Numeric` call refuses its input: the caller's fault, so every one is a 4xx.

```ts
export declare const NumericErrors: {
    /** `digit` is not an integer from 0 to `Numeric.MAX_DIGIT`. */
    readonly DIGIT_INVALID: {
        readonly message: {
            readonly text: "The digit is not valid";
            readonly code: "numeric.digit_invalid";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    /** `rounding` is not one of `NumericRounding`. */
    readonly ROUNDING_INVALID: {
        readonly message: {
            readonly text: "The rounding is not valid";
            readonly code: "numeric.rounding_invalid";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    /** `parse` got something that is not a decimal written as text. */
    readonly INPUT_INVALID: {
        readonly message: {
            readonly text: "The input is not a decimal written as text";
            readonly code: "numeric.input_invalid";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    /** `parse` got more decimals than the digit holds, and no `rounding` to drop them. */
    readonly TOO_MANY_DECIMALS: {
        readonly message: {
            readonly text: "The input has more decimals than the digit";
            readonly code: "numeric.too_many_decimals";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    /** `fromUnits` got something that is not a bigint. */
    readonly UNITS_INVALID: {
        readonly message: {
            readonly text: "The units are not a bigint";
            readonly code: "numeric.units_invalid";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    readonly DIVISION_BY_ZERO: {
        readonly message: {
            readonly text: "Division by zero";
            readonly code: "numeric.division_by_zero";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
};
```

Source: `packages/helpers/src/modules/numeric/common/errors.ts`

## `NumericRounding`

*class*

How a value is rounded when a result has fewer digits than the exact answer. Only the last digit kept
decides, so the modes differ on the discarded part alone:

- `HALF_UP`: the nearest value, a tie goes toward +infinity (`2.5` is `3`, `-2.5` is `-2`): what `Math.round` does.
- `HALF_AWAY_FROM_ZERO`: the nearest value, a tie goes away from zero (`-2.5` is `-3`): what PostgreSQL `numeric` does.
- `HALF_EVEN`: the nearest value, a tie goes to the even last digit (banker's rounding).
- `DOWN`: toward zero, the discarded part is cut off.
- `UP`: away from zero, any discarded part adds one in the last digit.

```ts
export declare class NumericRounding extends ConstClass {
    static readonly HALF_UP = "half-up";
    static readonly HALF_AWAY_FROM_ZERO = "half-away-from-zero";
    static readonly HALF_EVEN = "half-even";
    static readonly DOWN = "down";
    static readonly UP = "up";
}
```

Source: `packages/helpers/src/modules/numeric/common/constants.ts`

## `TNumericCreate`

*type*

How a definition builds the value it answers: given by `Numeric.define`, so this file never imports the class itself.

```ts
export type TNumericCreate = (opts: {
    units: bigint;
    definition: NumericDefinition;
}) => Numeric;
```

Source: `packages/helpers/src/modules/numeric/definition.ts`

## `TNumericOverrides`

*type*

What a single call may change: the digits of its result, and how the one rounding at the end goes.

```ts
export type TNumericOverrides = {
    digit?: number;
    rounding?: TNumericRounding;
};
```

Source: `packages/helpers/src/modules/numeric/numeric.ts`

## `TNumericRounding`

*type*

One of the `NumericRounding` values: `'half-up'`, `'half-away-from-zero'`, `'half-even'`, `'down'` or `'up'`.

```ts
export type TNumericRounding = TConstValue<typeof NumericRounding>;
```

Source: `packages/helpers/src/modules/numeric/common/constants.ts`
