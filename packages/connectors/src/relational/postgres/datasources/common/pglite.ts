import type { PGlite } from '@electric-sql/pglite';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import type { IPostgresDataSource } from './types';

/** A Postgres datasource whose client is PGlite: what `PGliteCRUDRepository` takes and what its `dataSource` is. */
export type TPGliteDataSource = IPostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite>;
