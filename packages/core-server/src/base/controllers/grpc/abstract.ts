import type { ConnectRouter, Interceptor } from '@connectrpc/connect';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import type { IAuthorizationSpec, IRpcMetadata } from '@venizia/ignis-kernel';
import {
  authenticate as authenticateFn,
  AuthenticationModes,
  AuthenticationStrategyRegistry,
  authorize as authorizeFn,
  ControllerTransports,
  MetadataRegistry,
} from '@venizia/ignis-kernel';
import type { Env, Schema } from 'hono';
import { Hono } from 'hono';
import { GrpcRequestAdapter } from './adapter';
import type {
  IConnectRpcModule,
  IGrpcBindRouteOptions,
  IGrpcController,
  IGrpcControllerOptions,
  IGrpcDefineRouteOptions,
  IGrpcLimits,
  IGrpcNativeAdapterOptions,
  IRpcRegistration,
  TRpcHandler,
  TRpcMiddleware,
} from './common/types';

/** Abstract base class for gRPC controllers, providing RPC registration and ConnectRPC integration. */
export abstract class AbstractGrpcController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ServiceType = Parameters<ConnectRouter['service']>[0],
  ConfigurableOptions extends object = {},
>
  extends BaseHelper
  implements IGrpcController<RouteEnv, RouteSchema, BasePath, ServiceType, ConfigurableOptions>
{
  isConfigured = false;

  /** The registered RPCs, keyed by the method name of the service. */
  definitions: Record<string, IRpcRegistration<RouteEnv>> = {};

  /** ConnectRPC service definition from @controller metadata. */
  service: ServiceType;
  /** The mount path under the application's base path; `@controller`'s `path` wins over the constructor's. */
  path: string;
  /** Assigned by GrpcComponent from its options, before configure(). Absent means the adapter resolves the peer itself. */
  connectRpcModule?: IConnectRpcModule;
  /** ConnectRPC interceptors, assigned by GrpcComponent from its options before configure(). Applied to every RPC this controller registers. */
  interceptors?: Interceptor[];
  /** Size limits, assigned by GrpcComponent from its options before configure(). */
  limits?: IGrpcLimits;
  /** Assigned by GrpcComponent when the native gRPC port is on, before configure(). */
  native?: IGrpcNativeAdapterOptions;
  /** Assigned by GrpcComponent before configure(): aborted when `stop()` runs out of time on the application port. */
  shutdownTimeoutSignal?: AbortSignal;
  /** The `/package.Service/Method` paths this controller serves; empty until configure(). */
  rpcPaths: string[] = [];
  /** The server's `idleTimeout` in seconds, assigned by GrpcComponent before configure(). */
  idleTimeout?: number;
  router: Hono<RouteEnv, RouteSchema, BasePath>;

  constructor(opts: IGrpcControllerOptions) {
    super(opts);

    const decoratorMetadata = MetadataRegistry.getInstance().controllers.metadata({
      target: new.target,
    });

    const decoratedPath =
      decoratorMetadata?.transport === ControllerTransports.IPC
        ? undefined
        : decoratorMetadata?.path;
    const resolvedPath = decoratedPath ?? opts.path;

    if (!resolvedPath) {
      throw getError({
        message: `[${new.target.name}] Controller path is required. Provide path via @controller decorator or constructor options.`,
      });
    }

    this.path = resolvedPath;

    this.router = new Hono<RouteEnv, RouteSchema, BasePath>();

    if (decoratorMetadata?.transport === ControllerTransports.GRPC && decoratorMetadata.service) {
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
  buildRpcMiddlewares(opts: { configs: IRpcMetadata }): TRpcMiddleware<RouteEnv>[] {
    const { configs } = opts;
    const mws: TRpcMiddleware<RouteEnv>[] = [];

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

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the middleware is typed for Hono's `Context`; `TRouteContext` declares `json` and `req.valid` differently and is no subtype
      mws.push((context, next) => authMw(context as any, next));
    }

    // Inject authorize middleware AFTER authenticate
    if (configs.authorize) {
      const specs: IAuthorizationSpec[] = Array.isArray(configs.authorize)
        ? configs.authorize
        : [configs.authorize];

      for (const spec of specs) {
        const authzMw = authorizeFn({ spec });
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the middleware is typed for Hono's `Context`; `TRouteContext` declares `json` and `req.valid` differently and is no subtype
        mws.push((context, next) => authzMw(context as any, next));
      }
    }

    return mws;
  }

  /** Processes RPC config (symmetric with REST's getRouteConfigs). Returns configs as-is. */
  getRouteConfigs(opts: { configs: IRpcMetadata }): IRpcMetadata {
    return opts.configs;
  }

  /** Registers RPC methods defined via @rpc/@unary/@serverStream/etc. decorators from the metadata registry. */
  registerRpcsFromRegistry(): void {
    const rpcs = MetadataRegistry.getInstance().controllers.grpc.rpcs({
      target: Object.getPrototypeOf(this),
    });

    if (!rpcs?.size) {
      return;
    }

    const logger = this.logger.for(this.registerRpcsFromRegistry.name);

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
        handler: (handler as TRpcHandler<unknown, unknown, RouteEnv>).bind(this),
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
    this.registerRpcsFromRegistry();

    const adapter = await GrpcRequestAdapter.build({
      controller: this,
      module: this.connectRpcModule,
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
  abstract bindRoute(opts: { configs: IRpcMetadata }): IGrpcBindRouteOptions<RouteEnv>;

  /** Defines and registers an RPC with its handler in a single call. */
  abstract defineRoute(opts: {
    configs: IRpcMetadata;
    handler: TRpcHandler<unknown, unknown, RouteEnv>;
  }): IGrpcDefineRouteOptions;
}
