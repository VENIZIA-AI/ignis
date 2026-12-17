import type { ILogger, TLogLevel } from '@venizia/ignis-helpers/core';
import type { TNullable } from '@venizia/ignis-helpers/common';
import {
  BaseHelper,
  EnvironmentNames,
  ApplicationError,
  LogLevels,
  MessageCode,
  MessageTemplate,
  Parser,
} from '@venizia/ignis-helpers/core';
import { HTTP, RedactUtility } from '@venizia/ignis-helpers/common';
import type { IProvider } from '@venizia/ignis-inversion';
import type { Context } from 'hono';
import type { ErrorHandler, HTTPResponseError } from 'hono/types';
import { REQUEST_ID_KEY } from '../common';
import { DatabaseErrorHandler } from './database.handler';
import {
  ApplicationErrorTypes,
  DATABASE_RETRYABLE_ERROR_CODE,
  DATABASE_RETRYABLE_ERROR_MESSAGE,
} from './definition';
import type { IResolvedApplicationError, TApplicationErrorType } from './common';
import { ZodErrorHandler } from './zod.handler';

const DEFAULT_INTERNAL_ERROR_MESSAGE = 'Internal Server Error';
const MAX_ERROR_STATUS = 599;
/** The refusals a caller causes in normal use. */
const EXPECTED_REFUSALS = new Set<number>([
  HTTP.ResultCodes.RS_4.Unauthorized,
  HTTP.ResultCodes.RS_4.Forbidden,
  HTTP.ResultCodes.RS_4.NotFound,
  HTTP.ResultCodes.RS_4.MethodNotAllowed,
]);

/**
 * Set by `ApplicationError.fromUnknown` on an error it wrapped from a value with no usable HTTP status. Read by registry key, so
 * kernel and inversion share no export. Such an error carries a `statusCode` (500) like any `ApplicationError`, yet its message
 * came from a foreign value, so it is answered as UNEXPECTED: generic to the client in production.
 */
const UNEXPECTED_ERROR_MARKER = Symbol.for('@venizia/ignis-inversion:unexpected-error');

/** An intentional error's throw site is still worth naming; its caller chain is framework plumbing, so it gets a smaller budget than an unexpected one. */
const DEFAULT_INTENTIONAL_STACK_FRAMES = 5;
const DEFAULT_UNEXPECTED_STACK_FRAMES = 10;

/** How a thrown error is rendered into the log line. Must never throw - a throw inside the error handler turns a handled failure into an unhandled one. */
export type TErrorLogFormatter = (opts: {
  error: unknown;
  messageCode?: string;
  extra?: unknown;
  includeStack?: boolean;
  maxStackFrames?: number;
}) => string;

type TThrown = Error | HTTPResponseError;
type TErrorLogUrlReader = (opts: { context: Context }) => string;
type TDatabaseClientError = ReturnType<typeof DatabaseErrorHandler.isDatabaseClientError>;

/**
 * Renders a value into one log-safe fragment.
 *
 * Redaction is not optional here. This runs on `extra`, which is whatever a throw site chose to
 * attach - `getError({ extra: { apiKey } })` is a shape applications write - and in a Worker this
 * fragment lands in the browser console. `toJsonSafe` masks secret-shaped keys; a hand-rolled
 * `JSON.stringify` does not, and the server path has always redacted.
 *
 * The BigInt replacer stays: `toJsonSafe` leaves BigInt intact and `JSON.stringify` refuses it, so
 * without this a single BigInt would collapse the whole fragment to the marker below. Anything else
 * it refuses yields that marker rather than a throw - this is the last-resort error handler, where a
 * throw turns a handled failure into an unhandled one.
 */
