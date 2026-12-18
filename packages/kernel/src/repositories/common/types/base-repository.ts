import type { DataSourceRoot } from '#src/datasources/index';

/** The datasource every repository has; all a `RepositoryTypes.REMOTE` or `RAW` repository needs. */
export interface IBaseRepository {
  dataSource: DataSourceRoot;
}
