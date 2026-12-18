import { getError } from '#src/modules/error/index';
import { toRejectedEcho } from './echo.ts';
import { isPlainObject } from './guards.ts';

/** An upper-case or title-case letter, with the marks it carries. */
const UPPER = '(?:[\\p{Lu}\\p{Lt}]\\p{M}*)';

const LOWER = '[\\p{Ll}\\p{Lo}\\p{Lm}]';

/**
 * Words are matched, never split (a look-behind is quadratic): a capital starts a word of lower-case letters and
 * digits; a run of capitals is one word, with its trailing digits, and ends before a capital that starts a
 * lower-case word; marks alone are a word. The order of the first two alternatives keeps the result stable.
 */
const WORD = new RegExp(
  `${UPPER}?(?:(?:${LOWER}|\\p{N})\\p{M}*)+|${UPPER}+(?!\\p{M}|${LOWER})\\p{N}*|\\p{M}+`,
  'gu',
);

/** Letters, digits, marks and separators; every other character stays where it is, and splits a key into runs. */
const RUN = /[\p{L}\p{N}\p{M}_\-\s]+/gu;

const LEADING_UNDERSCORES = /^_*/;

type TJoin = (words: string[]) => string;

const capitalize = (word: string): string => {
  const [first = '', ...rest] = word;

  return `${first.toUpperCase()}${rest.join('').toLowerCase()}`;
};

const joinCamel: TJoin = (words) => {
  return words
    .map((word, index) => {
      return index === 0 ? word.toLowerCase() : capitalize(word);
    })
    .join('');
};

const joinPascal: TJoin = (words) => {
  return words.map(capitalize).join('');
};

const joinSnake: TJoin = (words) => {
  return words
    .map((word) => {
      return word.toLowerCase();
    })
    .join('_');
};

const joinKebab: TJoin = (words) => {
  return words
    .map((word) => {
      return word.toLowerCase();
    })
    .join('-');
};

/** Each run keeps its leading `_`; a run of separators alone, without one, stays as it is. */
const convertText = (opts: { text: string; join: TJoin }): string => {
  const { text, join } = opts;

  return text.replace(RUN, (run) => {
    const prefix = LEADING_UNDERSCORES.exec(run)?.[0] ?? '';
    const words = run.match(WORD);

    if (!words) {
      return prefix || run;
    }

    return `${prefix}${join(words)}`;
  });
};

const isList = (value: unknown): value is readonly unknown[] => {
  return Array.isArray(value);
};

interface IWalk {
  join: TJoin;
  isNested: boolean;
  /** The objects between the input and here: meeting one again is a cycle. */
  ancestors: Set<object>;
}

const enter = (opts: { value: object; path: string; walk: IWalk }) => {
  const { value, path, walk } = opts;

  if (walk.ancestors.has(value)) {
    throw getError({ message: `[Parser.toCase] cycle at ${path}` });
  }

  walk.ancestors.add(value);
};

/** One level of one object or list. Under `nested` the two walks call each other with no frame in between, so deep input fits the stack. */
class CaseWalk {
  static object(opts: {
    value: Record<string, unknown>;
    path: string;
    walk: IWalk;
  }): Record<string, unknown> {
    const { value, path, walk } = opts;
    enter({ value, path, walk });
    const sources = new Map<string, string>();
    const entries: Array<[string, unknown]> = [];

    const fieldEntries = Object.entries(value);

    for (const [key, entry] of fieldEntries) {
      const name = convertText({ text: key, join: walk.join });
      const taken = sources.get(name);

      if (taken !== undefined) {
        throw getError({
          message: `[Parser.toCase] the keys ${toRejectedEcho({ value: taken })} and ${toRejectedEcho({ value: key })} both become ${toRejectedEcho({ value: name })}`,
        });
      }

      sources.set(name, key);

      if (walk.isNested && isList(entry)) {
        entries.push([name, CaseWalk.list({ value: entry, path: `${path}.${key}`, walk })]);
        continue;
      }

      if (walk.isNested && isPlainObject(entry)) {
        entries.push([name, CaseWalk.object({ value: entry, path: `${path}.${key}`, walk })]);
        continue;
      }

      entries.push([name, entry]);
    }

    walk.ancestors.delete(value);

    // `fromEntries` defines own properties: a key named `__proto__` never changes the prototype.
    return Object.fromEntries(entries);
  }

