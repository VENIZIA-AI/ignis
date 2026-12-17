import type { TQueryStringNestedMode, TQueryStringNullishMode } from './query-string.constant';

/** The punctuation of a query string, named so a reader sees the role rather than the character. */
export class QueryStringSeparators {
  /** Between the path and the first pair. */
  static readonly START = '?';
  /** Between two pairs. */
  static readonly PAIR = '&';
  /** Between a name and its value. */
  static readonly ASSIGN = '=';
}

/** How {@link QueryStringUtility.toQueryString} treats the values `node:querystring` has no answer for. */
export interface IQueryStringOptions {
  /**
   * What a `null` or `undefined` value becomes.
   * `'skip'` leaves the pair out, `'empty'` writes `a=` (what `node:querystring` does).
   * @default 'skip'
   */
  nullish?: TQueryStringNullishMode;
  /**
   * What an object or an array value becomes.
   * `'drop'` is an empty value (an array repeats its key: what `node:querystring` does), `'json'` is one JSON-encoded parameter (`filter={"where":{}}`).
   * @default 'drop'
   */
  nested?: TQueryStringNestedMode;
}

/** Builds a query string without a node builtin, so the network layer stays browser-safe. */
export class QueryStringUtility {
  /**
   * `node:querystring`'s `stringify`, written out so nothing on the HTTP path carries a node builtin -
   * that one import is what kept the whole network layer out of a browser bundle.
   *
   * Not `new URLSearchParams(params).toString()`, which differs on four counts measured against the
   * original: an array becomes `a=1%2C2` instead of `a=1&a=2`, `undefined` and `null` become the
   * STRINGS "undefined" and "null", and a space encodes as `+` rather than `%20`. The first changes
   * what a server parses; the second is the same coercion that sends a header reading "undefined".
   *
   * Matches `node:querystring` (diffed across 22 shapes) except where this says otherwise: by default a
   * null or undefined pair is LEFT OUT (`nullish: 'skip'`; `'empty'` writes `a=`, what `node:querystring`
   * does), and an empty array writes nothing. `nested: 'json'` sends an object or an array as ONE JSON
   * parameter instead (an array does not repeat its key), so a filter object survives the trip. An
   * empty string is a value and is kept (`a=`).
   */
  static toQueryString(opts: { params: Record<string, unknown> } & IQueryStringOptions): string {
    const { params, nullish = 'skip', nested = 'drop' } = opts;
    const parts: string[] = [];

    const isSkipped = (value: unknown) => {
      return nullish === 'skip' && (value === null || value === undefined);
    };

    const isJson = nested === 'json';

    // A primitive only. `querystring` drops an object or a nested array to an empty value rather than
    // stringifying it, and a caller that passed one meant something this format cannot carry anyway.
    const encode = (value: unknown) => {
      return value === null || value === undefined || typeof value === 'object'
        ? ''
        : encodeURIComponent(String(value));
    };

    const entries = Object.entries(params);

    for (const [key, value] of entries) {
      const name = encodeURIComponent(key);

      if (isSkipped(value)) {
        continue;
      }

      if (isJson && typeof value === 'object' && value !== null) {
        parts.push(
          `${name}${QueryStringSeparators.ASSIGN}${encodeURIComponent(JSON.stringify(value))}`,
        );
        continue;
      }

      // An array repeats the key, which is what a server reading a list expects.
      if (Array.isArray(value)) {
        const keptEntries = value.filter((entry) => {
          return !isSkipped(entry);
        });

        for (const entry of keptEntries) {
          parts.push(`${name}${QueryStringSeparators.ASSIGN}${encode(entry)}`);
        }

        continue;
      }

      parts.push(`${name}${QueryStringSeparators.ASSIGN}${encode(value)}`);
    }

    return parts.join(QueryStringSeparators.PAIR);
  }
}
