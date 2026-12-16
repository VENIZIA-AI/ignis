import type { IQueryHandlerOptions } from '@venizia/ignis-kernel';
import { SqlQueryOperators } from '@/relational/core/query/operators';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { sql } from 'drizzle-orm';

/**
 * Drizzle-backed handlers for the neutral QueryOperators vocabulary. The operator NAMES live in
 * `QueryOperators` of `@venizia/ignis-filter`, shared with every connector family.
 */
export class SqliteQueryOperators extends SqlQueryOperators {
  /**
   * Refuses where it cannot translate: approximate SQL returns the wrong rows silently,
   * and a caller cannot tell that from a right answer. The message names the operator
   * and the missing capability, so the caller knows there is nothing to configure.
   */
  private static reject(opts: { operator: string; reason: string }): never {
    const { operator, reason } = opts;

    return ApplicationError.throwNotSupported({
      scope: SqliteQueryOperators.name,
      feature: `Operator '${operator}' - ${reason}`,
    });
  }

  static readonly FNS = {
    ...SqlQueryOperators.common({ scope: 'SqliteQueryOperators' }),

    // No array storage class, so `@>` / `<@` / `&&` have no operand. A `json_each` emulation would
    // answer a different question - containment inside one row's JSON, not array-column algebra.
    [this.CONTAINS]: () => {
      return this.reject({ operator: this.CONTAINS, reason: 'SQLite has no array storage class' });
    },
    [this.CONTAINED_BY]: () => {
      return this.reject({
        operator: this.CONTAINED_BY,
        reason: 'SQLite has no array storage class',
      });
    },
    [this.OVERLAPS]: () => {
      return this.reject({ operator: this.OVERLAPS, reason: 'SQLite has no array storage class' });
    },

    /*
     * SQLite's `LIKE` (shared with Postgres) is ASCII case-INSENSITIVE here, so `ilike` maps exactly and it is `like` that
     * silently widens against its Postgres meaning. Refusing `ilike` would be theatre - renaming it
     * to `like` yields the same SQL. Residual gap: `'ÉCOLE' LIKE 'é%'` is false without ICU.
     */
    [this.ILIKE]: (opts: IQueryHandlerOptions) => {
      return sql`${opts.column} like ${opts.value}`;
    },
    [this.NOT_ILIKE]: (opts: IQueryHandlerOptions) => {
      return sql`${opts.column} not like ${opts.value}`;
    },

    // `X REGEXP Y` is sugar for a `regexp()` function SQLite never defines and libsql never
    // registers, so the operator would fail at execution on a query that looked accepted.
    [this.REGEXP]: () => {
      return this.reject({
        operator: this.REGEXP,
        reason: 'SQLite defines no regexp() function and libsql registers none',
      });
    },
    [this.IREGEXP]: () => {
      return this.reject({
        operator: this.IREGEXP,
        reason: 'SQLite defines no regexp() function and libsql registers none',
      });
    },
  };
}