  /** Without `nested`, a list changes the keys of its plain elements only. */
  static list(opts: { value: readonly unknown[]; path: string; walk: IWalk }): unknown[] {
    const { value, path, walk } = opts;
    enter({ value, path, walk });
    // Of the same length, and the holes of a sparse list stay holes.
    const converted = new Array<unknown>(value.length);

    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) {
        continue;
      }

      const element = value[index];

      if (isPlainObject(element)) {
        converted[index] = CaseWalk.object({ value: element, path: `${path}[${index}]`, walk });
        continue;
      }

      converted[index] =
        walk.isNested && isList(element)
          ? CaseWalk.list({ value: element, path: `${path}[${index}]`, walk })
          : element;
    }

    walk.ancestors.delete(value);

    return converted;
  }
}

const convert = (opts: {
  input: unknown;
  isNested?: boolean;
  join: TJoin;
}): string | unknown[] | Record<string, unknown> => {
  const { input, isNested = false, join } = opts;

  if (typeof input === 'string') {
    return convertText({ text: input, join });
  }

  const walk: IWalk = { join, isNested, ancestors: new Set() };

  if (isList(input)) {
    return CaseWalk.list({ value: input, path: '', walk });
  }

  if (isPlainObject(input)) {
    return CaseWalk.object({ value: input, path: '', walk });
  }

  throw getError({
    // The type alone: the value can be a client's data, and this error reaches the client.
    message: `[Parser.toCase] input must be a string, an array or a plain object | type: ${input === null ? 'null' : typeof input}`,
  });
};

/**
 * A string rewritten (`order_item` is `orderItem`), or an array or plain object with its **keys** rewritten and its values kept by
 * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
 * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
 * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
 * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
 *
 * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
 */
export function toCamelCase(opts: { input: string }): string;
export function toCamelCase(opts: { input: readonly unknown[]; nested?: boolean }): unknown[];
export function toCamelCase(opts: { input: object; nested?: boolean }): Record<string, unknown>;

export function toCamelCase(opts: { input: unknown; nested?: boolean }) {
  return convert({ input: opts.input, isNested: opts.nested, join: joinCamel });
}

/**
 * A string rewritten (`order_item` is `OrderItem`), or an array or plain object with its **keys** rewritten and its values kept by
 * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
 * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
 * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
 * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
 *
 * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
 */
export function toPascalCase(opts: { input: string }): string;
export function toPascalCase(opts: { input: readonly unknown[]; nested?: boolean }): unknown[];
export function toPascalCase(opts: { input: object; nested?: boolean }): Record<string, unknown>;

export function toPascalCase(opts: { input: unknown; nested?: boolean }) {
  return convert({ input: opts.input, isNested: opts.nested, join: joinPascal });
}

/**
 * A string rewritten (`orderItem` is `order_item`), or an array or plain object with its **keys** rewritten and its values kept by
 * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
 * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
 * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
 * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
 *
 * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
 */
export function toSnakeCase(opts: { input: string }): string;
export function toSnakeCase(opts: { input: readonly unknown[]; nested?: boolean }): unknown[];
export function toSnakeCase(opts: { input: object; nested?: boolean }): Record<string, unknown>;

export function toSnakeCase(opts: { input: unknown; nested?: boolean }) {
  return convert({ input: opts.input, isNested: opts.nested, join: joinSnake });
}

/**
 * A string rewritten (`orderItem` is `order-item`), or an array or plain object with its **keys** rewritten and its values kept by
 * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
 * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
 * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
 * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
 *
 * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
 */
export function toKebabCase(opts: { input: string }): string;
export function toKebabCase(opts: { input: readonly unknown[]; nested?: boolean }): unknown[];
export function toKebabCase(opts: { input: object; nested?: boolean }): Record<string, unknown>;

export function toKebabCase(opts: { input: unknown; nested?: boolean }) {
  return convert({ input: opts.input, isNested: opts.nested, join: joinKebab });
}
