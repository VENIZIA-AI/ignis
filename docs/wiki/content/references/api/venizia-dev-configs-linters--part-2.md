---
title: "@venizia/dev-configs/linters (2 of 2)"
description: "Every export of @venizia/dev-configs/linters, from the built declarations (generated)."
---

# `@venizia/dev-configs/linters (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/dev-configs/linters`](/references/api/venizia-dev-configs-linters).

## `PreferPromiseAllRule`

*class*

`@venizia/prefer-promise-all`. Two awaited declarations in a row where the second does not use what the first
declares start together: `const [a, b] = await Promise.all([f(), g()])`. It reports and never fixes: it cannot see
whether the second call depends on an effect of the first, only on its result. A `using` declaration is skipped
(the order of acquire and dispose matters), and so are two calls that both hand over or go through one transaction or
connection (a name such as `tx`, `trx`, `transaction`, `conn` or `connection`: a receiver, an option, a spread, a
positional argument, a branch of a conditional): they run one after the other. Cost: two calls that both take a business
object named `transaction` are not suggested either.

```ts
export declare class PreferPromiseAllRule {
    static readonly NAME = "@venizia/prefer-promise-all";
    static readonly RULE: ILintRule;
    /**
     * Whether the awaited expression of a declaration hands over or goes through a name of `SHARED_RECEIVER`: `tx` in
     * `tx.insert(u)`, `{ transaction }`, `...tx`, `this.tx`, a positional argument, or either branch of a conditional. One walk
     * over the expression; a nested function is not entered, because it may run later or never.
     */
    private static touchesShared;
    private static readonly TYPED_EXPRESSIONS;
    private static readonly FUNCTIONS;
    /** Two declarations whose awaited expressions both hand over or go through one transaction or connection. */
    private static isShared;
    /** `const x = await ...` with one declarator, not a `using` one. */
    private static isAwaitedDeclaration;
    /** Whether a name `declaration` declares is read anywhere in `statement`. */
    private static isUsedIn;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-promise-all.rule.ts`

## `PreferSharedValueTypesRule`

*class*

`@venizia/prefer-shared-value-types`. A hand-written union that the framework already names uses the name
(`@venizia/ignis-helpers/common`): `X | Promise<X>` is `TValueOrPromise<X>` (`void | Promise<void>` too), and
`X | (() => X)` is `TValueOrResolver<X>`. A union with other members next to the pair (`X | Promise<X> | null`) is
reported too. The declaration of a `TValueOr...` alias is not. `X | null | undefined` is `@venizia/prefer-tnullable`.

```ts
export declare class PreferSharedValueTypesRule {
    static readonly NAME = "@venizia/prefer-shared-value-types";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-shared-value-types.rule.ts`

## `PreferTNullableRule`

*class*

`@venizia/prefer-tnullable`. `X | null | undefined` is `TNullable<X>`, the framework's own name for it
(`@venizia/ignis-helpers/common`). A union with only `null` or only `undefined` is not reported: those say
something different.

The fix rewrites the union and adds the import. `source` is where `TNullable` comes from (default the helpers
`common` entry); `null` (or `false`, the spelling a `lint.toml` has) turns the import, and so the fix, off for a project that has no such package.

```ts
export declare class PreferTNullableRule {
    static readonly NAME = "@venizia/prefer-tnullable";
    static readonly DEFAULT_SOURCE = "@venizia/ignis-helpers/common";
    /**
     * The source of a union member with the parentheses that belong to it: a function, constructor or conditional type is
     * written `(...)` inside a union, and the member text alone (`() => void`) would change the type or not parse.
     */
    private static textOf;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        source?: string | null | false;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-tnullable.rule.ts`

## `ReactImportFirstRule`

*class*

`@venizia/react-import-first`. In a file that imports React, `import React from 'react'` (or `import * as React`)
is the first statement after the directives, and one blank line follows it. In a test file, the side-effect imports
that open the file (a DOM setup, `reflect-metadata`) may come before it. The blank line follows the last of the imports from `react` that sit
together from React on, as the formatter keeps them together. The fix moves the import to the top; it does nothing
when any other side-effect import comes before React (moving React past it would change the load order), when a
comment stands above the first statement or the React import, or when the React line is shared with a comment or a
statement.

