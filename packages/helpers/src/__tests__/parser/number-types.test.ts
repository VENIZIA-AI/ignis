/** The return types are enforced by the type check, not by the runner. */

import { Parser } from '#src/modules/parser/index';
import { describe, expect, test } from 'bun:test';

/** True only for identical types: `any` is not equal to `number`. */
type TIsSame<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const check = <TExpected>() => {
  return <TActual>(
    actual: TActual,
    ..._mismatch: TIsSame<TActual, TExpected> extends true ? [] : [expected: TExpected]
  ) => {
    return actual;
  };
};

const asNumber = (): number => {
  return 1.4;
};

const asText = (): string => {
  return '1.4';
};

const asUnknown = (): unknown => {
  return 1.4;
};

const asAny = () => {
  return JSON.parse('1.4');
};

describe('Parser numbers: return types', () => {
  test('without orElse the answer is number, for every input', () => {
    const options: { input: unknown } = { input: 1 };

    const generic = <TValue>(input: TValue) => {
      return check<number>()(Parser.toNumber({ input }));
    };

    const answers = [
      check<number>()(Parser.toNumber({ input: asNumber() })),
      check<number>()(Parser.toNumber({ input: asText() })),
      check<number>()(Parser.toNumber({ input: asUnknown() })),
      check<number>()(Parser.toNumber({ input: asAny() })),
      check<number>()(Parser.toNumber({ input: asText(), orElse: undefined })),
      check<number>()(Parser.toNumber(options)),
      check<number>()(Parser.toInteger({ input: asAny() })),
      check<number>()(Parser.toFloat({ input: asAny(), digits: 1 })),
      check<number>()(Parser.toFloat({ input: asText(), digits: 1, orElse: undefined })),
      generic(2),
    ];

    expect(answers).toHaveLength(10);
  });

  test('with orElse the answer is number or what it returns', () => {
    const input = '1';
    const answers = [
      check<number>()(
        Parser.toNumber({
          input,
          orElse: () => {
            return 10;
          },
        }),
      ),
      check<number>()(
        Parser.toInteger({
          input,
          orElse: () => {
            return 10;
          },
        }),
      ),
      check<number>()(
        Parser.toNumber({
          input,
          orElse: ({ result }) => {
            throw result.error;
          },
        }),
      ),
      check<number>()(
        Parser.toNumber({
          input,
          orElse: ({ result }) => {
            if (result.isMissing) {
              return 3000;
            }

            throw result.error;
          },
        }),
      ),
    ];
    const other = [
      check<number | undefined>()(
        Parser.toNumber({
          input,
          orElse: () => {
            return undefined;
          },
        }),
      ),
      check<number | null>()(
        Parser.toInteger({
          input,
          orElse: () => {
            return null;
          },
        }),
      ),
      check<number | string>()(
        Parser.toFloat({
          input,
          digits: 1,
          orElse: () => {
            return asText();
          },
        }),
      ),
      check<number | Promise<number>>()(
        Parser.toNumber({
          input,
          orElse: async () => {
            return 1;
          },
        }),
      ),
    ];

    expect([answers.length, other.length]).toEqual([4, 4]);
  });

  test('a typed orElse function says what it gets and returns', () => {
    const orElse: Parser.TNumberOrElse<string> = ({ raw, result }) => {
      check<unknown>()(raw);
      check<boolean>()(result.isMissing);

      return result.error.message;
    };

    expect(check<number | string>()(Parser.toNumber({ input: '', orElse }))).toContain(
      '[toNumber]',
    );
  });

  test('an orElse that may be absent is refused', () => {
    const maybe: { orElse?: Parser.TNumberOrElse<string> } = {};
    // The line below fails the type check only; at run time an absent `orElse` reads as usual.

    // @ts-expect-error - pass a function, `undefined`, or choose between two calls
    expect(Parser.toNumber({ input: 1, orElse: maybe.orElse })).toBe(1);
  });

  test('toInteger and toFloat refuse an orElse that may be absent, too', () => {
    const maybe: { orElse?: Parser.TNumberOrElse<string> } = {};
    // The two refusals fail the type check only; at run time an absent `orElse` reads as usual.
    // @ts-expect-error - pass a function, `undefined`, or choose between two calls
    const whole = Parser.toInteger({ input: 1, orElse: maybe.orElse });
    // @ts-expect-error - pass a function, `undefined`, or choose between two calls
    const rounded = Parser.toFloat({ input: 1, digits: 1, orElse: maybe.orElse });

    expect([whole, rounded]).toHaveLength(2);
  });

  test('ReturnType and Parameters of toInteger and toFloat are the form without orElse', () => {
    const integer: TIsSame<ReturnType<typeof Parser.toInteger>, number> = true;
    const integerTaken: TIsSame<
      Parameters<typeof Parser.toInteger>,
      [opts: { input: unknown; orElse?: undefined }]
    > = true;
    const float: TIsSame<ReturnType<typeof Parser.toFloat>, number> = true;
    const floatTaken: TIsSame<
      Parameters<typeof Parser.toFloat>,
      [opts: { input: unknown; digits: number; orElse?: undefined }]
    > = true;

    expect([integer, integerTaken, float, floatTaken]).toEqual([true, true, true, true]);
  });

  test('passed uncalled, and through ReturnType and Parameters, it is the form without orElse', () => {
    const rows: { input: string }[] = [{ input: '1' }];
    const mapped = check<number[]>()(rows.map(Parser.toNumber));
    const loose: (opts: { input: unknown }) => number = Parser.toInteger;
    const returned: TIsSame<ReturnType<typeof Parser.toNumber>, number> = true;
    const taken: TIsSame<
      Parameters<typeof Parser.toNumber>,
      [opts: { input: unknown; orElse?: undefined }]
    > = true;

    expect([mapped, loose({ input: '2' }), returned, taken]).toEqual([[1], 2, true, true]);
  });
});
