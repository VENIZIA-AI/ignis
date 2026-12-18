import type { TPGliteDataSource } from '#src/relational/postgres/datasources/common/pglite';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { DefaultCRUDRepository } from './default.ts';

export type { TPGliteDataSource } from '#src/relational/postgres/datasources/common/pglite';

/**
 * `DefaultCRUDRepository` for a repository on PGlite, so `class NoteRepository extends PGliteCRUDRepository<typeof noteTable> {}`
 * takes a PGlite datasource and types `this.dataSource.getClient()` as `PGlite`, without spelling the five generics. It is
 * the same class at runtime, so `@repository({ model, dataSource })` and dependency injection work unchanged. A `pg.Pool`
 * datasource is a type error here. As a type, it annotates a variable or a parameter.
 */
export type PGliteCRUDRepository<EntitySchema extends TTableSchemaWithId = TTableSchemaWithId> =
  DefaultCRUDRepository<
    EntitySchema,
    TTableObject<EntitySchema>,
    TTableInsert<EntitySchema>,
    IDatabaseExtraOptions,
    TPGliteDataSource
  >;

/** The class itself, typed for PGlite: `extends PGliteCRUDRepository<typeof table>`. See the type of the same name. */
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the same class at run time, typed with the generics of a PGlite repository filled in; no constructor type relates the two
export const PGliteCRUDRepository = DefaultCRUDRepository as unknown as new <
  EntitySchema extends TTableSchemaWithId = TTableSchemaWithId,
>(
  dataSource?: TPGliteDataSource,
  opts?: ConstructorParameters<typeof DefaultCRUDRepository>[1],
) => PGliteCRUDRepository<EntitySchema>;
