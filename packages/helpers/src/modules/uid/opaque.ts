import { HTTP } from '#src/common/constants/index';
import type { TValueOrPromise } from '#src/common/types/index';
import { BaseHelper } from '../base.ts';
import { getError } from '../error/index.ts';
import { Execution } from '../execution/execution.ts';
import {
  DEFAULT_UID_LENGTH,
  DEFAULT_UID_MAX_ATTEMPTS,
  MIN_UID_ALPHABET_SIZE,
  UIDAlphabets,
  UIDCaseForms,
} from './common/constants.ts';
import type { TUIDCaseForm } from './common/constants.ts';
import { UIDRandom } from './common/random.ts';
import { UIDSegment } from './common/segments.ts';
import type { INextOpaqueUIDOptions, IOpaqueUIDOptions } from './common/types.ts';

/**
 * Fixed-length opaque ids, optionally prefixed - the counterpart to `SnowflakeUIDHelper`.
 *
 * OPAQUE is the difference that matters, not the randomness. A Snowflake id is TRANSPARENT: its own
 * `parseId()` reads back the exact millisecond it was minted and the worker that minted it. That is
 * what you want in a log and not what you want on an invoice. Nothing can be read out of an id from
 * here. The cost is the ordering, which a Snowflake gives an index for free.
 *
 * `length` counts the BODY only. A prefix and a delimiter sit in front of it, so the finished string
 * is `prefix + delimiter + length` characters.
 *
 * Read {@link DEFAULT_UID_LENGTH} before accepting the default: six characters is an airline record
 * locator, and it needs the same scoping and retry that airlines give one.
 */
export class OpaqueUIDHelper extends BaseHelper {
  private readonly alphabet: string;
  private readonly length: number;
  private readonly prefix: string;
  private readonly delimiter: string;

