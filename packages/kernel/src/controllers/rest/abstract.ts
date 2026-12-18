import { AuthenticationModes } from '#src/auth/authenticate/common/constants/index';
import { authenticate as authenticateFn } from '#src/auth/authenticate/middlewares/authenticate.middleware';
import type { IAuthorizationSpec } from '#src/auth/authorize/common/types/index';
import { authorize as authorizeFn } from '#src/auth/authorize/middlewares/authorize.middleware';
import { FormBodyMiddleware } from '#src/middlewares/form-body/form-body.middleware';
import { AuthenticationStrategyRegistry } from '#src/auth/authenticate/strategies/strategy-registry';
import { DroppedRouteDecorators } from '#src/decorators/routes/common';
import { MetadataRegistry } from '#src/helpers/inversion/registry';
import { RoutePathScopes, type TRoutePathScope } from '#src/controllers/common/constants';
import { OpenAPIResponse } from '#src/models/common/index';
import type { Hook } from '@hono/zod-openapi';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { RouteConfig as HonoRouteConfig } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import type { Env, Schema, TypedResponse } from 'hono';
import { RouterFactories } from '#src/applications/router-factory';
import type {
  IAuthRouteConfig,
  IBindRouteOptions,
  IController,
  IControllerOptions,
  IDefineRouteOptions,
  TRouteHandler,
  TContextOf,
} from '../common/types/index.ts';

// Loading this module makes the application's routers `OpenAPIHono` (see `RouterFactories`).
RouterFactories.registerOpenAPI({
  factory: ({ strict }) => {
    return new OpenAPIHono({ strict });
  },
});

/**
 * The one place an IGNIS route config becomes the type Hono registers. Takes the config without `authenticate` and
 * `authorize`: Hono would publish them in the OpenAPI document. The `Omit` does not enforce that, since a config
 * still holding them is assignable to it; the caller removes them.
 */
const toHono = <RouteConfig extends IAuthRouteConfig>(opts: {
  config: Omit<RouteConfig, 'authenticate' | 'authorize'>;
}): RouteConfig & HonoRouteConfig => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- IAuthRouteConfig deliberately does not extend Hono's RouteConfig: comparing the two checks every zod type of every route
  return opts.config as RouteConfig & HonoRouteConfig;
};

/** True for a route path carrying a path parameter, in either supported syntax: `/{id}` or `/:id`. */
const hasPathParam = (opts: { path: string }): boolean => {
  return /\{[^}]+\}|:[^/]+/.test(opts.path);
};

