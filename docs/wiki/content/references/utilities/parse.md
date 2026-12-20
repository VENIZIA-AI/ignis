---
title: Parser
description: Safe number and boolean reads, type guards, thrown values, key case conversion, Echo, and Toggle
difficulty: beginner
---

# Parser

`Parser` provides static functions for reading, narrowing, and rewriting untyped values (environment text, payloads, thrown values). Every function takes one options object, except the type guards, which take the value directly.

This page also covers its sibling helpers exported from `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`: `Echo` (escaping untrusted values for logs and errors) and `Toggle` (validating `{ use: boolean }` option switches).

## Quick Example

```typescript
import { Echo, Parser, Toggle } from '@venizia/ignis-helpers';

const pages = Parser.toInteger({ input: '3.7' }); // 4
const price = Parser.toFloat({ input: '12.345', digits: 2 }); // 12.35
const isOn = Parser.toBoolean({ input: 'yes' }); // true
const body = Parser.toCamelCase({ input: { 'first-name': 'John', last_name: 'Doe' } });
// { firstName: 'John', lastName: 'Doe' }

const label = Echo.safe({ value: 'a\x85b' }); // the token "a\u0085b", quotes included
const enabled = Toggle.isUsed({ use: true }); // true
```

`Parser` members are read-only: assigning to one throws a `TypeError` (TypeScript reports `TS2540`). To mock one in a test, use `spyOn`.

## Numbers

| Function | Signature | Default | Returns |
| --- | --- | --- | --- |
| `Parser.toNumber` | `toNumber(opts: { input: unknown; orElse? })` | `orElse`: throws | Finite number parsed from `input`. |
| `Parser.toInteger` | `toInteger(opts: { input: unknown; orElse? })` | `orElse`: throws | `toNumber` rounded to a whole number. |
| `Parser.toFloat` | `toFloat(opts: { input: unknown; digits: number; orElse? })` | `orElse`: throws (`digits` required) | `toNumber` rounded to `digits` decimals (`digits` must be a non-negative integer). |

- **Accepted:** finite numbers, and trimmed decimal strings with optional sign, fraction, and exponent (`' 12 '`, `'1e3'`, `'-5'`, `'.5'`, `'5.'`, `'0'`).
- **Rejected (throws `ApplicationError`):** `undefined`, `null`, blank strings, `'abc'`, `'12px'`, `'0x10'`, `'1,000'`, `'Infinity'`, `NaN`, non-finite numbers, booleans, arrays, objects, and bigints.
- **Rounding:** half rounds up (`2.5` is `3`, `-2.5` is `-2`; `1.00005` at 4 digits is `1.0001`, `-1.00005` is `-1`). PostgreSQL `round` rounds a half away from zero, so the two differ on negative halves. Negative zero becomes `0`. Values shifted to `>= 2 ** 53` are returned unrounded. A number of 16 or 17 significant digits can differ in its last digit.
- **Cutting instead of rounding:** `Math.trunc(Parser.toNumber({ input }))` (`'12.7'` is `12`).
- **`digits` validation:** `toFloat` always throws `[toFloat] digits must be a non-negative integer | value: <echo>` when `digits` is negative or not an integer, whether or not `orElse` is passed.

### Fallback with `orElse`

Pass `orElse` to handle missing or invalid values without throwing:

```typescript
import { Parser } from '@venizia/ignis-helpers';

const pageSize = Parser.toInteger({
  input: query.limit,
  orElse: ({ result }) => {
    if (result.isMissing) {
      return 20;
    }

    throw result.error;
  },
});
```

| Field passed to `orElse` | Meaning |
| --- | --- |
| `raw` | The original `input` value as passed. |
| `result.isMissing` | `true` for `undefined`, `null`, and blank strings; `false` for a value that is set but invalid. |
| `result.error` | The `ApplicationError` that would have been thrown without `orElse`. |

- Whatever `orElse` returns is passed back untouched (not rounded, not validated, and promises are not awaited).
- Type a reusable fallback with `Parser.TNumberOrElse<TFallback>`.
- Pass a function or omit `orElse`. An `orElse` typed as `fn | undefined` matches neither overload.
- Options passed uncalled (`rows.map(Parser.toNumber)`), declared with a narrower type, or spread from an untyped record can hide `orElse` from the type checker so the return type stays `number`. Wrap calls explicitly: `rows.map((row) => { return Parser.toNumber(row); })`.
- Returning a constant such as `() => { return 10; }` hides invalid input too. Check `result.isMissing` unless you intentionally want that.

