import { RepositoryErrors } from '#src/repositories/common/errors';
import { getError } from '@venizia/ignis-helpers/core';
import type { TEntityId } from './types/index.ts';

/** Conversions into the model types. */
export class EntityId {
  /** The only way into `TEntityId`. Rejects an empty string - an id that is `''` collapses a `where` to no condition. */
  static from(opts: { value: string }): TEntityId {
    if (opts.value.length === 0) {
      throw getError({
        message: '[EntityId.from] Refusing an empty string as an entity id',
      });
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the one door to the entity id brand, which exists only in the types; the empty string is refused above
    return opts.value as TEntityId;
  }

  /**
   * Lets through a string, a number, a bigint, `null` and `undefined`, and refuses everything else with a 400. A by-id method
   * puts the id into a `where`, where an object is read as an operator (`{ inq: [...] }`) and matches other rows. What a
   * `null` or `undefined` id means is each caller's decision.
   */
  static assertScalar(opts: { id: unknown; operationName: string }): void {
    const idType = typeof opts.id;
    const isAllowed =
      opts.id === null ||
      idType === 'undefined' ||
      idType === 'string' ||
      idType === 'number' ||
      idType === 'bigint';

    if (isAllowed) {
      return;
    }

    // The value is never repeated: it can be large, or carry what must not reach a response or a log.
    throw getError({
      error: RepositoryErrors.ID_NOT_SCALAR,
      message: `[${opts.operationName}] DENY to perform | id must be a string, a number or a bigint`,
    });
  }
}
