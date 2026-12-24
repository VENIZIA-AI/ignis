---
title: Parser
description: Reading, guarding, and rewriting untyped values, plus Echo and Toggle
difficulty: beginner
---

# Parser

`Parser`, `Echo`, and `Toggle` live in `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core` (browser-pure). Every method takes one options object, except type guards and `Toggle.pick`, which take the checked value first (`Toggle` also accepts an optional second `{ name }` object).

`Parser` is an ESM namespace object, so its members are read-only (assigning throws `TypeError`). Use `spyOn` to mock one in tests.

## Numbers

| Function | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Parser.toNumber` | `toNumber(opts: { input: unknown; orElse? })` | `orElse`: throws | Finite number from a number or decimal string. |
| `Parser.toInteger` | `toInteger(opts: { input: unknown; orElse? })` | `orElse`: throws | `toNumber` rounded to a whole number. |
| `Parser.toFloat` | `toFloat(opts: { input: unknown; digits: number; orElse? })` | `orElse`: throws (`digits` required) | `toNumber` rounded to `digits` decimals. |

- **Accepted vs rejected:** Accepts finite numbers and trimmed decimal strings with optional sign, fraction, and exponent (`' 12 '`, `'1e3'`, `'-5'`, `'.5'`, `'5.'`). Rejects `undefined`, `null`, blank strings, `'abc'`, `'12px'`, `'0x10'`, `'1,000'`, `'Infinity'`, `NaN`, non-finite numbers, booleans, arrays, objects, and bigints.
- **Rounding quirks:** Half rounds up (`2.5` is `3`, `-2.5` is `-2`; `1.00005` at 4 digits is `1.0001`, `-1.00005` is `-1`), which differs from PostgreSQL's half-away-from-zero on negative halves. `toInteger` and `toFloat` turn `-0` into `0`; `toNumber` preserves `-0`. Values whose shifted magnitude is `>= 2 ** 53` (or non-finite) return unrounded. Numbers of 16 or 17 significant digits can differ in the last digit.
- **Truncate instead of round:** Use `Math.trunc(Parser.toNumber({ input }))`.
- **`digits` check:** `toFloat` always throws `[toFloat] digits must be a non-negative integer | value: <echo>` when `digits` is negative or non-integer, even when `orElse` is passed.

### Fallback with `orElse`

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

- `orElse` receives `{ raw, result: { isMissing, error } }`. `isMissing` is `true` for `undefined`, `null`, and blank strings; `false` for invalid set values.
- Its return value is passed back untouched (not rounded, not validated, not awaited). Always check `result.isMissing` unless you want to swallow invalid input.
- Type reusable fallbacks with `Parser.TNumberOrElse<TFallback>`. Do not type `orElse` as `fn | undefined` (matches neither overload).
- Passing `Parser.toNumber` uncalled (for example `rows.map(Parser.toNumber)`), narrowing options, or spreading an untyped record hides `orElse` from TypeScript so the inferred return type stays `number`. Wrap the call in an arrow function instead.

> [!WARNING] Do not expose rejected values
> Do not log `raw`, and do not send `raw` or `result.error` to a client. The error message quotes up to 40 escaped characters of `raw` (`[<scope>] <echo> is not a number`).

## Settings and Text

| Function | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Parser.toBoolean` | `toBoolean(opts: { input: unknown; name?: string })` | `name`: omitted | Returns `boolean` from booleans, `0`/`1`, `null`/`undefined`/blank (`false`), or trimmed case-insensitive words. |
| `Parser.toDelimitedArray` | `toDelimitedArray(opts: { input: unknown; separator?: string })` | `separator`: `','` | Trimmed, non-empty strings; `[]` for `null` or `undefined`. |
| `Parser.blankToUndefined` | `blankToUndefined(opts: { input: string \| undefined })` | required | Trimmed string, or `undefined` when absent or whitespace-only. |

- **`toBoolean` words:** `true`, `1`, `yes`, `on`, `y`, `enabled` return `true`; `false`, `0`, `no`, `off`, `n`, `disabled` return `false`. Anything else (including `2`, `-1`, `NaN`) throws HTTP `400`: `[toBoolean] [<name>: ]<echo> is not a boolean`.
- **Env reads:** Use `blankToUndefined` with `??` so `KEY=` (`''`) falls back; avoid `||`, which treats `'0'` as blank. In `AppEnvs.get(..., { transform, defaultValue })`, unset or blank values return `defaultValue` without calling `transform`. For ports, check `Number.isInteger(Parser.toNumber({ input }))` rather than `toInteger`, which turns `3000.7` into `3001`.

## Guards, Path Reads, and Thrown Values

