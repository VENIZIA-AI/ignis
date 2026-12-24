import { HTTP, type TNullable } from '@venizia/ignis-helpers/common';
import { type ApplicationError, getError } from '@venizia/ignis-helpers/core';
import { AuthorizationDecisions } from '@venizia/ignis-kernel';

/** What the scoped adapter reads off a grant row's effect. */
export class GrantEffect {
  /** True for a row that means to refuse, however its effect is written. */
  static isDeny(effect: TNullable<string>): boolean {
    return effect?.trim().toLowerCase() === AuthorizationDecisions.DENY;
  }

  /** The error that refuses a load over a deny row which cannot become all of its lines. */
  static refusal(opts: { grantId: string | undefined }): ApplicationError {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[GrantEffect.refusal] A DENY grant cannot be applied in full, the policies are not loaded | grant id: ${opts.grantId}`,
    });
  }
}
