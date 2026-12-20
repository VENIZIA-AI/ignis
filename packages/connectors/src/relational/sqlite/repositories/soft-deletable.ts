import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type { TDeletedAtColumn } from '#src/relational/core/repositories/soft-deletable';
import { SoftDeletableRelationalRepository } from '#src/relational/core/repositories/soft-deletable';
import type { ISqliteDataSource } from '#src/relational/sqlite/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/sqlite/models/index';
import type { ISqliteExtraOptions } from '#src/relational/sqlite/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/**
 * The `deletedAt` column bound is engine-neutral; re-exported so the sqlite path keeps resolving.
 */
export type { TDeletedAtColumn } from '#src/relational/core/repositories/soft-deletable';

/**
 * Declared here rather than re-exported from the neutral tier: this barrel also exports the
 * `SQLiteTable`-branded `TTableObject` / `TTableInsert`, and the `Table`-branded neutral schema is
 * uncomposable with them - `TTableObject<TSoftDeletableTableSchema & {...}>` fails with TS2344.
 */
export type TSoftDeletableTableSchema = TTableSchemaWithId & {
  deletedAt: TDeletedAtColumn;
};

/**
 * SQLite binding of `SoftDeletableRelationalRepository` - soft-deletes by setting
 * `deletedAt` instead of physically removing rows. SQLite has no `timestamptz`,
 * so the column is the ISO 8601 UTC `text` the tz enricher builds.
 */
export class SoftDeletableSqliteRepository<
  EntitySchema extends TSoftDeletableTableSchema = TSoftDeletableTableSchema,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = ISqliteExtraOptions,
  TDataSource extends IRelationalDataSource = ISqliteDataSource,
> extends SoftDeletableRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
