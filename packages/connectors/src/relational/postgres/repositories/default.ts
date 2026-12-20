import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { DefaultRelationalRepository } from '#src/relational/core/repositories/default';
import type { IPostgresDataSource } from '#src/relational/postgres/datasources/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type { IExtraOptions } from '@venizia/ignis-kernel';

/** Postgres binding of `DefaultRelationalRepository` - the recommended base class for most Postgres repositories. */
export class DefaultCRUDRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = IDatabaseExtraOptions,
  TDataSource extends IRelationalDataSource = IPostgresDataSource,
> extends DefaultRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
