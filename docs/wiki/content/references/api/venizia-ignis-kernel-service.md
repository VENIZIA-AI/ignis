---
title: "@venizia/ignis-kernel/service"
description: "Every export of @venizia/ignis-kernel/service, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/service`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

2 exports, 2 with TSDoc.

## `BaseService`

*class*

Base class for services; `scope` names the logger scope.

```ts
export declare abstract class BaseService extends BaseHelper implements IService {
    constructor(opts: {
        scope: string;
        identifier?: string;
    });
}
```

Source: `packages/kernel/src/services/base.ts`

## `IService`

*interface*

Marker interface every service implements, so mixins can constrain registration to services.

```ts
export interface IService {
}
```

Source: `packages/kernel/src/services/common/types.ts`
