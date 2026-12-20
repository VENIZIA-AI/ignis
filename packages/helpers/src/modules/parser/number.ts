import { type ApplicationError, getError } from '#src/modules/error/index';
import { toRejectedEcho } from './echo.ts';
import { round } from './round.ts';

/** A decimal number as text: optional sign, digits with an optional fraction (`5.`, `.5`), an optional exponent. The fraction is one optional group, so a long run of digits that ends in a letter fails in linear time. Hex, octal, separators, `Infinity` and `NaN` are not numbers here. */
const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** The number a value holds, else `undefined`: nothing was set, or what was set is not a number. */
const readNumber = (opts: { input: unknown }): number | undefined => {
  const { input } = opts;

  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : undefined;
  }

  const trimmed = typeof input === 'string' ? input.trim() : '';

  if (!DECIMAL_NUMBER.test(trimmed)) {
    return undefined;
  }

  const parsed = Number(trimmed);

  return Number.isFinite(parsed) ? parsed : undefined;
};

/**
 * What a number function runs for a value that holds no number; its answer is the function's answer, as it is.
 *
 * - `raw` is the input as it was passed.
 * - `result.isMissing` is true for `undefined`, `null` and a blank string; false for a value that is set and bad.
 * - `result.error` is the `ApplicationError` the function throws without an `orElse`.
 *
 * Do not log `raw`, and do not answer a client with it or with `result.error`, whose message quotes part of it.
 */
export type TNumberOrElse<TFallback> = (opts: {
  raw: unknown;
  result: { isMissing: boolean; error: ApplicationError };
}) => TFallback;

/** The one answer for a value that holds no number: `orElse`'s, else a throw. `scope` names the function called. */
const refuseNumber = <TFallback>(opts: {
  input: unknown;
  scope: string;
  orElse?: TNumberOrElse<TFallback>;
}): TFallback => {
  const { input, scope, orElse } = opts;
  const error = getError({
    message: `[${scope}] ${toRejectedEcho({ value: input })} is not a number`,
  });

  if (!orElse) {
    throw error;
  }

  const isMissing =
    input === undefined || input === null || (typeof input === 'string' && input.trim() === '');

  return orElse({ raw: input, result: { isMissing, error } });
};

/**
 * Reads a number from a value that must hold one.
 *
 * - A finite number answers itself. A decimal number as text answers its value. Surrounding whitespace is
 *   allowed (`' 12 '` is `12`), so is an exponent (`'1e3'` is `1000`), a sign (`'-5'`) and a fraction
 *   (`'.5'`, `'5.'`).
 * - A missing value (`undefined`, `null`, a blank string) and a bad one (`'abc'`, `'12px'`, `'0x10'`,
 *   `'1,000'`, `'Infinity'`, a number that is not finite, a boolean, an object) throw, unless `orElse` is
 *   given: then the answer is what it returns (see {@link TNumberOrElse}).
 * - An `orElse` that answers a default also hides a bad value: check `result.isMissing` and throw
 *   `result.error` otherwise.
 *
 * @throws ApplicationError `[toNumber] <the value> is not a number`; the value is echoed escaped and cut at 40
 * characters. Do not log that value or answer a client with the error.
 * @example
 * ```ts
 * AppEnvs.get(KEY, {
 *   transform: (raw) => Parser.toNumber({ input: raw }),
 *   defaultValue: 6379,
 * });
 * ```
 */
// The form with `orElse` comes first: `ReturnType`, `Parameters` and a function passed uncalled read the last
// one. An `orElse` that may be `undefined` matches neither. Limit: options passed uncalled, declared with a
// narrower type or spread from an untyped record can carry an `orElse` the type does not show, and the answer is
// then typed `number`. The same holds for all three.
export function toNumber<TFallback>(opts: {
  input: unknown;
  orElse: TNumberOrElse<TFallback>;
}): number | TFallback;

export function toNumber(opts: { input: unknown; orElse?: undefined }): number;

export function toNumber<TFallback>(opts: {
  input: unknown;
  orElse?: TNumberOrElse<TFallback>;
}): number | TFallback {
  return readNumber(opts) ?? refuseNumber({ ...opts, scope: 'toNumber' });
}

/**
 * {@link toNumber} rounded to a whole number, a half going up (`2.5` is `3`, `-2.5` is `-2`). PostgreSQL rounds a half
 * away from zero, so the two differ on a negative half. What `orElse` returns is not rounded.
 *
 * A number of 16 or 17 significant digits can differ in its last digit.
 *
 * @throws ApplicationError for what `toNumber` refuses, when no `orElse` is given.
 */
export function toInteger<TFallback>(opts: {
  input: unknown;
  orElse: TNumberOrElse<TFallback>;
}): number | TFallback;

export function toInteger(opts: { input: unknown; orElse?: undefined }): number;

export function toInteger<TFallback>(opts: {
  input: unknown;
  orElse?: TNumberOrElse<TFallback>;
}): number | TFallback {
  const value = readNumber(opts);

  return value === undefined
    ? refuseNumber({ ...opts, scope: 'toInteger' })
    : round({ value, digits: 0 });
}

/**
 * {@link toNumber} rounded to `digits` decimals, a half going up (`1.00005` at 4 is `1.0001`, `-1.00005` is `-1`).
 * A number of 16 or 17 significant digits can differ in its last digit. What `orElse` returns is not rounded.
 *
 * @throws ApplicationError for `digits` that is not a non-negative integer, with or without `orElse`; and for
 * what `toNumber` refuses, when no `orElse` is given.
 */
export function toFloat<TFallback>(opts: {
  input: unknown;
  digits: number;
  orElse: TNumberOrElse<TFallback>;
}): number | TFallback;

export function toFloat(opts: { input: unknown; digits: number; orElse?: undefined }): number;

export function toFloat<TFallback>(opts: {
  input: unknown;
  digits: number;
  orElse?: TNumberOrElse<TFallback>;
}): number | TFallback {
  const { digits } = opts;

  if (!Number.isInteger(digits) || digits < 0) {
    throw getError({
      message: `[toFloat] digits must be a non-negative integer | value: ${toRejectedEcho({ value: digits })}`,
    });
  }

  const value = readNumber(opts);

  return value === undefined
    ? refuseNumber({ ...opts, scope: 'toFloat' })
    : round({ value, digits });
}
