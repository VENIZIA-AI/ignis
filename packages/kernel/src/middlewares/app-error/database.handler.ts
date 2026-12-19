import {
  DATABASE_CLIENT_ERROR_FALLBACK_MESSAGE,
  DATABASE_CLIENT_ERROR_MESSAGES,
  DatabaseErrorCodes,
  POSTGRES_CLIENT_ERROR_CLASSES,
  POSTGRES_RETRYABLE_ERROR_CODES,
  PostgresErrorCodes,
  type TDatabaseErrorCode,
} from './definition.ts';
import { PostgresErrors } from './postgres-errors.ts';

/** The database errors the error handler answers as the caller's: 400 for a request-caused one, 409 for a retryable conflict. */
export class DatabaseErrorHandler {
  /** True for a database error caused by the request (SQLSTATE class 22/23/44) -> HTTP 400; in production the detail/table/constraint context is suppressed so no row values or schema internals leak. */
  static isDatabaseClientError(opts: { error: Error; isProduction: boolean }): {
    isClientError: boolean;
    message?: string;
    messageCode?: TDatabaseErrorCode;
  } {
    const { error, isProduction } = opts;
    // A value without a SQLSTATE `code` (a gRPC numeric one, `ECONNRESET`) is not a Postgres error.
    const pgError = PostgresErrors.find({ error });

    // Only request-caused SQLSTATE classes are client errors.
    if (!pgError || !POSTGRES_CLIENT_ERROR_CLASSES.includes(pgError.code.slice(0, 2))) {
      return { isClientError: false };
    }

    const { code } = pgError;

    const baseMessage =
      DATABASE_CLIENT_ERROR_MESSAGES[code] ?? DATABASE_CLIENT_ERROR_FALLBACK_MESSAGE;

    const messageCode = DatabaseErrorHandler.resolveMessageCode({ code });

    // In production expose ONLY the generic base message: `detail` can echo row values and `table`/`constraint` reveal schema internals.
    if (isProduction) {
      return { isClientError: true, message: baseMessage, messageCode };
    }

    // Non-production: append driver-provided context to aid debugging.
    const lines = [baseMessage];

    if (pgError.detail) {
      lines.push(`Detail: ${pgError.detail}`);
    }

    if (pgError.table) {
      lines.push(`Table: ${pgError.table}`);
    }

    if (pgError.constraint) {
      lines.push(`Constraint: ${pgError.constraint}`);
    }

    return {
      isClientError: true,
      message: lines.join('\n'),
      messageCode,
    };
  }

  /** The code of each SQLSTATE a request can cause by itself. */
  private static readonly MESSAGE_CODES: Record<string, TDatabaseErrorCode> = {
    [PostgresErrorCodes.STRING_DATA_TOO_LONG]: DatabaseErrorCodes.STRING_TOO_LONG,
    [PostgresErrorCodes.NUMERIC_VALUE_OUT_OF_RANGE]: DatabaseErrorCodes.NUMERIC_OUT_OF_RANGE,
    [PostgresErrorCodes.INVALID_TEXT_REPRESENTATION]:
      DatabaseErrorCodes.INVALID_TEXT_REPRESENTATION,
    [PostgresErrorCodes.NOT_NULL_VIOLATION]: DatabaseErrorCodes.NOT_NULL_VIOLATION,
    [PostgresErrorCodes.FOREIGN_KEY_VIOLATION]: DatabaseErrorCodes.FOREIGN_KEY_VIOLATION,
    [PostgresErrorCodes.UNIQUE_VIOLATION]: DatabaseErrorCodes.UNIQUE_VIOLATION,
    [PostgresErrorCodes.CHECK_VIOLATION]: DatabaseErrorCodes.CHECK_VIOLATION,
  };

  /** The code of any other SQLSTATE of a client class, by its class. */
  private static readonly CLASS_MESSAGE_CODES: Record<string, TDatabaseErrorCode> = {
    '22': DatabaseErrorCodes.INVALID_INPUT,
    '23': DatabaseErrorCodes.CONSTRAINT_VIOLATION,
    '44': DatabaseErrorCodes.CONSTRAINT_VIOLATION,
  };

  /** The code of a client-class SQLSTATE; `undefined` for any other, which then answers the default code. */
  private static resolveMessageCode(opts: { code: string }): TDatabaseErrorCode | undefined {
    return (
      DatabaseErrorHandler.MESSAGE_CODES[opts.code] ??
      DatabaseErrorHandler.CLASS_MESSAGE_CODES[opts.code.slice(0, 2)]
    );
  }

  /** True for a transient, retryable transaction conflict (serialization failure / deadlock - SQLSTATE 40001 / 40P01) -> HTTP 409: the client can retry the same request. */
  static isRetryableDatabaseError(opts: { error: Error }): boolean {
    const pgError = PostgresErrors.find({ error: opts.error });

    return pgError !== undefined && POSTGRES_RETRYABLE_ERROR_CODES.includes(pgError.code);
  }
}
