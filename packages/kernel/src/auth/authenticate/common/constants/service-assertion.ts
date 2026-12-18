import type { IDuration } from '@venizia/ignis-helpers/common';
import { DurationUnits } from '@venizia/ignis-helpers/common';

/**
 * Wire-level constants of the service assertion. Fixed rather than configurable: both ends of a
 * call must agree on them, and a knob here would let two services disagree silently.
 */
export class ServiceAssertion {
  /** Its own header, so the end user's token keeps `Authorization` on the same request. */
  static readonly HEADER = 'x-service-assertion';

  /** The JWS `typ`. What stops a user token being replayed as an assertion when one JWKS serves both. */
  static readonly TYP = 'svc+jwt';

  static readonly ALGORITHM = 'EdDSA';

  static readonly DEFAULT_REST_PATH = '/svc-certs';
  /** How long a minted assertion stays valid. */
  static readonly DEFAULT_SIGN_LIFETIME: IDuration = { value: 60, unit: DurationUnits.SECOND };

  /** The oldest assertion a callee accepts, measured from `iat`. Its own decision, not the caller's. */
  static readonly DEFAULT_ACCEPT_MAX_AGE: IDuration = { value: 60, unit: DurationUnits.SECOND };
  static readonly DEFAULT_CLOCK_TOLERANCE: IDuration = { value: 5, unit: DurationUnits.SECOND };

  /** Resolves the accepted age for one caller: its own override, then the service default. */
  static resolveAcceptMaxAge(opts: {
    callerOverride?: IDuration;
    serviceDefault?: IDuration;
  }): IDuration {
    return opts.callerOverride ?? opts.serviceDefault ?? ServiceAssertion.DEFAULT_ACCEPT_MAX_AGE;
  }

  static readonly DEFAULT_JWKS_CACHE_MAX_AGE: IDuration = { value: 10, unit: DurationUnits.MINUTE };
  static readonly DEFAULT_JWKS_COOLDOWN: IDuration = { value: 30, unit: DurationUnits.SECOND };
}
