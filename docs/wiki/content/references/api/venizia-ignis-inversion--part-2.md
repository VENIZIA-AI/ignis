---
title: "@venizia/ignis-inversion (2 of 2)"
description: "Every export of @venizia/ignis-inversion, from the built declarations (generated)."
---

# `@venizia/ignis-inversion (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/ignis-inversion`](/references/api/venizia-ignis-inversion).

## `TValueOrResolver`

*type*

A `T` itself, or a function that returns it.

```ts
export type TValueOrResolver<T> = T | TResolver<T>;
```

Source: `packages/inversion/src/common/types.ts`

## `Value`

*class*

Object helpers. Hand-written rather than `lodash/isEmpty` and `lodash/omit`: this package is bundled
for browsers, where importing lodash for two functions costs 24 KB.

```ts
export declare class Value {
    /**
     * True for a value carrying nothing: `null`/`undefined`, an empty string, array, `Map`, `Set`, or an
     * object with no own enumerable keys. A number, boolean or function is empty too - it holds no
     * entries.
     *
     * NOT a plain `!value`: `!{}` is `false` while an empty object IS empty, so the two disagree on
     * exactly the case a swap would silently flip.
     */
    static isEmpty(opts: {
        value: unknown;
    }): boolean;
    /**
     * A shallow copy without `keys`. Matches lodash on the shapes we pass it - a flat key list, never a
     * nested path.
     */
    static omit<T extends object, K extends PropertyKey>(opts: {
        source: T;
        keys: readonly K[];
    }): Omit<T, Extract<K, keyof T>>;
}
```

Source: `packages/inversion/src/common/value.ts`
