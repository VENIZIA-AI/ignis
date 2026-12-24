import { HTTP, type TNullable } from '@venizia/ignis-helpers/common';
import { type ApplicationError, getError } from '@venizia/ignis-helpers/core';
import { AuthorizationDecisions } from '@venizia/ignis-kernel';

/** What the scoped adapter reads off a grant row's effect. */
export class GrantEffect {
  /** True when the effect is set and is not `allow` in any spelling: nobody can tell a typo from a refusal. */
  static isDeny(effect: TNullable<string>): boolean {
    if (effect === null || effect === undefined) {
      return false;
    }

    return this.normalize({ effect }) !== AuthorizationDecisions.ALLOW;
  }

  /** An `allow` written other than exactly, such as `ALLOW`: it confers nothing casbin compares. */
  static isMisspelledAllow(effect: TNullable<string>): boolean {
    if (effect === null || effect === undefined || effect === AuthorizationDecisions.ALLOW) {
      return false;
    }

    return !this.isDeny(effect);
  }

  /** The error that refuses a load over a deny row which cannot become all of its lines. */
  static refusal(opts: { grantId: string | undefined }): ApplicationError {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[GrantEffect.refusal] A DENY grant cannot be applied in full, the policies are not loaded | grant id: ${opts.grantId}`,
    });
  }

  /** Spaces only, as SQL `trim` does: the permission join and the adapter must agree on what a deny is. */
  private static normalize(opts: { effect: string }): string {
    return opts.effect.replace(/^ +| +$/g, '').toLowerCase();
  }
}
