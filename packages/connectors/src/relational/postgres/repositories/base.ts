import type { IExtraOptions } from '@venizia/ignis-kernel';
import type { IPostgresDataSource } from '#src/relational/postgres/datasources/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type { IRelationalDataSource } from '#src/relational/core/datasources/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { RelationalBaseRepository } from '#src/relational/core/repositories/base';

/**
 * Postgres binding of `RelationalBaseRepository`: rebinds the two engine-facing defaults so a
 * single-argument subclass resolves `connector` to a `PgDatabase` and needs no cast on
 * `options.transaction.connector`.
 */
export abstract class PostgresBaseRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
  DataObject extends TTableObject<EntitySchema> = TTableObject<EntitySchema>,
  PersistObject extends TTableInsert<EntitySchema> = TTableInsert<EntitySchema>,
  ExtraOptions extends IExtraOptions = IDatabaseExtraOptions,
  TDataSource extends IRelationalDataSource = IPostgresDataSource,
> extends RelationalBaseRepository<
  EntitySchema,
  DataObject,
  PersistObject,
  ExtraOptions,
  TDataSource
> {}
