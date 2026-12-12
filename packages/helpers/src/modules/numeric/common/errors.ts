import type { TErrorDefinition, TRegisterErrors } from '@venizia/ignis-inversion';
import { ErrorScopes } from '@venizia/ignis-inversion';
import { HTTP } from '@/common/constants';

/** Codes a caller branches on when a `Numeric` call refuses its input: the caller's fault, so every one is a 4xx. */
export const NumericErrors = {
  /** `digit` is not an integer from 0 to `Numeric.MAX_DIGIT`. */
  DIGIT_INVALID: {
    message: { text: 'The digit is not valid', code: 'numeric.digit_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `rounding` is not one of `NumericRounding`. */
  ROUNDING_INVALID: {
    message: { text: 'The rounding is not valid', code: 'numeric.rounding_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `parse` got something that is not a decimal written as text. */
  INPUT_INVALID: {
    message: { text: 'The input is not a decimal written as text', code: 'numeric.input_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `parse` got more decimals than the digit holds, and no `rounding` to drop them. */
  TOO_MANY_DECIMALS: {
    message: {
      text: 'The input has more decimals than the digit',
      code: 'numeric.too_many_decimals',
    },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `fromUnits` got something that is not a bigint. */
  UNITS_INVALID: {
    message: { text: 'The units are not a bigint', code: 'numeric.units_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  DIVISION_BY_ZERO: {
    message: { text: 'Division by zero', code: 'numeric.division_by_zero' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
} as const satisfies Record<string, TErrorDefinition>;

/** Augments inversion, not helpers: TS only treats this as an augmentation when the file imports that module. */
declare module '@venizia/ignis-inversion' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof NumericErrors> {}
}
