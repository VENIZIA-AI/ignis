import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import type {
  TTableInsert as TPostgresTableInsert,
  TTableObject as TPostgresTableObject,
} from '#src/relational/postgres/models/index';
import type { TPGliteDataSource } from '#src/relational/postgres/repositories/index';
import {
  DefaultCRUDRepository,
  type IDatabaseExtraOptions,
  SoftDeletableRepository,
  type TSoftDeletableTableSchema,
} from '#src/relational/postgres/repositories/index';

/** `DefaultCRUDRepository` bound to a PGlite datasource: the default binds a node-postgres `Pool`. */
export class PGliteDefaultRepository<
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
> extends DefaultCRUDRepository<
  EntitySchema,
  TTableObject<EntitySchema>,
  TTableInsert<EntitySchema>,
  IDatabaseExtraOptions,
  TPGliteDataSource
> {}

/** `SoftDeletableRepository` bound to a PGlite datasource. */
export class PGliteSoftDeletableRepository<
  EntitySchema extends TSoftDeletableTableSchema = TSoftDeletableTableSchema,
> extends SoftDeletableRepository<
  EntitySchema,
  TPostgresTableObject<EntitySchema>,
  TPostgresTableInsert<EntitySchema>,
  IDatabaseExtraOptions,
  TPGliteDataSource
> {}
