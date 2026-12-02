import 'reflect-metadata';

import type { IDataSource } from '@/base/datasources';
import type { AbstractEntity } from '@/base/models';
import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type {
  IRepositoryBinding,
  IResolvedRepositoryMetadata,
  TRepositoryMetadata,
} from '../common/types';
import { type DatasourceRegistry, RepositoryRegistry } from '../registries';

/** Owns the `repositories` registry; every other member is a deprecated flat delegate to it. */
export const RepositoryMetadataMixin = <
  BaseClass extends TMixinTarget<_MetadataRegistry & { datasources: DatasourceRegistry }>,
>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    readonly repositories = new RepositoryRegistry({ datasources: this.datasources });

    /** @deprecated Use `repositories.setMetadata`. */
    setRepositoryMetadata<
      Target extends object = object,
      Model extends AbstractEntity = AbstractEntity,
      DataSource extends IDataSource = IDataSource,
    >(opts: {
      target: Target;
      metadata: TRepositoryMetadata<Model, DataSource> & {
        _resolved?: IResolvedRepositoryMetadata<Model, DataSource>;
      };
    }): void {
      this.repositories.setMetadata(opts);
    }

    /** @deprecated Use `repositories.metadata`. */
    getRepositoryMetadata<Target extends object = object>(opts: { target: Target }) {
      return this.repositories.metadata(opts);
    }

    /** @deprecated Use `repositories.bind`. */
    registerRepositoryBinding<
      Model extends AbstractEntity = AbstractEntity,
      DataSource extends IDataSource = IDataSource,
    >(opts: IRepositoryBinding<Model, DataSource>): void {
      this.repositories.bind(opts);
    }

    /** @deprecated Use `repositories.binding`. */
    getRepositoryBinding(opts: { target: Function } | { name: string }) {
      return this.repositories.binding(opts);
    }
  };
};
