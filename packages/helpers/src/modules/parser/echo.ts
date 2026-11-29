import { EchoUtility } from '@/utilities/echo.utility';

/** The longest piece of a rejected value an error message echoes: a long value would flood a log line. */
const ECHO_LIMIT = 40;
const ECHO_ELLIPSIS = '...';

/**
 * A rejected value for an error message: a number as `String` writes it (`NaN`, `Infinity`; JSON would write
 * `null`), a string quoted and escaped, anything else as `EchoUtility.toSafeEcho` writes it. Longer than
 * `ECHO_LIMIT` characters, it is cut and ends with an ellipsis.
 */
export const toRejectedEcho = (opts: { value: unknown }): string => {
  const { value } = opts;

  if (typeof value === 'string') {
    let kept = '';
    let count = 0;

    for (const character of value) {
      if (count === ECHO_LIMIT) {
        return `${EchoUtility.toSafeEcho({ value: kept }).slice(0, -1)}${ECHO_ELLIPSIS}"`;
      }

      kept += character;
      count += 1;
    }

    return EchoUtility.toSafeEcho({ value: kept });
  }

  const echoed = typeof value === 'number' ? String(value) : EchoUtility.toSafeEcho({ value });

  return echoed.length > ECHO_LIMIT ? `${echoed.slice(0, ECHO_LIMIT)}${ECHO_ELLIPSIS}` : echoed;
};
