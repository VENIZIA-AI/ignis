import { HTTP } from '@venizia/ignis-helpers/common';
import type { ILogger } from '@venizia/ignis-helpers/core';
import type { MiddlewareHandler, NotFoundHandler } from 'hono';
import { REQUEST_ID_KEY } from '../common/index.ts';

/** Set by {@link notFoundHandler} when no route matched, so {@link notFoundLogger} logs an unrouted path and not a route that answered 404 itself. */
const UNROUTED_KEY = 'ignis.unrouted';

/** Builds the application not-found handler: a 404 JSON body carrying the request id, path and url. It does not log; install {@link notFoundLogger}. */
export const notFoundHandler = () => {
  const mw: NotFoundHandler = async (context) => {
    context.set(UNROUTED_KEY, true);

    return context.json(
      {
        message: 'URL NOT FOUND',
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        requestId: context.get(REQUEST_ID_KEY),
        path: context.req.path,
        url: context.req.url,
      },
      HTTP.ResultCodes.RS_4.NotFound,
    );
  };

  return mw;
};

/**
 * Logs, at warn level on `logger` (console when omitted), a request that matched no route and whose final answer is still a 404.
 * Install it before a middleware that may replace the 404 (a 405), so one request leaves one line.
 */
export const notFoundLogger = (opts: { logger?: ILogger }): MiddlewareHandler => {
  const { logger = console } = opts;

  // WARN, not ERROR: an unrouted path is the callers mistake, and this middleware is installed
  // unconditionally - so scanner traffic filled the dedicated error log and tripped error-volume
  // alerting. The same reasoning is already applied to an expired token elsewhere in the tree.
  return async (context, next) => {
    await next();

    if (
      context.get(UNROUTED_KEY) === true &&
      context.res.status === HTTP.ResultCodes.RS_4.NotFound
    ) {
      logger.warn(
        '[%s] URL NOT FOUND | path: %s | url: %s',
        context.get(REQUEST_ID_KEY),
        context.req.path,
        context.req.url,
      );
    }
  };
};
