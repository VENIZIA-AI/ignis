import { ConstClass } from '#src/common/const-class';
import { TrueWords } from '#src/common/true-words';
import { type TConstValue } from '#src/common/types/index';
import { Environment } from '#src/modules/env/index';
import { LoggerDebugGate } from '#src/modules/logger/common/debug-gate';
import { LogLevels, type TLogLevel } from './types.ts';

// -------------------------------------------------------------
/** Output shapes of a log line. `isValid` narrows a string to `TLoggerFormat`. */
export class LoggerFormats extends ConstClass {
  static readonly JSON = 'json';
  static readonly TEXT = 'text';
}

/** One of the `LoggerFormats` values. */
export type TLoggerFormat = TConstValue<typeof LoggerFormats>;

// -------------------------------------------------------------
/** Resolves logger settings (level, color) from configured values and the environment. */
export class LoggerConfig {
  /** The logger's own level, below which a line never reaches ANY transport. Defaults to `debug` - level gating belongs to the wrapper and each transport, and a stricter default here would silently drop lines the wrapper already let through. */
  static resolveLevel(opts: { configured?: string }): TLogLevel {
    const { configured } = opts;

    if (!configured || configured.trim() === '') {
      return LogLevels.DEBUG;
    }

    const normalized = configured.trim().toLowerCase();

    if (!LogLevels.isValid(normalized)) {
      // console, not Logger: the logger is being built - routing this warning through it would re-enter the very pipeline that is not configured yet.
      console.warn(
        '[resolveLoggerLevel] Invalid logger level | value: %s | valids: %s | fallback: %s',
        configured,
        [...LogLevels.SCHEME_SET],
        LogLevels.DEBUG,
      );

      return LogLevels.DEBUG;
    }

    return normalized;
  }

  /**
   * Whether log lines may carry ANSI color, resolved at CALL time. First match wins:
   *
   * 1. `APP_ENV_LOGGER_COLOR` - an explicit yes or no from the operator, in the words `Parser.toBoolean` reads.
   * 2. `NO_COLOR`, set to anything non-empty - the no-color.org convention.
   * 3. `NODE_ENV` outside {@link Environment.DEVELOPMENT_ENVS} - production, staging, uat and any
   *    unrecognized name. Fail-closed, the same boundary the error sanitizer draws: colors are a
   *    terminal affordance, and in a deployed environment the same bytes land in a file or an
   *    aggregator as escape noise every grep then has to strip.
   *
   * `undefined` means the framework has no opinion, so a provider that detects a terminal itself
   * keeps deciding - which is why the pino path forwards nothing in that case.
   */
  static resolveColorize(opts?: {
    configured?: string;
    environment?: string;
  }): boolean | undefined {
    const configured = opts?.configured ?? process.env.APP_ENV_LOGGER_COLOR;

    // A value that is no boolean word counts as unset: a logger never throws over its own setting.
    const text = configured?.trim() ?? '';

    if (TrueWords.PATTERN.test(text)) {
      return true;
    }

    if (text !== '' && LoggerDebugGate.FALSE_WORDS.test(text)) {
      return false;
    }

    const noColor = process.env.NO_COLOR;

    if (noColor !== undefined && noColor !== '') {
      return false;
    }

    const environment = opts?.environment ?? Environment.current;

    if (!Environment.DEVELOPMENT_ENVS.has(environment)) {
      return false;
    }

    return undefined;
  }
}
