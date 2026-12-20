import { ApplicationError, getError, Parser as CoreParser } from '#src/core';
import { Parser as RootParser } from '#src/index';
import { Parser } from '#src/modules/parser/index';
import { describe, expect, mock, test } from 'bun:test';

const CALLS = [
  { name: 'toNumber', call: Parser.toNumber },
  { name: 'toInteger', call: Parser.toInteger },
  {
    name: 'toFloat',
    call: <TFallback>(opts: { input: unknown; orElse: Parser.TNumberOrElse<TFallback> }) => {
      return Parser.toFloat({ ...opts, digits: 2 });
    },
  },
];

const MISSING: unknown[] = [undefined, null, '', '   ', '\t\n'];

const BAD: unknown[] = ['abc', '1,000', Number.NaN, Number.POSITIVE_INFINITY, {}, 10n, true];

const thrownBy = (task: () => unknown): unknown => {
  try {
    task();
  } catch (error) {
    return error;
  }

  throw getError({ message: 'expected a throw' });
};

/** An `orElse` that keeps what it got. */
const recorder = () => {
  const seen: Array<{ raw: unknown; isMissing: boolean; error: unknown }> = [];

  const orElse: Parser.TNumberOrElse<string> = ({ raw, result }) => {
    seen.push({ raw, isMissing: result.isMissing, error: result.error });

    return 'fallback';
  };

  return { seen, orElse };
};

for (const { name, call } of CALLS) {
  describe(`${name}: orElse`, () => {
    for (const [isMissing, inputs] of [
      [true, MISSING],
      [false, BAD],
    ] as const) {
      test(`runs once for each ${isMissing ? 'missing' : 'bad'} value, with it and the error`, () => {
        for (const input of inputs) {
          const { seen, orElse } = recorder();

          expect(call({ input, orElse })).toBe('fallback');
          expect(seen).toHaveLength(1);
          expect(Object.is(seen[0].raw, input)).toBe(true);
          expect(seen[0].isMissing).toBe(isMissing);
          expect(ApplicationError.isApplicationError(seen[0].error)).toBe(true);
          expect(String(seen[0].error)).toContain(`[${name}]`);
        }
      });
    }

    test('the error it gets is the one that is thrown without it, and rethrowing keeps it', () => {
      for (const input of [...MISSING, ...BAD]) {
        let given: unknown;
        const thrown = thrownBy(() => {
          return call({
            input,
            orElse: ({ result }) => {
              given = result.error;
              throw result.error;
            },
          });
        });
        const plain = thrownBy(() => {
          return Parser.toNumber({ input });
        });

        expect(thrown).toBe(given);
        expect(ApplicationError.isApplicationError(plain)).toBe(true);
        expect(String(thrown).replace(name, 'toNumber')).toBe(String(plain));
      }
    });

    test('a good value never runs it', () => {
      const orElse = mock(() => {
        return 'fallback';
      });
      const answers = [0, 12, -3, '7', ' 8 '].map((input) => {
        return call({ input, orElse });
      });

      expect(answers).toEqual([0, 12, -3, 7, 8]);
      expect(orElse).toHaveBeenCalledTimes(0);
    });

    test('what it returns is handed back as it is', () => {
      const promise = Promise.resolve(1.23456);

      for (const value of [undefined, null, Number.NaN, 1.23456, 'text', promise]) {
        expect(
          Object.is(
            call({
              input: 'abc',
              orElse: () => {
                return value;
              },
            }),
            value,
          ),
        ).toBe(true);
      }
    });

    test('what it throws goes out unchanged', () => {
      const own = new TypeError('own');

      expect(
        thrownBy(() => {
          return call({
            input: '',
            orElse: () => {
              throw own;
            },
          });
        }),
      ).toBe(own);
    });
  });
}

describe('Parser numbers without orElse', () => {
  test('a missing or bad value throws an ApplicationError, through each public entry', () => {
    for (const parser of [Parser, RootParser, CoreParser]) {
      for (const input of [...MISSING, ...BAD]) {
        for (const task of [
          () => {
            return parser.toNumber({ input });
          },
          () => {
            return parser.toInteger({ input });
          },
          () => {
            return parser.toFloat({ input, digits: 2 });
          },
          () => {
            return parser.toNumber({ input, orElse: undefined });
          },
        ]) {
          expect(ApplicationError.isApplicationError(thrownBy(task))).toBe(true);
        }
      }
    }
  });

  test('zero and negative zero are values', () => {
    expect(Object.is(Parser.toNumber({ input: -0 }), -0)).toBe(true);
    expect(Parser.toNumber({ input: '0' })).toBe(0);
  });

  test('bad digits throw before anything else, and never reach orElse', () => {
    const orElse = mock(() => {
      return 'fallback';
    });

    for (const input of [1, undefined, '', 'abc']) {
      for (const digits of [-1, 1.5, Number.NaN]) {
        expect(() => {
          return Parser.toFloat({ input, digits, orElse });
        }).toThrow('[toFloat] digits');
        expect(() => {
          return Parser.toFloat({ input, digits });
        }).toThrow('[toFloat] digits');
      }
    }

    expect(orElse).toHaveBeenCalledTimes(0);
  });
});
