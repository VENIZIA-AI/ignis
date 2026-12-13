import 'reflect-metadata';

import type { IDataSource } from '@/base/datasources';
import type { AbstractEntity } from '@/base/models';
import { ResolverUtility } from '@venizia/ignis-helpers/common';
import { MetadataKeys } from '../common/keys';
import type {
  IRepositoryBinding,
  IResolvedRepositoryMetadata,
  TRepositoryMetadata,
} from '../common/types';
import type { DatasourceRegistry } from './datasource.registry';

/** What `@repository` stores on a class: its declaration and what it resolved to. */
export type TStoredRepositoryMetadata<
  Model extends AbstractEntity = AbstractEntity,
  DataSource extends IDataSource = IDataSource,
> = TRepositoryMetadata<Model, DataSource> & {
  _resolved?: IResolvedRepositoryMetadata<Model, DataSource>;
};

/** The repositories: each one's model and datasource, and what `@repository` declared. */
export class RepositoryRegistry {
  private readonly datasources: DatasourceRegistry;

  /** By repository class name, for the by-name API. Two classes may share a name; `bindingsByClass` cannot confuse them. */
  private bindingsByName = new Map<string, IRepositoryBinding<AbstractEntity>>();

  /** By repository class: a minified build renames classes, and two chunks may give two of them one name. */
  private bindingsByClass = new Map<Function, IRepositoryBinding<AbstractEntity>>();

  constructor(opts: { datasources: DatasourceRegistry }) {
    this.datasources = opts.datasources;
  }

  /** Links a repository to its model and datasource (called by `@repository`); the model joins the datasource's models. */
  bind<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(
    opts: IRepositoryBinding<Model, DataSource>,
  ): void {
    // Every member of the binding may be a resolver, the escape hatch for circular imports.
    // Reading `.name` off the resolver keys the registry by the arrow's inferred name, and the
    // datasource then silently discovers no schema.
    const repositoryClass = ResolverUtility.resolveValue({ value: opts.repository });
    this.bindingsByName.set(repositoryClass.name, opts);
    this.bindingsByClass.set(repositoryClass, opts);

    this.datasources.attach({
      dataSource: ResolverUtility.resolveValue({ value: opts.dataSource }),
      modelClass: ResolverUtility.resolveValue({ value: opts.model }),
    });
  }

  /** By class, walking up to the nearest decorated parent; by name only for callers holding a name. */
  binding(
    opts: { target: Function } | { name: string },
  ): IRepositoryBinding<AbstractEntity> | undefined {
    if ('name' in opts) {
      return this.bindingsByName.get(opts.name);
    }

    for (
      let current: Function | null = opts.target;
      current && current !== Function.prototype;
      current = Object.getPrototypeOf(current)
    ) {
      const binding = this.bindingsByClass.get(current);

      if (binding) {
        return binding;
      }
    }

    return undefined;
  }

  setMetadata<
    Model extends AbstractEntity = AbstractEntity,
    DataSource extends IDataSource = IDataSource,
  >(opts: { target: object; metadata: TStoredRepositoryMetadata<Model, DataSource> }): void {
    Reflect.defineMetadata(MetadataKeys.REPOSITORY, opts.metadata, opts.target);
  }

  /** Read along the prototype chain, so a subclass reads what its parent declared. */
  metadata(opts: { target: object }): TStoredRepositoryMetadata | undefined {
    return Reflect.getMetadata(MetadataKeys.REPOSITORY, opts.target);
  }

  /** Drops every binding; the datasource links are `datasources.reset`'s. Tests only. */
  reset(): void {
    this.bindingsByName.clear();
    this.bindingsByClass.clear();
  }
}
