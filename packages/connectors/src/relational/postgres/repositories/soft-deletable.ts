import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type { TDeletedAtColumn } from '#src/relational/core/repositories/soft-deletable';
import { SoftDeletableRelationalRepository } from '#src/relational/core/repositories/soft-deletable';
import type { IPostgresDataSource } from '#src/relational/postgres/datasources/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/postgres/models/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/** The `deletedAt` column bound is engine-neutral; re-exported so the postgres path keeps resolving. */
export type { TDeletedAtColumn } from '#src/relational/core/repositories/soft-deletable';

/**
 * Declared here rather than re-exported from the neutral tier: this barrel also exports the
 * `PgTable`-branded `TTableObject` / `TTableInsert`, and the `Table`-branded neutral schema is
 * uncomposable with them - `TTableObject<TSoftDeletableTableSchema & {...}>` fails with TS2344.
 */
export type TSoftDeletableTableSchema = TTableSchemaWithId & {
  deletedAt: TDeletedAtColumn;
};

/** Postgres binding of `SoftDeletableRelationalRepository` - soft-deletes by setting `deletedAt` instead of physically removing rows. */
export class SoftDeletableRepository<
  EntitySchema extends TSoftDeletableTableSchema = TSoftDeletableTableSchema,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = IDatabaseExtraOptions,
  TDataSource extends IRelationalDataSource = IPostgresDataSource,
> extends SoftDeletableRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
