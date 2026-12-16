import type { IQueryHandlerOptions } from '@venizia/ignis-kernel';
import { SqlQueryOperators } from '@/relational/core/query/operators';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import { not, sql } from 'drizzle-orm';

/** Builds `<column> <operator> ARRAY[$1, ...]` with every element BOUND, never interpolated - these operators are wire-reachable with a `z.any()` operand, so raw interpolation is SQL injection. Element type decides only the CAST (text[] vs numeric[]), never the binding. */
const buildPgArrayComparison = (opts: {
  column: SQLWrapper;
  value: unknown[];
  operator: string;
}): SQL => {
  const { column, value, operator } = opts;

  const items = sql.join(
    value.map((item) => {
      return sql`${item}`;
    }),
    sql`, `,
  );

  const isNumericOrBoolean = typeof value[0] === 'number' || typeof value[0] === 'boolean';

  if (isNumericOrBoolean) {
    return sql`${column} ${sql.raw(operator)} ARRAY[${items}]`;
  }

  // varchar[]/text[]/char[] all compare cleanly once both sides are text[].
  return sql`${column}::text[] ${sql.raw(operator)} ARRAY[${items}]::text[]`;
};

/** Drizzle-backed handlers for the neutral QueryOperators vocabulary (SQL branch only); the operator NAMES live in `QueryOperators` of `@venizia/ignis-filter`, shared with the Search dialects. */
export class PostgresQueryOperators extends SqlQueryOperators {
  static readonly FNS = {
    ...SqlQueryOperators.common({ scope: 'PostgresQueryOperators' }),

    [this.CONTAINS]: (opts: IQueryHandlerOptions) => {
      const value = Array.isArray(opts.value) ? opts.value : [opts.value];

      if (value.length === 0) {
        return sql`true`;
      }

      return buildPgArrayComparison({ column: opts.column, value, operator: '@>' });
    },
    [this.CONTAINED_BY]: (opts: IQueryHandlerOptions) => {
      const value = Array.isArray(opts.value) ? opts.value : [opts.value];

      if (value.length === 0) {
        return sql`${opts.column} = '{}'`;
      }

      return buildPgArrayComparison({ column: opts.column, value, operator: '<@' });
    },
    [this.OVERLAPS]: (opts: IQueryHandlerOptions) => {
      const value = Array.isArray(opts.value) ? opts.value : [opts.value];

      if (value.length === 0) {
        return sql`false`;
      }

      return buildPgArrayComparison({ column: opts.column, value, operator: '&&' });
    },

    // The template `ilike` builds; `ilike` itself types the operand as `string | SQLWrapper`, which a caller's value is not.
    [this.ILIKE]: (opts: IQueryHandlerOptions) => {
      return sql`${opts.column} ilike ${opts.value}`;
    },
    [this.NOT_ILIKE]: (opts: IQueryHandlerOptions) => {
      return not(sql`${opts.column} ilike ${opts.value}`);
    },

    [this.REGEXP]: (opts: IQueryHandlerOptions) => {
      return sql`${opts.column} ~ ${opts.value}`;
    },
    [this.IREGEXP]: (opts: IQueryHandlerOptions) => {
      return sql`${opts.column} ~* ${opts.value}`;
    },
  };
}
