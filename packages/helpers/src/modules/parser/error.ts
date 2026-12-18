import { getError } from '#src/modules/error/index';

/** A thrown value as an `Error`: itself when it is one, else an `ApplicationError` with its text. */
export const toError = (opts: { error: unknown }): Error => {
  const { error } = opts;

  return error instanceof Error ? error : getError({ message: String(error) });
};
