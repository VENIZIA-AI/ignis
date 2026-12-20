import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { DefaultRelationalRepository } from '#src/relational/core/repositories/default';
import type { ISqliteDataSource } from '#src/relational/sqlite/datasources/common/index';
import type { ISqliteExtraOptions } from '#src/relational/sqlite/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/**
 * SQLite binding of `DefaultRelationalRepository` - the
 * recommended base class for most SQLite repositories.
 */
export class DefaultSqliteRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = ISqliteExtraOptions,
  TDataSource extends IRelationalDataSource = ISqliteDataSource,
> extends DefaultRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