/** Abstract base class for all REST controllers, providing route registration and auth middleware integration. */
export abstract class AbstractRESTController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  Definitions extends Record<string, IAuthRouteConfig> = Record<string, IAuthRouteConfig>,
>
  extends BaseHelper
  implements IController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions>
{
  isConfigured = false;
  router: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
  path: string;
  definitions: Definitions;

  constructor(opts: IControllerOptions) {
    super(opts);
    const { isStrict = true } = opts;

    const decoratorMetadata = MetadataRegistry.getInstance().controllers.rest.metadata({
      target: new.target,
    });
    const resolvedPath = decoratorMetadata?.path ?? opts.path;

    if (!resolvedPath) {
      throw getError({
        message: `[${new.target.name}] Controller path is required. Provide path via @controller decorator or constructor options.`,
      });
    }

    this.path = resolvedPath;

    this.router = new OpenAPIHono<RouteEnv, RouteSchema, BasePath>({
      strict: isStrict,
      defaultHook: (result, _context) => {
        if (!result.success) {
          throw result.error;
        }
      },
    });
  }

  /** Returns the OpenAPIHono router instance for this controller. */
  getRouter() {
    return this.router;
  }

  /** Registers decorator-defined routes from the metadata registry; `paths` selects them by shape - see the two-phase call in {@link configure}. */
  registerRoutesFromRegistry(opts?: { paths?: TRoutePathScope }): void {
    const { paths = RoutePathScopes.ALL } = opts ?? {};

    const logger = this.logger.for(this.registerRoutesFromRegistry.name);
    DroppedRouteDecorators.report({ logger });

    const routes = MetadataRegistry.getInstance().controllers.rest.routes({
      target: Object.getPrototypeOf(this),
    });

    if (!routes?.size) {
      return;
    }

    const routeDefs = routes.entries();

    for (const [methodName, routeConfigs] of routeDefs) {
      if (
        paths !== RoutePathScopes.ALL &&
        hasPathParam({ path: routeConfigs.path }) !== (paths === RoutePathScopes.PARAM)
      ) {
        continue;
      }

      // Dynamic dispatch by decorator-recorded method name - the controller class has no static index signature, so this read cannot be typed narrower than `unknown`.
      const handler: unknown = Reflect.get(this, methodName);

      if (typeof handler !== 'function') {
        logger.warn('Route method "%s" not found on controller', String(methodName));
        continue;
      }

      this.bindRoute({ configs: routeConfigs }).to({
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the method is found by its decorated name; it is checked to be a function, and its signature is the decorator's promise
        handler: (handler as TRouteHandler<RouteEnv>).bind(this),
      });
    }
  }

  /** Configures the controller by binding all routes and registering decorator-based routes. Idempotent. */
  async configure(
    opts?: ConfigurableOptions,
  ): Promise<OpenAPIHono<RouteEnv, RouteSchema, BasePath>> {
    if (this.isConfigured) {
      return this.router;
    }

    const t = performance.now();
    const logger = this.logger.for(this.configure.name);

    const configureOptions = opts ?? {};
    logger.info('START | Binding controller | Options: %j', configureOptions);

    // Hono matches in registration order, so registration runs by SHAPE not source: every static path first, then binding()'s routes, then the generated defaults, then decorator param routes last (`/{id}` early would eat `/count`).
    this.registerRoutesFromRegistry({ paths: RoutePathScopes.STATIC });
    await this.binding();
    await this.bindDefaultRoutes();
    this.registerRoutesFromRegistry({ paths: RoutePathScopes.PARAM });

    this.isConfigured = true;
    logger.info('DONE | Binding controller | Took: %s (ms)', performance.now() - t);

    return this.router;
  }

  /** @internal Builds auth + custom middlewares and security specs from route config. */
  buildRouteMiddlewares<RouteConfig extends IAuthRouteConfig>(opts: { configs: RouteConfig }) {
    const { authenticate, authorize, ...restConfig } = opts.configs;
    const security: Array<Record<string, string[]>> = [];
    const mws: ReturnType<typeof authenticateFn>[] = [];

    if (authenticate) {
      const { strategies, mode = AuthenticationModes.ANY } = authenticate;

      // Refused, not skipped: a route is public only with no `authenticate`.
      if (!Array.isArray(strategies) || strategies.length === 0) {
        const route = `${restConfig.method?.toUpperCase()} ${restConfig.path}`;

        throw getError({
          message: `[${this.constructor.name}] Route "${route}": authenticate names no strategy | name one in authenticate.strategies, or remove authenticate for a public route`,
        });
      }

      // Boot-time and NON-fatal: names a misspelled strategy at error level instead of leaving it as
      // a 401 nobody can explain. Deliberately not a throw - `AuthControllerFactory.build` hard-codes `jwt`
      // on four routes, and ANY mode tolerates a strategy that does not resolve, so failing here would
      // stop applications booting that work today. `assertRegistered` is there for an application that
      // does want the hard failure.
      AuthenticationStrategyRegistry.getInstance().reportUnregistered({
        names: strategies,
        scope: this.constructor.name,
      });

      security.push(
        ...strategies.map((strategy: string) => {
          return { [strategy]: [] };
        }),
      );
      mws.push(authenticateFn({ strategies, mode }));
    }

    // Inject authorize middleware AFTER authenticate
    if (authorize) {
      const specs: IAuthorizationSpec[] = Array.isArray(authorize) ? authorize : [authorize];

      for (const spec of specs) {
        mws.push(authorizeFn({ spec }));
      }
    }

    const configuredMiddleware = restConfig.middleware;
    const extraMws = Array.isArray(configuredMiddleware)
      ? configuredMiddleware
      : [configuredMiddleware];

    for (const mw of extraMws) {
      if (!mw) {
        continue;
      }

      mws.push(mw);
    }

    // Last: an application middleware and any size check run before the body is read.
    if (FormBodyMiddleware.hasFormBody({ content: restConfig.request?.body?.content })) {
      mws.push(FormBodyMiddleware.read);
    }

    return { restConfig, security, mws };
  }

  /** Processes route config, injecting auth middleware and OpenAPI security specs. */
  getRouteConfigs<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
  }): RouteConfig & HonoRouteConfig & { getRoutingPath(): string } {
    const { restConfig, security, mws } = this.buildRouteMiddlewares(opts);
    const { tags = [] } = restConfig;

    // `restConfig` is the config without `authenticate`/`authorize`, which stay out of the registered route and the OpenAPI document; the injected middleware, tags and security replace its own.
    return createRoute(
      toHono<RouteConfig>({
        config: Object.assign({}, restConfig, {
          middleware: mws,
          tags: [...tags, this.scope],
          security,
        }),
      }),
    );
  }

  /** Like getRouteConfigs but adds HTML response schema for JSX rendering. */
  getJSXRouteConfigs<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
  }): RouteConfig & HonoRouteConfig & { getRoutingPath(): string } {
    const { restConfig, security, mws } = this.buildRouteMiddlewares(opts);
    const { responses, tags = [] } = restConfig;

    return createRoute(
      toHono<RouteConfig>({
        config: Object.assign({}, restConfig, {
          middleware: mws,
          responses: Object.assign(
            {},
            OpenAPIResponse.html({ description: 'HTML page' }),
            responses,
          ),
          tags: [...tags, this.scope],
          security,
        }),
      }),
    );
  }
  /** Override to register routes using bindRoute or defineRoute. */
  abstract binding(): TValueOrPromise<void>;

  /** Registers the routes a generated controller brings; runs after `binding()`, so a route declared there wins a path the defaults also match. */
  bindDefaultRoutes(): TValueOrPromise<void> {}

  /** Creates a fluent binding for registering a route (call .to() to attach handler). */
  abstract bindRoute<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
  }): IBindRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>;

  /** Defines and registers a route with its handler in a single call. */
  abstract defineRoute<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
    hook?: Hook<any, RouteEnv, string, TValueOrPromise<any>>;
  }): IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>;
}