> [!WARNING] Do not expose rejected values
> Do not log `raw`, and do not send `raw` or `result.error` to a client. The error message quotes up to 40 escaped characters of `raw` (`[<scope>] <echo> is not a number`).

## Settings and Text

| Function | Signature | Default | Returns |
| --- | --- | --- | --- |
| `Parser.toBoolean` | `toBoolean(opts: { input: unknown; name?: string })` | `name`: omitted | Boolean from `boolean`, `0`/`1`, `null`/`undefined`/blank (`false`), or trimmed case-insensitive words. |
| `Parser.toDelimitedArray` | `toDelimitedArray(opts: { input: unknown; separator?: string })` | `separator`: `','` | Trimmed, non-empty string entries; `[]` for `null` or `undefined`. |
| `Parser.blankToUndefined` | `blankToUndefined(opts: { input: string \| undefined })` | required | Trimmed text, or `undefined` when absent or whitespace-only. |

- `toBoolean` words (matching `z.stringbool()`): `true`, `1`, `yes`, `on`, `y`, `enabled` return `true`; `false`, `0`, `no`, `off`, `n`, `disabled` return `false`. Anything else (including `2`, `-1`, `NaN`) throws a 400 error: `[toBoolean] [<name>: ]<echo> is not a boolean`.
- `blankToUndefined` makes `??` work on environment reads where `KEY=` produces `''` (which slips past `??`). Prefer it over `||`, which treats `'0'` as blank.

```typescript
import { AppEnvs, getError, Parser } from '@venizia/ignis-helpers';

const port = AppEnvs.get('APP_ENV_SERVER_PORT', {
  transform: (raw) => {
    const value = Parser.toNumber({ input: raw });

    // toInteger would turn 3000.7 into 3001.
    if (!Number.isInteger(value)) {
      throw getError({ message: 'APP_ENV_SERVER_PORT must be a whole number' });
    }

    return value;
  },
  defaultValue: 3000,
});
const isOn = AppEnvs.get('APP_ENV_FEATURE', {
  transform: (raw) => {
    return Parser.toBoolean({ input: raw });
  },
  defaultValue: true,
});
```

With a `defaultValue`, an unset or blank variable returns the default without calling `transform`.

## Guards, Path Reads, and Thrown Values

| Function | Signature | Returns |
| --- | --- | --- |
| `Parser.isObjectLike` | `isObjectLike(value: unknown): value is object` | `true` for a non-null object or a function. |
| `Parser.isRecord` | `isRecord(value: unknown): value is Record<string, unknown>` | `true` for a non-null object (arrays included). |
| `Parser.isPlainRecord` | `isPlainRecord(value: unknown): value is Record<string, unknown>` | `true` for a non-null non-array object (class instances such as `Error` or `Date` pass). |
| `Parser.isAsyncIterable` | `isAsyncIterable(value: unknown): value is AsyncIterable<unknown>` | `true` for a non-null object with `Symbol.asyncIterator`. |
| `Parser.isPlainObject` | `isPlainObject(value: unknown): value is Record<string, unknown>` | `true` only when prototype is strictly `Object.prototype` or `null`. Never throws on a revoked or hostile `Proxy`. |
| `Parser.read` | `read(opts: { value: unknown; path: ReadonlyArray<string \| number> }): unknown` | Own property at `path` (via `Object.hasOwn`), or `undefined` if any step is missing, null, or not an object. Empty `path` returns `value`. |
| `Parser.toError` | `toError(opts: { error: unknown }): Error` | Returns `error` if `instanceof Error`, else `getError({ message: String(error) })`. |

- `isPlainObject` returns `false` for arrays, class instances (`Error`, `Date`, `Map`), functions, cross-realm objects, and `Object.create(Object.create(null))`.
- `Parser.read` never walks the prototype chain, so `'__proto__'`, `'constructor'`, and `'toString'` cannot read inherited members.
- Type guards work when passed uncalled: `values.filter(Parser.isRecord)`.

