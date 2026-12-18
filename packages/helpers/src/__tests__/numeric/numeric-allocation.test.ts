import {
  Numeric,
  NumericAllocation,
  NumericAllocationTie,
  NumericRounding,
} from '#src/modules/numeric/index';
import { ApplicationError } from '#src/modules/error/index';
import { describe, expect, test } from 'bun:test';

const Money = Numeric.define({ digit: 4, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const Whole = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const Wide = Numeric.define({ digit: 128, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const texts = (values: Numeric[]): string[] => {
  return values.map((value) => {
    return value.toString();
  });
};

const money = (inputs: string[]): Numeric[] => {
  return inputs.map((input) => {
    return Money.parse({ input });
  });
};

const whole = (inputs: string[]): Numeric[] => {
  return inputs.map((input) => {
    return Whole.parse({ input });
  });
};

const codeOf = (task: () => unknown): string => {
  try {
    task();
  } catch (error) {
    if (error instanceof ApplicationError) {
      expect(error.statusCode).toBe(400);

      return error.normalized.code ?? '';
    }
  }

  throw new Error('the call did not throw an ApplicationError');
};

/** A seeded generator, so a failing property case can be replayed. */
const seeded = (seed: number) => {
  let state = BigInt(seed);

  return (below: number): number => {
    state = (state * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;

    return Number((state >> 33n) % BigInt(below));
  };
};

describe('NumericAllocation.allocate', () => {
  test('equal weights: the unit left goes to the first or the last', () => {
    const total = Cents.parse({ input: '100' });
    const weights = whole(['1', '1', '1']);

    expect(
      texts(NumericAllocation.allocate({ total, weights, tie: NumericAllocationTie.FIRST })),
    ).toEqual(['33.34', '33.33', '33.33']);
    expect(
      texts(NumericAllocation.allocate({ total, weights, tie: NumericAllocationTie.LAST })),
    ).toEqual(['33.33', '33.33', '33.34']);
  });

  test('the largest remainder takes the unit left', () => {
    // 100 units by 1:2:3 -> 16 r4, 33 r2, 50 r0; one unit left goes to the first.
    expect(
      texts(
        NumericAllocation.allocate({
          total: Cents.parse({ input: '1' }),
          weights: whole(['1', '2', '3']),
          tie: NumericAllocationTie.LAST,
        }),
      ),
    ).toEqual(['0.17', '0.33', '0.50']);
  });

  test('weights of different digits are compared exactly', () => {
    // 1000 units by 50:125 -> 285 r125, 714 r50.
    const weights = [
      Numeric.define({ digit: 1, rounding: NumericRounding.DOWN }).parse({ input: '0.5' }),
      Cents.parse({ input: '1.25' }),
    ];

    expect(
      texts(
        NumericAllocation.allocate({
          total: Cents.parse({ input: '10' }),
          weights,
          tie: NumericAllocationTie.LAST,
        }),
      ),
    ).toEqual(['2.86', '7.14']);
  });

  test('a negative total is shared as its absolute value, every part negated', () => {
    expect(
      texts(
        NumericAllocation.allocate({
          total: Cents.parse({ input: '-100' }),
          weights: whole(['1', '1', '1']),
          tie: NumericAllocationTie.FIRST,
        }),
      ),
    ).toEqual(['-33.34', '-33.33', '-33.33']);
  });

  test('a zero weight never takes a unit', () => {
    const total = Cents.parse({ input: '0.01' });
    const weights = whole(['0', '1', '1']);

    expect(
      texts(NumericAllocation.allocate({ total, weights, tie: NumericAllocationTie.FIRST })),
    ).toEqual(['0.00', '0.01', '0.00']);
    expect(
      texts(NumericAllocation.allocate({ total, weights, tie: NumericAllocationTie.LAST })),
    ).toEqual(['0.00', '0.00', '0.01']);
  });

  test('a single weight, digit 0, digit 128, and the result digit is the total digit', () => {
    expect(
      texts(
        NumericAllocation.allocate({
          total: Money.parse({ input: '7.5' }),
          weights: whole(['3']),
          tie: NumericAllocationTie.FIRST,
        }),
      ),
    ).toEqual(['7.5000']);
    expect(
      texts(
        NumericAllocation.allocate({
          total: Whole.parse({ input: '10' }),
          weights: whole(['1', '1', '1']),
          tie: NumericAllocationTie.FIRST,
        }),
      ),
    ).toEqual(['4', '3', '3']);

    const parts = NumericAllocation.allocate({
      total: Wide.parse({ input: '1' }),
      weights: whole(['1', '1', '1']),
      tie: NumericAllocationTie.FIRST,
    });

    expect(texts(parts)).toEqual([
      `0.${'3'.repeat(127)}4`,
      `0.${'3'.repeat(128)}`,
      `0.${'3'.repeat(128)}`,
    ]);
    expect(
      parts.every((part) => {
        return part.digit === 128;
      }),
    ).toBe(true);
  });

  test('all-zero weights share a zero total as zeros and refuse any other', () => {
    expect(
      texts(
        NumericAllocation.allocate({
          total: Cents.parse({ input: '0' }),
          weights: whole(['0', '0']),
          tie: NumericAllocationTie.FIRST,
        }),
      ),
    ).toEqual(['0.00', '0.00']);
    expect(
      NumericAllocation.allocate({
        total: Cents.parse({ input: '0' }),
        weights: [],
        tie: NumericAllocationTie.FIRST,
      }),
    ).toEqual([]);
    expect(
      codeOf(() => {
        return NumericAllocation.allocate({
          total: Cents.parse({ input: '1' }),
          weights: whole(['0', '0']),
          tie: NumericAllocationTie.FIRST,
        });
      }),
    ).toBe('numeric.no_weight');
    expect(
      codeOf(() => {
        return NumericAllocation.allocate({
          total: Cents.parse({ input: '1' }),
          weights: [],
          tie: NumericAllocationTie.FIRST,
        });
      }),
    ).toBe('numeric.no_weight');
  });

  test('a negative weight and an unknown tie are refused', () => {
    const total = Cents.parse({ input: '1' });

    expect(
      codeOf(() => {
        return NumericAllocation.allocate({
          total,
          weights: whole(['1', '-1']),
          tie: NumericAllocationTie.FIRST,
        });
      }),
    ).toBe('numeric.weight_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.allocate({ total, weights: whole(['1']), tie: 'middle' as never });
      }),
    ).toBe('numeric.tie_invalid');
  });

  test('property: the parts sum to the total exactly, each within one unit of its exact share', () => {
    const next = seeded(7);

    for (let round = 0; round < 500; round++) {
      const total = Cents.fromUnits({ units: BigInt(next(2_000_001) - 1_000_000) });
      const weights = Array.from({ length: 1 + next(6) }, () => {
        return Whole.fromUnits({ units: BigInt(next(1_001)) });
      });
      const weightSum = weights.reduce((sum, weight) => {
        return sum + weight.units;
      }, 0n);

      if (weightSum === 0n) {
        continue;
      }

      const tie = next(2) === 0 ? NumericAllocationTie.FIRST : NumericAllocationTie.LAST;
      const parts = NumericAllocation.allocate({ total, weights, tie });
      const again = NumericAllocation.allocate({ total, weights, tie });
      const amount = total.units < 0n ? -total.units : total.units;

      expect(Cents.sum({ values: parts }).units).toBe(total.units);
      expect(texts(again)).toEqual(texts(parts));

      parts.forEach((part, index) => {
        const share = weights[index]?.units ?? 0n;
        const floor = (amount * share) / weightSum;
        const size = part.units < 0n ? -part.units : part.units;

        expect(size === floor || size === floor + 1n).toBe(true);
        expect(part.units === 0n || part.sign() === total.sign()).toBe(true);
        expect(share > 0n || part.units === 0n).toBe(true);
      });
    }
  });
});

describe('NumericAllocation.settle', () => {
  const one = Money.parse({ input: '1' });

  test('the difference to the target goes to the largest part', () => {
    expect(
      texts(
        NumericAllocation.settle({ parts: money(['33.3333', '33.3333', '33.3334']), step: one }),
      ),
    ).toEqual(['33.0000', '33.0000', '34.0000']);
    expect(
      texts(
        NumericAllocation.settle({
          parts: money(['10.4', '20.4']),
          step: one,
          target: Money.parse({ input: '31' }),
        }),
      ),
    ).toEqual(['10.0000', '21.0000']);
  });

  test('on a tie the later part takes the difference', () => {
    // 99.9999 rounds to a target of 100; the parts round to 99.
    expect(
      texts(
        NumericAllocation.settle({ parts: money(['33.3333', '33.3333', '33.3333']), step: one }),
      ),
    ).toEqual(['33.0000', '33.0000', '34.0000']);
    // 1.8 rounds to 2; the parts round to 3, so the later part gives one back.
    expect(
      texts(NumericAllocation.settle({ parts: money(['0.6', '0.6', '0.6']), step: one })),
    ).toEqual(['1.0000', '1.0000', '0.0000']);
  });

  test('a negative difference never takes a part below zero, it moves to the next largest', () => {
    expect(
      texts(
        NumericAllocation.settle({
          parts: money(['1.4', '0.6']),
          step: one,
          target: Money.parse({ input: '0' }),
        }),
      ),
    ).toEqual(['0.0000', '0.0000']);
  });

  test('a zero part never receives', () => {
    expect(
      texts(NumericAllocation.settle({ parts: money(['0', '0.4']), step: one, target: one })),
    ).toEqual(['0.0000', '1.0000']);
    expect(texts(NumericAllocation.settle({ parts: money(['0', '0']), step: one }))).toEqual([
      '0.0000',
      '0.0000',
    ]);
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts: money(['0', '0']), step: one, target: one });
      }),
    ).toBe('numeric.target_invalid');
  });

  test('start is a floor per part', () => {
    // 5 and 0.2 round to 5 and 0, the floor lifts the second to 1; the target 5 takes one back from the first.
    expect(
      texts(
        NumericAllocation.settle({
          parts: money(['5', '0.2']),
          step: one,
          start: money(['0', '1']),
        }),
      ),
    ).toEqual(['4.0000', '1.0000']);
    expect(
      codeOf(() => {
        return NumericAllocation.settle({
          parts: money(['0.4', '0.4']),
          step: one,
          target: Money.parse({ input: '0' }),
          start: money(['1', '0']),
        });
      }),
    ).toBe('numeric.target_invalid');
  });

  test('a single part, no parts, digit 0 and a step in another digit', () => {
    expect(texts(NumericAllocation.settle({ parts: money(['12.3456']), step: one }))).toEqual([
      '12.0000',
    ]);
    expect(
      texts(
        NumericAllocation.settle({
          parts: money(['12.3456']),
          step: one,
          target: Money.parse({ input: '15' }),
        }),
      ),
    ).toEqual(['15.0000']);
    expect(NumericAllocation.settle({ parts: [], step: one })).toEqual([]);
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts: [], step: one, target: one });
      }),
    ).toBe('numeric.target_invalid');
    // 12, 13, 7 to steps of 5: 10, 15, 5 = 30; the sum 32 rounds to 30 as well.
    expect(
      texts(
        NumericAllocation.settle({
          parts: whole(['12', '13', '7']),
          step: Whole.parse({ input: '5' }),
        }),
      ),
    ).toEqual(['10', '15', '5']);

    const settled = NumericAllocation.settle({
      parts: money(['1.0333', '2.0333', '3.0334']),
      step: Cents.parse({ input: '0.05' }),
    });

    expect(texts(settled)).toEqual(['1.05', '2.05', '3.00']);
  });

  test('digit 128', () => {
    const third = Wide.parse({ input: `0.${'3'.repeat(128)}` });

    expect(
      texts(
        NumericAllocation.settle({
          parts: [third, third, third],
          step: Wide.parse({ input: '1' }),
        }),
      ),
    ).toEqual([`0.${'0'.repeat(128)}`, `0.${'0'.repeat(128)}`, `1.${'0'.repeat(128)}`]);
  });

  test('refusals carry their codes', () => {
    const parts = money(['1', '2']);

    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts: money(['1', '-1']), step: one });
      }),
    ).toBe('numeric.amount_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: Money.parse({ input: '0' }) });
      }),
    ).toBe('numeric.step_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: Money.parse({ input: '-1' }) });
      }),
    ).toBe('numeric.step_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({
          parts,
          step: one,
          target: Money.parse({ input: '30.5' }),
        });
      }),
    ).toBe('numeric.target_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: one, target: Money.parse({ input: '-1' }) });
      }),
    ).toBe('numeric.target_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: one, start: money(['0']) });
      }),
    ).toBe('numeric.start_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: one, start: money(['0', '0.5']) });
      }),
    ).toBe('numeric.start_invalid');
    expect(
      codeOf(() => {
        return NumericAllocation.settle({ parts, step: one, start: money(['0', '-1']) });
      }),
    ).toBe('numeric.start_invalid');
  });

  test('property: multiples of the step, none below zero, summing exactly to the target', () => {
    const next = seeded(11);
    const steps = [1n, 50n, 10_000n].map((units) => {
      return Money.fromUnits({ units });
    });

    for (let round = 0; round < 500; round++) {
      const step = steps[next(steps.length)] ?? one;
      const parts = Array.from({ length: 1 + next(6) }, () => {
        return Money.fromUnits({ units: next(4) === 0 ? 0n : BigInt(next(1_000_001)) });
      });
      const settled = NumericAllocation.settle({ parts, step });
      const again = NumericAllocation.settle({ parts, step });
      const target = Money.sum({ values: parts }).roundToStep({ step });

      expect(Money.sum({ values: settled }).units).toBe(target.units);
      expect(texts(again)).toEqual(texts(settled));

      settled.forEach((part, index) => {
        expect(part.units >= 0n).toBe(true);
        expect(part.units % step.units).toBe(0n);
        expect(parts[index]?.units !== 0n || part.units === 0n).toBe(true);
      });
    }
  });
});
