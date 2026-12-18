import { MessageCode, Parser } from '@venizia/ignis-helpers/core';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { HTTPResponseError } from 'hono/types';
import type { IZodIssueLike } from './common/index.ts';

export class ZodErrorHandler {
  private static readonly DEFAULT_VALIDATION_MESSAGE = 'ValidationError';

  /** Type guard, so it keeps its positional `value`. `code` and `params` are `unknown`, checked where they are read. */
  private static isIssue(value: unknown): value is IZodIssueLike {
    return Parser.isRecord(value) && Array.isArray(value.path) && typeof value.message === 'string';
  }

  /** Returns a schema-author-supplied code (`issue.params.code`) when it is a non-empty string. */
  private static extractIssueCode(opts: { issue: IZodIssueLike }) {
    const { params } = opts.issue;
    const paramsCode = Parser.isRecord(params) ? params.code : undefined;

    if (typeof paramsCode === 'string' && paramsCode.length > 0) {
      return paramsCode;
    }

    return undefined;
  }

  /** Formats a ZodError into the 422 validation response. */
  static formatZodError(opts: {
    isProduction: boolean;
    requestId: string;
    url: string;
    path: string;
    error: Error | HTTPResponseError;
  }) {
    const { isProduction, requestId, url, path, error } = opts;
    const statusCode = HTTP.ResultCodes.RS_4.UnprocessableEntity;

    let validationErrors: unknown;

    try {
      validationErrors = JSON.parse(error.message);
    } catch {
      validationErrors = error;
    }

    const issues = Array.isArray(validationErrors)
      ? validationErrors.filter((entry) => {
          return ZodErrorHandler.isIssue(entry);
        })
      : null;

    // Prefer the first issue with a custom `params.code`, else its raw Zod code.
    let messageCode: string | undefined;
    let message = ZodErrorHandler.DEFAULT_VALIDATION_MESSAGE;

    if (issues && issues.length > 0) {
      const primaryIssue =
        issues.find((issue) => {
          return ZodErrorHandler.extractIssueCode({ issue }) !== undefined;
        }) ?? issues[0];
      const zodCode = typeof primaryIssue.code === 'string' ? primaryIssue.code : undefined;
      messageCode = ZodErrorHandler.extractIssueCode({ issue: primaryIssue }) ?? zodCode;
      message = primaryIssue.message;
    }

    // A ZodError we could not parse into issues yields no code of its own; the response still carries one, so no error response is ever missing the field a client branches on.
    const resolvedMessageCode = MessageCode.resolve(messageCode);

    return {
      statusCode,
      response: {
        message,
        statusCode,
        // `args` is empty: a Zod issue carries no interpolation values - per-field detail is in `details.cause`.
        normalized: { text: message, code: resolvedMessageCode, args: {} },
        requestId,
        details: {
          url,
          path,
          stack: !isProduction ? error.stack : undefined,
          cause: issues
            ? issues.map((el) => {
                return {
                  path: el.path.join('.') || 'root',
                  message: el.message,
                  code: typeof el.code === 'string' ? el.code : undefined,
                  expected: el.expected,
                  received: el.received,
                };
              })
            : // A ZodError whose message is not an issue list: the raw error is for a developer, never for a production client.
              isProduction
              ? undefined
              : validationErrors,
        },
      },
    };
  }
}
