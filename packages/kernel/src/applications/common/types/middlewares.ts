import type { Context } from 'hono';
import type { IDuration, ISize, TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';

/** Options shared by every configurable middleware. Extra keys are allowed. */
export interface IBaseMiddlewareOptions {
  /**
   * Only `false` switches the middleware off.
   *
   * @default true
   */
  enable?: boolean;
  path?: string;
  [extra: string | symbol]: unknown;
}

/** Allowed origin for CORS: one origin, a list of origins, or a function that returns the origin to echo (or nothing to reject). A string or a list entry may be a subdomain wildcard such as `https://*.example.com`, or a pattern with `:*` for any port such as `http://localhost:*` or `https://*.example.com:*`: the scheme is matched exactly, so is the port unless it is `*`, the apex domain is not included by a subdomain wildcard, and the bare `'*'` still means any origin. */
export type TOrigin =
  | string
  | string[]
  | ((origin: string, c: Context) => TNullable<Promise<TNullable<string>> | string>);

/** Options of the CORS middleware the framework installs first. `origin` is required. */
export interface ICORSOptions extends IBaseMiddlewareOptions {
  origin: TOrigin;
  allowMethods?: string[] | ((origin: string, c: Context) => TValueOrPromise<string[]>);
  allowHeaders?: string[];
  /** How long a browser may cache the preflight answer (sent as whole seconds). */
  maxAge?: IDuration;
  credentials?: boolean;
  exposeHeaders?: string[];
}

/**
 * Options of the body limit middleware the framework installs right after the request id. `maxSize` is an `ISize`, e.g. `{ value: 5, unit: SizeUnits.MEGABYTE }`.
 *
 * Unset (no `bodyLimit` key), every route gets `BodyLimits.DEFAULT_MAX_SIZE`, 5 MiB. Configured, it replaces
 * the default (with a `path`, only the routes under it are limited). `enable: false` removes the limit. A route
 * that takes larger bodies puts `BodyLimits.route({ maxSize })` in its `middleware`.
 */
export interface IBodyLimitOptions extends IBaseMiddlewareOptions {
  maxSize: ISize;
  onError?: (c: Context) => TValueOrPromise<Response>;
}

/** The `configs.middlewares` shape: the framework middleware you configure. Extra keys are allowed. */
export interface IMiddlewareConfigs {
  /** Installed first, before the request id and the body limit, so early framework responses carry its headers. */
  cors?: ICORSOptions;
  /** Installed right after the request id, ahead of every other middleware, so none of them reads a body over it. */
  bodyLimit?: IBodyLimitOptions;
  [extra: string | symbol]: unknown;
}
