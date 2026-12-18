import type {
  IDataSource,
  IDataSourceOpenOptions,
  TDataSourceDriverClass,
} from '#src/datasources/index';
import type { AbstractEntity } from '#src/models/index';
import type {
  IRepository,
  RepositoryTypes,
  TRepositoryOperationScope,
  TRepositoryType,
} from '#src/repositories/index';
import type { TClass, TValueOrResolver } from '@venizia/ignis-helpers/common';
import type { IArtifactRegistrationOptions, TDecoratorTarget } from './artifact.ts';

/** Metadata accepted by `@datasource`. */
export interface IDataSourceMetadata extends IArtifactRegistrationOptions {
  driver?: TDataSourceDriverClass;

  /** When the datasource opens. `{ on: 'first-use' }` leaves it closed at start and opens it at the first call that needs it. */
  open?: IDataSourceOpenOptions;

  /**
   * `false` stops model schema discovery for the datasource.
   *
   * @default true
   */
  autoDiscovery?: boolean;
}

/** Members every repository type shares. */
export interface IBaseRepositoryMetadata<
  DataSource extends IDataSource = IDataSource,
> extends IArtifactRegistrationOptions {
  dataSource: string | TValueOrResolver<TClass<DataSource>>;
  operationScope?: TRepositoryOperationScope;
}

/** `RepositoryTypes.MODEL` - a model this application declares. */
export interface IRepositoryMetadata<
  Model extends AbstractEntity = AbstractEntity,
  DataSource extends IDataSource = IDataSource,
> extends IBaseRepositoryMetadata<DataSource> {
  /** @default RepositoryTypes.MODEL */
  type?: typeof RepositoryTypes.MODEL;
  model: TValueOrResolver<TClass<Model>>;
}

/** `RepositoryTypes.REMOTE` - data behind another service's API: a datasource and no model. */
export interface IRemoteRepositoryMetadata<
  DataSource extends IDataSource = IDataSource,
> extends IBaseRepositoryMetadata<DataSource> {
  type: typeof RepositoryTypes.REMOTE;
  model?: never;
}

/** `RepositoryTypes.RAW` - the datasource's own queries, such as SQL on a SQL-only engine: a datasource and no model. */
export interface IRawRepositoryMetadata<
  DataSource extends IDataSource = IDataSource,
> extends IBaseRepositoryMetadata<DataSource> {
  type: typeof RepositoryTypes.RAW;
  model?: never;
}

/** What `@repository` accepts, discriminated on `type`. */
export type TRepositoryMetadata<
  Model extends AbstractEntity = AbstractEntity,
  DataSource extends IDataSource = IDataSource,
> =
  | IRepositoryMetadata<Model, DataSource>
  | IRemoteRepositoryMetadata<DataSource>
  | IRawRepositoryMetadata<DataSource>;

/** Resolved repository metadata after lazy evaluation. */
export interface IResolvedRepositoryMetadata<
  Model extends AbstractEntity = AbstractEntity,
  DataSource extends IDataSource = IDataSource,
> {
  type?: TRepositoryType;
  model?: TClass<Model>;
  dataSource?: string | TClass<DataSource>;
  operationScope?: TRepositoryOperationScope;
}

/** Links a model to the repository and datasource that serve it, each given as a value or a resolver. */
export interface IRepositoryBinding<
  Model extends AbstractEntity = AbstractEntity,
  DataSource extends IDataSource = IDataSource,
> {
  model: TValueOrResolver<TClass<Model>>;
  repository: TValueOrResolver<TDecoratorTarget<IRepository>>;
  dataSource: TValueOrResolver<string | TDecoratorTarget<DataSource>>;
}
