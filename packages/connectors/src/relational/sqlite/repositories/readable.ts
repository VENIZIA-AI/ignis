import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { ReadableRelationalRepository } from '#src/relational/core/repositories/readable';
import type { ISqliteDataSource } from '#src/relational/sqlite/datasources/common/index';
import type { ISqliteExtraOptions } from '#src/relational/sqlite/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/** SQLite binding of `ReadableRelationalRepository` - read-only, write operations throw. */
export class ReadableSqliteRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = ISqliteExtraOptions,
  TDataSource extends IRelationalDataSource = ISqliteDataSource,
> extends ReadableRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
