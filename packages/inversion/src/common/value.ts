/**
 * Object helpers. Hand-written rather than `lodash/isEmpty` and `lodash/omit`: this package is bundled
 * for browsers, where importing lodash for two functions costs 24 KB.
 */
export class Value {
  /**
   * True for a value carrying nothing: `null`/`undefined`, an empty string, array, `Map`, `Set`, or an
   * object with no own enumerable keys. A number, boolean or function is empty too - it holds no
   * entries.
   *
   * NOT a plain `!value`: `!{}` is `false` while an empty object IS empty, so the two disagree on
   * exactly the case a swap would silently flip.
   */
  static isEmpty(opts: { value: unknown }): boolean {
    const { value } = opts;

    if (value === null || value === undefined) {
      return true;
    }

    // The types that carry a MEANINGFUL length. Duck-typing on `.length` instead would call
    // `{ length: 0 }` empty, which it is not - it has an own key.
    if (typeof value === 'string' || Array.isArray(value)) {
      return value.length === 0;
    }

    // A `DataView` has no `length`: it is not empty.
    if (ArrayBuffer.isView(value)) {
      return 'length' in value && value.length === 0;
    }

    if (value instanceof Map || value instanceof Set) {
      return value.size === 0;
    }

    if (typeof value !== 'object') {
      return true;
    }

    // Own keys only: `for...in` would walk the prototype chain and call an object with an inherited
    // property non-empty.
    return Object.keys(value).length === 0;
  }

  /**
   * A shallow copy without `keys`. Matches lodash on the shapes we pass it - a flat key list, never a
   * nested path.
   */
  static omit<T extends object, K extends PropertyKey>(opts: {
    source: T;
    keys: readonly K[];
  }): Omit<T, Extract<K, keyof T>> {
    const { source, keys } = opts;
    const dropped = new Set<PropertyKey>(keys);
    const kept: Record<string, unknown> = {};

    const entries = Object.entries(source);

    for (const [key, value] of entries) {
      if (dropped.has(key)) {
        continue;
      }

      kept[key] = value;
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the loop copies every key but the omitted ones, which a filled-in object cannot tell the compiler
    return kept as Omit<T, Extract<K, keyof T>>;
  }
}
