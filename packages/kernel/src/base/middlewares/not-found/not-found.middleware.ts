import type { ILogger } from '@venizia/ignis-helpers/core';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { MiddlewareHandler, NotFoundHandler } from 'hono';
import { REQUEST_ID_KEY } from '../common';

/** Builds the application not-found handler: a 404 JSON body carrying the request id, path and url. It does not log; install {@link notFoundLogger}. */
export const notFoundHandler = () => {
  const mw: NotFoundHandler = async (context) => {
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
 * Logs, at warn level on `logger` (console when omitted), a request whose final answer is a 404, once the answer is final.
 * Install it before a middleware that may replace the 404 (a 405), so one request leaves one line.
 */
export const notFoundLogger = (opts: { logger?: ILogger }): MiddlewareHandler => {
  const { logger = console } = opts;

  // WARN, not ERROR: an unrouted path is the callers mistake, and this middleware is installed
  // unconditionally - so scanner traffic filled the dedicated error log and tripped error-volume
  // alerting. The same reasoning is already applied to an expired token elsewhere in the tree.
  return async (context, next) => {
    await next();

    if (context.res.status === HTTP.ResultCodes.RS_4.NotFound) {
      logger.warn(
        '[%s] URL NOT FOUND | path: %s | url: %s',
        context.get(REQUEST_ID_KEY),
        context.req.path,
        context.req.url,
      );
    }
  };
};
