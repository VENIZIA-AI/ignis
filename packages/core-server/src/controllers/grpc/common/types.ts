import type { TRouteContext } from '@venizia/ignis-kernel';
import type { IRPCMetadata } from '@venizia/ignis-kernel';
import type {
  ConnectRouter,
  createContextKey,
  createContextValues,
  HandlerContext,
} from '@connectrpc/connect';
import type { UniversalServerRequest, UniversalServerResponse } from '@connectrpc/connect/protocol';
import type { IConfigurable, ISize, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { Env, Hono, Next, Schema } from 'hono';
import type { IConnectNodeModule } from '../native/common/types.ts';

/**
 * The ConnectRPC peer itself, handed over by an application that already holds it. A
 * `bun build --compile` binary carries no `node_modules`, so the lookup {@link GRPCRequestAdapter} makes with
 * `Modular.load` has nothing to resolve against - passing the modules through the gRPC
 * component options (or `Modular.register`) is what a compiled application does instead. Both entry points are needed: the
 * adapter builds its router and context values from `@connectrpc/connect` and converts requests with
 * `@connectrpc/connect/protocol`. Typed as the shape the adapter actually calls, so a wrong module
 * is a compile error rather than a boot crash.
 */
export interface IConnectRPCModule {
  connect: {
    createConnectRouter: (opts?: Record<string, unknown>) => ConnectRouter;
    createContextKey: typeof createContextKey;
    createContextValues: typeof createContextValues;
  };
  /** `@connectrpc/connect-node`: only the native gRPC port needs it. */
  node?: IConnectNodeModule;
  protocol: {
    universalServerRequestFromFetch: (request: Request, context: object) => UniversalServerRequest;
    universalServerResponseToFetch: (response: UniversalServerResponse) => Response;
  };
}

/** What the adapter needs to answer calls of the native gRPC port too. */
export interface IGRPCNativeAdapterOptions {
  /** Aborted when the port stops: every handler's `rpc.signal` follows it. */
  shutdownSignal: AbortSignal;
}

/** Size limits of the RPCs of a controller. */
export interface IGRPCLimits {
  /** The largest message a client may send, decoded. Default 5 MiB (`BodyLimits.DEFAULT_MAX_SIZE`). */
  maxMessageSize?: ISize;
  /** Renamed `maxMessageSize`: the old key is refused. */
  messageSize?: never;
}

/** Configuration options for gRPC controller instantiation. */
export interface IGRPCControllerOptions {
  /** The logger scope, usually the class name. */
  scope: string;
  /** Falls back to @controller decorator path if not provided. */
  path?: string;
}

/**
 * Typed handler signature for gRPC RPC methods. `rpc` is ConnectRPC's own context of the call: `signal` (aborted at the
 * deadline and when the client leaves; a handler that ignores it runs on), `timeoutMs()`, `requestHeader`,
 * `responseHeader` and `responseTrailer`.
 */
export type TRPCHandler<
  RequestType = unknown,
  ResponseType = unknown,
  RouteEnv extends Env = Env,
> = (opts: {
  request: RequestType;
  context: TRouteContext<RouteEnv>;
  rpc: HandlerContext;
}) => TValueOrPromise<ResponseType>;

/** Pre-built middleware function for gRPC auth enforcement. */
export type TRPCMiddleware<RouteEnv extends Env = Env> = (
  context: TRouteContext<RouteEnv>,
  next: Next,
) => TValueOrPromise<void | Response>;

/** Unified registration entry: metadata + handler + pre-built middlewares stored together. */
export interface IRPCRegistration<RouteEnv extends Env = Env> {
  configs: IRPCMetadata;
  handler: TRPCHandler<unknown, unknown, RouteEnv>;
  /** `authenticate` first, then one per `authorize` spec. An empty list is a public RPC: it keeps the idle timeout. */
  middlewares: TRPCMiddleware<RouteEnv>[];
}

/** Return type from defineRoute - contains processed configs. */
export interface IGRPCDefineRouteOptions {
  configs: IRPCMetadata;
}

/** Fluent binding for two-step RPC registration: bindRoute({ configs }).to({ handler }). */
export interface IGRPCBindRouteOptions<RouteEnv extends Env = Env> {
  configs: IRPCMetadata;
  to: (opts: { handler: TRPCHandler<unknown, unknown, RouteEnv> }) => IGRPCDefineRouteOptions;
}

/** gRPC controller interface defining RPC registration and configuration contract. */
export interface IGRPCController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ServiceType = unknown,
  ConfigurableOptions extends object = {},
> extends IConfigurable<ConfigurableOptions> {
  /** The generated service descriptor, from `@controller`. */
  service: ServiceType;
  /** Holds one route per RPC once `configure()` ran; mounted under the controller's path. */
  router: Hono<RouteEnv, RouteSchema, BasePath>;

  /** The registered RPCs, keyed by the method name of the service. */
  definitions: Record<string, IRPCRegistration<RouteEnv>>;

  getRouter(): Hono<RouteEnv, RouteSchema, BasePath>;

  bindRoute(opts: { configs: IRPCMetadata }): IGRPCBindRouteOptions<RouteEnv>;
  defineRoute(opts: {
    configs: IRPCMetadata;
    handler: TRPCHandler<unknown, unknown, RouteEnv>;
  }): IGRPCDefineRouteOptions;
}

/** Result from GRPCRequestAdapter.build(). */
export interface IConnectAdapterResult<RouteEnv extends Env = Env> {
  /** The RPC paths, `/package.Service/Method`, without the controller's path. */
  paths: string[];
  /** One route per RPC, at ConnectRPC's path (`/package.Service/Method`); mount it under the controller's path. */
  router: Hono<RouteEnv>;
}
