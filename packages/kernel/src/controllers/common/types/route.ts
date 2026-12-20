import type { TAuthMode, TAuthStrategy } from '#src/auth/authenticate/common/constants/index';
import type { IAuthorizationSpec } from '#src/auth/authorize/common/types/index';
import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import type { OpenAPIHono, RouteConfig as HonoRouteConfig, z } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { Env, Schema, TypedResponse } from 'hono';
import type { TContextOf } from './context.ts';

/** Registered route with its configuration and router instance. */
export interface IDefineRouteOptions<
  RouteConfig extends IAuthRouteConfig,
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
> {
  /**
   * The config given, typed as given; at run time it is what the framework registered: without `authenticate` and
   * `authorize`, with the middleware, tags and security it added.
   */
  configs: RouteConfig;
  route: OpenAPIHono<RouteEnv, RouteSchema, BasePath>;
}

/** Fluent binding for two-step route registration: bindRoute({ configs }).to({ handler }). */
export interface IBindRouteOptions<
  RouteConfig extends IAuthRouteConfig,
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
> {
  configs: RouteConfig;
  to: (opts: {
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
  }) => IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath>;
}

/** A route of an IGNIS controller: Hono's route config and the framework's `authenticate` and `authorize`. */
export interface IAuthRouteConfig extends HonoRouteConfig {
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}

/** Per-route authentication config: { skip: true } or { strategies, mode }. */
export type TRouteAuthenticateConfig =
  | { skip: true }
  | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };

/** Per-route authorization config: { skip: true }, single spec, or array of specs. */
export type TRouteAuthorizeConfig = { skip: true } | IAuthorizationSpec | IAuthorizationSpec[];

/** Per-route auth config. Endpoint config takes precedence over controller-level config. */
export type TRouteAuthConfig = {
  authenticate?: TRouteAuthenticateConfig;
  authorize?: TRouteAuthorizeConfig;
};

/** OpenAPI response header object */
export type TResponseHeaderObject = {
  description?: string;
  schema: { type: 'string'; examples?: string[] };
};

/** OpenAPI response headers format */
export type TResponseHeaders = Record<string, TResponseHeaderObject>;

/** What a CRUD route lets a caller override: auth, the request schemas (params, query, body, headers) and the response schema and headers. */
export type TCustomizableRouteConfig = TRouteAuthConfig & {
  request?: {
    params?: TAnyObjectSchema;
    query?: TAnyObjectSchema;
    body?: TAnyObjectSchema;
    headers?: TAnyObjectSchema;
  };
  response?: {
    schema?: z.ZodType;
    headers?: TResponseHeaders;
  };
};

/** Per-route configuration for CRUD controller endpoints (auth, request, response). */
export interface ICustomizableRoutes<
  RouteConfig extends TCustomizableRouteConfig = TCustomizableRouteConfig,
> {
  count?: RouteConfig;
  find?: RouteConfig;
  findById?: RouteConfig;
  findOne?: RouteConfig;
  create?: RouteConfig;
  updateById?: RouteConfig;
  updateBy?: RouteConfig;
  deleteById?: RouteConfig;
  deleteBy?: RouteConfig;
  restoreById?: RouteConfig;
  restoreBy?: RouteConfig;
}

/** The repository methods the restore routes call. */
type TRestorableMethods = { restoreById: unknown; restoreBy: unknown };

/**
 * The routes of a CRUD controller: only a listed route exists, as `true` (on, with its defaults) or a config
 * (on, with overrides). `restoreById` and `restoreBy` are listed only for a repository that has both methods.
 */
export type TCRUDRoutes<Repository extends object = TRestorableMethods> = {
  [Key in keyof ICustomizableRoutes]?: Key extends keyof TRestorableMethods
    ? Repository extends TRestorableMethods
      ? true | TCustomizableRouteConfig
      : never
    : true | TCustomizableRouteConfig;
};
