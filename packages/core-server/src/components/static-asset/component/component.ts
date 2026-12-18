import { type BaseApplication } from '#src/applications/index';
import { BaseComponent } from '@venizia/ignis-kernel';
import { inject } from '#src/metadata/index';
import { CoreBindings } from '@venizia/ignis-kernel';
import { Binding } from '@venizia/ignis-kernel';
import { type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { StaticAssetBindingKeys, type TStaticAssetComponentOptions } from '../common/index.ts';
import type { TMetaLinkCompatibleSchema, TMetaLinkSchema } from '../models/index.ts';
import { StaticAssetControllerFactory } from '../controller/index.ts';
import { StaticAssetEntry, type IStaticAssetResolvedEntry } from './entry.ts';

/** `Schema` is the MetaLink table the application binds. It has to live on the CLASS, not only on the options: `component(Ctor, { options })` infers the options from the class, so a class pinned to the shipped table can only carry options for that table. */
export class StaticAssetComponent<
  Schema extends TMetaLinkCompatibleSchema = TMetaLinkSchema,
> extends BaseComponent<TStaticAssetComponentOptions<Schema>> {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: StaticAssetComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [StaticAssetBindingKeys.STATIC_ASSET_OPTIONS]: Binding.bind({
          key: StaticAssetBindingKeys.STATIC_ASSET_OPTIONS,
        }).toValue({}),
      },
    });
  }

  override binding(): TValueOrPromise<void> {
    // Direct options win. The key is the path for an application that registers this component
    // through `configs.artifacts`, where an index carries classes and no options.
    const componentOptions =
      this.options ??
      // The key is typed with the widest schema; this component is generic over its own, so it names it.
      this.application.get<TStaticAssetComponentOptions<Schema>>({
        key: StaticAssetBindingKeys.STATIC_ASSET_OPTIONS,
      });

    const componentEntries = Object.entries(componentOptions);

    for (const [key, entry] of componentEntries) {
      const resolved = StaticAssetEntry.resolve({ key, entry });
      const services = this.bindDirectUploadServices({ key, resolved });

      this.application.controller(
        StaticAssetControllerFactory.build<Schema>({ key, entry, ...services }),
      );

      this.application.logger.info(
        `[binding] Asset storage is bound | Key: %s | Mount: %s | Storage type: %s | Direct upload: %s | MetaLink: %s`,
        key,
        resolved.basePath,
        resolved.storage,
        resolved.directUpload !== undefined,
        resolved.metaLink !== undefined,
      );
    }
  }

  /** One pair of services per entry that turns direct upload on. The routes run the very objects an application's service resolves from the keys. */
  private bindDirectUploadServices(opts: {
    key: string;
    resolved: IStaticAssetResolvedEntry<Schema>;
  }) {
    const { key, resolved } = opts;
    const services = StaticAssetEntry.buildDirectUploadServices({ resolved });

    if (!services) {
      return undefined;
    }

    this.application
      .bind({ key: StaticAssetBindingKeys.policyService({ name: key }) })
      .toValue(services.policyService);
    this.application
      .bind({ key: StaticAssetBindingKeys.commitService<Schema>({ name: key }) })
      .toValue(services.commitService);

    return services;
  }
}
