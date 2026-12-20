import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

/** Names that IGNIS gives to what it adds to a read start with this; a column, a relation or a virtual column may not. */
export const RESERVED_PREFIX = '__ignis_';

/** A refusal of a read or a declaration: the server's fault (500) unless the status says it is the caller's. */
export const refuse = (opts: { reason: string; statusCode?: number }) => {
  return getError({
    statusCode: opts.statusCode ?? HTTP.ResultCodes.RS_5.InternalServerError,
    message: opts.reason,
  });
};
