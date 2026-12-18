import { Parser } from '#src/modules/parser/index';
import { Defaults } from '#src/common/constants/index';

/** Not re-exported from `common/index.ts` - keeps these off the `/winston` sub-path surface. */
export const LOGGER_PREFIX = Defaults.APPLICATION_NAME;

export const LOGGER_FORMAT =
  Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FORMAT }) ?? 'text';

export const LOGGER_FILE_FREQUENCY =
  Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FILE_FREQUENCY }) ?? '1h';

export const LOGGER_FILE_MAX_SIZE =
  Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FILE_MAX_SIZE }) ?? '100m';

export const LOGGER_FILE_MAX_FILES =
  Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FILE_MAX_FILES }) ?? '5d';

export const LOGGER_FILE_DATE_PATTERN =
  Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FILE_DATE_PATTERN }) ?? 'YYYYMMDD_HH';
