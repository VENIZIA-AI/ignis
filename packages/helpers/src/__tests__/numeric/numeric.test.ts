import { ApplicationError } from '#src/modules/error/index';
import { NumericMath } from '#src/modules/numeric/common/math';
import { Numeric, NumericRounding } from '#src/modules/numeric/index';
import { describe, expect, test } from 'bun:test';

const Money = Numeric.define({ digit: 4, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const Whole = Numeric.define({ digit: 0, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

const refusal = (task: () => unknown): string => {
  try {
    task();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  return '';
};

/** The ApplicationError a call throws, so a test reads its code and status. */
const failureOf = (task: () => unknown): ApplicationError => {
  try {
    task();
  } catch (error) {
    if (error instanceof ApplicationError) {
      return error;
    }
  }

  throw new Error('the call did not throw an ApplicationError');
};

describe('every refusal is an ApplicationError with a stable code and a 4xx', () => {
  const cases: Array<[string, () => unknown, string]> = [
    [
      'digit in define',
      () => {
        return Numeric.define({ digit: 129, rounding: NumericRounding.DOWN });
      },
      'numeric.digit_invalid',
    ],
    [
      'digit in a call',
      () => {
        return Money.parse({ input: '1' }).add({ other: Money.parse({ input: '1' }), digit: -1 });
      },
      'numeric.digit_invalid',
    ],
    [
      'rounding in define',
      () => {
        return Numeric.define({ digit: 2, rounding: 'x' as never });
      },
      'numeric.rounding_invalid',
    ],
    [
      'rounding in parse',
      () => {
        return Money.parse({ input: '1.00001', rounding: 'x' as never });
      },
      'numeric.rounding_invalid',
    ],
    [
      'input that is not text',
      () => {
        return Money.parse({ input: 1.5 as never });
      },
      'numeric.input_invalid',
    ],
    [
      'input that is not a decimal',
      () => {
        return Money.parse({ input: '1e3' });
      },
      'numeric.input_invalid',
    ],
    [
      'more decimals than the digit',
      () => {
        return Money.parse({ input: '1.00001' });
      },
      'numeric.too_many_decimals',
    ],
    [
      'units that are not a bigint',
      () => {
        return Money.fromUnits({ units: 1 as never });
      },
      'numeric.units_invalid',
    ],
    [
      'a division by zero',
      () => {
        return NumericMath.divide({
          numerator: 1n,
          denominator: 0n,
          rounding: NumericRounding.DOWN,
        });
      },
      'numeric.division_by_zero',
    ],
    [
      'a ratio over zero',
      () => {
        return Money.parse({ input: '1' }).ratio({
          num: Whole.parse({ input: '1' }),
          den: Whole.parse({ input: '0' }),
        });
      },
      'numeric.division_by_zero',
    ],
    [
      'a NaN to fromNumber',
      () => {
        return Money.fromNumber({ input: Number.NaN });
      },
      'numeric.number_invalid',
    ],
    [
      'a step of zero',
      () => {
        return Money.parse({ input: '1' }).roundToStep({ step: Money.parse({ input: '0' }) });
      },
      'numeric.step_invalid',
    ],
    [
      'a digit in round',
      () => {
        return Money.parse({ input: '1' }).round({ digit: 129 });
      },
      'numeric.digit_invalid',
    ],
  ];

  for (const [name, task, code] of cases) {
    test(name, () => {
      const error = failureOf(task);

      expect(error.normalized.code).toBe(code);
      expect(error.statusCode).toBe(400);
    });
  }
});

describe('Numeric.define', () => {
  test('digit is a non-negative safe integer, rounding is one of the modes', () => {
    expect(Numeric.MAX_DIGIT).toBe(128);
    expect(Numeric.define({ digit: 128, rounding: NumericRounding.DOWN }).digit).toBe(128);
    expect(Numeric.define({ digit: 0, rounding: NumericRounding.DOWN }).digit).toBe(0);

    for (const digit of [-1, 1.5, 129, Number.NaN, 2 ** 53]) {
      expect(
        refusal(() => {
          return Numeric.define({ digit, rounding: NumericRounding.DOWN });
        }),
      ).toContain('digit');
    }

    expect(
      refusal(() => {
        return Numeric.define({ digit: 2, rounding: 'nearest' as never });
      }),
    ).toContain('rounding');
    expect(Numeric.define({ digit: 0, rounding: NumericRounding.UP }).digit).toBe(0);
  });
});

describe('parse and toString', () => {
  test('write the text PostgreSQL numeric writes, at the digit of the definition', () => {
    expect(Money.parse({ input: '10.3333' }).toString()).toBe('10.3333');
    expect(Money.parse({ input: '10.3' }).toString()).toBe('10.3000');
    expect(Money.parse({ input: '-0.5' }).toString()).toBe('-0.5000');
    expect(Money.parse({ input: '+7' }).toString()).toBe('7.0000');
    expect(Money.parse({ input: '-0' }).toString()).toBe('0.0000');
    expect(Whole.parse({ input: '-12' }).toString()).toBe('-12');
  });

  test('a value past 2^53 keeps every digit', () => {
    const text = '9007199254740993.1234';

    expect(Money.parse({ input: text }).toString()).toBe(text);
    expect(Money.parse({ input: text }).units).toBe(90071992547409931234n);
  });

  test('a number, an exponent, spaces, separators and a bare dot are refused', () => {
    for (const input of ['1e3', ' 1', '1 ', '1,5', '.5', '5.', '', '-', '--1', '0x10', 'NaN']) {
      expect(
        refusal(() => {
          return Money.parse({ input });
        }),
      ).toContain('not a decimal');
    }

    expect(
      refusal(() => {
        return Money.parse({ input: 1.5 as never });
      }),
    ).toContain('not a decimal');
  });

  test('more decimals than digit are refused unless they are zeros or a rounding is passed', () => {
    expect(
      refusal(() => {
        return Numeric.define({ digit: 2, rounding: NumericRounding.DOWN }).parse({
          input: '1.005',
        });
      }),
    ).toContain('more than 2 decimals');

    const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.DOWN });

    expect(Cents.parse({ input: '1.500' }).toString()).toBe('1.50');
    expect(Cents.parse({ input: '1.005', rounding: NumericRounding.HALF_UP }).toString()).toBe(
      '1.01',
    );
    expect(Cents.parse({ input: '1.005', rounding: NumericRounding.DOWN }).toString()).toBe('1.00');
  });

  test('toJSON writes the text and toNumber is the explicit lossy exit', () => {
    const price = Money.parse({ input: '10.5' });

    expect(JSON.stringify({ price })).toBe('{"price":"10.5000"}');
    expect(price.toNumber()).toBe(10.5);
  });

  test('parse(toString(x)) is x for every unit count', () => {
    for (const units of [0n, 1n, -1n, 9999n, 10000n, -10001n, 12345678901234567890n]) {
      const value = Money.fromUnits({ units });

      expect(Money.parse({ input: value.toString() }).units).toBe(units);
    }
  });
});

describe('rounding modes on a tie and around it (digit 0 from digit 1)', () => {
  const One = Numeric.define({ digit: 1, rounding: NumericRounding.DOWN });

  const rounded = (input: string, rounding: string) => {
    return Whole.parse({ input: '0' })
      .add({ other: One.parse({ input }), rounding: rounding as never })
      .toString();
  };

  const table: Array<[string, Record<string, string>]> = [
    ['2.5', { 'half-up': '3', 'half-away-from-zero': '3', 'half-even': '2', down: '2', up: '3' }],
    ['3.5', { 'half-up': '4', 'half-away-from-zero': '4', 'half-even': '4', down: '3', up: '4' }],
    [
      '-2.5',
      { 'half-up': '-2', 'half-away-from-zero': '-3', 'half-even': '-2', down: '-2', up: '-3' },
    ],
    [
      '-3.5',
      { 'half-up': '-3', 'half-away-from-zero': '-4', 'half-even': '-4', down: '-3', up: '-4' },
    ],
    ['2.4', { 'half-up': '2', 'half-away-from-zero': '2', 'half-even': '2', down: '2', up: '3' }],
    ['2.6', { 'half-up': '3', 'half-away-from-zero': '3', 'half-even': '3', down: '2', up: '3' }],
    [
      '-2.4',
      { 'half-up': '-2', 'half-away-from-zero': '-2', 'half-even': '-2', down: '-2', up: '-3' },
    ],
    [
      '-2.6',
      { 'half-up': '-3', 'half-away-from-zero': '-3', 'half-even': '-3', down: '-2', up: '-3' },
    ],
    ['2.0', { 'half-up': '2', 'half-away-from-zero': '2', 'half-even': '2', down: '2', up: '2' }],
    ['0.5', { 'half-up': '1', 'half-away-from-zero': '1', 'half-even': '0', down: '0', up: '1' }],
    [
      '-0.5',
      { 'half-up': '0', 'half-away-from-zero': '-1', 'half-even': '0', down: '0', up: '-1' },
    ],
  ];

  for (const [input, expected] of table) {
    test(`${input}`, () => {
      const fieldEntries = Object.entries(expected);

      for (const [mode, answer] of fieldEntries) {
        expect(rounded(input, mode)).toBe(answer);
      }
    });
  }
});

describe('add, sub, neg, abs, sign', () => {
  test('add and sub are exact at the widest digit and round once to the left digit', () => {
    const a = Money.parse({ input: '0.1' });
    const b = Money.parse({ input: '0.2' });

    expect(a.add({ other: b }).toString()).toBe('0.3000');
    expect(a.sub({ other: b }).toString()).toBe('-0.1000');
  });

  test('operands of any digit are accepted; the result takes the left digit unless overridden', () => {
    const cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
    const left = cents.parse({ input: '1.00' });
    const right = Money.parse({ input: '0.0049' });
    const rightUp = Money.parse({ input: '0.0050' });

    expect(left.add({ other: right }).toString()).toBe('1.00');
    expect(left.add({ other: rightUp }).toString()).toBe('1.01');
    expect(left.add({ other: right, digit: 4 }).toString()).toBe('1.0049');
    expect(left.add({ other: rightUp, rounding: NumericRounding.DOWN }).toString()).toBe('1.00');
  });

  test('an override of the digit does not change the left operand', () => {
    const left = Money.parse({ input: '1' });

    left.add({ other: left, digit: 1 });

    expect(left.toString()).toBe('1.0000');
  });

  test('neg, abs and sign', () => {
    const value = Money.parse({ input: '-2.5' });

    expect(value.neg().toString()).toBe('2.5000');
    expect(value.abs().toString()).toBe('2.5000');
    expect(value.sign()).toBe(-1);
    expect(Money.parse({ input: '0' }).sign()).toBe(0);
    expect(Money.parse({ input: '0.0001' }).sign()).toBe(1);
  });

  test('a bad digit or rounding override is refused', () => {
    const value = Money.parse({ input: '1' });

    expect(
      refusal(() => {
        return value.add({ other: value, digit: -1 });
      }),
    ).toContain('digit');
    expect(
      refusal(() => {
        return value.add({ other: value, digit: 129 });
      }),
    ).toContain('digit');
    expect(value.add({ other: value, digit: 128 }).digit).toBe(128);
    expect(
      refusal(() => {
        return Money.sum({ values: [value], digit: 129 });
      }),
    ).toContain('digit');
    expect(
      refusal(() => {
        return value.add({ other: value, rounding: 'x' as never });
      }),
    ).toContain('rounding');
  });
});

describe('sum', () => {
  test('is the exact total, rounded once', () => {
    const values = ['0.1', '0.2', '0.3'].map((input) => {
      return Money.parse({ input });
    });

    expect(Money.sum({ values }).toString()).toBe('0.6000');
  });

  test('rounds once at the end, not once per term', () => {
    const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_UP });
    const values = ['0.004', '0.004', '0.004'].map((input) => {
      return Numeric.define({ digit: 3, rounding: NumericRounding.HALF_UP }).parse({ input });
    });

    expect(Cents.sum({ values }).toString()).toBe('0.01');
  });

  test('no values is zero at the digit, and a digit override applies', () => {
    expect(Money.sum({ values: [] }).toString()).toBe('0.0000');
    expect(Money.sum({ values: [Money.parse({ input: '1.5' })], digit: 1 }).toString()).toBe('1.5');
  });

  test('the order of the values does not change the total', () => {
    const values = ['3.3333', '-1.1111', '7', '0.0001'].map((input) => {
      return Money.parse({ input });
    });
    const reversed = [...values].reverse();

    expect(Money.sum({ values }).units).toBe(Money.sum({ values: reversed }).units);
  });
});

describe('compare, eq, min, max', () => {
  test('compare exactly across digits', () => {
    const cents = Numeric.define({ digit: 2, rounding: NumericRounding.DOWN });
    const a = cents.parse({ input: '1.10' });
    const b = Money.parse({ input: '1.1000' });
    const c = Money.parse({ input: '1.1001' });

    expect(a.compare({ other: b })).toBe(0);
    expect(a.eq({ other: b })).toBe(true);
    expect(a.compare({ other: c })).toBe(-1);
    expect(c.compare({ other: a })).toBe(1);
  });

  test('min and max answer one of the values, with its own digit', () => {
    const cents = Numeric.define({ digit: 2, rounding: NumericRounding.DOWN });
    const a = cents.parse({ input: '1.10' });
    const c = Money.parse({ input: '1.1001' });

    expect(a.min({ other: c })).toBe(a);
    expect(a.max({ other: c })).toBe(c);
    expect(a.max({ other: c }).toString()).toBe('1.1001');
  });
});

describe('mul', () => {
  test('is the exact product, rounded once to the left digit', () => {
    const a = Money.parse({ input: '1.2345' });
    const b = Money.parse({ input: '2.5' });

    expect(a.mul({ by: b }).toString()).toBe('3.0863');
    expect(a.mul({ by: b, rounding: NumericRounding.DOWN }).toString()).toBe('3.0862');
    expect(a.mul({ by: b, digit: 5 }).toString()).toBe('3.08625');
    expect(a.mul({ by: b, digit: 5 }).digit).toBe(5);
    expect(a.neg().mul({ by: b }).toString()).toBe('-3.0863');
    expect(a.neg().mul({ by: b, rounding: NumericRounding.HALF_UP }).toString()).toBe('-3.0862');
  });

  test('operands of any digit, up to 128 each', () => {
    const Wide = Numeric.define({ digit: 128, rounding: NumericRounding.HALF_EVEN });
    const half = Wide.parse({ input: '0.5' });

    expect(half.mul({ by: half }).toString()).toBe(`0.25${'0'.repeat(126)}`);
    expect(
      Whole.parse({ input: '3' })
        .mul({ by: Money.parse({ input: '0.5' }) })
        .toString(),
    ).toBe('2');
  });
});

describe('ratio', () => {
  test('this * num / den in one rounding', () => {
    const hundred = Money.parse({ input: '100' });
    const one = Whole.parse({ input: '1' });
    const two = Whole.parse({ input: '2' });
    const three = Whole.parse({ input: '3' });

    expect(hundred.ratio({ num: one, den: three }).toString()).toBe('33.3333');
    expect(hundred.ratio({ num: two, den: three }).toString()).toBe('66.6667');
    // Two roundings would give 3: 5 / 10 = 0.5 -> 1, then * 3.
    expect(
      Whole.parse({ input: '5' })
        .ratio({ num: three, den: Whole.parse({ input: '10' }) })
        .toString(),
    ).toBe('2');
  });

  test('a negative den flips the sign, a zero den throws', () => {
    const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });

    expect(
      Cents.parse({ input: '10' })
        .ratio({ num: Whole.parse({ input: '1' }), den: Whole.parse({ input: '-4' }) })
        .toString(),
    ).toBe('-2.50');
    expect(
      refusal(() => {
        return Cents.parse({ input: '0' }).ratio({
          num: Whole.parse({ input: '0' }),
          den: Cents.parse({ input: '0' }),
        });
      }),
    ).toContain('division by zero');
  });

  test('a percent and the tax inside a gross amount', () => {
    const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
    const hundredPercent = Whole.parse({ input: '100' });
    const one = Whole.parse({ input: '1' });

    expect(
      Cents.parse({ input: '250' })
        .ratio({ num: Money.parse({ input: '12.5' }), den: hundredPercent })
        .toString(),
    ).toBe('31.25');
    expect(
      Cents.parse({ input: '19.99' })
        .ratio({ num: Money.parse({ input: '7.5' }), den: hundredPercent })
        .toString(),
    ).toBe('1.50');
    expect(
      Cents.parse({ input: '19.99' })
        .ratio({
          num: Money.parse({ input: '7.5' }),
          den: hundredPercent,
          rounding: NumericRounding.DOWN,
        })
        .toString(),
    ).toBe('1.49');

    const gross = Cents.parse({ input: '100' });
    const rate = Cents.parse({ input: '0.08' });
    const tax = gross.ratio({ num: rate, den: one.add({ other: rate, digit: 2 }) });

    expect(tax.toString()).toBe('7.41');
    expect(gross.sub({ other: tax }).toString()).toBe('92.59');
    expect(
      Cents.parse({ input: '110' })
        .ratio({ num: Cents.parse({ input: '0.1' }), den: Cents.parse({ input: '1.1' }) })
        .toString(),
    ).toBe('10.00');
  });
});

