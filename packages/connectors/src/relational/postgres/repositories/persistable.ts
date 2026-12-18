import type { IExtraOptions } from '@venizia/ignis-kernel';
import type { IPostgresDataSource } from '#src/relational/postgres/datasources/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { PersistableRelationalRepository } from '#src/relational/core/repositories/persistable';

/** Postgres binding of `PersistableRelationalRepository` - full CRUD on top of the readable surface. */
export class PersistableRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = IDatabaseExtraOptions,
  TDataSource extends IRelationalDataSource = IPostgresDataSource,
> extends PersistableRelationalRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
