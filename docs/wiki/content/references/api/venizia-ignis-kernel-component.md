---
title: "@venizia/ignis-kernel/component"
description: "Every export of @venizia/ignis-kernel/component, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/component`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

1 exports, 1 with TSDoc.

## `BaseComponent`

*class*

Base of every component: `configure()` stores the options once, then runs `binding()` to register the component bindings. A second `configure()` call is a no-op.

```ts
export declare abstract class BaseComponent<ConfigurableOptions extends object = {}> extends BaseHelper implements IConfigurable<ConfigurableOptions> {
    protected bindings: Record<string, Binding>;
    protected initDefault: TInitDefault;
    protected isConfigured: boolean;
    /** What `application.component(Ctor, { options })` handed this instance, set before `binding()` runs. Optional, not defaulted to `{}`: a component registered through `configs.artifacts` gets no options and uses `??` to fall back to its binding, which an empty object would silently defeat. */
    options?: ConfigurableOptions;
    constructor(opts: {
        scope: string;
        initDefault?: TInitDefault;
        bindings?: Record<string, Binding>;
    });
    abstract binding(): TValueOrPromise<void>;
    /** Override this, not the field, to resolve options lazily. */
    getOptions(): ConfigurableOptions | undefined;
    protected initDefaultBindings(opts: {
        container: Container;
    }): void;
    configure(opts?: ConfigurableOptions): Promise<void>;
}

type TInitDefault = {
    enable: false;
} | {
    enable: true;
    container: Container;
};
```

Source: `packages/kernel/src/components/base.ts`