describe('round', () => {
  test('rounds once to the named digit with the value rounding or the one passed', () => {
    expect(Money.parse({ input: '1.2345' }).round({ digit: 2 }).toString()).toBe('1.23');
    expect(Money.parse({ input: '1.2350' }).round({ digit: 2 }).toString()).toBe('1.24');
    expect(
      Money.parse({ input: '1.2250' })
        .round({ digit: 2, rounding: NumericRounding.HALF_EVEN })
        .toString(),
    ).toBe('1.22');
    expect(
      Money.parse({ input: '1.2350' })
        .round({ digit: 2, rounding: NumericRounding.HALF_EVEN })
        .toString(),
    ).toBe('1.24');
    expect(Money.parse({ input: '-1.2350' }).round({ digit: 2 }).toString()).toBe('-1.24');
    expect(Money.parse({ input: '1.2345' }).round({ digit: 6 }).toString()).toBe('1.234500');
    expect(Money.parse({ input: '1.2345' }).round({ digit: 2 }).digit).toBe(2);
    expect(
      refusal(() => {
        return Money.parse({ input: '1' }).round({ digit: -1 });
      }),
    ).toContain('digit');
  });
});

describe('roundToStep', () => {
  const Cents = Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO });
  const nickel = Cents.parse({ input: '0.05' });

  test('rounds to the nearest multiple of the step at the value digit', () => {
    expect(Cents.parse({ input: '12.37' }).roundToStep({ step: nickel }).toString()).toBe('12.35');
    expect(Cents.parse({ input: '12.38' }).roundToStep({ step: nickel }).toString()).toBe('12.40');
    expect(Cents.parse({ input: '-12.38' }).roundToStep({ step: nickel }).toString()).toBe(
      '-12.40',
    );
    expect(Money.parse({ input: '12.375' }).roundToStep({ step: nickel }).toString()).toBe(
      '12.4000',
    );
    expect(
      Money.parse({ input: '12.375' })
        .roundToStep({ step: nickel, rounding: NumericRounding.HALF_EVEN })
        .toString(),
    ).toBe('12.4000');
    expect(
      Money.parse({ input: '12.375' })
        .roundToStep({ step: nickel, rounding: NumericRounding.DOWN })
        .toString(),
    ).toBe('12.3500');
    expect(
      Cents.parse({ input: '12.5' })
        .roundToStep({ step: Whole.parse({ input: '1' }) })
        .toString(),
    ).toBe('13.00');
  });

  test('a step with zeros past the value digit is accepted', () => {
    const step = Numeric.define({ digit: 3, rounding: NumericRounding.DOWN }).parse({
      input: '0.050',
    });

    expect(Cents.parse({ input: '12.37' }).roundToStep({ step }).toString()).toBe('12.35');
  });

  test('a step not above zero, or finer than the value digit, is refused', () => {
    const value = Cents.parse({ input: '12.37' });
    const fine = Numeric.define({ digit: 3, rounding: NumericRounding.DOWN }).parse({
      input: '0.005',
    });

    const invalidSteps = [Cents.parse({ input: '0' }), Cents.parse({ input: '-0.05' }), fine];

    for (const step of invalidSteps) {
      expect(
        failureOf(() => {
          return value.roundToStep({ step });
        }).normalized.code,
      ).toBe('numeric.step_invalid');
    }
  });
});

