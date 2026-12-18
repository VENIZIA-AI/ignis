import { Toggle } from '@venizia/ignis-helpers/core';
import type { HasDefault, NotNull } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { ISO_TIMESTAMP_NOW, isoTimestamp } from '../columns.ts';
import type { TColumnDefinitions, TTzEnricherOptions } from '../common/types/index.ts';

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

/** Adds ISO 8601 UTC timestamp columns to a table: `created_at` and `modified_at`, plus `deleted_at` when enabled. */
export class SqliteTzEnricher {
  static generateColumnDefs<Opts extends TTzEnricherOptions | undefined>(
    opts?: Opts,
  ): TTzEnricherResult<Opts> {
    const {
      created = { columnName: 'created_at' },
      modified = { use: true, columnName: 'modified_at' },
      deleted = { use: false },
    } = opts ?? {};

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the columns are added one by one as the options ask; the declared result is the whole of them
    let rs = {
      createdAt: isoTimestamp(created.columnName).default(sql.raw(ISO_TIMESTAMP_NOW)).notNull(),
    } as TTzEnricherResult<Opts>;

    if (Toggle.isUsed(modified, { name: '[SqliteTzEnricher] modified' })) {
      rs = {
        ...rs,
        modifiedAt: isoTimestamp(modified.columnName)
          .default(sql.raw(ISO_TIMESTAMP_NOW))
          .notNull()
          .$onUpdate(() => {
            return new Date().toISOString();
          }),
      };
    }

    if (Toggle.isUsed(deleted, { name: '[SqliteTzEnricher] deleted' })) {
      rs = {
        ...rs,
        deletedAt: isoTimestamp(deleted.columnName),
      };
    }

    return rs;
  }

  static enrich(opts: { baseSchema: TColumnDefinitions; opts?: TTzEnricherOptions }) {
    const { baseSchema, opts: enricherOpts } = opts;
    const defs = SqliteTzEnricher.generateColumnDefs(enricherOpts);

    return { ...baseSchema, ...defs };
  }
}
