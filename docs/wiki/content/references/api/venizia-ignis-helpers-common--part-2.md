---
title: "@venizia/ignis-helpers/common (2 of 2)"
description: "Every export of @venizia/ignis-helpers/common, from the built declarations (generated)."
---

# `@venizia/ignis-helpers/common (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/ignis-helpers/common`](/references/api/venizia-ignis-helpers-common).

## `TSizeUnit`

*type*

One of the `SizeUnits` values, e.g. `'megabyte'`.

```ts
export type TSizeUnit = TConstValue<typeof SizeUnits>;
```

Source: `packages/helpers/src/common/constants/size.ts`

## `TStringConstValue`

*type*

The string values held by the `static readonly` members of const class `T`, as a plain union.

```ts
export type TStringConstValue<T extends TClass<unknown>> = Extract<TValueOf<T>, string> & {};
```

Source: `packages/helpers/src/common/types/const-value.ts`

## `TToggle`

*type*

A feature that is on or off. `{ use: false }` is the whole off state; `{ use: true, ... }` carries
the options. One shape for every switch, so an option is never read from a feature that is off.
Shared by components and controllers.

```ts
export type TToggle<Options extends object = Record<never, never>> = {
    use: false;
} | ({
    use: true;
} & Options);
```

Source: `packages/helpers/src/common/types/toggle.ts`

## `ValueOptional`

*type*

`T` with the keys `K` made optional.

```ts
export type ValueOptional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
```

Source: `packages/helpers/src/common/types/utility.ts`

## `ValueOptionalExcept`

*type*

`T` with every key optional except `K`.

```ts
export type ValueOptionalExcept<T, K extends keyof T> = Pick<T, K> & Partial<Omit<T, K>>;
```

Source: `packages/helpers/src/common/types/utility.ts`