```ts
export declare class ReactImportFirstRule {
    static readonly NAME = "@venizia/react-import-first";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/react-import-first.rule.ts`

## `ReactLintConfig`

*class*

The React preset: `BrowserLintConfig` (the base rules plus the secure-context ban) plus the React,
hooks and accessibility rules and `consistent-type-imports`. `bun lint` runs these plugins natively,
so nothing is passed in. `react/no-deprecated` has no native port and is left out.

Nothing in the base is relaxed - frontend code meets the backend's standard - and
`exhaustive-deps` is an error. Takes the same options as `BaseLintConfig.create`.

```toml
# .configs/linters/lint.toml
[lint]
config = ".configs/linters/oxlint.config.ts"
```

```ts
// .configs/linters/oxlint.config.ts
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
```

```ts
export declare class ReactLintConfig {
    static create(opts?: ILintPresetOptions): ILintConfig;
}
```

Source: `packages/dev-configs/src/linters/react.ts`

## `RestrictExecutionCallSitesRule`

*class*

`@venizia/restrict-execution-call-sites`. A scoped run takes the values its caller names, so an application lists
the files that may say who is running: `Execution.run`, `ExecutionFrames.run` and `ExecutionFrames.root` are
reported everywhere else. `Execution.sleep` and the other methods are never reported.

- `allow`: globs, relative to the working directory, of files that may call `Execution.run` without `isRoot`.
- `allowRoot`: globs of files that may also open a root frame: `isRoot`, `ExecutionFrames.run` and `.root`.
  Options the rule cannot read (a spread, a variable, `run` passed as a value) may set `isRoot`, so they count.

A computed name that cannot be read, on either class, counts as one that may open a root.
With no list, every call is reported. The presets do not turn the rule on. It follows imports of the framework's
packages only: a re-export of the application's own, or `Execution` held in another variable, is not followed.

```ts
export declare class RestrictExecutionCallSitesRule {
    static readonly NAME = "@venizia/restrict-execution-call-sites";
    /** The restricted methods of each class, and whether the method opens a frame of any shape by itself. */
    private static readonly METHODS;
    private static matches;
    /** Whether the `Execution.run` read at `member` opens a root frame, or may. */
    private static mayBeRoot;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        allow?: string[];
        allowRoot?: string[];
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/restrict-execution-call-sites.rule.ts`

## `RuleSeverities`

*class*

A rule's severity, as both oxlint and ESLint accept it.

