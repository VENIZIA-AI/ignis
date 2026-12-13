---
title: "@venizia/ignis-inversion (2 of 2)"
description: "Every export of @venizia/ignis-inversion, from the built declarations (generated)."
---

# `@venizia/ignis-inversion (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/ignis-inversion`](/references/api/venizia-ignis-inversion).

## `TResponsedError`

*type*

Wire payload as a CLIENT receives it - the input to {@link ApplicationError.fromError}. Every field is optional on purpose: a client parses what a gateway, a proxy or an older server actually sent.

```ts
export type TResponsedError = {
    message?: string;
    statusCode?: number;
    normalized?: Partial<TErrorNormalized>;
    extra?: Record<string, unknown>;
    requestId?: string;
    details?: Record<string, unknown>;
};
```

Source: `packages/inversion/src/modules/error/common/types.ts`

## `TTypeArgumentRequired`

*type*

The default type argument of `BindingKeys.build`: left unwritten, the call does not compile.

```ts
export type TTypeArgumentRequired = {
    readonly [typeArgumentRequired]: never;
};

declare const typeArgumentRequired: unique symbol;
```

Source: `packages/inversion/src/common/types.ts`

## `TValueOf`

*type*

Union of the property value types of `T`.

```ts
export type TValueOf<T> = T[keyof T];
```

Source: `packages/inversion/src/common/types.ts`

## `TValueOrAsyncResolver`

*type*

A `T` itself, or a function that returns it or a `Promise` of it.

```ts
export type TValueOrAsyncResolver<T> = T | TAsyncResolver<T>;
```

Source: `packages/inversion/src/common/types.ts`

## `TValueOrPromise`

*type*

A `T` or a `Promise` of it, for APIs that accept sync and async results.

```ts
export type TValueOrPromise<T> = T | Promise<T>;
```

Source: `packages/inversion/src/common/types.ts`

## `TValueOrResolver`

*type*

A `T` itself, or a function that returns it.

```ts
export type TValueOrResolver<T> = T | TResolver<T>;
```

Source: `packages/inversion/src/common/types.ts`
