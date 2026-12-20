import { ErrorLogLevels, type TErrorLogLevel } from '#src/modules/error/index';
import { LogLevels } from '#src/modules/logger/common/index';
import type { TLogLevel } from '#src/modules/logger/common/index';
import { describe, expect, test } from 'bun:test';

/** Resolves to `true` only while the unions are mutually assignable, to `never` on any drift. */
type TAssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

describe('error log level', () => {
  test('TErrorLogLevel and TLogLevel stay identical', () => {
    // Assigning `true` compiles only while the unions match; a drift makes the type `never`.
    const errorMatchesLog: TAssertEqual<TLogLevel, TErrorLogLevel> = true;
    const logMatchesError: TAssertEqual<TErrorLogLevel, TLogLevel> = true;

    expect(errorMatchesLog).toBe(true);
    expect(logMatchesError).toBe(true);
  });

  test('ErrorLogLevels and LogLevels hold the same values', () => {
    expect([...ErrorLogLevels.SCHEME_SET].sort()).toEqual([...LogLevels.SCHEME_SET].sort());
  });

  test('every TErrorLogLevel value is a valid LogLevels member', () => {
    const values: Array<TErrorLogLevel> = ['error', 'emerg', 'warn', 'info', 'debug'];

    for (const value of values) {
      expect(LogLevels.isValid(value)).toBe(true);
    }
  });
});
