import {
  HTTP,
  type ISize,
  SizeMultipliers,
  SizeUnits,
  type TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';
import { RequestErrors } from '../middlewares/common/errors.ts';

/** Marks a middleware as the body limit of ONE route. A registry symbol, so two installed copies of this package still read each other's marks. */
const ROUTE_BODY_LIMIT: unique symbol = Symbol.for('@venizia/ignis-kernel/route-body-limit');

/** Marks a route whose handler reads the body itself, as it arrives. */
const STREAMED_BODY: unique symbol = Symbol.for('@venizia/ignis-kernel/streamed-body');

/**
 * The request body limit: the default every route gets, and the limit one route sets for itself.
 *
 * The application installs the default (`DEFAULT_MAX_SIZE`) ahead of every other middleware, so no route reads
 * a body over it. A route that takes larger bodies (an upload, an import) puts `BodyLimits.route({ maxSize })`
 * in its `middleware`: the default steps aside for that route and this limit answers instead. The limit counts
 * the bytes that arrive, so a chunked body with no `Content-Length` is held to it too.
 */
export class BodyLimits {
  /** The default of every route: 5 MiB. */
  static readonly DEFAULT_MAX_SIZE: ISize = { value: 5, unit: SizeUnits.MEGABYTE };

  /** The limiter itself: a body over `maxSize` is the framework's 413, or the `onError` answer. */
  static limiter(opts: {
    maxSize: ISize;
    onError?: (context: Context) => Response | Promise<Response>;
  }): MiddlewareHandler {
    const { maxSize, onError } = opts;
    const maxBytes = SizeMultipliers.requireBytes({
      size: maxSize,
      name: 'BodyLimits.limiter maxSize',
    });

    return bodyLimit({
      maxSize: maxBytes,
      onError:
        onError ??
        (() => {
          throw getError({
            error: RequestErrors.BODY_TOO_LARGE,
            message: `Request body exceeds the maximum of ${maxBytes} bytes`,
          });
        }),
    });
  }

  /**
   * The limit of one route, to put in the route's `middleware`. It replaces the default for this route, larger or smaller.
   * A body larger than the host accepts at all (`configs.server.maxRequestBodySize`, Bun's own cap) is still refused there.
   *
   * `maxSize` may be a function of the request (the user, the tenant, the plan). It runs once per request, before the
   * body is read; what it throws reaches the client as its own error, and a size it answers that is not one is a 500.
   */
  static route(opts: {
    maxSize: ISize | ((context: Context) => TValueOrPromise<ISize>);
    onError?: (context: Context) => Response | Promise<Response>;
  }): MiddlewareHandler {
    const { maxSize, onError } = opts;

    if (typeof maxSize === 'function') {
      const resolving: MiddlewareHandler = async (context, next) => {
        const size = await maxSize(context);
        const bytes = SizeMultipliers.requireBytes({
          size,
          name: 'BodyLimits.route maxSize',
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        });

        return BodyLimits.limiter({ maxSize: { value: bytes, unit: SizeUnits.BYTE }, onError })(
          context,
          next,
        );
      };

      return Object.assign(resolving, { [ROUTE_BODY_LIMIT]: Number.POSITIVE_INFINITY });
    }

    const maxBytes = SizeMultipliers.requireBytes({
      size: maxSize,
      name: 'BodyLimits.route maxSize',
    });

    return Object.assign(BodyLimits.limiter({ maxSize, onError }), {
      [ROUTE_BODY_LIMIT]: maxBytes,
    });
  }

  /**
   * The marker of a route that reads its body itself: the limit of every route steps aside and no framework middleware
   * reads the body first. It limits NOTHING: the route's handler must bound what it reads (an RPC route bounds each
   * message). The host's own cap (`configs.server.maxRequestBodySize`) still holds.
   */
  static stream(): MiddlewareHandler {
    const pass: MiddlewareHandler = (_context, next) => {
      return next();
    };

    return Object.assign(pass, {
      [ROUTE_BODY_LIMIT]: Number.POSITIVE_INFINITY,
      [STREAMED_BODY]: true,
    });
  }

  /** Whether the route this request matched reads its body itself (`BodyLimits.stream`). */
  static isStreamed(context: Context): boolean {
    return matchedRoutes(context).some((matched) => {
      return Reflect.get(matched.handler, STREAMED_BODY) !== undefined;
    });
  }

  /** Whether the route this request matched carries its own limit, so the default stands aside. */
  static hasRouteLimit(context: Context): boolean {
    return matchedRoutes(context).some((matched) => {
      return Reflect.get(matched.handler, ROUTE_BODY_LIMIT) !== undefined;
    });
  }
}
