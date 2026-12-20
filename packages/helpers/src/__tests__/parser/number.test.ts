import { Parser } from '#src/modules/parser/index';
import { round } from '#src/modules/parser/round';
import { describe, expect, test } from 'bun:test';

/** What the old `toInt` and `toFloat` answered `0` for. */
const REFUSED: ReadonlyArray<{ title: string; input: unknown }> = [
  { title: 'false', input: false },
  { title: 'true', input: true },
  { title: 'an object', input: {} },
  { title: 'an array', input: [1.5] },
  { title: 'a date', input: new Date(0) },
  {
    title: 'an object with valueOf',
    input: {
      valueOf: () => {
        return 7;
      },
    },
  },
  { title: 'a boxed number', input: Object(5) },
  { title: 'hex text', input: '0x10' },
  { title: 'separators', input: '1_000' },
  { title: 'a thousands comma', input: '1,000' },
  { title: 'Infinity text', input: 'Infinity' },
  { title: 'NaN', input: Number.NaN },
  { title: 'a bigint', input: 10n },
  { title: 'garbage', input: 'abc' },
];

const CALLS = [
  {
    name: 'toNumber',
    call: (input: unknown) => {
      return Parser.toNumber({ input });
    },
  },
  {
    name: 'toInteger',
    call: (input: unknown) => {
      return Parser.toInteger({ input });
    },
  },
  {
    name: 'toFloat',
    call: (input: unknown) => {
      return Parser.toFloat({ input, digits: 2 });
    },
  },
];

describe('Parser numbers', () => {
  for (const { name, call } of CALLS) {
    test(`${name}: nothing set throws, naming itself`, () => {
      for (const input of [undefined, null, '', '   ', '\t\n']) {
        expect(() => {
          return call(input);
        }).toThrow(`[${name}]`);
      }
    });

    for (const { title, input } of REFUSED) {
      test(`${name}: refuses ${title}, naming itself`, () => {
        expect(() => {
          return call(input);
        }).toThrow(`[${name}]`);
      });
    }
  }

  test('reads decimal text', () => {
    const answers = ['1e3', '+5', ' 12.5 ', '5.'].map((input) => {
      return Parser.toNumber({ input });
    });

    expect(answers).toEqual([1000, 5, 12.5, 5]);
  });

  for (const { input, integer } of [
    { input: 2.5, integer: 3 },
    { input: -2.5, integer: -2 },
    { input: '3.7', integer: 4 },
    { input: '-0.5', integer: 0 },
    { input: -0.4, integer: 0 },
  ]) {
    test(`toInteger(${JSON.stringify(input)}) is toFloat at 0 digits`, () => {
      expect(Parser.toInteger({ input })).toBe(integer);
      expect(Parser.toFloat({ input, digits: 0 })).toBe(integer);
    });
  }

  for (const digits of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    test(`toFloat refuses digits ${digits}, naming the option`, () => {
      expect(() => {
        return Parser.toFloat({ input: 1, digits });
      }).toThrow('[toFloat] digits');
    });
  }

  const LARGE = [
    1e21,
    1e300,
    Number.MAX_VALUE,
    9_007_199_254_740_992,
    4_503_599_627_370_495.5,
    5e-324,
  ];

  for (const digits of [0, 15, 20, 100, 400]) {
    test(`round at ${digits} digits stays finite, stable and positive at zero`, () => {
      const probeValues = [
        ...LARGE,
        ...LARGE.map((large) => {
          return -large;
        }),
        0,
        -0,
      ];

      for (const value of probeValues) {
        const once = round({ value, digits });

        expect(Number.isFinite(once)).toBe(true);
        expect(Object.is(once, -0)).toBe(false);
        expect(round({ value: once, digits })).toBe(once);
      }
    });
  }

  test('a value with nothing left to round is returned as it is', () => {
    const answers = [
      Parser.toFloat({ input: 1e300, digits: 9 }),
      Parser.toFloat({ input: Number.MAX_VALUE, digits: 1 }),
      Parser.toFloat({ input: 9_007_199_254_740_992, digits: 23 }),
      Parser.toFloat({ input: 4_503_599_627_370_495.5, digits: 20 }),
    ];

    expect(answers).toEqual([
      1e300,
      Number.MAX_VALUE,
      9_007_199_254_740_992,
      4_503_599_627_370_495.5,
    ]);
  });
});

describe('Parser numbers, the limits', () => {
  test('a value with no digit left to round is returned as it is', () => {
    expect(Parser.toFloat({ input: 4_503_599_627_370_495.5, digits: 1 })).toBe(
      4_503_599_627_370_495.5,
    );
  });

  test('text too large for a number is refused', () => {
    for (const { call } of CALLS) {
      expect(() => {
        return call('1e400');
      }).toThrow('is not a number');
    }
  });
});
