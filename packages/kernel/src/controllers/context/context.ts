import type { Env } from 'hono';
import type { TContext } from '../common/types/index.ts';

/** Casts of the Hono context that the types cannot prove. */
export class TypedContext {
  /** Casts middleware context to TContext (safe -- structurally identical to Context). */
  static as<E extends Env>(opts: { context: unknown }): TContext<E, string> {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the one bridge from a context typed elsewhere to `TContext`, which has the same members
    return opts.context as TContext<E, string>;
  }
}
