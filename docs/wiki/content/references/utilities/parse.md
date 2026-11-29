---
title: Parser
description: Safe number and boolean reads, type guards, thrown values, and key case conversion
difficulty: beginner
lastUpdated: 2026-11-29
---

# Parser

`Parser` is a namespace of functions for values that arrive untyped: environment text, payloads, thrown values. Every function takes one options object, except the type guards, which take the value.

It replaces `ParseUtility`, `RecordUtility` and `ErrorUtility`. `bun run devz codemod public-names` moves the calls of the members that stay and lists the rest.

## In one example

```typescript
import { Parser } from '@venizia/ignis-helpers';

const pages = Parser.toInteger({ input: '3.7' }); // => 4
const price = Parser.toFloat({ input: '12.345', digits: 2 }); // => 12.35
const isOn = Parser.toBoolean({ input: 'yes' }); // => true
const body = Parser.toCamelCase({ input: { 'first-name': 'John', last_name: 'Doe' } });
// => { firstName: 'John', lastName: 'Doe' }
```

## Numbers

| Function | Answers |
|----------|---------|
| `toNumber({ input })` | the number |
| `toInteger({ input })` | the number rounded to a whole number |
| `toFloat({ input, digits })` | the number rounded to `digits` decimals; `digits` is required, a non-negative integer |

- `undefined`, `null` and blank text answer `undefined`, so a default applies: `Parser.toInteger({ input }) ?? 10`. `'0'` is a value, so it answers `0`, not the default.
- Anything that is not a decimal number throws, naming the function called: `'abc'`, `'1,000'`, `'0x10'`, `'Infinity'`, `NaN`, a boolean, an array, an object, a bigint.
- A number of 16 or 17 significant digits can differ in its last digit.
- A half rounds up: `2.5` is `3`, `-2.5` is `-2`, `1.00005` at 4 digits is `1.0001` and `-1.00005` is `-1`. PostgreSQL `round` rounds a half away from zero, so the two differ on a negative half.

## Settings

| Function | Answers |
|----------|---------|
| `toBoolean({ input, name? })` | a boolean from the words listed below; anything else throws a 400 |
| `toDelimitedArray({ input, separator? })` | the trimmed, non-empty entries of a list written as text; `[]` for `null` or `undefined` |
| `blankToUndefined({ input })` | the trimmed text, or `undefined` when nothing is left |

`toBoolean` answers `true` for `true`, `1`, `yes`, `on`, `y`, `enabled`, and `false` for `false`, `0`, `no`, `off`, `n`, `disabled` (trimmed, any case) and for nothing set.

Read an environment variable through the `transform` of `AppEnvs`:

```typescript
import { AppEnvs, getError, Parser } from '@venizia/ignis-helpers';

const port = AppEnvs.get('APP_ENV_SERVER_PORT', {
  transform: (raw) => {
    const value = Parser.toNumber({ input: raw });

    // toInteger would turn 3000.7 into 3001: a port that is not a whole number is a mistake.
    if (value !== undefined && !Number.isInteger(value)) {
      throw getError({ message: 'APP_ENV_SERVER_PORT must be a whole number' });
    }

    return value;
  },
  defaultValue: 3000,
});
const isOn = AppEnvs.get('APP_ENV_FEATURE', {
  transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw })),
  defaultValue: true,
});
```

`toBoolean` answers `false` for nothing set, so a `true` default needs the `undefined` test above.

`blankToUndefined` makes `??` work on a value read straight from `process.env`: `KEY=` answers `''`, which `??` keeps.

## Guards and thrown values

| Function | True for, or answers |
|----------|----------------------|
| `isObjectLike(value)` | a non-null object or a function |
| `isRecord(value)` | a non-null object, arrays included |
| `isPlainRecord(value)` | a non-null object that is not an array; a class instance passes |
| `isPlainObject(value)` | an object whose prototype is `Object.prototype` or `null` |
| `read({ value, path })` | the own property at `path`, or `undefined` |
| `toError({ error })` | the `Error` itself, else an `ApplicationError` with its text |

A guard narrows through the namespace, also passed uncalled: `values.filter(Parser.isRecord)`.

## Key case

`toCamelCase`, `toPascalCase`, `toSnakeCase` and `toKebabCase` take `{ input, nested? }`. A string comes back rewritten. An array or a plain object comes back with its **keys** rewritten and its values kept by reference; the input is never changed.

```typescript
Parser.toSnakeCase({ input: 'HTTPServerURL' }); // => 'http_server_url'
Parser.toCamelCase({ input: { user_id: 1, raw_data: { 'x-request-id': 'a' } } });
// => { userId: 1, rawData: { 'x-request-id': 'a' } }
```

- An `any` input, such as `JSON.parse` returns, is typed `string`, and `unknown[]` with `nested`, whatever it holds. Narrow it first, for example with `Parser.isPlainObject`.
- Without `nested`, only the keys of the object given change (for an array, those of each plain element). With `nested: true`, the keys of every plain object and array inside change too.
- Leave `nested` off when inner keys are data: codes, enum values, ids.
- Words end at `_`, `-`, a space, a change from lower to upper case, and the end of a run of capitals. Digits stay with the word before them.
- Other characters stay where they are, and each run between them converts on its own: `order.item_id` is `order.itemId`. A leading `_` of a run stays (`user._id`).
- `address_2` becomes `address2`, which does not read back. A one-letter word (`a_b_c` is `aBC`) is not stable under a second camel or Pascal call. A script without case has no case boundary. `toSnakeCase` and `toKebabCase` give the same result when applied twice.
- Two keys that get one name throw. So does a cycle under `nested`, and a class instance, `Date` or `Map` as the input.
- These functions do not sanitize: `Constructor` becomes `constructor`. Validate after converting.
- To rename the keys of wire data whose shape you know, parse it with a schema instead. See [Common Pitfalls](/best-practices/common-pitfalls#_14-renaming-wire-keys-before-parsing-them).

`Parser` is exported by `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`. A member of `Parser` is read-only: an assignment throws a `TypeError`, and TypeScript reports `TS2540`. To replace one in a test, use `spyOn`.

## See also

- [Utilities Overview](/references/utilities/) - all utility functions

**Files:**

- [`packages/helpers/src/modules/parser`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/helpers/src/modules/parser)
