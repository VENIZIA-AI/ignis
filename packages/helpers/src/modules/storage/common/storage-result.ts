import { Parser } from '#src/modules/parser/index';
import { DurationMultipliers, type IDuration } from '#src/common/index';
import { HTTP } from '#src/common/constants/index';
import { getError } from '#src/modules/error/index';
import { S3Defaults, StoragePresignLimits } from './constants.ts';

/** Backend-neutral checks shared by storage helpers: recognising a "not found" error and turning an `IDuration` into presign seconds. */
export class StorageResult {
  /** "Not there", across SDKs. Both minio and Bun report `S3Error` in `name`, so `code` and status decide. */
  static isNotFoundError(opts: { error: unknown }): boolean {
    const { error } = opts;

    if (StorageResult.hasStatus({ error, status: HTTP.ResultCodes.RS_4.NotFound })) {
      return true;
    }

    if (!Parser.isRecord(error)) {
      return false;
    }

    const marker = `${error.code ?? ''} ${error.name ?? ''}`.toLowerCase();

    return ['nosuchkey', 'nosuchbucket', 'notfound'].some((needle) => {
      return marker.includes(needle);
    });
  }

  /** A version id that names a version. S3 and MinIO answer the literal `null`, or nothing, for an object in a bucket where versioning is off or suspended. */
  static realVersionId(opts: { value?: string | null }): string | undefined {
    const { value } = opts;

    return !value || value === S3Defaults.NULL_VERSION_ID ? undefined : value;
  }

  /** "The expected content is gone", across SDKs: S3 and MinIO answer 412. */
  static isPreconditionFailedError(opts: { error: unknown }): boolean {
    return StorageResult.hasStatus({
      error: opts.error,
      status: HTTP.ResultCodes.RS_4.PreconditionFailed,
    });
  }

  private static hasStatus(opts: { error: unknown; status: number }): boolean {
    const { error, status } = opts;

    return Parser.isRecord(error) && (error.statusCode === status || error.status === status);
  }

  /** S3 presigns in whole seconds. An unknown unit is refused; `null` would read as "no expiry". */
  static toExpirySeconds(opts: { expiresIn: IDuration; operation: string }): number {
    const { expiresIn, operation } = opts;
    const milliseconds = DurationMultipliers.toMilliseconds(expiresIn);

    if (milliseconds === null || milliseconds <= 0) {
      throw getError({
        message: `[${operation}] Invalid expiry | unit: ${expiresIn?.unit} | value: ${expiresIn?.value}`,
      });
    }

    const seconds = Math.ceil(milliseconds / DurationMultipliers.SECOND);

    // SigV4 caps a presigned URL at 7 days. `IDuration` accepts `month` and `year`, which type-check
    // and then produce a URL the provider rejects - refused here, where the unit is still readable.
    if (seconds > StoragePresignLimits.MAX_EXPIRES_IN_SECONDS) {
      throw getError({
        message: `[${operation}] Expiry exceeds the SigV4 maximum of 7 days | unit: ${expiresIn.unit} | value: ${expiresIn.value}`,
      });
    }

    return seconds;
  }
}
