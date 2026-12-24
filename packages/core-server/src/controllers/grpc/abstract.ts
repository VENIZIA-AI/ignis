import type { ConnectRouter, Interceptor } from '@connectrpc/connect';
import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import type { IRPCMetadata } from '@venizia/ignis-kernel';
import {
  authenticate as authenticateFn,
  AuthenticationModes,
  AuthenticationStrategyRegistry,
  authorize as authorizeFn,
  MetadataRegistry,
  RouteConfigResolver,
} from '@venizia/ignis-kernel';
import type { Env, Schema } from 'hono';
import { Hono } from 'hono';
import { GRPCRequestAdapter } from './adapter.ts';
import type {
  IConnectRPCModule,
  IGRPCBindRouteOptions,
  IGRPCController,
  IGRPCControllerOptions,
  IGRPCDefineRouteOptions,
  IGRPCLimits,
  IGRPCNativeAdapterOptions,
  IRPCRegistration,
  TRPCHandler,
  TRPCMiddleware,
} from './common/types.ts';

/** Abstract base class for gRPC controllers, providing RPC registration and ConnectRPC integration. */
export abstract class AbstractGRPCController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ServiceType = Parameters<ConnectRouter['service']>[0],
  ConfigurableOptions extends object = {},
>
  extends BaseHelper
  implements IGRPCController<RouteEnv, RouteSchema, BasePath, ServiceType, ConfigurableOptions>
{
  isConfigured = false;

  /** The registered RPCs, keyed by the method name of the service. */
  definitions: Record<string, IRPCRegistration<RouteEnv>> = {};

  /** ConnectRPC service definition from @controller metadata. */
  service: ServiceType;
  /** The mount path under the application's base path; `@controller`'s `path` wins over the constructor's. */
  path: string;
  /** Assigned by GRPCComponent from its options, before configure(). Absent means the adapter resolves the peer itself. */
  connectRPCModule?: IConnectRPCModule;
  /** ConnectRPC interceptors, assigned by GRPCComponent from its options before configure(). Applied to every RPC this controller registers. */
  interceptors?: Interceptor[];
  /** Size limits, assigned by GRPCComponent from its options before configure(). */
  limits?: IGRPCLimits;
  /** Assigned by GRPCComponent when the native gRPC port is on, before configure(). */
  native?: IGRPCNativeAdapterOptions;
  /** Assigned by GRPCComponent before configure(): aborted when `stop()` runs out of time on the application port. */
  shutdownTimeoutSignal?: AbortSignal;
  /** The `/package.Service/Method` paths this controller serves; empty until configure(). */
  rpcPaths: string[] = [];
  /** The server's `idleTimeout`, assigned by GRPCComponent before configure(). */
  idleTimeout?: IDuration;
  router: Hono<RouteEnv, RouteSchema, BasePath>;

  constructor(opts: IGRPCControllerOptions) {
    super(opts);

    const decoratorMetadata = MetadataRegistry.getInstance().controllers.grpc.metadata({
      target: new.target,
    });

    const resolvedPath = decoratorMetadata?.path ?? opts.path;

    if (!resolvedPath) {
      throw getError({
        message: `[${new.target.name}] Controller path is required. Provide path via @controller decorator or constructor options.`,
      });
    }

    this.path = resolvedPath;

    this.router = new Hono<RouteEnv, RouteSchema, BasePath>();

    if (decoratorMetadata?.service) {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- decorator metadata keeps `service` as `unknown`; `ServiceType` is this class's generic, tied to it only at the decorator
      this.service = decoratorMetadata.service as ServiceType;
    } else {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `ServiceType` is unbounded, so `undefined` cannot be shown to overlap it: the value is unset until `binding()`
      this.service = undefined as ServiceType;
    }
  }

  /** Returns the per-controller sub-router. */
  getRouter() {
    return this.router;
  }

  /** Builds pre-built auth middleware from RPC config (symmetric with REST's buildRouteMiddlewares). */
  buildRPCMiddlewares(opts: { configs: IRPCMetadata }): TRPCMiddleware<RouteEnv>[] {
    const { configs } = opts;
    const mws: TRPCMiddleware<RouteEnv>[] = [];

    if (configs.authenticate) {
      const { strategies = [], mode = AuthenticationModes.ANY } = configs.authenticate;

      // Refused, not skipped: a gate that names no strategy would leave the RPC public.
      if (!Array.isArray(strategies) || strategies.length === 0) {
        throw getError({
          message: `[${this.constructor.name}] RPC "${configs.name}": authenticate names no strategy | name one in authenticate.strategies, or remove authenticate for a public RPC`,
        });
      }

      // Same boot-time guard the REST controller applies. Fixing only REST would leave every RPC
      // with a misspelled strategy name silently unreachable.
      AuthenticationStrategyRegistry.getInstance().reportUnregistered({
        names: strategies,
        scope: this.constructor.name,
      });

      const authMw = authenticateFn({ strategies, mode });

      mws.push((context, next) => {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the middleware is typed for Hono's `Context`; `TRouteContext` declares `json` and `req.valid` differently and is no subtype
        return authMw(context as any, next);
      });
    }

    // Inject authorize middleware AFTER authenticate
    if (configs.authorize) {
      const specs = RouteConfigResolver.toAuthorizeSpecs({
        authorize: configs.authorize,
        name: `[${this.constructor.name}] RPC "${configs.name}"`,
      });

      for (const spec of specs) {
        const authzMw = authorizeFn({ spec });
        mws.push((context, next) => {
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the middleware is typed for Hono's `Context`; `TRouteContext` declares `json` and `req.valid` differently and is no subtype
          return authzMw(context as any, next);
        });
      }
    }

    return mws;
  }

  /** Processes RPC config (symmetric with REST's getRouteConfigs). Returns configs as-is. */
  getRouteConfigs(opts: { configs: IRPCMetadata }): IRPCMetadata {
    return opts.configs;
  }

  /** Registers RPC methods defined via @rpc/@unary/@serverStream/etc. decorators from the metadata registry. */
  registerRPCsFromRegistry(): void {
    const rpcs = MetadataRegistry.getInstance().controllers.grpc.rpcs({
      target: Object.getPrototypeOf(this),
    });

    if (!rpcs?.size) {
      return;
    }

    const logger = this.logger.for(this.registerRPCsFromRegistry.name);

    for (const [methodName, rpcMetadata] of rpcs) {
      // Dynamic dispatch by decorator-recorded method name - the controller class has no static index signature, so this read cannot be typed narrower than `unknown`.
      const handler: unknown = Reflect.get(this, methodName);

      if (typeof handler !== 'function') {
        logger.warn('RPC method "%s" not found on controller', String(methodName));
        continue;
      }

      const configs = this.getRouteConfigs({ configs: rpcMetadata });

      this.bindRoute({ configs }).to({
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the method is found by its decorated name; it is checked to be a function, and its signature is the decorator's promise
        handler: (handler as TRPCHandler<unknown, unknown, RouteEnv>).bind(this),
      });

      logger.debug(
        'Registered RPC | name: %s | method: %s | type: %s',
        rpcMetadata.name,
        String(methodName),
        rpcMetadata.method,
      );
    }
  }

  /** Configures the controller by binding all RPCs, registering decorator-based RPCs, and mounting the adapter. Idempotent. */
  async configure(opts?: ConfigurableOptions): Promise<void> {
    if (this.isConfigured) {
      return;
    }

    const t = performance.now();
    const logger = this.logger.for(this.configure.name);

    logger.info('START | Binding gRPC controller | Options: %j', opts ?? {});

    await this.binding();
    this.registerRPCsFromRegistry();

    const adapter = await GRPCRequestAdapter.build({
      controller: this,
      module: this.connectRPCModule,
      interceptors: this.interceptors,
      limits: this.limits,
      native: this.native,
      shutdownTimeoutSignal: this.shutdownTimeoutSignal,
      idleTimeout: this.idleTimeout,
    });
    this.rpcPaths = adapter.paths;
    this.router.route('/', adapter.router);

    if (adapter.paths.length > 0) {
      logger.debug('Adapter paths: %j', adapter.paths);
    }

    this.isConfigured = true;
    logger.info('DONE | Binding gRPC controller | Took: %s (ms)', performance.now() - t);
  }

  /** Override to register RPCs using bindRoute or defineRoute. */
  abstract binding(): TValueOrPromise<void>;

  /** Creates a fluent binding for registering an RPC (call .to() to attach handler). */
  abstract bindRoute(opts: { configs: IRPCMetadata }): IGRPCBindRouteOptions<RouteEnv>;

  /** Defines and registers an RPC with its handler in a single call. */
  abstract defineRoute(opts: {
    configs: IRPCMetadata;
    handler: TRPCHandler<unknown, unknown, RouteEnv>;
  }): IGRPCDefineRouteOptions;
}
