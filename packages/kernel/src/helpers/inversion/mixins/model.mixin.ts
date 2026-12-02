import 'reflect-metadata';

import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type { AbstractEntity } from '@/base/models';
import { AuthorizeModelFormats, type TAuthorizeModelFormat } from '../common/constants';
import type {
  IModelAuthorizeSettings,
  IModelMetadata,
  IModelRegistryEntry,
  TDecoratorModelTarget,
} from '../common/types';
import { ModelRegistry } from '../registries';

/** Owns the `models` registry; every other member is a deprecated flat delegate to it. */
export const ModelMetadataMixin = <BaseClass extends TMixinTarget<_MetadataRegistry>>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    /** Every registered model: entries by name and by table schema, shared schemas, `@model` metadata, relations and authorize settings. */
    readonly models = new ModelRegistry();

    /** @deprecated Use `models.setMetadata`. */
    setModelMetadata<Target extends object = object>(opts: {
      target: Target;
      metadata: IModelMetadata;
    }): void {
      this.models.setMetadata(opts);
    }

    /** @deprecated Use `models.metadata`. */
    getModelMetadata<Target extends object = object>(opts: {
      target: Target;
    }): IModelMetadata | undefined {
      return this.models.metadata(opts);
    }

    /** @deprecated Use `models.register`. */
    registerModel<Model extends AbstractEntity = AbstractEntity>(opts: {
      target: TDecoratorModelTarget<Model>;
      metadata: IModelMetadata;
    }) {
      this.models.register(opts);
    }

    /** @deprecated Use `models.get`. */
    getModelEntry(opts: { name: string }): IModelRegistryEntry | undefined {
      return this.models.get(opts);
    }

    /** @deprecated Use `models.getBySchema`. */
    getModelEntryBySchema(opts: { schema: object }): IModelRegistryEntry | undefined {
      return this.models.getBySchema(opts);
    }

    /** @deprecated Use `models.list`. */
    getAllModels(): ReadonlyMap<string, IModelRegistryEntry> {
      return this.models.list();
    }

    /** @deprecated Use `models.get({ name }).metadata.settings.authorize`. */
    getModelAuthorizeSettings(opts: { name: string }): IModelAuthorizeSettings | undefined {
      return this.models.get(opts)?.metadata?.settings?.authorize;
    }

    /** @deprecated Use `models.authorize.principals`. */
    getAuthorizeModelPrincipals(opts: { format: typeof AuthorizeModelFormats.ARRAY }): string[];
    getAuthorizeModelPrincipals(opts: {
      format: typeof AuthorizeModelFormats.RECORD;
    }): Record<string, string>;
    getAuthorizeModelPrincipals(opts: { format: TAuthorizeModelFormat }) {
      switch (opts.format) {
        case AuthorizeModelFormats.ARRAY: {
          return this.models.authorize.principals({ format: opts.format });
        }
        case AuthorizeModelFormats.RECORD: {
          return this.models.authorize.principals({ format: opts.format });
        }
        default: {
          return this.models.authorize.principals(opts);
        }
      }
    }

    /** @deprecated Use `models.authorize.settings`. */
    getAuthorizeModelSettings(opts: { format: typeof AuthorizeModelFormats.ARRAY }): Array<{
      name: string;
      authorize: IModelAuthorizeSettings;
      entry: IModelRegistryEntry;
    }>;
    getAuthorizeModelSettings(opts: {
      format: typeof AuthorizeModelFormats.RECORD;
    }): Record<string, { authorize: IModelAuthorizeSettings; entry: IModelRegistryEntry }>;
    getAuthorizeModelSettings(opts: { format: TAuthorizeModelFormat }) {
      switch (opts.format) {
        case AuthorizeModelFormats.ARRAY: {
          return this.models.authorize.settings({ format: opts.format });
        }
        case AuthorizeModelFormats.RECORD: {
          return this.models.authorize.settings({ format: opts.format });
        }
        default: {
          return this.models.authorize.settings(opts);
        }
      }
    }

    /** @deprecated Use `models.relations`. */
    resolveModelRelations(
      modelMeta: Pick<IModelRegistryEntry, 'schema' | 'relationsResolver' | '_builtRelations'>,
    ): unknown {
      return this.models.relations({ entry: modelMeta });
    }

    /** @deprecated Use `models.keyOf`. */
    resolveModelKey(opts: { modelClass: { name: string } }): string {
      return this.models.keyOf(opts);
    }
  };
};