const renderValue = (opts: { value: unknown }): string => {
  const { value } = opts;

  if (typeof value === 'string') {
    return value;
  }

  const safe = RedactUtility.toJsonSafe({ value });

  try {
    return JSON.stringify(safe) ?? String(value);
  } catch {
    // A replacer is 6x the cost of plain stringify and deopts every key, so it is installed only
    // once BigInt has actually thrown - the case it exists for, and the rare one.
    try {
      const rendered = JSON.stringify(safe, (_key, entry: unknown) => {
        return typeof entry === 'bigint' ? entry.toString() : entry;
      });

      return rendered ?? String(value);
      // eslint-disable-next-line @venizia/no-silent-catch -- the marker returned below is the report; the only thing lost is the unrenderable value's text in the log line
    } catch {
      // Not a swallowed failure: this marker IS the report, and it lands in the log line the caller
      // is building.
      return '[unrenderable]';
    }
  }
};

/**
 * Hono `onError`: ZodError -> 422, DB client error -> 400, retryable conflict -> 409, `getError` ->
 * its own status, else 500. Browser-pure: the two reads that need a host - the ambient environment
 * name and the error formatter - are constructor OPTIONS, not methods to subclass.
 *
 * They were hooks once, and three subclasses existed to answer them and nothing else. A class seam
 * is also unreachable from application code, so the browser example had to fake the environment with
 * a Hono middleware assigning `context.env`. `@venizia/ignis`'s `AppErrorMiddleware` now just
 * supplies `process.env.NODE_ENV` and `ErrorPrettier` as options.
 */
export class BaseAppErrorMiddleware extends BaseHelper implements IProvider<ErrorHandler> {
  private rootKey: TNullable<string>;
  private intentionalStackFrames: number;
  private unexpectedStackFrames: number;

  /**
   * How this host reads its ambient environment name, and the ONE option that says whether it has
   * one at all: absent means it does not (a browser), so an unresolved name is by design; present
   * but returning `undefined` means a host that should have one is misconfigured. Either way
   * {@link isProduction} fails closed.
   *
   * A function, not a string: `process.env.NODE_ENV` has to be read per request, since a test - and
   * a `--env-file` reload - can change it after the middleware is built.
   */
  private readonly environment?: () => string | undefined;

  /** Replaces {@link renderErrorForLog} - `@venizia/ignis` passes `ErrorPrettier`, which reaches `node:util` and so cannot live here. */
  private readonly formatErrorOverride?: TErrorLogFormatter;
  private readonly logUrlOverride?: TErrorLogUrlReader;

  constructor(opts?: {
    logger?: ILogger;
    rootKey?: string;
    intentionalStackFrames?: number;
    unexpectedStackFrames?: number;
    environment?: () => string | undefined;
    formatError?: TErrorLogFormatter;
    /** @internal The URL a log line names; the request's own without it. */
    logUrl?: TErrorLogUrlReader;
  }) {
    // `new.target`, not a literal: a subclass logs under its own name, so `@venizia/ignis`'s
    // `AppErrorMiddleware` keeps the scope it has always logged under.
    super({ scope: new.target.name });

    this.rootKey = opts?.rootKey;
    this.intentionalStackFrames = opts?.intentionalStackFrames ?? DEFAULT_INTENTIONAL_STACK_FRAMES;
    this.unexpectedStackFrames = opts?.unexpectedStackFrames ?? DEFAULT_UNEXPECTED_STACK_FRAMES;
    this.environment = opts?.environment;
    this.formatErrorOverride = opts?.formatError;
    this.logUrlOverride = opts?.logUrl;

    if (opts?.logger) {
      this.logger = opts.logger;
    }
  }

  /** Renders a thrown error for the log, through the `formatError` option when one was given. */
  protected formatError(opts: {
    error: unknown;
    messageCode?: string;
    extra?: unknown;
    includeStack?: boolean;
    maxStackFrames?: number;
  }): string {
    return (
      this.formatErrorOverride ??
      ((o) => {
        return this.renderErrorForLog(o);
      })
    )(opts);
  }

