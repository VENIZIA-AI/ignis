import { TrueWords } from '#src/common/true-words';
import { getError } from '#src/modules/error/index';
import { LoggerDebugGate } from '#src/modules/logger/common/debug-gate';
import { toRejectedEcho } from './echo.ts';

/**
 * Reads a boolean setting with the words of `z.stringbool()`, trimmed and in any case: `true`, `1`, `yes`, `on`,
 * `y`, `enabled` are `true`; `false`, `0`, `no`, `off`, `n`, `disabled` are `false`. A boolean is itself, the numbers
 * `1` and `0` read like their text, and `null`, `undefined` and a blank string are `false`.
 *
 * @param opts.name - The setting or field the value is read from; only the error message uses it.
 * @throws A 400 error for anything else, another number and `NaN` included.
 */
export const toBoolean = (opts: { input: unknown; name?: string }): boolean => {
  const { input, name } = opts;

  if (typeof input === 'boolean') {
    return input;
  }

  if (input === null || input === undefined) {
    return false;
  }

  if (typeof input === 'string' || typeof input === 'number') {
    const text = String(input);

    if (LoggerDebugGate.FALSE_WORDS.test(text)) {
      return false;
    }

    if (TrueWords.PATTERN.test(text)) {
      return true;
    }
  }

  throw getError({
    message: `[toBoolean] ${name === undefined ? '' : `${name}: `}${toRejectedEcho({ value: input })} is not a boolean`,
  });
};
