import { BaseHelper } from '../../base.ts';
import { UUID_PATTERN } from './common/constants.ts';
import type { IUUIDInspection } from './common/types.ts';
import { UUIDV4Generator } from './v4.ts';
import { UUIDV5Generator } from './v5.ts';
import { UUIDV7Generator } from './v7.ts';

/**
 * One door for every UUID IGNIS mints: `v7()` for a database key, `v5()` for a deterministic key,
 * `v4()` for a random public identifier. For a secret (a verification link, an API key, a session id)
 * use `TokenUIDHelper` instead: a UUID v4 carries 122 random bits and a fixed, recognisable shape.
 *
 * A facade over {@link UUIDV4Generator}, {@link UUIDV5Generator} and {@link UUIDV7Generator} - importing one of those from
 * `@venizia/ignis-helpers/uuid` leaves the other two out of a browser bundle.
 */
export class UUIDHelper extends BaseHelper {
  /**
   * Per module copy, not realm-wide: the facade holds no state - ordering lives in the shared v7
   * sequence - and a realm-wide slot would hand an older version's instance, and its generators,
   * to every newer caller.
   */
  private static instance?: UUIDHelper;

  /** Random - a public identifier or a token. */
  readonly v4: () => string = UUIDV4Generator.generate;

  /** Deterministic - same inputs, same id. Reproducible therefore not secret. */
  readonly v5: (opts: { namespace: string; name: string }) => string = UUIDV5Generator.generate;

  /** Time-ordered - a database key. A burst past about 2048 ids per millisecond leads the wall clock. */
  readonly v7: () => string = UUIDV7Generator.generate;

  constructor(opts?: { scope?: string }) {
    super({ scope: opts?.scope ?? UUIDHelper.name });
  }

  static getInstance(): UUIDHelper {
    UUIDHelper.instance ??= new UUIDHelper();

    return UUIDHelper.instance;
  }

  /** Lowercase, version 1-8, RFC variant - the nil and max placeholders are refused. */
  static isValid(value: string): boolean {
    return UUID_PATTERN.test(value);
  }

  /** Reads the version, and for v7 the creation time; undefined when it is not a UUID. */
  inspect(opts: { value: string }): IUUIDInspection | undefined {
    const { value } = opts;

    if (!UUID_PATTERN.test(value)) {
      return undefined;
    }

    const version = Number.parseInt(value[14], 16);

    if (version !== 7) {
      return { version };
    }

    const milliseconds = Number.parseInt(value.slice(0, 8) + value.slice(9, 13), 16);

    return { version, createdAt: new Date(milliseconds) };
  }
}
