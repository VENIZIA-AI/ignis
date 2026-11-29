import { getError } from '@/modules/error';
import { toRejectedEcho } from './echo';
import { round } from './round';

/** A decimal number as text: optional sign, digits with an optional fraction (`5.`, `.5`), an optional exponent. The fraction is one optional group, so a long run of digits that ends in a letter fails in linear time. Hex, octal, separators, `Infinity` and `NaN` are not numbers here. */
const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** The one read behind the three number functions; `scope` names the function that was called, for its error. */
const readNumber = (opts: { input: unknown; scope: string }): number | undefined => {
  const { input, scope } = opts;

  if (input === undefined || input === null) {
    return undefined;
  }

  if (typeof input === 'number' && Number.isFinite(input)) {
    return input;
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();

    if (trimmed === '') {
      return undefined;
    }

    if (DECIMAL_NUMBER.test(trimmed)) {
      const parsed = Number(trimmed);

      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }

  throw getError({ message: `[${scope}] ${toRejectedEcho({ value: input })} is not a number` });
};

/**
 * Reads a number from a value that should hold one, and refuses anything else.
 *
 * - `undefined`, `null` and a blank string answer `undefined`: nothing was set, so a `defaultValue` applies.
 * - A decimal number as text answers its value. Surrounding whitespace is allowed (`' 12 '` is `12`), so is
 *   an exponent (`'1e3'` is `1000`), a sign (`'-5'`) and a fraction (`'.5'`, `'5.'`).
 * - Anything else throws: `'abc'`, `'12px'`, `'0x10'`, `'1,000'`, `'Infinity'`, `'NaN'`, a boolean or an object.
 *   A number that is not finite throws too; a finite number answers itself.
 *
 * @throws ApplicationError `[toNumber] <the value> is not a number`; the value is echoed escaped and cut at 40 characters.
 * @example
 * ```ts
 * AppEnvs.get(KEY, {
 *   transform: (raw) => Parser.toNumber({ input: raw }),
 *   defaultValue: 6379,
 * });
 * ```
 */
export const toNumber = (opts: { input: unknown }): number | undefined => {
  return readNumber({ input: opts.input, scope: 'toNumber' });
};

/**
 * {@link toNumber} rounded to a whole number, a half going up (`2.5` is `3`, `-2.5` is `-2`). PostgreSQL rounds a half
 * away from zero, so the two differ on a negative half.
 *
 * A number of 16 or 17 significant digits can differ in its last digit.
 *
 * @throws ApplicationError for what `toNumber` refuses.
 */
export const toInteger = (opts: { input: unknown }): number | undefined => {
  const value = readNumber({ input: opts.input, scope: 'toInteger' });

  return value === undefined ? undefined : round({ value, digits: 0 });
};

/**
 * {@link toNumber} rounded to `digits` decimals, a half going up (`1.00005` at 4 is `1.0001`, `-1.00005` is `-1`).
 * A number of 16 or 17 significant digits can differ in its last digit.
 *
 * @throws ApplicationError for what `toNumber` refuses, and for `digits` that is not a non-negative integer.
 */
export const toFloat = (opts: { input: unknown; digits: number }): number | undefined => {
  const { input, digits } = opts;

  if (!Number.isInteger(digits) || digits < 0) {
    throw getError({
      message: `[toFloat] digits must be a non-negative integer | value: ${toRejectedEcho({ value: digits })}`,
    });
  }

  const value = readNumber({ input, scope: 'toFloat' });

  return value === undefined ? undefined : round({ value, digits });
};
