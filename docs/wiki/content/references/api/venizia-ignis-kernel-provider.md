---
title: "@venizia/ignis-kernel/provider"
description: "Every export of @venizia/ignis-kernel/provider, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/provider`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

1 exports, 1 with TSDoc.

## `BaseProvider`

*class*

Base class for a provider: `value(container)` computes the value the provider supplies, using the container to resolve its dependencies.

```ts
export declare abstract class BaseProvider<T> extends BaseHelper implements IProvider<T> {
    abstract value(container: Container): T;
}
```

Source: `packages/kernel/src/providers/base.ts`