```ts
export declare class RuleSeverities {
    static readonly OFF = "off";
    static readonly WARN = "warn";
    static readonly ERROR = "error";
    static readonly SCHEME_SET: Set<string>;
    static isValid(value: string): value is Extract<TLintSeverity, string>;
}
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `StaticExecutionReasonRule`

*class*

`@venizia/static-execution-reason`. The reason of a system run is logged and names the place, so it is written in
the code and is not blank: a string, a template without expressions, a `const` of the file holding one, or a
`static readonly` field of a class of the file (`Reasons.REAPER`, `this.REASON` in a static method or field). A constant
imported from another file cannot be read here, so it is reported.

Only `Execution.run` of the framework's packages is read, with an object literal whose `mode` is
`ExecutionModes.SYSTEM` or `'system'`. A missing `reason` is left to the type checker.

```ts
export declare class StaticExecutionReasonRule {
    static readonly NAME = "@venizia/static-execution-reason";
    /** The text of a string literal or of a template without expressions. */
    private static literalOf;
    /** The class `this` stands for at `node`: that of the static method or static field it is written in. */
    private static staticClassOf;
    /** The text of the `static readonly` field `member` reads, from a class of the file. */
    private static fieldOf;
    /** The text of a reason written in the code, or `undefined` when it is built elsewhere. */
    private static reasonOf;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/static-execution-reason.rule.ts`

## `SwitchCaseBracesModes`

*class*

`switch-case-braces` modes: ALWAYS gives every case its own block, AVOID drops braces that hold nothing that needs a scope.

```ts
export declare class SwitchCaseBracesModes {
    static readonly ALWAYS = "always";
    static readonly AVOID = "avoid";
    static readonly SCHEME_SET: Set<string>;
    static isValid(value: string): value is TSwitchCaseBracesMode;
}
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `SwitchCaseBracesRule`

*class*

`unicorn/switch-case-braces`. `always` gives every case its own block scope.

```ts
export declare class SwitchCaseBracesRule {
    static readonly NAME = "unicorn/switch-case-braces";
    static build(opts?: {
        severity?: TLintSeverity;
        mode?: TSwitchCaseBracesMode;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/rules/switch-case-braces.rule.ts`

## `TConstValue`

*type*

The string values of a const class: its static members that are strings, as literal types.

```ts
export type TConstValue<T> = Extract<T[keyof T], string> & {};
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `TEqeqeqMode`

*type*

Valid eqeqeq mode values.

```ts
export type TEqeqeqMode = TConstValue<typeof EqeqeqModes>;
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `TLintJsPlugin`

*type*

A JS plugin of an oxlint config: a package name or a path, or one of them with a name of its own.

```ts
export type TLintJsPlugin = string | {
    name: string;
    specifier: string;
};
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `TLintRuleEntry`

*type*

What a config sets for one rule: a severity, or a severity followed by the options of the rule.

```ts
export type TLintRuleEntry = TLintSeverity | [TLintSeverity, ...unknown[]];
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `TLintSeverity`

*type*

A rule's severity: the words, or the numbers 0, 1 and 2 of ESLint.

```ts
export type TLintSeverity = 'off' | 'warn' | 'error' | 0 | 1 | 2;
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `TNamingSelector`

*type*

One selector of `typescript/naming-convention`, as its documentation types it.

```ts
export type TNamingSelector = Record<string, unknown> & {
    selector: string | string[];
};
```

Source: `packages/dev-configs/src/linters/rules/naming-convention.rule.ts`

## `TSwitchCaseBracesMode`

*type*

Valid switch case braces mode values.

```ts
export type TSwitchCaseBracesMode = TConstValue<typeof SwitchCaseBracesModes>;
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `TUnusedArgsMode`

*type*

Valid unused args mode values.

```ts
export type TUnusedArgsMode = TConstValue<typeof UnusedArgsModes>;
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `TUnusedVarsScope`

*type*

Valid unused vars scope values.

```ts
export type TUnusedVarsScope = TConstValue<typeof UnusedVarsScopes>;
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `TypedRouteContextRule`

*class*

`@venizia/typed-route-context`: reports what compiles and still leaves a route handler unchecked. It reads syntax
only, so a context passed on to another file, stored, or passed further than one method is not followed.

- a route config object declared as `IAuthRouteConfig` (or in a `Record` of it) instead of `satisfies`;
- `valid<T>()` with a type argument on a context typed from its route;
- a decorated method whose `TContextOf` names another route than its decorator;
- a handler that passes its context straight to a method of the same class typed for another route;
- a decorated method whose context is typed `TRouteContext` by hand, which does not check the body.

```ts
export declare class TypedRouteContextRule {
    static readonly NAME = "@venizia/typed-route-context";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/typed-route-context.rule.ts`

## `UnusedArgsModes`

*class*

`no-unused-vars` `args`: ALL checks every argument, AFTER_USED those after the last used one, NONE no argument.

```ts
export declare class UnusedArgsModes {
    static readonly ALL = "all";
    static readonly AFTER_USED = "after-used";
    static readonly NONE = "none";
    static readonly SCHEME_SET: Set<string>;
    static isValid(value: string): value is TUnusedArgsMode;
}
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `UnusedVarsScopes`

*class*

`no-unused-vars` `vars`: ALL checks globals too, LOCAL only the variables of the file.

```ts
export declare class UnusedVarsScopes {
    static readonly ALL = "all";
    static readonly LOCAL = "local";
    static readonly SCHEME_SET: Set<string>;
    static isValid(value: string): value is TUnusedVarsScope;
}
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `ZodSchemaConventionRule`

*class*

`@venizia/zod-schema-convention`. How a zod schema is named, how its inferred types are named, that a strict object
is written `z.strictObject` and `.passthrough()` is not used and, in the files a project lists, that objects are
strict and `any` and `z.coerce` are not used.

A schema is recognised file by file, without types: a call chain that starts at an import of `zod` (or `z` of
`@hono/zod-openapi`), at another schema const of the file, or at an import named `...Schema` / `..._SCHEMA` through a
method that builds a schema (`extend`, `pick`, ...). An imported schema under another name, a member
(`this.schema.extend`), a factory's result and a schema held in an object are not followed.

```ts
export declare class ZodSchemaConventionRule {
    static readonly NAME = "@venizia/zod-schema-convention";
    private static readonly ZOD_SOURCE;
    /** Re-exports `z` next to its own functions (`createRoute`), so only its `z` is zod. */
    private static readonly HONO_SOURCE;
    private static readonly SCHEMA_NAME;
    /** The suffix of a schema name, with the number that may follow it: the number belongs to the base name. */
    private static readonly SUFFIX;
    /** `SUFFIX`, and the lower-case spelling a const may use. */
    private static readonly NAMED_SUFFIX;
    /** An import that names a schema: something before the suffix, so a bare `Schema` of another library is not one. */
    private static readonly IMPORTED_SCHEMA;
    /** zod's classes: `ZodError.create([])` answers a value, not a schema. */
    private static readonly ZOD_CLASS;
    private static readonly TEST_FILE;
    /** The methods that make a schema of an imported one; any other call on it may answer a value. */
    private static readonly DERIVATIONS;
    /** A chain through one of these answers a value, an error report or a part of a schema, not a schema. */
    private static readonly NOT_A_SCHEMA;
    /** The wrappers a type adds around an expression. */
    private static readonly WRAPPERS;
    private static readonly INFERENCES;
    private static readString;
    /** Whether the member access `node` leaves the schema: its value is not one. */
    private static isOutside;
    /**
     * The identifier a call chain starts from, the member its first call goes through (`''` when it calls the identifier
     * itself), when it has a call and stays a schema.
     */
    private static chainOf;
    /** The declaration an identifier resolves to, from the scope it is read in. */
    private static definitionOf;
    /** The name zod exports what an import binds, when the import is zod's: `''` for a default or a namespace. */
    private static zodImport;
    /**
     * Whether `expression` builds a schema; `seen` stops a declaration that refers to itself. `isNameTrusted` also takes
     * an import named `...Schema` for one.
     */
    private static isSchema;
    /** Whether a declaration is a const or a variable that holds a schema. */
    private static isSchemaConst;
    /** `saleOrder`, `SALE_ORDER` and `SaleOrder` are all `SaleOrder`. */
    private static toPascalCase;
    /** `name` in PascalCase without its schema suffix: `lateOrderSchema2` is `LateOrder2`. */
    private static baseOf;
    /** `saleOrderSchema2` holds `SaleOrder2Schema`; `<What>Schema` when the name gives no word. @internal */
    static schemaNameOf(opts: {
        name: string;
    }): string;
    /** The part `TX` and `XType` share for the types inferred from `schema`; `''` when it has no word. @internal */
    static typeBaseOf(opts: {
        schema: string;
    }): string;
    /** Whether `name` is how a schema const is named. @internal */
    static isSchemaName(opts: {
        name: string;
    }): boolean;
    /** The name of the schema a type alias infers from, and by which inference; `undefined` for any other type. */
    private static inferenceOf;
    private static matches;
    static readonly RULE: ILintRule;
    static build(opts?: IZodSchemaConventionOptions & {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/zod-schema-convention.rule.ts`
