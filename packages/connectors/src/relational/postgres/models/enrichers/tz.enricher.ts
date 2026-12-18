import { Toggle } from '@venizia/ignis-helpers/core';
import type { HasDefault, NotNull } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { TColumnDefinitions, TTzEnricherOptions } from '../common/types/index.ts';
import { isoTimestamp } from '../columns.ts';

type TIsoTimestampColumn = ReturnType<typeof isoTimestamp>;

/** The column definitions with `createdAt`, and `modifiedAt` and `deletedAt` when the options enable them. */
export type TTzEnricherResult<Opts extends TTzEnricherOptions | undefined = undefined> = {
  createdAt: NotNull<HasDefault<TIsoTimestampColumn>>;
} & (Opts extends TTzEnricherOptions
  ? [Exclude<Opts['modified'], { use: false }>] extends [never]
    ? {}
    : { modifiedAt: NotNull<HasDefault<TIsoTimestampColumn>> }
  : { modifiedAt: NotNull<HasDefault<TIsoTimestampColumn>> }) & // default when opts is undefined
  (Opts extends TTzEnricherOptions
    ? [Opts['deleted']] extends [object]
      ? [Extract<Opts['deleted'], { use: false }>] extends [never]
        ? { deletedAt: TIsoTimestampColumn }
        : {}
      : {}
    : {}); // no deletedAt when opts is undefined

/** Adds `createdAt` (default `NOW()`), `modifiedAt` (default `NOW()`, refreshed on update) and, when enabled, a nullable `deletedAt`. */
export class PostgresTzEnricher {
  /**
   * Returns the `createdAt`, `modifiedAt` and optional `deletedAt` column definitions to spread into a table.
   *
   * @example
   * ```typescript
   * import { PostgresTzEnricher } from '@venizia/ignis-connectors/postgres';
   * import { integer, pgTable } from 'drizzle-orm/pg-core';
   *
   * export const posts = pgTable('Post', {
   *   id: integer('id').primaryKey(),
   *   ...PostgresTzEnricher.generateColumnDefs({
   *     deleted: { use: true, columnName: 'deleted_at', withTimezone: true },
   *   }),
   * });
   * ```
   */
  static generateColumnDefs<Opts extends TTzEnricherOptions | undefined>(
    opts?: Opts,
  ): TTzEnricherResult<Opts> {
    const {
      created = { columnName: 'created_at', withTimezone: true },
      modified = { use: true, columnName: 'modified_at', withTimezone: true },
      deleted = { use: false },
    } = opts ?? {};

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the columns are added one by one as the options ask; the declared result is the whole of them
    let rs = {
      createdAt: isoTimestamp(created.columnName, {
        withTimezone: created.withTimezone,
      })
        .default(sql`NOW()`)
        .notNull(),
    } as TTzEnricherResult<Opts>;

    if (Toggle.isUsed(modified, { name: '[PostgresTzEnricher] modified' })) {
      rs = {
        ...rs,
        modifiedAt: isoTimestamp(modified.columnName, {
          withTimezone: modified.withTimezone,
        })
          .default(sql`NOW()`)
          .notNull()
          .$onUpdate(() => {
            return new Date().toISOString();
          }),
      };
    }

    if (Toggle.isUsed(deleted, { name: '[PostgresTzEnricher] deleted' })) {
      rs = {
        ...rs,
        deletedAt: isoTimestamp(deleted.columnName, {
          withTimezone: deleted.withTimezone,
        }),
      };
    }

    return rs;
  }

  static enrich(opts: { baseSchema: TColumnDefinitions; opts?: TTzEnricherOptions }) {
    const { baseSchema, opts: enricherOpts } = opts;
    const defs = PostgresTzEnricher.generateColumnDefs(enricherOpts);

    return { ...baseSchema, ...defs };
  }
}