  /**
   * The default log rendering: pure and deliberately small, so the whole middleware stays
   * browser-pure.
   *
   * Must never throw, cycles included: a throw inside the error handler turns a handled failure
   * into an unhandled one.
   */
  private renderErrorForLog(opts: {
    error: unknown;
    messageCode?: string;
    extra?: unknown;
    includeStack?: boolean;
    maxStackFrames?: number;
  }): string {
    const { error, messageCode, extra, includeStack = true, maxStackFrames } = opts;
    // Anything can be thrown, a function included.
    const thrown: { name?: unknown; message?: unknown; stack?: unknown; normalized?: unknown } =
      Parser.isRecord(error) || typeof error === 'function' ? error : {};
    const lines: Array<string> = [];

    if (typeof thrown.name === 'string') {
      lines.push(`name: ${thrown.name}`);
    }

    lines.push(
      `message: ${typeof thrown.message === 'string' ? thrown.message : renderValue({ value: error })}`,
    );

    const args = Parser.isRecord(thrown.normalized) ? thrown.normalized.args : undefined;

    // The values of the message's placeholders: a production 5xx response carries none, so the log is where they stay.
    if (Parser.isRecord(args) && Object.keys(args).length > 0) {
      lines.push(`args: ${renderValue({ value: args })}`);
    }

    if (messageCode) {
      lines.push(`code: ${messageCode}`);
    }

    if (extra && Object.keys(extra).length > 0) {
      lines.push(`extra: ${renderValue({ value: extra })}`);
    }

    if (includeStack && typeof thrown.stack === 'string') {
      const frames = thrown.stack.split('\n').filter((line) => {
        return line.trimStart().startsWith('at ');
      });
      const capped = maxStackFrames === undefined ? frames : frames.slice(0, maxStackFrames);

      if (capped.length > 0) {
        lines.push(`stack:\n${capped.join('\n')}`);
      }
    }

    return lines
      .map((line) => {
        return `- ${line}`;
      })
      .join('\n');
  }

  private withRootKey(payload: object) {
    return this.rootKey ? { [this.rootKey]: payload } : payload;
  }

  /** Fail-closed: an unset or unrecognized env is production. */
  private isProduction(opts: { context: Context; error: TThrown; requestId: string }): boolean {
    const { context, error, requestId } = opts;
    const env = [context.env?.NODE_ENV, this.environment?.()].find(Boolean);

    if (!env) {
      // Only a host that HAS an ambient environment can be misconfigured about it. In a browser the
      // absence is by design, and shouting it at error level on every request buries the error the
      // reader is actually looking at. Both paths still sanitize.
      if (this.environment) {
        this.logger.error(
          '[%s] INVALID ENV IDENTIFIER | env: %s | path: %s | method: %s | url: %s\n%s',
          requestId,
          env,
          context.req.path,
          context.req.method,
          this.readLogUrl({ context }),
          this.formatError({ error }),
        );
      } else {
        this.logger.debug(
          '[%s] No ambient environment - sanitizing as production | path: %s | set NODE_ENV on the Hono env binding to opt out',
          requestId,
          context.req.path,
        );
      }

      return true;
    }

    return !EnvironmentNames.DEVELOPMENT_ENVS.has(env.toLowerCase());
  }

  private classify(opts: { error: TThrown; dbError: TDatabaseClientError }): TApplicationErrorType {
    const { error, dbError } = opts;

    // A typed application error already says what happened and with which status; the Postgres error in its `cause` is the reason, not the answer.
    if (ApplicationError.isApplicationError(error) && !(UNEXPECTED_ERROR_MARKER in error)) {
      return ApplicationErrorTypes.INTENTIONAL;
    }

    if (dbError.isClientError) {
      return ApplicationErrorTypes.DATABASE_CLIENT;
    }

    if (DatabaseErrorHandler.isRetryableDatabaseError({ error })) {
      return ApplicationErrorTypes.DATABASE_RETRYABLE;
    }

    if (UNEXPECTED_ERROR_MARKER in error) {
      return ApplicationErrorTypes.UNEXPECTED;
    }

    if ('statusCode' in error || this.readClientErrorStatus({ error }) !== undefined) {
      return ApplicationErrorTypes.INTENTIONAL;
    }

    return ApplicationErrorTypes.UNEXPECTED;
  }

