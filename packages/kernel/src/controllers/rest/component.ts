import type { RESTApplication } from '#src/applications/rest';
import { ControllerTransports } from '#src/controllers/common/constants';
import type { AbstractRESTController } from '#src/controllers/rest/abstract';
import { BindingNamespaces } from '#src/common/bindings';
import { Binding, BindingValueTypes, MetadataRegistry } from '#src/helpers/inversion/index';
import { BaseComponent } from '#src/components/base';
import type { Env, Schema } from 'hono';
import { getError } from '@venizia/ignis-helpers/core';
import { HTTP, Value } from '@venizia/ignis-helpers/common';
import type { IRESTComponentConfig } from './component-types.ts';
import { RESTBindingKeys } from './component-types.ts';

const DEFAULT_OPTIONS: IRESTComponentConfig = {};

/**
 * Generic over the same Hono env/schema/base-path `RESTApplication` is: a bare `RESTApplication`
 * parameter (defaulting to `RESTApplication<Env, {}, '/'>`) fails to typecheck when passed `this`
 * from inside a differently-instantiated generic `RESTApplication` subclass - `defaultHook`'s
 * contravariance makes the defaulted instantiation incompatible with an arbitrary one. Matching the
 * caller's own instantiation here removes the mismatch instead of widening to `any`.
 */
export class RESTComponent<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends BaseComponent {
  constructor(private application: RESTApplication<AppEnv, AppSchema, BasePath>) {
    super({
      scope: RESTComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [RESTBindingKeys.REST_COMPONENT_OPTIONS]: Binding.bind({
          key: RESTBindingKeys.REST_COMPONENT_OPTIONS,
        }).toValue(DEFAULT_OPTIONS),
      },
    });
  }

  override async binding(): Promise<void> {
    const logger = this.logger.for(this.binding.name);
    const router = this.application.getRootRouter();

    await this.application.drainByTag<AbstractRESTController>({
      tag: BindingNamespaces.CONTROLLER,
      configured: new Set<string>(),
      onEach: async ({ binding }) => {
        const target = binding.getBindingMeta({ type: BindingValueTypes.CLASS });

        if (!target) {
          return;
        }

        const metadata = MetadataRegistry.getInstance().controllers.metadata({ target });

        // Skip gRPC controllers (GRPCComponent configures them) and IPC controllers (no server mounts them)
        if (
          metadata?.transport === ControllerTransports.GRPC ||
          metadata?.transport === ControllerTransports.IPC
        ) {
          return;
        }

        if (!metadata?.path || Value.isEmpty({ value: metadata.path })) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[registerControllers] key: '${binding.key}' | Invalid controller metadata, 'path' is required for controller metadata`,
          });
        }

        const instance = this.application.get<AbstractRESTController>({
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