describe('fromNumber', () => {
  test('reads the shortest decimal text of the number, rounded once with the definition rounding', () => {
    expect(Money.fromNumber({ input: 0.1 + 0.2 }).toString()).toBe('0.3000');
    expect(Money.fromNumber({ input: 1e21 }).toString()).toBe('1000000000000000000000.0000');
    expect(Money.fromNumber({ input: 1.5e-7 }).toString()).toBe('0.0000');
    expect(
      Numeric.define({ digit: 8, rounding: NumericRounding.DOWN })
        .fromNumber({ input: 1.5e-7 })
        .toString(),
    ).toBe('0.00000015');
    expect(Money.fromNumber({ input: 5e-324 }).toString()).toBe('0.0000');
    expect(Money.fromNumber({ input: -0 }).toString()).toBe('0.0000');
    expect(Money.fromNumber({ input: -1.23456 }).toString()).toBe('-1.2346');
    expect(
      Numeric.define({ digit: 2, rounding: NumericRounding.HALF_AWAY_FROM_ZERO })
        .fromNumber({ input: 123.456 })
        .toString(),
    ).toBe('123.46');
    expect(
      Numeric.define({ digit: 0, rounding: NumericRounding.HALF_EVEN })
        .fromNumber({ input: 2.5 })
        .toString(),
    ).toBe('2');
    expect(Whole.fromNumber({ input: -1.5e21 }).toString()).toBe('-1500000000000000000000');
  });

  test('NaN, Infinity and what is not a number are refused', () => {
    for (const input of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '1' as never,
      1n as never,
    ]) {
      expect(
        failureOf(() => {
          return Money.fromNumber({ input });
        }).normalized.code,
      ).toBe('numeric.number_invalid');
    }
  });
});
