import type { ILogger } from '@venizia/ignis-helpers/core';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { Context, MiddlewareHandler, NotFoundHandler } from 'hono';
import { REQUEST_ID_KEY } from '../common';

// WARN, not ERROR: an unrouted path is the callers mistake, and the not-found handler is installed
// unconditionally - so scanner traffic filled the dedicated error log and tripped error-volume
// alerting. The same reasoning is already applied to an expired token elsewhere in the tree.
const logMiss = (opts: { logger: ILogger | Console; context: Context }) => {
  const { logger, context } = opts;

  logger.warn(
    '[%s] URL NOT FOUND | path: %s | url: %s',
    context.get(REQUEST_ID_KEY),
    context.req.path,
    context.req.url,
  );
};

/**
 * Builds the application not-found handler: logs the miss at warn level on `logger` (console when omitted)
 * and returns a 404 JSON body carrying the request id, path and url.
 *
 * With `isLogged: false` it only answers: the caller installs {@link notFoundLogger} outside whatever may turn the
 * 404 into another answer (a 405), so one request leaves one line.
 */
export const notFoundHandler = (opts: { logger?: ILogger; isLogged?: boolean }) => {
  const { logger = console, isLogged = true } = opts;

  const mw: NotFoundHandler = async (context) => {
    const requestId = context.get(REQUEST_ID_KEY);

    if (isLogged) {
      logMiss({ logger, context });
    }

    return context.json(
      {
        message: 'URL NOT FOUND',
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        requestId,
        path: context.req.path,
        url: context.req.url,
      },
      HTTP.ResultCodes.RS_4.NotFound,
    );
  };

  return mw;
};

/** Logs a request whose final answer is a 404, once it is final: install it before a middleware that may replace the 404. */
export const notFoundLogger = (opts: { logger?: ILogger }): MiddlewareHandler => {
  const { logger = console } = opts;

  return async (context, next) => {
    await next();

    if (context.res.status === HTTP.ResultCodes.RS_4.NotFound) {
      logMiss({ logger, context });
    }
  };
};