  /** Hono's `HTTPException` carries `status`, not `statusCode`. Only a 4xx is the caller's fault; a 5xx stays unexpected, so its message is sanitized. */
  private readClientErrorStatus(opts: { error: TThrown }): number | undefined {
    const { error } = opts;

    if (!('getResponse' in error) || !('status' in error) || typeof error.status !== 'number') {
      return undefined;
    }

    const isClientError =
      error.status >= HTTP.ResultCodes.RS_4.BadRequest &&
      error.status < HTTP.ResultCodes.RS_5.InternalServerError;

    return isClientError ? error.status : undefined;
  }

  /** `getError` sets `statusCode`, and it wins when a foreign error carries both. Anything but an integer from 400 to 599 is a 500. */
  private readIntentionalStatus(opts: { error: TThrown }): number {
    const { error } = opts;
    const status =
      'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : this.readClientErrorStatus({ error });
    const isErrorStatus =
      status !== undefined &&
      Number.isInteger(status) &&
      status >= HTTP.ResultCodes.RS_4.BadRequest &&
      status <= MAX_ERROR_STATUS;

    return isErrorStatus ? status : HTTP.ResultCodes.RS_5.InternalServerError;
  }

  /** A throw site's own answer. A server error (5xx) in production keeps its status and code only: the message is for the log. */
  private resolveIntentional(opts: {
    error: TThrown;
    isProduction: boolean;
  }): IResolvedApplicationError {
    const { error, isProduction } = opts;
    const resolved = this.build({
      error,
      type: ApplicationErrorTypes.INTENTIONAL,
      statusCode: this.readIntentionalStatus({ error }),
      message: error.message,
    });

    if (!isProduction || resolved.statusCode < HTTP.ResultCodes.RS_5.InternalServerError) {
      return resolved;
    }

    // A foreign error's own `normalized` may be anything; its code is kept only when it is one.
    const authored: unknown = resolved.normalized;
    const code =
      Parser.isRecord(authored) && typeof authored.code === 'string'
        ? authored.code
        : this.readMessageCode({ error });

    return {
      ...resolved,
      message: DEFAULT_INTERNAL_ERROR_MESSAGE,
      normalized: { text: DEFAULT_INTERNAL_ERROR_MESSAGE, code, args: {} },
    };
  }

  /** A foreign error's own `messageCode`, else the default one. */
  private readMessageCode(opts: { error: TThrown }): string {
    const { error } = opts;

    return MessageCode.resolve(
      'messageCode' in error && typeof error.messageCode === 'string'
        ? error.messageCode
        : undefined,
    );
  }

  /** An ApplicationError's `normalized` is authoritative - a `transform` may have reworded `text`. */
  private build(opts: {
    error: TThrown;
    statusCode: number;
    message: string;
    type: TApplicationErrorType;
    messageCode?: string;
  }): IResolvedApplicationError {
    const { error, statusCode, message, type, messageCode } = opts;

    // Fallback for a FOREIGN error that sets its own code; an ApplicationError reports via `normalized`.
    const code = messageCode ?? this.readMessageCode({ error });

    // An error wrapped from a foreign value keeps that value's text in `normalized`: the response must carry the answer chosen
    // here (generic in production), never the wrapped text.
    const normalized =
      'normalized' in error && !(UNEXPECTED_ERROR_MARKER in error)
        ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the application's `transform` owns this value; a guard here could replace its answer with the default message
          (error.normalized as IResolvedApplicationError['normalized'])
        : { text: message, code, args: {} };

    return { statusCode, message, normalized, type };
  }

