// No import: every other module may use these guards.

/** A non-null object or a function: a value that can carry a member. */
export const isObjectLike = (value: unknown): value is object => {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
};

/** A non-null object, arrays included: the narrowest check before reading string keys off an `unknown`. */
export const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

/** A non-null object that is not an array. A class instance (an `Error`, a `Date`) passes: there is no prototype check, use {@link isPlainObject} for that. */
export const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  return isRecord(value) && !Array.isArray(value);
};

/** A non-null object with `Symbol.asyncIterator`: a stream or an async generator. */
export const isAsyncIterable = (value: unknown): value is AsyncIterable<unknown> => {
  return isRecord(value) && Symbol.asyncIterator in value;
};

/**
 * A non-null object whose prototype is exactly `Object.prototype` or `null`: an object literal, `JSON.parse` output,
 * `Object.create(null)`. An array, a class instance (an `Error`, a `Date`, a `Map`), a function and an object from
 * another realm answer `false`, and so does `Object.create(Object.create(null))`. It never throws: a Proxy whose
 * `getPrototypeOf` trap throws answers `false`.
 */
export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value)) {
    return false;
  }

  try {
    const prototype = Object.getPrototypeOf(value);

    return prototype === null || prototype === Object.prototype;
    // eslint-disable-next-line @venizia/no-silent-catch -- a revoked or hostile Proxy throws from the trap; `false` is the answer of a guard, and the cause is of no use to the caller
  } catch {
    return false;
  }
};

/**
 * Reads `value` along `path` (an array of keys; a number reads an array index) and answers `undefined` when any step
 * is missing, null or not an object. Only own properties are read: a name such as `__proto__`, `constructor` or
 * `toString` is never found through the prototype, so a path taken from input cannot reach the prototype chain. An
 * empty `path` answers `value` itself. The answer is `unknown`: narrow it.
 */
export const read = (opts: { value: unknown; path: ReadonlyArray<string | number> }): unknown => {
  let current: unknown = opts.value;

  for (const key of opts.path) {
    if (!isRecord(current) || !Object.hasOwn(current, key)) {
      return undefined;
    }

    current = current[key];
  }

  return current;
};
