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
}