  private resolve(opts: { error: TThrown; isProduction: boolean }): IResolvedApplicationError {
    const { error, isProduction } = opts;
    const dbError = DatabaseErrorHandler.isDatabaseClientError({ error, isProduction });
    const type = this.classify({ error, dbError });

    switch (type) {
      case ApplicationErrorTypes.DATABASE_CLIENT: {
        return this.build({
          error,
          type,
          statusCode: HTTP.ResultCodes.RS_4.BadRequest,
          // The fallback is unreachable today; it keeps the driver's raw text from ever surfacing.
          message: dbError.message ?? DEFAULT_INTERNAL_ERROR_MESSAGE,
          messageCode: dbError.messageCode,
        });
      }

      case ApplicationErrorTypes.DATABASE_RETRYABLE: {
        return this.build({
          error,
          type,
          statusCode: HTTP.ResultCodes.RS_4.Conflict,
          message: DATABASE_RETRYABLE_ERROR_MESSAGE,
          messageCode: DATABASE_RETRYABLE_ERROR_CODE,
        });
      }

      case ApplicationErrorTypes.INTENTIONAL: {
        return this.resolveIntentional({ error, isProduction });
      }

      default: {
        return this.build({
          error,
          type: ApplicationErrorTypes.UNEXPECTED,
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          // Never leak a raw message - it may carry SQL, schema names or connection details.
          message: isProduction ? DEFAULT_INTERNAL_ERROR_MESSAGE : error.message,
        });
      }
    }
  }

  /**
   * A throw site may set `logLevel` via `getError`. Without one, a 401, 403 or 404 of `getError` or `HTTPException` logs
   * at `warn`; everything else, a malformed `logLevel` included, logs at `error`.
   */
  private resolveLogLevel(opts: { error: TThrown; statusCode: number }): TLogLevel {
    const { error, statusCode } = opts;
    const candidate = 'logLevel' in error ? error.logLevel : undefined;

    if (typeof candidate === 'string' && LogLevels.isValid(candidate)) {
      return candidate;
    }

    // A foreign error with such a status is no refusal the application wrote: it stays at `error`.
    const isRefusal =
      candidate === undefined &&
      EXPECTED_REFUSALS.has(statusCode) &&
      (ApplicationError.isApplicationError(error) ||
        this.readClientErrorStatus({ error }) !== undefined);

    return isRefusal ? LogLevels.WARN : LogLevels.ERROR;
  }

  /** The URL a log line names. */
  private readLogUrl(opts: { context: Context }): string {
    return this.logUrlOverride?.(opts) ?? opts.context.req.url;
  }

  /** The one place a thrown error reaches the log - called once the status is known, so it carries it. */
  private logError(opts: {
    error: TThrown;
    context: Context;
    requestId: string;
    statusCode: number;
    messageCode: string;
    type?: TApplicationErrorType;
  }) {
    const { error, context, requestId, statusCode, messageCode, type } = opts;

    this.logger.log(
      this.resolveLogLevel({ error, statusCode }),
      '[%s] REQUEST ERROR | %s | %s %s\n%s',
      requestId,
      statusCode,
      context.req.method,
      this.readLogUrl({ context }),
      this.formatError({
        error,
        // The default code means "no code" - logging it on every error would be a noise line.
        messageCode: messageCode === MessageCode.DEFAULT ? undefined : messageCode,
        extra: 'extra' in error ? error.extra : undefined,
        includeStack: true,
        // An intentional error still needs its throw site; it just does not need the caller chain behind it.
        maxStackFrames:
          type === ApplicationErrorTypes.UNEXPECTED
            ? this.unexpectedStackFrames
            : this.intentionalStackFrames,
      }),
    );
  }

  /** Only an intentional error's message is a catalog template; every other branch writes its own text, so it passes through as is. */
  private renderMessage(opts: {
    resolved: IResolvedApplicationError;
    isProduction: boolean;
    requestId: string;
  }): string {
    const { resolved, isProduction, requestId } = opts;

    if (resolved.type !== ApplicationErrorTypes.INTENTIONAL) {
      return resolved.message;
    }

    const { text, missing } = MessageTemplate.render({
      text: resolved.message,
      args: resolved.normalized.args,
    });

    // Production stays silent and renders what it can; anywhere else a missing arg is a throw site to fix.
    if (missing.length > 0 && !isProduction) {
      this.logger.warn(
        '[%s] MESSAGE PLACEHOLDER WITHOUT ARG | code: %s | keys: %s',
        requestId,
        resolved.normalized.code,
        missing.join(', '),
      );
    }

    return text;
  }

