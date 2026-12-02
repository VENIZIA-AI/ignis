import 'reflect-metadata';

import type { TClass, TMixinTarget } from '@venizia/ignis-helpers/common';
import type { IDataSource } from '@/base/datasources';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type { IDataSourceMetadata } from '../common/types';
import { DatasourceRegistry, type ModelRegistry } from '../registries';

/** Owns the `datasources` registry; every other member is a deprecated flat delegate to it. */
export const DatasourceMetadataMixin = <
  BaseClass extends TMixinTarget<_MetadataRegistry & { models: ModelRegistry }>,
>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    readonly datasources = new DatasourceRegistry({ models: this.models });

    /** @deprecated Use `datasources.setMetadata`. */
    setDataSourceMetadata<Target extends object = object>(opts: {
      target: Target;
      metadata?: IDataSourceMetadata;
    }): void {
      this.datasources.setMetadata(opts);
    }

    /** @deprecated Use `datasources.metadata`. */
    getDataSourceMetadata<Target extends object = object>(opts: {
      target: Target;
    }): IDataSourceMetadata | undefined {
      return this.datasources.metadata(opts);
    }

    /** @deprecated Use `datasources.modelClasses`. */
    getDataSourceModelClasses(opts: {
      dataSource: string | TClass<IDataSource>;
    }): Set<TClass<unknown>> {
      return new Set(this.datasources.modelClasses(opts));
    }

    /** @deprecated Use `datasources.models`. */
    getModels(opts: { dataSource: string | TClass<IDataSource> }) {
      return this.datasources.models(opts);
    }

    /** @deprecated Use `datasources.modelClasses`. */
    getModelClasses(opts: { dataSource: string | TClass<IDataSource> }): Array<TClass<unknown>> {
      return this.datasources.modelClasses(opts);
    }

    /** @deprecated Use `datasources.schema`. */
    buildSchema(opts: { dataSource: string | TClass<IDataSource> }) {
      return this.datasources.schema(opts);
    }

    /** @deprecated Use `datasources.has`. */
    hasModels(opts: { dataSource: string | TClass<IDataSource> }): boolean {
      return this.datasources.has(opts);
    }
  };
};
