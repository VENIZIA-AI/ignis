import type { TErrorDefinition, TRegisterErrors } from '@venizia/ignis-inversion';
import { ErrorScopes } from '@venizia/ignis-inversion';
import { HTTP } from '#src/common/constants/index';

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
  /** A division by zero: `ratio` with a zero `den`. */
  DIVISION_BY_ZERO: {
    message: { text: 'Division by zero', code: 'numeric.division_by_zero' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `fromNumber` got something that is not a finite number: `NaN`, `Infinity` or another type. */
  NUMBER_INVALID: {
    message: { text: 'The input is not a finite number', code: 'numeric.number_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** A `step` is not above zero, or it has more decimals than the value it rounds. */
  STEP_INVALID: {
    message: { text: 'The step is not valid', code: 'numeric.step_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `allocate` got a `tie` that is not one of `NumericAllocationTie`. */
  TIE_INVALID: {
    message: { text: 'The tie is not valid', code: 'numeric.tie_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `allocate` got a negative weight. */
  WEIGHT_INVALID: {
    message: { text: 'A weight is negative', code: 'numeric.weight_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `allocate` got a total that is not zero and no weight above zero to share it by. */
  NO_WEIGHT: {
    message: { text: 'No weight is above zero', code: 'numeric.no_weight' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `settle` got a negative part. */
  AMOUNT_INVALID: {
    message: { text: 'A part is negative', code: 'numeric.amount_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `settle` got a `start` that is not one value per part, each zero or above and a multiple of the step. */
  START_INVALID: {
    message: { text: 'The start is not valid', code: 'numeric.start_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
  /** `settle` got a target that is negative or not a multiple of the step, or one the parts cannot reach. */
  TARGET_INVALID: {
    message: { text: 'The target is not valid', code: 'numeric.target_invalid' },
    statusCode: HTTP.ResultCodes.RS_4.BadRequest,
    category: ErrorScopes.VALIDATION,
  },
} as const satisfies Record<string, TErrorDefinition>;

/** Augments inversion, not helpers: TS only treats this as an augmentation when the file imports that module. */
declare module '@venizia/ignis-inversion' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof NumericErrors> {}
}
