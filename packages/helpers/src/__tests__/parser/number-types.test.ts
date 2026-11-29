/** The return types are enforced by the type check, not by the runner. */

import { Parser } from '@/modules/parser';
import { describe, expect, test } from 'bun:test';

/** True only for identical types: `any` is not equal to `number`. */
type TIsSame<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const check = <TExpected>() => {
  return <TActual>(
    actual: TActual,
    ..._mismatch: TIsSame<TActual, TExpected> extends true ? [] : [expected: TExpected]
  ) => actual;
};

const asNumber = (): number => 1.4;
const asText = (): string => '1.4';
const asUnknown = (): unknown => 1.4;
const asAny = () => JSON.parse('1.4');

describe('Parser numbers: return types', () => {
  test('without orElse the answer is number, for every input', () => {
    const options: { input: unknown } = { input: 1 };
    const generic = <TValue>(input: TValue) => check<number>()(Parser.toNumber({ input }));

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
      check<number>()(Parser.toNumber({ input, orElse: () => 10 })),
      check<number>()(Parser.toInteger({ input, orElse: () => 10 })),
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
      check<number | undefined>()(Parser.toNumber({ input, orElse: () => undefined })),
      check<number | null>()(Parser.toInteger({ input, orElse: () => null })),
      check<number | string>()(Parser.toFloat({ input, digits: 1, orElse: () => asText() })),
      check<number | Promise<number>>()(Parser.toNumber({ input, orElse: async () => 1 })),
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

  test('an orElse that may be absent is refused, so no answer is typed as number alone', () => {
    const maybe: { orElse?: Parser.TNumberOrElse<string> } = {};
    // The line below fails the type check only; at run time an absent `orElse` reads as usual.

    // @ts-expect-error - pass a function, `undefined`, or choose between two calls
    expect(Parser.toNumber({ input: 1, orElse: maybe.orElse })).toBe(1);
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