  /**
   * The `extra` a response carries. It is whatever a throw site attached, so it goes through the same redaction the log
   * line uses (always masking in production, whatever the logger switch says), and a server error (5xx) in production
   * carries none: the log has it, a client has no use for it.
   */
  private renderExtra(opts: { error: Error; statusCode: number; isProduction: boolean }): unknown {
    const { error, statusCode, isProduction } = opts;

    if (!('extra' in error) || error.extra === undefined) {
      return undefined;
    }

    if (isProduction && statusCode >= 500) {
      return this.pickCorrelationIds({ extra: error.extra });
    }

    const safe = RedactUtility.toJsonSafe({ value: error.extra, force: isProduction });

    // A value `context.json` would refuse (a BigInt) becomes text here, so the authored status survives it.
    try {
      // A nested Error keeps its `stack` through the redaction (the log wants it); a client in production does not get one.
      const text = JSON.stringify(safe, (key, entry: unknown) => {
        if (isProduction && key === 'stack') {
          return undefined;
        }

        return typeof entry === 'bigint' ? entry.toString() : entry;
      });

      return text === undefined ? undefined : JSON.parse(text);
      // eslint-disable-next-line @venizia/no-silent-catch -- the marker returned below is the report: the response carries it where the value would have been
    } catch {
      return '[unrenderable]';
    }
  }

  /**
   * What a production server error still carries from `extra`: the correlation ids support needs, `requestId` and
   * `upstreamRequestIds`, and nothing else. Only short strings count (a list of them for the chain), so the allowance
   * cannot carry anything but an id.
   */
  private pickCorrelationIds(opts: { extra: unknown }): Record<string, unknown> | undefined {
    const { extra } = opts;

    if (!Parser.isRecord(extra)) {
      return undefined;
    }

    const isId = (value: unknown): value is string => {
      return typeof value === 'string' && value.length <= 128;
    };

    const picked: Record<string, unknown> = {};

    if (isId(extra.requestId)) {
      picked.requestId = extra.requestId;
    }

    const chain = extra.upstreamRequestIds;

    if (Array.isArray(chain) && chain.length <= 32 && chain.every(isId)) {
      picked.upstreamRequestIds = chain;
    }

    return Object.keys(picked).length > 0 ? picked : undefined;
  }

  /** The `args` a throw site passes to its message template are data the client may see; secret-shaped keys in them are masked in production, whatever the logger switch says. */
  private renderNormalized(opts: {
    normalized: IResolvedApplicationError['normalized'];
    isProduction: boolean;
  }): IResolvedApplicationError['normalized'] {
    const { normalized, isProduction } = opts;

    if (!isProduction || !normalized.args || Object.keys(normalized.args).length === 0) {
      return normalized;
    }

    const args = RedactUtility.redactSecrets({ value: normalized.args, force: true });

    return { ...normalized, args: Parser.isRecord(args) ? args : {} };
  }

  value(): ErrorHandler {
    return async (error, context) => {
      const requestId = context.get(REQUEST_ID_KEY);
      const isProduction = this.isProduction({ context, error, requestId });

      if (error.name === 'ZodError') {
        const rs = ZodErrorHandler.formatZodError({
          isProduction,
          requestId,
          url: context.req.url,
          path: context.req.path,
          error,
        });

        this.logError({
          error,
          context,
          requestId,
          statusCode: rs.statusCode,
          messageCode: rs.response.normalized.code,
        });

        return context.json(this.withRootKey(rs.response), rs.statusCode);
      }

      const resolved = this.resolve({ error, isProduction });
      const { statusCode, normalized, type } = resolved;

      this.logError({ error, context, requestId, statusCode, messageCode: normalized.code, type });

      const rs = {
        message: this.renderMessage({ resolved, isProduction, requestId }),
        statusCode,
        normalized: this.renderNormalized({ normalized, isProduction }),
        requestId,
        extra: this.renderExtra({ error, statusCode, isProduction }),
        details: {
          url: context.req.url,
          path: context.req.path,
          stack: !isProduction ? error.stack : undefined,
          cause: !isProduction ? error.cause : undefined,
        },
      };

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the status is a number read off an error; Hono types a status as the union of known codes
      return context.json(this.withRootKey(rs), statusCode as Parameters<typeof context.json>[1]);
    };
  }
}