  constructor(opts?: IOpaqueUIDOptions) {
    super({ scope: OpaqueUIDHelper.name });

    const caseForm = opts?.caseForm ?? UIDCaseForms.UPPER;
    OpaqueUIDHelper.assertKnownCaseForm({ caseForm });

    this.alphabet = OpaqueUIDHelper.resolveAlphabet({
      alphabet: opts?.alphabet ?? UIDAlphabets.CROCKFORD,
      exclude: opts?.exclude ?? '',
      caseForm,
    });

    this.length = opts?.length ?? DEFAULT_UID_LENGTH;

    if (!Number.isInteger(this.length) || this.length < 1) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${OpaqueUIDHelper.name}] length must be a positive integer | value: ${this.length}`,
      });
    }

    this.prefix = UIDSegment.resolvePrefix({
      scope: OpaqueUIDHelper.name,
      prefix: opts?.prefix,
      caseForm,
    });
    this.delimiter = UIDSegment.resolveDelimiter({
      scope: OpaqueUIDHelper.name,
      delimiter: opts?.delimiter,
      hasPrefix: this.prefix.length > 0,
      alphabet: this.alphabet,
    });
  }

  /**
   * `prefix` replaces the configured value for this call and turns the prefix on for it; the
   * delimiter follows its own switch.
   *
   * `isAvailable` redraws until it accepts an id, up to `maxAttempts`. It LOWERS the collision rate,
   * it does not remove it: against a database the check and the insert are two statements, and
   * another request can take the id in between. The column still needs a unique index, and the
   * insert still needs to regenerate on violation.
   */
  nextId(opts?: INextOpaqueUIDOptions<boolean>): string;
  nextId(opts: INextOpaqueUIDOptions<Promise<boolean>>): Promise<string>;
  nextId(opts: INextOpaqueUIDOptions): TValueOrPromise<string>;
  nextId(opts?: INextOpaqueUIDOptions): TValueOrPromise<string> {
    const head = this.resolveHead({ prefix: opts?.prefix });

    const isAvailable = opts?.isAvailable;

    if (!isAvailable) {
      // Refused rather than ignored: without a check there is exactly ONE draw, so a caller who set
      // `maxAttempts` has configured a retry that cannot happen and has no way to notice.
      if (opts?.maxAttempts !== undefined) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[${OpaqueUIDHelper.name}][nextId] maxAttempts has no effect without \`isAvailable\` | Nothing rejects a draw, so there is only ever one`,
        });
      }

      return `${head}${this.randomBody()}`;
    }

    const maxAttempts = OpaqueUIDHelper.resolveMaxAttempts({ maxAttempts: opts?.maxAttempts });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const id = `${head}${this.randomBody()}`;
      const verdict = isAvailable(id);

      // The first PENDING verdict decides the shape of the whole call. Everything before it already
      // resolved, so a synchronous check never allocates a promise and `nextId()` stays a string.
      if (Execution.isPromiseLike(verdict)) {
        return this.continueAsync({ head, isAvailable, maxAttempts, attempt, id, verdict });
      }

      if (verdict) {
        return id;
      }
    }

    throw this.buildExhaustedError({ maxAttempts });
  }

  /** Entered only once a verdict came back pending; every later draw is awaited from here. */
  private async continueAsync(opts: {
    head: string;
    isAvailable: (id: string) => TValueOrPromise<boolean>;
    maxAttempts: number;
    attempt: number;
    id: string;
    verdict: PromiseLike<boolean>;
  }): Promise<string> {
    const { head, isAvailable, maxAttempts, attempt, id, verdict } = opts;

    const result = await verdict;

    if (result) {
      return id;
    }

    for (let next = attempt + 1; next <= maxAttempts; next++) {
      const candidate = `${head}${this.randomBody()}`;

      const result2 = await isAvailable(candidate);

      if (result2) {
        return candidate;
      }
    }

    throw this.buildExhaustedError({ maxAttempts });
  }

  private resolveHead(opts: { prefix?: string }): string {
    return UIDSegment.resolveHead({
      scope: OpaqueUIDHelper.name,
      override: opts.prefix,
      prefix: this.prefix,
      delimiter: this.delimiter,
    });
  }

  private static resolveMaxAttempts(opts: { maxAttempts?: number }): number {
    const maxAttempts = opts.maxAttempts ?? DEFAULT_UID_MAX_ATTEMPTS;

    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${OpaqueUIDHelper.name}][nextId] maxAttempts must be a positive integer | value: ${maxAttempts}`,
      });
    }

    return maxAttempts;
  }

  /** Bounded rather than endless: repeated rejection means the space is full, and a caller waiting forever learns that far later than a caller holding this error. */
  private buildExhaustedError(opts: { maxAttempts: number }) {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[${OpaqueUIDHelper.name}][nextId] No available id after ${opts.maxAttempts} attempts | length: ${this.length} | alphabet: ${this.alphabet.length} | The space is crowded - raise \`length\``,
    });
  }

  /** The alphabet actually in use, after the case fold and every exclusion - what `length` is measured against. */
  getAlphabet(): string {
    return this.alphabet;
  }

  private randomBody(): string {
    return UIDRandom.sample({ alphabet: this.alphabet, length: this.length });
  }

  private static hasBothCases(opts: { alphabet: string }): boolean {
    let hasUpper = false;
    let hasLower = false;

    for (const character of opts.alphabet) {
      hasUpper ||= character !== character.toLowerCase();
      hasLower ||= character !== character.toUpperCase();

      if (hasUpper && hasLower) {
        return true;
      }
    }

    return false;
  }

  private static assertKnownCaseForm(opts: { caseForm: TUIDCaseForm }): void {
    if (UIDCaseForms.isValid(opts.caseForm)) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[${OpaqueUIDHelper.name}] Unknown caseForm | value: ${opts.caseForm} | valid: ${UIDCaseForms.values().join(', ')}`,
    });
  }

  /**
   * Folds case FIRST, then excludes, then de-duplicates - folding after sampling would misreport the
   * entropy and undo the alphabet's own exclusions.
   *
   * Refuses to fold a two-case alphabet at all, because folding one puts back exactly what it took
   * out: uppercasing `BASE58` turns its lowercase letters into `I` and `O`, the two it drops to keep
   * `1` and `0` unambiguous, and lowercasing it brings back `l`. Measured - the result is 35
   * characters, not the 33 an entropy calculation would predict. A single-case alphabet folds
   * cleanly because there is nothing to collide with.
   */
  private static resolveAlphabet(opts: {
    alphabet: string;
    exclude: string;
    caseForm: TUIDCaseForm;
  }): string {
    const { alphabet, exclude, caseForm } = opts;

    if (caseForm !== UIDCaseForms.MIXED && OpaqueUIDHelper.hasBothCases({ alphabet })) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${OpaqueUIDHelper.name}] caseForm '${caseForm}' cannot fold a two-case alphabet | Folding reintroduces the characters the alphabet excluded | Use \`UIDAlphabets.CROCKFORD\` for a single-case alphabet, or \`caseForm: '${UIDCaseForms.MIXED}'\``,
      });
    }

    const folded =
      caseForm === UIDCaseForms.UPPER
        ? alphabet.toUpperCase()
        : caseForm === UIDCaseForms.LOWER
          ? alphabet.toLowerCase()
          : alphabet;

    const removed = new Set(exclude);
    const resolved = [...new Set(folded)]
      .filter((character) => {
        return !removed.has(character);
      })
      .join('');

    if (resolved.length < MIN_UID_ALPHABET_SIZE) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${OpaqueUIDHelper.name}] Alphabet too small | size: ${resolved.length} | minimum: ${MIN_UID_ALPHABET_SIZE} | Widen \`alphabet\` or shorten \`exclude\``,
      });
    }

    return resolved;
  }
}