## Key Case Conversion

`Parser.toCamelCase`, `Parser.toPascalCase`, `Parser.toSnakeCase`, and `Parser.toKebabCase` accept `{ input, nested? }` (`nested` defaults to `false`). They rewrite a string, or return a new array or plain object with rewritten **keys** and original values kept by reference.

```typescript
import { Parser } from '@venizia/ignis-helpers';

Parser.toSnakeCase({ input: 'HTTPServerURL' }); // 'http_server_url'
Parser.toCamelCase({ input: { user_id: 1, raw_data: { 'x-request-id': 'a' } } });
// { userId: 1, rawData: { 'x-request-id': 'a' } }
```

- **Shallow vs nested:** Without `nested`, only direct keys of the object (or direct plain-object elements of an array) change. With `nested: true`, every nested plain object and array is converted. Keep `nested` off when inner keys are data (codes, enum values, IDs). Sparse array holes stay holes.
- **Word splitting:** Words break on `_`, `-`, whitespace, lower-to-upper changes, and the end of an uppercase run. Digits stay with the preceding word. Other characters stay in place and split runs (`order.item_id` becomes `order.itemId`). Leading `_` characters stay on each run (`user._id`).
- **Round-trip limits:** `address_2` becomes `address2` (does not reverse cleanly). Single-letter words (`a_b_c` -> `aBC`) are not idempotent under camel/Pascal conversion. Caseless scripts have no case boundary. `toSnakeCase` and `toKebabCase` are idempotent.
- **`any` typing:** An `any` input (for example `JSON.parse` output) is typed as `string` (or `unknown[]` with `nested`). Narrow it first with `Parser.isPlainObject`.
- **Not a sanitizer:** `Object.fromEntries` defines own properties so `__proto__` does not mutate the prototype, but spellings such as `Constructor` still become `constructor`. Validate wire data with a schema instead (see [Common Pitfalls](/best-practices/common-pitfalls#_14-renaming-wire-keys-before-parsing-them)).
- **Errors thrown:**
  - Unsupported input type (including `Date`, `Map`, class instances): `[Parser.toCase] input must be a string, an array or a plain object | type: <type>` (type name only, never echoes input).
  - Key collision: `[Parser.toCase] the keys <old> and <new> both become <name>`.
  - Cycle when `nested: true`: `[Parser.toCase] cycle at <path>`.

## `Echo`

Makes caller-supplied values safe to embed in a log line or error message by escaping control characters, lone surrogates, bidi overrides/isolates, zero-width marks, BOM, and Unicode tag characters as `\uXXXX` (or `\u{XXXXX}`). Valid surrogate pairs are preserved.

| Method | Signature | Behavior |
| --- | --- | --- |
| `Echo.safe` | `safe(opts: { value: unknown }): string` | Returns a quoted, single-line JSON token (strings become `"a.txt"`). Unserializable values (cycles, `BigInt`) become `<typeof>` instead of throwing. Pass to `%s`, never inside extra quotes. |
| `Echo.text` | `text(opts: { value: unknown }): string` | For strings, escapes unsafe characters without adding quotes (`"` and `\` stay). For non-strings, delegates to `Echo.safe`. |

## `Toggle`

Reads `{ use: boolean }` option switches used by components and controllers.

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Toggle.isUsed` | `isUsed<Options>(toggle, opts?: { name: string }): toggle is Extract<TToggle<Options>, { use: true }>` | `opts`: omitted | Returns `false` for `undefined`, `true` for `{ use: true }`, `false` for `{ use: false }`. |
| `Toggle.pick` | `pick<Options>(toggle, opts?: { name: string }): Omit<..., 'use'> \| undefined` | `opts`: omitted | Returns options without `use` when on, or `undefined` when off or absent. |

Both methods throw HTTP `500` on any non-`undefined` value that is not a plain object with its own boolean `use` property:
`[Toggle] A toggle must be { use: true } or { use: false }[ | option: <name>] | toggle: <type> | use: <type>`.
Only type names are logged because a toggle can hold secrets such as signing keys.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Environment Configuration](/references/configuration/environment-variables) - Using `AppEnvs.get` with `Parser`.
