import type { IExtraOptions } from '@venizia/ignis-kernel';
import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { PersistableRelationalRepository } from '#src/relational/core/repositories/persistable';
import type { ISqliteDataSource } from '#src/relational/sqlite/datasources/common/index';
import type { ISqliteExtraOptions } from '#src/relational/sqlite/repositories/common/index';

/**
 * SQLite binding of `PersistableRelationalRepository` - full CRUD on top of the readable surface.
 */
export class PersistableSqliteRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = ISqliteExtraOptions,
  TDataSource extends IRelationalDataSource = ISqliteDataSource,
> extends PersistableRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
