import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { RelationalBaseRepository } from '#src/relational/core/repositories/base';
import type { ISqliteDataSource } from '#src/relational/sqlite/datasources/common/index';
import type { ISqliteExtraOptions } from '#src/relational/sqlite/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/**
 * SQLite binding of `RelationalBaseRepository`: rebinds the two engine-facing
 * defaults so a single-argument subclass resolves `connector` to an async
 * `BaseSQLiteDatabase` and needs no cast on `options.transaction.connector`.
 */
export abstract class SqliteBaseRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = ISqliteExtraOptions,
  TDataSource extends IRelationalDataSource = ISqliteDataSource,
> extends RelationalBaseRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