| Function | Signature | Key Behavior |
| --- | --- | --- |
| `Parser.isObjectLike` | `isObjectLike(value: unknown): value is object` | Non-null object or function. |
| `Parser.isRecord` | `isRecord(value: unknown): value is Record<string, unknown>` | Non-null object (arrays included). |
| `Parser.isPlainRecord` | `isPlainRecord(value: unknown): value is Record<string, unknown>` | Non-null, non-array object (class instances like `Error` and `Date` pass). |
| `Parser.isAsyncIterable` | `isAsyncIterable(value: unknown): value is AsyncIterable<unknown>` | Non-null object with `Symbol.asyncIterator`. |
| `Parser.isPlainObject` | `isPlainObject(value: unknown): value is Record<string, unknown>` | Prototype is strictly `Object.prototype` or `null`. Rejects arrays, class instances, cross-realm objects, and `Object.create(Object.create(null))`. Never throws on revoked/hostile `Proxy`. |
| `Parser.read` | `read(opts: { value: unknown; path: ReadonlyArray<string \| number> }): unknown` | Own properties only (`Object.hasOwn`), so `'__proto__'`, `'constructor'`, and `'toString'` cannot walk the prototype. Empty `path` returns `value`. |
| `Parser.toError` | `toError(opts: { error: unknown }): Error` | Returns `error` if `instanceof Error`, else `getError({ message: String(error) })` (HTTP `400`). |

Type guards work uncalled, such as `values.filter(Parser.isRecord)`.

## Key Case Conversion

`Parser.toCamelCase`, `.toPascalCase`, `.toSnakeCase`, and `.toKebabCase` accept `{ input, nested? }` (`nested` defaults to `false`). They rewrite a string, or return a new array or plain object with rewritten keys and values kept by reference.

- **Shallow vs nested:** Without `nested`, only direct keys (or direct plain-object array elements) change. Keep `nested` off when inner keys are data. Sparse array holes stay holes.
- **Word splitting:** Breaks on `_`, `-`, whitespace, lower-to-upper transitions, and ends of uppercase runs. Digits stay with the preceding word. Other characters stay in place and split runs (`order.item_id` -> `order.itemId`); leading `_` stays on each run (`user._id`).
- **Round-trip limits:** `address_2` -> `address2` does not reverse cleanly. Single-letter words (`a_b_c` -> `aBC`) are not idempotent in camel/Pascal. `toSnakeCase` and `toKebabCase` are idempotent. Caseless scripts have no case boundary.
- **`any` typing:** An `any` input (such as `JSON.parse`) is typed as `string` (or `unknown[]` with `nested`). Narrow with `Parser.isPlainObject` first.
- **Not a sanitizer:** `Object.fromEntries` prevents `__proto__` prototype mutation, but spellings like `Constructor` still become `constructor`. Validate wire data with a schema first (see [Common Pitfalls](/best-practices/common-pitfalls#_14-renaming-wire-keys-before-parsing-them)).
- **Errors thrown:**
  - Unsupported type (`Date`, `Map`, class instances): `[Parser.toCase] input must be a string, an array or a plain object | type: <type>` (type name only).
  - Key collision: `[Parser.toCase] the keys <old> and <new> both become <name>`.
  - Cycle (`nested: true`): `[Parser.toCase] cycle at <path>`.

## `Echo`

Escapes control characters, lone surrogates, bidi overrides/isolates, zero-width marks, BOM, and Unicode tag characters as `\uXXXX` or `\u{XXXXX}`. Valid surrogate pairs stay intact.

| Method | Signature | Behavior |
| --- | --- | --- |
| `Echo.safe` | `safe(opts: { value: unknown }): string` | Single-line JSON token (strings are quoted). Unserializable values (cycles, `BigInt`, `undefined`) become `<typeof>` instead of throwing. Pass to `%s`, never inside extra quotes. |
| `Echo.text` | `text(opts: { value: unknown }): string` | For strings, escapes unsafe characters without quoting (`"` and `\` stay). Non-strings delegate to `Echo.safe`. |

## `Toggle`

Validates `{ use: boolean }` option switches.

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Toggle.isUsed` | `isUsed<Options>(toggle: TToggle<Options> \| undefined, opts?: { name: string }): toggle is Extract<TToggle<Options>, { use: true }>` | `opts`: omitted | Returns `false` for `undefined` or `{ use: false }`, `true` for `{ use: true }`. |
| `Toggle.pick` | `pick<Options>(toggle: TToggle<Options> \| undefined, opts?: { name: string }): Omit<..., 'use'> \| undefined` | `opts`: omitted | Returns options without `use` when on, else `undefined`. |

Both throw HTTP `500` on any non-`undefined` value that is not a plain object with its own boolean `use`: `[Toggle] A toggle must be { use: true } or { use: false }[ | option: <name>] | toggle: <type> | use: <type>`. Only type names are logged because toggles can carry secrets.

## See also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Environment Configuration](/references/configuration/environment-variables) - Using `AppEnvs.get` with `Parser`.
