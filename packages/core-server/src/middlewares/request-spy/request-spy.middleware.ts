import { getConnInfo } from '@hono/bun';
import { Environment, ErrorPrettier, LoggerFactory } from '@venizia/ignis-helpers';
import { HTTP, REDACTED } from '@venizia/ignis-helpers/common';
import { BaseHelper, EnvironmentNames, getError } from '@venizia/ignis-helpers/core';
import type { IProvider } from '@venizia/ignis-inversion';
import { BodyLimits, REQUEST_ID_KEY, RequestErrors, type TContext } from '@venizia/ignis-kernel';
import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';
import type { MiddlewareHandler } from 'hono/types';

const incomingIpLogger = LoggerFactory.getLogger(['getIncomingIp']);

/** Latches the warning: an absent conninfo peer fails identically for every later request. */
let hasReportedIpUnavailable = false;

/** Reads the incoming IP from Bun's connection info (`hono/bun`). */
const getIncomingIp = (context: Context): string | null => {
  try {
    return getConnInfo(context)?.remote?.address ?? null;
  } catch (error) {
    if (hasReportedIpUnavailable) {
      return null;
    }

    hasReportedIpUnavailable = true;
    incomingIpLogger.warn(
      '[getIncomingIp] Connection info unavailable - reporting null for every request | %s',
      ErrorPrettier.format({ error }),
    );

    return null;
  }
};

/** What the debug log shows for the body of a route that reads it itself. */
const STREAMED_BODY_LABEL = '<read by the route>';

const TEXT_CONTENT_TYPE_PREFIX = 'text/';

/** Logs incoming/outgoing request details. The BODY is parsed and logged only in a recognised development environment - see the constructor for why that test is fail-closed; elsewhere only a JSON body is parsed, for its malformed-body 400. */
export class RequestSpyMiddleware extends BaseHelper implements IProvider<MiddlewareHandler> {
  static readonly REQUEST_ID_KEY = REQUEST_ID_KEY;
  private static readonly CALLBACK_PARAMETERS = new Set(['code', 'state']);

  private isDebugMode: boolean;

  /**
   * Fail-CLOSED, matching {@link BaseAppErrorMiddleware.isProduction}: only an environment this
   * framework recognises as a development one enables body logging.
   *
   * The previous test was `env !== 'production'`, which enabled it for an unset `NODE_ENV` and for
   * every pre-production name that carries real user data - `staging`, `uat`, `alpha`, `beta`, and
   * the abbreviation `prod`. `development-envs.test.ts` pins those as NOT development for exactly
   * that reason. Redaction is no defence here: it masks secret-SHAPED keys, so `nationalId`,
   * `cardNumber` and `ssn` were written verbatim.
   */
  constructor() {
    super({ scope: 'SpyMW' });
    const env = Environment.ambient?.toLowerCase();
    this.isDebugMode = !!env && EnvironmentNames.DEVELOPMENT_ENVS.has(env);
  }

  /** Parses the body by Content-Type without draining it for the handler: JSON and form bodies go through the request cache, `text/*` is read from a clone (from the cache once something read it), and any other type is described by its size, never read. */
  async parseBody(opts: { req: TContext['req'] }): Promise<unknown> {
    const contentType = opts.req.header(HTTP.Headers.CONTENT_TYPE);

    if (!contentType) {
      return null;
    }

    // Only an explicit zero short-circuits: a CHUNKED request carries no Content-Length, so gating on the header's presence would skip every streamed body and let a malformed one detonate deeper as a 500.
    const contentLength = opts.req.header(HTTP.Headers.CONTENT_LENGTH);

    if (contentLength === '0' || !opts.req.raw.body) {
      return null;
    }

    try {
      if (contentType.includes(HTTP.HeaderValues.APPLICATION_JSON)) {
        const rs = await opts.req.json();

        return rs;
      }

      if (
        contentType.includes(HTTP.HeaderValues.MULTIPART_FORM_DATA) ||
        contentType.includes(HTTP.HeaderValues.APPLICATION_FORM_URLENCODED)
      ) {
        const rs = await opts.req.parseBody();

        return rs;
      }

      if (contentType === HTTP.HeaderValues.APPLICATION_OCTET_STREAM) {
        return opts.req.raw.body;
      }

      // Anything else is read, if at all, from a clone: a handler may stream `req.raw.body` on (an upload proxy), and reading the request itself would drain it and mangle binary bytes.
      // A body an earlier middleware read cannot be cloned; Hono's cache serves it instead.
      if (contentType.startsWith(TEXT_CONTENT_TYPE_PREFIX)) {
        let rs: string;

        if (opts.req.raw.bodyUsed) {
          const cached = await opts.req.text();
          rs = cached;
        } else {
          const cloned = await opts.req.raw.clone().text();
          rs = cloned;
        }

        return rs;
      }

      return `<${contentLength ?? 'unknown'} bytes, ${contentType}>`;
    } catch {
      throw getError({
        error: RequestErrors.BODY_MALFORMED,
        message: 'Malformed Body Payload',
      });
    }
  }

  /** Returns a Hono middleware that logs request details and duration. */
  value() {
    return defineMiddleware(async (context, next) => {
      const t = performance.now();
      const { req } = context;

      const requestId = context.get(RequestSpyMiddleware.REQUEST_ID_KEY);
      const incomingIp = getIncomingIp(context);
      const forwardedIp =
        req.header(HTTP.Headers.X_REAL_IP) ?? req.header(HTTP.Headers.X_FORWARDED_FOR) ?? null;

      const method = req.method;
      const path = req.path ?? '/';

      // Best-effort, never fatal: a unix socket, some proxies and any in-process call yield no connection info - refusing to serve because the client IP is unknown turns a logging gap into an outage.
      const clientIp = incomingIp ?? forwardedIp ?? 'unknown';
      // `code` and `state` are credentials in an OAuth callback and too common as plain names to mask everywhere.
      const query = Object.fromEntries(
        Object.entries(req.query()).map(([key, value]) => {
          return [
            key,
            RequestSpyMiddleware.CALLBACK_PARAMETERS.has(key.toLowerCase()) ? REDACTED : value,
          ];
        }),
      );

      // A route that reads its body itself (an RPC) keeps it: reading it here would buffer it without its limit.
      const isStreamed = BodyLimits.isStreamed(context);

      if (this.isDebugMode) {
        let body: unknown = STREAMED_BODY_LABEL;

        if (!isStreamed) {
          const parsed = await this.parseBody({ req });
          body = parsed;
        }

        this.logger.info(
          '[%s][%s][=>] %s %s | query: %j | body: %j',
          requestId,
          clientIp,
          method.padEnd(8, ' '),
          path,
          query,
          body,
        );
      } else {
        // Only JSON is parsed here: its clean 400 on a malformed body is a contract. Any other body
        // would be read for a log line that never prints it, before the route's own size checks.
        const contentType = req.header(HTTP.Headers.CONTENT_TYPE);

        if (!isStreamed && contentType?.includes(HTTP.HeaderValues.APPLICATION_JSON)) {
          await this.parseBody({ req });
        }

        this.logger.info(
          '[%s][%s][=>] %s %s | query: %j',
          requestId,
          clientIp,
          method.padEnd(8, ' '),
          path,
          query,
        );
      }

      await next();

      const duration = (performance.now() - t).toFixed(2);
      this.logger.info(
        '[%s][%s][<=] %s %s | Took: %s (ms)',
        requestId,
        clientIp,
        method.padEnd(8, ' '),
        path,
        duration,
      );
    });
  }
}
