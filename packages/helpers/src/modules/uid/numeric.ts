import { HTTP } from '#src/common/constants/index';
import { BaseHelper } from '../base.ts';
import { getError } from '../error/index.ts';
import { DEFAULT_NUMERIC_LENGTH } from './common/constants.ts';
import { UIDRandom } from './common/random.ts';
import type { INumericUIDOptions } from './common/types.ts';

/**
 * Zero-padded numeric codes, uniformly distributed: `042917`. Use it for a code a human types - a
 * one-time password, an email verification code.
 *
 * Six digits is a million codes, so a code needs an expiry and an attempt limit; the digits alone
 * are not the defence. For a secret that is not typed, use `TokenUIDHelper`.
 *
 * `10 ** length` must be an integer up to `2 ** 48` (`length` 14 at most), the range one draw covers.
 */
export class NumericUIDHelper extends BaseHelper {
  private readonly length: number;
  private readonly max: number;

  constructor(opts?: INumericUIDOptions) {
    super({ scope: NumericUIDHelper.name });

    this.length = opts?.length ?? DEFAULT_NUMERIC_LENGTH;
    this.max = Math.pow(10, this.length);

    if (!UIDRandom.isValidMax({ max: this.max })) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${NumericUIDHelper.name}] Invalid length | 10 ** length must be an integer from 1 to ${UIDRandom.MAX_BELOW} | length: ${this.length}`,
      });
    }
  }

  nextId(): string {
    return UIDRandom.below({ max: this.max }).toString().padStart(this.length, '0');
  }
}
