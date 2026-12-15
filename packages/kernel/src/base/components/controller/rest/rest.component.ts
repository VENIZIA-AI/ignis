import type { RestApplication } from '@/base/applications/rest';
import { ControllerTransports } from '@/base/controllers/common/constants';
import type { AbstractRestController } from '@/base/controllers/rest/abstract';
import { BindingNamespaces } from '@/common/bindings';
import { Binding, BindingValueTypes, MetadataRegistry } from '@/helpers/inversion';
import { BaseComponent } from '../../base';
import type { Env, Schema } from 'hono';
import { getError } from '@venizia/ignis-helpers/core';
import { HTTP, ObjectUtility } from '@venizia/ignis-helpers/common';
import type { IRestComponentConfig } from './common/types';
import { RestBindingKeys } from './common/types';

const DEFAULT_OPTIONS: IRestComponentConfig = {};

/**
 * Generic over the same Hono env/schema/base-path `RestApplication` is: a bare `RestApplication`
 * parameter (defaulting to `RestApplication<Env, {}, '/'>`) fails to typecheck when passed `this`
 * from inside a differently-instantiated generic `RestApplication` subclass - `defaultHook`'s
 * contravariance makes the defaulted instantiation incompatible with an arbitrary one. Matching the
 * caller's own instantiation here removes the mismatch instead of widening to `any`.
 */
export class RestComponent<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends BaseComponent {
  constructor(private application: RestApplication<AppEnv, AppSchema, BasePath>) {
    super({
      scope: RestComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [RestBindingKeys.REST_COMPONENT_OPTIONS]: Binding.bind({
          key: RestBindingKeys.REST_COMPONENT_OPTIONS,
        }).toValue(DEFAULT_OPTIONS),
      },
    });
  }

  override async binding(): Promise<void> {
    const logger = this.logger.for(this.binding.name);
    const router = this.application.getRootRouter();

    await this.application.drainByTag<AbstractRestController>({
      tag: BindingNamespaces.CONTROLLER,
      configured: new Set<string>(),
      onEach: async ({ binding }) => {
        const target = binding.getBindingMeta({ type: BindingValueTypes.CLASS });

        if (!target) {
          return;
        }

        const metadata = MetadataRegistry.getInstance().controllers.metadata({ target });

        // Skip gRPC controllers (GrpcComponent configures them) and IPC controllers (no server mounts them)
        if (
          metadata?.transport === ControllerTransports.GRPC ||
          metadata?.transport === ControllerTransports.IPC
        ) {
          return;
        }

        if (!metadata?.path || ObjectUtility.isEmpty({ value: metadata.path })) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[registerControllers] key: '${binding.key}' | Invalid controller metadata, 'path' is required for controller metadata`,
          });
        }

        const instance = this.application.get<AbstractRestController>({
          key: binding.key,
          isOptional: false,
        });

        if (!instance) {
          logger.debug('No binding instance | key: %s', binding.key);

          return;
        }

        await instance.configure();
        router.route(metadata.path, instance.getRouter());

        logger.info('Configured REST controller | key: %s | path: %s', binding.key, metadata.path);
      },
    });
  }
}
