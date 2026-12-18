import type { IRPCMetadata } from '@venizia/ignis-kernel';
import type { Env, Schema } from 'hono';
import { AbstractGRPCController } from './abstract.ts';
import type {
  IGRPCBindRouteOptions,
  IGRPCDefineRouteOptions,
  TRPCHandler,
} from './common/types.ts';

/** Recommended base class for gRPC controllers with concrete bindRoute and defineRoute implementations. */
export abstract class BaseGRPCController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ServiceType = unknown,
  ConfigurableOptions extends object = {},
> extends AbstractGRPCController<
  RouteEnv,
  RouteSchema,
  BasePath,
  ServiceType,
  ConfigurableOptions
> {
  /** Creates a fluent binding for registering an RPC (call .to() to attach handler). */
  bindRoute(opts: { configs: IRPCMetadata }): IGRPCBindRouteOptions<RouteEnv> {
    const configs = this.getRouteConfigs({ configs: opts.configs });

    return {
      configs,
      to: ({ handler }) => {
        this.registerRoute({ configs, handler });

        return { configs };
      },
    };
  }

  /** Defines and registers an RPC with its handler in a single call. */
  defineRoute(opts: {
    configs: IRPCMetadata;
    handler: TRPCHandler<unknown, unknown, RouteEnv>;
  }): IGRPCDefineRouteOptions {
    const configs = this.getRouteConfigs({ configs: opts.configs });
    this.registerRoute({ configs, handler: opts.handler });

    return { configs };
  }

  /** Internal: stores handler + configs in definitions. */
  private registerRoute(opts: {
    configs: IRPCMetadata;
    handler: TRPCHandler<unknown, unknown, RouteEnv>;
  }): void {
    const { configs, handler } = opts;
    const logger = this.logger.for('registerRoute');

    if (this.definitions[configs.name]) {
      logger.warn('Overwriting RPC handler | name: %s', configs.name);
    }

    const middlewares = this.buildRPCMiddlewares({ configs });
    this.definitions[configs.name] = { configs, handler, middlewares };
    logger.debug('Registered RPC | name: %s | method: %s', configs.name, configs.method);
  }
}
