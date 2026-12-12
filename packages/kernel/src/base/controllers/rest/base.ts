import type { Hook, OpenAPIHono } from '@hono/zod-openapi';
import { DataRangeUtility } from '@/base/repositories/common/types';
import type { TDataRange } from '@/base/repositories/common/types';
import type { TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { LoggerFactory, PerformanceUtility, Parser } from '@venizia/ignis-helpers/core';
import type { Context, Env, Schema, TypedResponse } from 'hono';
import { ResponseFormats } from '../common/constants';
import type { TResponseFormat } from '../common/constants';
import type {
  IAuthRouteConfig,
  IBindRouteOptions,
  IDefineRouteOptions,
  TRouteContext,
  TContextOf,
} from '../common/types';
import { AbstractRestController } from './abstract';
import type { IRequestedExtra, TResponseExtra } from './extras';
import { ResponseExtras } from './extras';

/** How `x-request-count` is read. */
class RequestCountData {
  /** `true` when the header is left out, and for a value that is no boolean word: a client's header fails no request. */
  static isRequested(opts: { header: string | undefined }): boolean {
    const { header } = opts;

    if (header === undefined) {
      return true;
    }

    try {
      return Parser.toBoolean({ input: header });
    } catch (error) {
      LoggerFactory.getLogger([RequestCountData.name]).debug(
        'x-request-count is no boolean | Counted as true | Error: %s',
        error,
      );

      return true;
    }
  }
}

/** Recommended base class for REST controllers with concrete bindRoute and defineRoute implementations. */
export abstract class BaseRestController<
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  Definitions extends Record<string, IAuthRouteConfig> = Record<string, IAuthRouteConfig>,
> extends AbstractRestController<
  RouteEnv,
  RouteSchema,
  BasePath,
  ConfigurableOptions,
  Definitions
> {
  /** Runs a handler task under performance measurement (fixed logger/level/description). */
  measure<R>(opts: { scope: string; args: unknown; task: () => Promise<R> }) {
    return PerformanceUtility.executeWithMeasure({
      logger: this.logger,
      level: 'debug',
      scope: opts.scope,
      description: `execute ${opts.scope}`,
      args: opts.args,
      task: opts.task,
    });
  }

  /** Returns the full `{ count, data }` envelope, or just `data` when the client sent `x-request-count: false`; `X-Response-Count` is set either way. */
  normalizeCountData<
    ResponseSchema,
    RequestContext extends TRouteContext<RouteEnv> = TRouteContext<RouteEnv>,
    ResponseData extends {
      count: number;
      data?: TNullable<ResponseSchema>;
    } = { count: number; data?: TNullable<ResponseSchema> },
  >(opts: { context: RequestContext; payload: ResponseData }) {
    const { context, payload } = opts;
    const useCountData = RequestCountData.isRequested({
      header: context.req.header(HTTP.Headers.REQUEST_COUNT_DATA),
    });

    context.header(HTTP.Headers.RESPONSE_COUNT_DATA, payload.count.toString());

    if (useCountData) {
      return payload;
    }

    // Hono 5 throws on `c.json(undefined)`; a missing row or a void write answers `null`.
    return payload.data ?? null;
  }

  /** `x-request-extra`, parsed: `name`, `-name` (a default switched off) and `name(key,key)`. */
  getRequestedExtras(opts: { context: TRouteContext<RouteEnv> }): Array<IRequestedExtra> {
    return ResponseExtras.parse({ header: opts.context.req.header(HTTP.Headers.REQUEST_EXTRA) });
  }

  /**
   * The one response call. Sets `X-Response-Format`, and with `range` (a list) also `Content-Range` -
   * `payload.count` is the rows of THIS response, never the total - then normalizes count/data per
   * the request-count header.
   *
   * `extra` offers figures beside the rows (see {@link TResponseExtra}): each runs when the client
   * names it in `x-request-extra`, or always when it is a default. When any runs, the body is
   * `{ data, extra }` (with `count` when it is requested); when none does, nothing is computed and the
   * body is what it would be without `extra`. A name the route does not offer is a 400 listing the
   * ones it does.
   */
  respond<R>(opts: {
    context: TRouteContext<RouteEnv>;
    format: TResponseFormat;
    payload: { count: number; data?: TNullable<R> };
    range?: TDataRange;
    extra?: never;
  }): TNullable<R | { count: number; data?: TNullable<R> }>;
  respond<R, Extra extends Record<string, TResponseExtra>>(opts: {
    context: TRouteContext<RouteEnv>;
    format: TResponseFormat;
    payload: { count: number; data?: TNullable<R> };
    range?: TDataRange;
    extra: Extra;
  }): Promise<
    TNullable<
      | R
      | { count: number; data?: TNullable<R> }
      | {
          count?: number;
          data?: TNullable<R>;
          extra: Partial<Record<keyof Extra, unknown>>;
        }
    >
  >;
  respond<R>(opts: {
    context: TRouteContext<RouteEnv>;
    format: TResponseFormat;
    payload: { count: number; data?: TNullable<R> };
    range?: TDataRange;
    extra?: Record<string, TResponseExtra>;
  }): TValueOrPromise<
    TNullable<R | { count?: number; data?: TNullable<R>; extra?: Record<string, unknown> }>
  >;
  respond<R>(opts: {
    context: TRouteContext<RouteEnv>;
    format: TResponseFormat;
    payload: { count: number; data?: TNullable<R> };
    range?: TDataRange;
    extra?: Record<string, TResponseExtra>;
  }) {
    const { context, format, payload, range, extra } = opts;

    if (range) {
      context.header(
        HTTP.Headers.CONTENT_RANGE,
        DataRangeUtility.toContentRange({ range, count: payload.count }),
      );
    }

    context.header(HTTP.Headers.RESPONSE_FORMAT, format);

    if (!extra) {
      return this.normalizeCountData<R>({ context, payload });
    }

    return this.respondWithExtra<R>({ context, payload, extra });
  }

  /** The `extra` half of `respond`: resolves what was asked against what is offered, runs it in parallel. */
  async respondWithExtra<R>(opts: {
    context: TRouteContext<RouteEnv>;
    payload: { count: number; data?: TNullable<R> };
    extra: Record<string, TResponseExtra>;
  }) {
    const { context, payload, extra } = opts;
    const plan = ResponseExtras.resolve({
      requested: this.getRequestedExtras({ context }),
      offered: extra,
    });

    if (plan.size === 0) {
      return this.normalizeCountData<R>({ context, payload });
    }

    const computed = await ResponseExtras.compute({ plan, offered: extra });

    // Rows still counted in the header; the body is an object, since an array cannot carry extras.
    // `x-response-extra` marks it, so a client unwraps `{ data, extra }` only when the server says so.
    context.header(HTTP.Headers.RESPONSE_COUNT_DATA, payload.count.toString());
    context.header(HTTP.Headers.RESPONSE_EXTRA, Object.keys(computed).join(','));
    const useCountData = RequestCountData.isRequested({
      header: context.req.header(HTTP.Headers.REQUEST_COUNT_DATA),
    });

    return useCountData
      ? { count: payload.count, data: payload.data, extra: computed }
      : { data: payload.data, extra: computed };
  }

  /** The list headers without the body, for a list whose body is not a `{ count, data }` envelope: `Content-Range`, `X-Response-Count` = rows in THIS response, `X-Response-Format: array`. Pass a `range`, or `offset` + `total` for an engine that reports those (a search page): the range is derived with the same inclusive-end rule. */
  setListHeaders(
    opts: { context: TRouteContext<RouteEnv>; count: number } & (
      | { range: TDataRange }
      | { offset: number; total: number }
    ),
  ) {
    const { context, count } = opts;
    const range =
      'range' in opts
        ? opts.range
        : DataRangeUtility.buildDataRange({
            offset: opts.offset,
            dataLength: count,
            total: opts.total,
          });

    context.header(HTTP.Headers.CONTENT_RANGE, DataRangeUtility.toContentRange({ range, count }));
    context.header(HTTP.Headers.RESPONSE_COUNT_DATA, count.toString());
    context.header(HTTP.Headers.RESPONSE_FORMAT, ResponseFormats.ARRAY);
  }

  /** A route handler's context is a lightweight custom shape (different `json`/`req.valid` signatures) built on Hono's real Context, not a subtype of the RouteHandler `.openapi()` expects - genuinely different handler types bridged here. */
  toHonoHandler<RouteConfig extends IAuthRouteConfig = IAuthRouteConfig>(opts: {
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
  }) {
    // The context side is checked here: a route context takes Hono's `Context`, whose `valid()` answers `never`.
    const handler: (
      context: Context<RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>> = opts.handler;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- asserts the response side only: a handler's answer is not typed against the route's responses, and Hono's handler types are not inferred here on purpose
    return handler as Parameters<OpenAPIHono<RouteEnv>['openapi']>[1];
  }

  /** Creates a fluent binding for registering a route (call .to() to attach handler). */
  bindRoute<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
  }): IBindRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
    const routeConfigs = this.getRouteConfigs<RouteConfig>({ configs: opts.configs });

    return {
      configs: routeConfigs,
      to: ({ handler }) => {
        return {
          configs: routeConfigs,
          route: this.router.openapi(routeConfigs, this.toHonoHandler({ handler })),
        };
      },
    };
  }

  /** Defines and registers a route with its handler in a single call. */
  defineRoute<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
    hook?: Hook<any, RouteEnv, string, TValueOrPromise<any>>;
  }): IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
    const routeConfigs = this.getRouteConfigs<RouteConfig>({ configs: opts.configs });

    return {
      configs: routeConfigs,
      route: this.router.openapi(
        routeConfigs,
        this.toHonoHandler<RouteConfig>({ handler: opts.handler }),
        opts.hook,
      ),
    };
  }

  /** Defines a JSX route that renders server-side HTML via c.html(). */
  defineJSXRoute<RouteConfig extends IAuthRouteConfig>(opts: {
    configs: RouteConfig;
    handler: (
      context: TContextOf<RouteConfig, RouteEnv>,
    ) => TValueOrPromise<Response | TypedResponse<unknown>>;
    hook?: Hook<any, RouteEnv, string, TValueOrPromise<any>>;
  }): IDefineRouteOptions<RouteConfig, RouteEnv, RouteSchema, BasePath> {
    const routeConfigs = this.getJSXRouteConfigs<RouteConfig>({ configs: opts.configs });

    return {
      configs: routeConfigs,
      route: this.router.openapi(
        routeConfigs,
        this.toHonoHandler<RouteConfig>({ handler: opts.handler }),
        opts.hook,
      ),
    };
  }
}
