---
title: "@venizia/dev-configs/linters (1 of 2)"
description: "Every export of @venizia/dev-configs/linters, from the built declarations (generated)."
---

# `@venizia/dev-configs/linters (1 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 1 of 2 of [`@venizia/dev-configs/linters`](/references/api/venizia-dev-configs-linters).

## `BaseLintConfig`

*class*

The base preset: the native rules, the naming convention, the house rules, the async style rules and the
blank-line rules, in one config. Type-aware rules (`no-floating-promises`, `return-await`, ...) run with
`bun lint`; nothing else needs installing. Not ported: `prefer-optional-chain` (oxlint nursery) and
`no-invalid-this` (covered by `noImplicitThis` in `tsconfig.base.json`).

`prefer-nullish-coalescing` allows `||` on a string (`name?.trim() || 'guest'`) and reports it on every other nullable
type. A project that wants `||` on a number too sets the rule with its options, in `lint.toml`:
`"typescript/prefer-nullish-coalescing" = ["error", { ignorePrimitives = { string = true, number = true } }]`.

```toml
# .configs/linters/lint.toml
[lint]
config = "node_modules/@venizia/dev-configs/linters/base/oxlint.config.ts"
```

`create` is for a project that adds a rule `lint.toml` cannot spell, or a plugin of its own. `jsPlugins`, `rules` and
`overrides` come after ours; a rule set in `rules` applies to every file, tests included, so a rule the preset turns off
for tests needs its own override to stay off there.

```ts
// .configs/linters/oxlint.config.ts, with `config = ".configs/linters/oxlint.config.ts"` in lint.toml
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create({
  jsPlugins: ['./acme-plugin.mjs'],
  rules: { 'acme/no-foo': 'error' },
});
```

```ts
export declare class BaseLintConfig {
    static create(opts?: ILintPresetOptions): ILintConfig;
}
```

Source: `packages/dev-configs/src/linters/base.ts`

## `BlankLineBetweenDeclarationsRule`

*class*

`@venizia/blank-line-between-declarations`. Two statements of a module, one right after the other, have a blank line
between them: `export type A = ...;` directly above `export type B = ...;` is read as one block, and a doc comment
between them does not make a blank line. The fix adds the blank line. Left alone: two imports, two re-exports with a
`from` (a barrel), two directives, two overloads of one function, and two statements on the same line. It looks at the
top level of the module only; `@stylistic/padding-line-between-statements` pads inside a block.

```ts
export declare class BlankLineBetweenDeclarationsRule {
    static readonly NAME = "@venizia/blank-line-between-declarations";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/blank-line-between-declarations.rule.ts`

## `BrowserLintConfig`

*class*

`BaseLintConfig` for code that runs in a browser, React or not: the base rules plus the
secure-context ban (`crypto.randomUUID` is `undefined` on a plain-http origin). Nothing in the base
is relaxed. `ReactLintConfig` builds on this preset. Takes the same options as `BaseLintConfig.create`.

```toml
# .configs/linters/lint.toml
[lint]
config = "node_modules/@venizia/dev-configs/linters/browser/oxlint.config.ts"
```

```ts
export declare class BrowserLintConfig {
    static create(opts?: ILintPresetOptions): ILintConfig;
}
```

Source: `packages/dev-configs/src/linters/browser.ts`

## `ConstClassValuesRule`

*class*

`@venizia/const-class-values`. An enumerable string is a const class plus `TConstValue<typeof X>`,
never a union of string literals in an exported declaration: a type alias, an interface member, a
generic constraint, a parameter or a return type of an exported function or class.

Not counted: a union that is not all string literals (a `null` or `undefined` member is ignored),
a key set (`Pick`, `Omit`, `Extract`, `Exclude`, `Record` arguments and mapped-type keys), and a
declaration that is not exported. `namePattern` narrows the rule to exported type aliases whose name
matches it (`(State|Status)$`), for a project that adopts the rule one name at a time.

```ts
export declare class ConstClassValuesRule {
    static readonly NAME = "@venizia/const-class-values";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        namePattern?: string;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/const-class-values.rule.ts`

## `EffectCleanupConsistencyRule`

*class*

`@venizia/effect-cleanup-consistency`. The callback of `useEffect`, `useLayoutEffect` and `useInsertionEffect`
returns a cleanup on every path or on none. An early `return;` beside a later `return () => {}` leaves React
with a cleanup on some runs only; the early exit returns a no-op instead. A bare `return;` and falling off the
end both mean "no value". It uses ESLint's code path analysis the way `consistent-return` does, so an
unreachable end of the function is not a path. A nested function's own `return` is not counted.

```ts
export declare class EffectCleanupConsistencyRule {
    static readonly NAME = "@venizia/effect-cleanup-consistency";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/effect-cleanup-consistency.rule.ts`

## `EqeqeqModes`

*class*

`eqeqeq` modes: ALWAYS wants `===` everywhere, SMART still allows `== null` and comparing two literals.

```ts
export declare class EqeqeqModes {
    static readonly ALWAYS = "always";
    static readonly SMART = "smart";
    static readonly SCHEME_SET: Set<string>;
    static isValid(value: string): value is TEqeqeqMode;
}
```

Source: `packages/dev-configs/src/linters/rules/common.ts`

## `EqeqeqRule`

*class*

`eqeqeq`. `smart` still allows `== null` and comparing two literals.

```ts
export declare class EqeqeqRule {
    static readonly NAME = "eqeqeq";
    static build(opts?: {
        severity?: TLintSeverity;
        mode?: TEqeqeqMode;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/rules/eqeqeq.rule.ts`

## `ILintConfig`

*interface*

The part of an oxlint config the presets read and write. bun lint and oxlint accept it as it is.

```ts
export interface ILintConfig {
    plugins?: string[];
    jsPlugins?: TLintJsPlugin[];
    categories?: Record<string, 'off' | 'warn' | 'error'>;
    options?: {
        typeAware?: boolean;
        reportUnusedDisableDirectives?: TLintSeverity;
    };
    env?: Record<string, boolean>;
    ignorePatterns?: string[];
    rules?: Record<string, TLintRuleEntry>;
    overrides?: ILintOverride[];
}
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `ILintOverride`

*interface*

Rules for the files that match one of the globs. A glob matches from the folder of the config file, so start it with a double star and a slash.

```ts
export interface ILintOverride {
    files: string[];
    rules?: Record<string, TLintRuleEntry>;
    plugins?: string[];
    jsPlugins?: TLintJsPlugin[];
}
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `ILintPlugin`

*interface*

A plugin of lint rules, registered in a config under a name of its own.

```ts
export interface ILintPlugin {
    meta?: {
        name: string;
    };
    rules: Record<string, ILintRule>;
}
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `ILintPresetOptions`

*interface*

Options of `BaseLintConfig.create` and of the presets built on it. Paths to skip are `ignorePatterns` in `lint.toml`.

```ts
export interface ILintPresetOptions {
    /** JS plugins of the project, a package name or a path from the folder of the config file. The house plugin is always registered. */
    jsPlugins?: TLintJsPlugin[];
    /** Rules the project sets or changes for every file; they win over the house rules. */
    rules?: Record<string, TLintRuleEntry>;
    /** Rules for some files, after everything else. A glob starts with a double star and a slash: it matches from the folder of the config file. */
    overrides?: ILintOverride[];
}
```

Source: `packages/dev-configs/src/linters/preset.ts`

## `ILintRule`

*interface*

A lint rule as ESLint, oxlint and bun lint read a plugin: a meta object and a create function. The loose
create is on purpose: each rule types its own context, and this type must not name a package a project
does not install.

```ts
export interface ILintRule {
    meta?: object;
    create(context: never): any;
}
```

Source: `packages/dev-configs/src/linters/lint-types.ts`

## `IRestrictedImportPath`

*interface*

One forbidden import path, with the message the author sees.

```ts
export interface IRestrictedImportPath {
    name: string;
    message: string;
    importNames?: string[];
}
```

Source: `packages/dev-configs/src/linters/rules/no-restricted-imports.rule.ts`

## `IRestrictedImportPattern`

*interface*

One forbidden import pattern: a glob group with the message the author sees.

```ts
export interface IRestrictedImportPattern {
    group: string[];
    message: string;
}
```

Source: `packages/dev-configs/src/linters/rules/no-restricted-imports.rule.ts`

## `IRestrictedProperty`

*interface*

One forbidden property access, with the message the author sees.

```ts
export interface IRestrictedProperty {
    property: string;
    object?: string;
    message: string;
}
```

Source: `packages/dev-configs/src/linters/rules/no-restricted-properties.rule.ts`

## `IZodSchemaConventionOptions`

*interface*

The checks of `@venizia/zod-schema-convention`, as its options take them.

```ts
export interface IZodSchemaConventionOptions {
    /** A const that holds a schema is PascalCase and ends in `Schema`. @default true */
    schemaName?: boolean;
    /** A type inferred from a schema `XSchema` is named `TX` or `XType`. @default true */
    typeName?: boolean;
    /** Globs, from the working directory, of the files where an object schema is `z.strictObject`. @default [] */
    strictPaths?: ReadonlyArray<string>;
    /** Globs, from the working directory, of the files where `z.any()` is refused. @default [] */
    noAnyPaths?: ReadonlyArray<string>;
    /** `z.object({ ... }).strict()` is written `z.strictObject({ ... })`, in every file. @default true */
    strictCall?: boolean;
    /** Refuses `.passthrough()` on a schema. @default true */
    noPassthrough?: boolean;
    /** Globs, from the working directory, of the files where `z.coerce` is refused. @default [] */
    noCoercePaths?: ReadonlyArray<string>;
    /** Skips test files. @default true */
    ignoreTests?: boolean;
    /** Names of consts and types the two name checks leave alone. @default [] */
    ignore?: ReadonlyArray<string>;
}
```

Source: `packages/dev-configs/src/linters/house/zod-schema-convention.rule.ts`

## `LinesBetweenClassMembersRule`

*class*

`@venizia/lines-between-class-members`: a blank line between class members, except after a one-line member, so a
run of one-line properties stays together. Overload signatures stay together too. The options are fixed: the house
preset is the only one. The fix adds the blank line.

```ts
export declare class LinesBetweenClassMembersRule {
    static readonly NAME = "@venizia/lines-between-class-members";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/lines-between-class-members.rule.ts`

## `MaxParamsOwnRule`

*class*

`@venizia/max-params-own`. A function we write takes at most `max` positional parameters;
beyond that it takes one options object. A signature that belongs to someone else is not counted: an
inline callback handed to a call (map, reduce, sort, a library handler) or to a JSX prop, a function a
declared type fixes (`const x: TFn = (...)`, a member of a typed or `satisfies` object), and a
constructor whose every parameter is injected (`@inject`). A hook's callback (`useCallback(...)`) is ours.

```ts
export declare class MaxParamsOwnRule {
    static readonly NAME = "@venizia/max-params-own";
    static readonly DEFAULT_MAX = 5;
    static readonly RULE: ILintRule;
    static build(opts?: {
        /** @default 'error' */
        severity?: TLintSeverity;
        /** @default 5 */
        max?: number;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/max-params-own.rule.ts`

## `NamingConventionRule`

*class*

`typescript/naming-convention`, owned here. oxlint runs it natively.
The selectors are the LoopBack 4 set the base preset carried, kept one for one.

```ts
export declare class NamingConventionRule {
    static readonly NAME = "typescript/naming-convention";
    static readonly SELECTORS: readonly TNamingSelector[];
    /**
     * `extraSelectors` are appended, but position decides nothing: typescript-eslint orders selectors by how specific
     * they are. To let a name through the base type selectors, give a selector a `filter` and `format: null`.
     */
    static build(opts?: {
        severity?: TLintSeverity;
        extraSelectors?: TNamingSelector[];
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/rules/naming-convention.rule.ts`

## `NoAsyncHookCallbackRule`

*class*

`@venizia/no-async-hook-callback`. A hook callback is plain Promise style: no `async` function and no `await`
anywhere inside a `use[A-Z]...` call (`React.useX` too). `useEffect(async () => {})` makes the callback return a
promise where React expects a cleanup function or nothing, and an `async function load()` declared inside a sync
callback and called there has the same shape one step down. Handle the promise with `.then`, `.catch` and
`.finally`. An async function declared outside every hook call (a handler passed to a component) is left alone, and an async generator is not reported.

```ts
export declare class NoAsyncHookCallbackRule {
    static readonly NAME = "@venizia/no-async-hook-callback";
    static readonly RULE: ILintRule;
    /** The name of the nearest hook call that has `node` among its arguments, at any depth, or `undefined`. */
    private static hookAround;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-async-hook-callback.rule.ts`

## `NoAwaitNewChainRule`

*class*

`@venizia/no-await-new-chain`. A method is never called on a fresh instance inside an `await`:
`await new Runner({ ... }).run(...)` and `const text = await new Response(body).text()` declare the instance first,
then await on its own line (`const runner = new Runner({ ... }); await runner.run(...);`). A builder chain
(`await new SignJWT(claims).setIssuer(iss).sign(key)`) declares the builder, then awaits its last call.

`await new Promise(...)` calls no method and is allowed. `await new X().prop` is not a call and is allowed.

The fix moves the instance, or the chain up to the last call, into a `const` in front of the statement. It is made
only when nothing that does more than read a value runs before the `await` inside the statement; otherwise the
finding is reported and left alone.

```ts
export declare class NoAwaitNewChainRule {
    static readonly NAME = "@venizia/no-await-new-chain";
    /** The expression under any transparent wrapper. */
    private static unwrap;
    /**
     * The receiver of the last call when the awaited value is a method call on a `new` (directly or through a chain of
     * calls and member reads), else `undefined`.
     */
    private static receiverOf;
    /**
     * Whether the `await` is the whole statement (`await f();`) or the whole initializer of a declaration with one
     * declarator (`const { a } = await f();`). Nothing runs before it there: a binding pattern and its defaults are
     * evaluated after the initializer.
     */
    private static isFirstToRun;
    /** `Response` becomes `response`, `ns.SignJWT` becomes `signJWT`; anything else is `instance`. */
    private static nameOf;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-await-new-chain.rule.ts`

## `NoAwaitPromiseChainRule`

*class*

`@venizia/no-await-promise-chain`. One expression uses one async style: `await` (in a try/catch when it can
fail), or a promise chain that is not awaited. An `await` whose operand - after parentheses, `!`, `as`,
`satisfies` and an optional chain - is a call of `.then`, `.catch` or `.finally` (`?.then(`, `['then'](`, a
thenable such as a query builder) is reported once, however long the chain. A chain that is returned or stands
as a statement is not awaited and is not reported, nor is `await Promise.all(xs.map(f))`, `await new Promise(...)`,
`await x.then` (no call), or an `await` inside a callback of a chain.

The fix is made for one shape only, `const|let x = await f().catch(() => <value>)` (see `planFix` for every
condition), and writes `let x; try { x = await f(); } catch (error) { x = <value>; }` (`catch { ... }` when the value does not read the error): the `const` becomes a
`let`, a type annotation stays, the catch variable takes the handler's parameter name (`error` without one,
renamed when the name is taken), and is typed `any` when the value reads it, as the handler's parameter was.
The try also catches a synchronous throw of `f()`, which the chain let through. Everything else is reported.

```ts
export declare class NoAwaitPromiseChainRule {
    static readonly NAME = "@venizia/no-await-promise-chain";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-await-promise-chain.rule.ts`

## `NoCallInLoopHeadRule`

*class*

`@venizia/no-call-in-loop-head`. The head of a `for...of` or `for...in` names what it walks: `for (const item of items)`.
A call in the head (`for (const entry of Object.entries(map))`) is reported; the iterable goes into a `const` in front
of the loop. A call inside a function written in the head is not looked at: it runs only if something calls it.
No fix: a name for the value is the author's.

```ts
export declare class NoCallInLoopHeadRule {
    static readonly NAME = "@venizia/no-call-in-loop-head";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/no-call-in-loop-head.rule.ts`

## `NoInlineAwaitRule`

*class*

`@venizia/no-inline-await`. `await` stands alone: as a whole statement (`await f();`) or as the whole initializer
of a declaration (`const result = await f();`). Inside any other expression - a call argument, a spread, an
array or object, a ternary, a logical operator, a template literal, a member access, an assignment - it is
reported, and `return g(await f())` is the same report. `return await f()` is `no-return-await`'s.

The fix moves the `await` into a `const` in front of the statement. It is made only when nothing that does more
than read a value runs before the `await` inside the statement, and when the `await` is not in a branch, a loop
test, an unbraced `if` branch or an arrow expression body; those cases are reported and left alone.

```ts
export declare class NoInlineAwaitRule {
    static readonly NAME = "@venizia/no-inline-await";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-inline-await.rule.ts`

## `NoLeakedRenderRule`

*class*

`@venizia/no-leaked-render`. `{count && <X />}` draws `0` when `count` is `0`; draw nothing with
`cond ? <X /> : null`. Only a child of JSX is checked. The fix rewrites it to the ternary and keeps
any comment between `&&` and the drawn part.

```ts
export declare class NoLeakedRenderRule {
    static readonly NAME = "@venizia/no-leaked-render";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-leaked-render.rule.ts`

## `NoNewErrorRule`

*class*

`@venizia/no-new-error`. An error is thrown through `getError({ message })` (or an `ApplicationError`),
never `new Error(...)` or `Error(...)`: only an ApplicationError carries the status, the message code and
args, and the `extra` every IGNIS layer reads.

```ts
export declare class NoNewErrorRule {
    static readonly NAME = "@venizia/no-new-error";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-new-error.rule.ts`

## `NoParentImportRule`

*class*

`@venizia/no-parent-import`. An import that climbs out of its folder (`../x`) is written from the package's import map
instead (`#src/x`): it keeps its meaning when the file moves, and reads the same from every depth.

The fix is made only when the nearest `package.json` maps `#src/*` to a folder and the import lands inside that folder;
every other finding is reported and left alone. A same-folder `./x` is never reported.

No preset turns it on. A project that wants it adds, after the preset:
`{ files: ['**\/*.{ts,tsx,mts,cts}'], rules: { '@venizia/no-parent-import': 'warn' } }`.

```ts
export declare class NoParentImportRule {
    static readonly NAME = "@venizia/no-parent-import";
    static readonly ALIAS = "#src";
    /** One scan reads the same package.json for every file of a package. */
    private static readonly maps;
    /** A parsed JSON file (a package.json or a tsconfig without comments), or `undefined` when it cannot be read: a broken file never stops a lint run, the import is reported without a fix. */
    private static readManifest;
    /** The extensions the `#src/*<ext>` keys of an `imports` field name. */
    private static extensionsOf;
    /** The import map of the package that owns `directory`, or `undefined` when it has none for `#src/*`. */
    private static mapOf;
    /**
     * `#src/<path>` for the specifier `specifier` written in `filename`, when the map reaches it AND the result resolves.
     *
     * What the map appends decides it. With `./src/*.js` (the preset) the written `.js`, `.ts` or `.tsx` goes (the map adds
     * `.js`, and TypeScript reads that as the source), an extensionless file stays as it is, and a folder gets `/index`; any
     * other extension is kept only when the map has a `#src/*<ext>` key for it. With a bare `./src/*` the path must keep the
     * extension it is written with, because TypeScript does not guess one through `imports`; an extensionless specifier is
     * reported and left alone.
     */
    private static aliasFor;
    /**
     * `/index` when the target is a folder and the package cannot resolve a folder through `#src/*`. A package.json `imports`
     * map has no directory index, so `#src/folder` only resolves where the tsconfig `paths` entry `#src/*` also lists
     * `./src/*\/index`; elsewhere the fix writes the file out. A target that is a file, or not on disk, is left as written.
     */
    private static indexSuffix;
    /** Whether the package's tsconfig `paths` maps `#src/*` to a folder index as well. */
    private static pathsResolveFolders;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/no-parent-import.rule.ts`

## `NoRestrictedImportsRule`

*class*

`no-restricted-imports`. The base forbids the whole of lodash, which defeats tree-shaking.

```ts
export declare class NoRestrictedImportsRule {
    static readonly NAME = "no-restricted-imports";
    static readonly PATHS: readonly IRestrictedImportPath[];
    static build(opts?: {
        severity?: TLintSeverity;
        extraPaths?: IRestrictedImportPath[];
        extraPatterns?: IRestrictedImportPattern[];
    }): [TLintSeverity, {
        paths: IRestrictedImportPath[];
        patterns?: IRestrictedImportPattern[];
    }];
}
```

Source: `packages/dev-configs/src/linters/rules/no-restricted-imports.rule.ts`

## `NoRestrictedPropertiesRule`

*class*

`no-restricted-properties`. The default bans what exists only in a secure context (https,
localhost): on a plain-http LAN origin or in a WebView, `crypto.randomUUID` is `undefined` and the
first call throws. Catches the call, `globalThis.crypto.randomUUID`, the bracket form and
destructuring; leaves `getRandomValues` alone.

```ts
export declare class NoRestrictedPropertiesRule {
    static readonly NAME = "no-restricted-properties";
    static readonly SECURE_CONTEXT: readonly IRestrictedProperty[];
    static build(opts?: {
        severity?: TLintSeverity;
        extraProperties?: IRestrictedProperty[];
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/rules/no-restricted-properties.rule.ts`

## `NoReturnAwaitRule`

*class*

`@venizia/no-return-await`. A function returns the promise (`return f()`), never `return await f()`. Where the
`await` matters (inside `try`, `catch` or `finally`) it is written on its own line:
`const result = await f(); return result;`. An arrow whose body is an `await` is the same: `() => f()`.

```ts
export declare class NoReturnAwaitRule {
    static readonly NAME = "@venizia/no-return-await";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-return-await.rule.ts`

## `NoShadowFrameworkTypeRule`

*class*

`@venizia/no-shadow-framework-type`. A type alias or interface written in your project under the name a `@venizia/*`
package already exports (`TValueOrPromise`, `TNullable`, `TConstValue`) is a copy of the framework's: import it.

The names come from the installed packages' `.d.ts` files (see `FrameworkExports`), for the packages your nearest
`package.json` depends on. Not reported: a name the file imports, a name shorter than `minLength` (default 4, so a
generic `T` never matches), a name in `allow`, anything inside `declare module` or `declare global` (an augmentation),
a declaration file, and a package's own declarations of what it exports. There is no fix: a copy may differ from the
original, so the replacement is the author's to check.

```ts
export declare class NoShadowFrameworkTypeRule {
    static readonly NAME = "@venizia/no-shadow-framework-type";
    static readonly DEFAULT_MIN_LENGTH = 4;
    /** Whether an interface lists `name` (bare or through a namespace import) among the types it extends. */
    private static extendsSameName;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        allow?: Array<string>;
        minLength?: number;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/no-shadow-framework-type.rule.ts`

## `NoSilentCatchRule`

*class*

`@venizia/no-silent-catch`. A handled error leaves a trace (V-C-06). Reported: a `.catch(h)` (also `?.catch`,
`['catch']`) whose handler is an arrow or function expression that ignores its parameter and whose body is empty
or only gives back a constant (`() => null`, `() => undefined`, `() => ({})`, `() => []`, `() => {}`,
`function () {}`), and a `catch` block that is empty, holds only a comment, or only assigns or returns a constant
without reading the error. Handled, and not reported: anything that reads the error (logs, wraps or rethrows
it), makes any call (a log, a cleanup, a fallback), throws, or reads another variable.

It is not ESLint's `no-empty`: `no-empty` reports an empty block only, lets a block that holds a comment pass,
and never sees `.catch(() => null)`. Both report `catch {}`, each with its own message. There is no fix: what to
log is a decision. A deliberate silent catch carries an `eslint-disable-next-line` with its reason.

```ts
export declare class NoSilentCatchRule {
    static readonly NAME = "@venizia/no-silent-catch";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-silent-catch.rule.ts`

## `NoTypedRequestJSONRule`

*class*

`@venizia/no-typed-request-json`. `req.json<T>()` types a body nobody checked: the type argument asserts a shape
the client never promised. Declare the body schema on the route and read `context.req.valid('json')`, or
validate what `req.json()` answers with zod. `req.json()` without a type argument is not reported.

```ts
export declare class NoTypedRequestJSONRule {
    static readonly NAME = "@venizia/no-typed-request-json";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/no-typed-request-json.rule.ts`

## `NoUnitSuffixedQuantityRule`

*class*

`@venizia/no-unit-suffixed-quantity` (V-C09-005). A duration or a size in an exported option or public member is
`{ value, unit }` (`IDuration`, `ISize`) and its name has no unit: `timeout`, not `timeoutMs`, and not a bare number
named `timeout` either. It reports a `number` (or `number[]`) property of an exported interface, type alias or class
(a `protected` one too) whose name ends in `Ms`, `Seconds`, `Minutes`, `Hours`, `Days`, `Bytes` and the like, or is a
time word (`timeout`, `delay`, `interval`, `ttl`, `maxAge`, `expiresIn`, `duration`...). Not reported: a `private` member, a
declaration that is not exported, a type inside a function body, and a name that is a point in time or a count (the
default `allowed` pattern: `offset*`, `atEpoch*`, `expireAt`, `*EpochSec`). `allowed` replaces that pattern. A member with no
annotation is read from a numeric literal value (`protected readonly delayMs = 1`).

```ts
export declare class NoUnitSuffixedQuantityRule {
    static readonly NAME = "@venizia/no-unit-suffixed-quantity";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        allowed?: string;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/no-unit-suffixed-quantity.rule.ts`

## `NoUnusedVarsRule`

*class*

`no-unused-vars`. Unused arguments pass: an override keeps its signature. A `_name` variable is an omitted value (`{ page: _page, ...rest }`) and passes too.

```ts
export declare class NoUnusedVarsRule {
    static readonly NAME = "no-unused-vars";
    static build(opts?: {
        /** @default 'error' */
        severity?: TLintSeverity;
        /** @default 'all' */
        vars?: TUnusedVarsScope;
        /** @default 'none' */
        args?: TUnusedArgsMode;
        /** @default false */
        ignoreRestSiblings?: boolean;
        /** Names that may stay unused, e.g. `^_` - a placeholder a signature needs. */
        argsIgnorePattern?: string;
        /** @default '^_' */
        varsIgnorePattern?: string;
        caughtErrorsIgnorePattern?: string;
        destructuredArrayIgnorePattern?: string;
    }): [
        TLintSeverity,
        {
            vars: TUnusedVarsScope;
            args: TUnusedArgsMode;
            ignoreRestSiblings: boolean;
            varsIgnorePattern: string;
            argsIgnorePattern?: string;
            caughtErrorsIgnorePattern?: string;
            destructuredArrayIgnorePattern?: string;
        }
    ];
}
```

Source: `packages/dev-configs/src/linters/rules/no-unused-vars.rule.ts`

## `PaddingLineBetweenStatementsRule`

*class*

`@venizia/padding-line-between-statements`: a blank line after the imports, before a `return` that follows another
statement, and around every block-like statement (a statement that ends in a block: `if`, `for`, `try`, a function,
a class, an immediately invoked function). Stacked `case` labels stay together, or `no-fallthrough` reads the empty one
as a fall-through. The options are fixed: the house preset is the only one. The fix adds the blank line.

```ts
export declare class PaddingLineBetweenStatementsRule {
    static readonly NAME = "@venizia/padding-line-between-statements";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/padding-line-between-statements.rule.ts`

## `PreferExecutionSleepRule`

*class*

`@venizia/prefer-execution-sleep`. A sleep written by hand, `new Promise((resolve) => setTimeout(resolve, ms))`, is
`Execution.sleep({ duration })` (`@venizia/ignis-helpers/core`). The callback may be a short arrow, or a block with the one
`setTimeout(resolve, ms);` statement (or `return setTimeout(resolve, ms);`). A callback that does anything else is
not a sleep.

The fix replaces the expression with `{ value: <delay>, unit: DurationUnits.MILLISECOND }` and adds the `Execution`
import; it needs `DurationUnits` already imported as a value, and without it the finding is reported but not fixed.
`source` is where `Execution` comes from, `null` (or `false`, the spelling a `lint.toml` has) turns the fix off.

```ts
export declare class PreferExecutionSleepRule {
    static readonly NAME = "@venizia/prefer-execution-sleep";
    static readonly DEFAULT_SOURCE = "@venizia/ignis-helpers/core";
    /** The `setTimeout(<resolve>, <delay>)` call a sleep callback consists of, or `undefined`. */
    private static delayOf;
    /** `Execution.sleep({ duration: { value: <delay>, unit: DurationUnits.MILLISECOND } })`, written with the names the file imports them as. */
    private static call;
    /**
     * Whether the file binds `Execution` to something else: an import from a module other than the helpers or the
     * configured `source`. The fix would call that one.
     */
    private static isForeign;
    /** Whether `setTimeout` at `node` resolves to a binding of the file (not the global timer). */
    private static isRebound;
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        source?: string | null | false;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-execution-sleep.rule.ts`

## `PreferFrameworkAPIRule`

*class*

`@venizia/prefer-framework-api`. A browser API that `@venizia/ardor-react` wraps in a hook (`window.matchMedia`, a
`ResizeObserver`, `navigator.onLine`, a `beforeunload` listener, `navigator.clipboard.writeText`, `window.confirm`...) is
used through the hook, which owns the subscribe and cleanup. The rows are `BrowserAPIPatterns.TABLE`; the message names
the hook. The rule is for apps: the package that ships the hooks (the nearest `package.json` is named
`@venizia/ardor-react`) is not reported.

The rows of `FrameworkAPIPatterns.TABLE` and of the `extra` option are not about React: they report anywhere in a file,
with their own message, in a package their `dependsOn` and `owner` allow.

For the hook rows, only a reference to the global is reported: a `window`, `navigator` or `document` the file binds itself is not. And only
where a hook can be called: in a component (a PascalCase function that draws JSX) or a hook (`useX`), see `isInReact`. A
module function, a class and an event handler making a one-off call are left alone. Hooks the author wants to bypass on
purpose take an `eslint-disable-next-line` with the reason, or `ignore` lists pattern ids.

```ts
export declare class PreferFrameworkAPIRule {
    static readonly NAME = "@venizia/prefer-framework-api";
    /** The dotted text of `a.b.c` (identifiers only), or `undefined` for anything else. */
    private static pathOf;
    /** `window.navigator.onLine` is `navigator.onLine`. */
    private static withoutGlobalRoot;
    /** Whether the root identifier of `path` is the global one: no scope of the file binds it. */
    private static isGlobal;
    private static readonly FUNCTIONS;
    /** Whether a function has JSX anywhere in it: with a PascalCase name, that is a component. */
    private static readonly jsxCache;
    private static containsJsx;
    /** The name a function is known by: its own, or the variable it is assigned to (through one `memo(...)` / `forwardRef(...)`). */
    private static nameOf;
    /** A hook (`useX`), or a component: a PascalCase function that draws JSX. */
    private static isReactFunction;
    /** Whether `fn` is an argument of a hook call (`useEffect(() => ...)`): the callback runs for the component or the hook. */
    private static isHookCallback;
    /**
     * Whether `node` is in a component or a hook, which is where a hook can be called. A subscription (a listener, an
     * observer) counts through any handler or helper on the way up: it belongs in a hook. A plain read (`window.innerWidth`,
     * `window.confirm`) counts only in the body of the component or the hook, or in a callback it hands to a hook
     * (`useEffect`, `useMemo`): inside an event handler, or outside every component (a module function, a class), it is a
     * one-off call a hook cannot make.
     */
    private static isInReact;
    /** A dev tool's own configuration: what it names never reaches a browser or a deployment (a dev server's proxy target). */
    private static readonly DEV_TOOL_CONFIG;
    /** The rows that apply in a file of this package: the table and `extra`, less the ignored ones. */
    private static rowsFor;
    /** The listeners the rows outside React need, by node type or selector. */
    private static rowListeners;
    /** The name of `a.name` or `a['name']`; empty for `a[name]`, whose name the file does not state. */
    private static memberName;
    /** The field each type of an `extra` row cannot do without. */
    private static readonly ROW_FIELDS;
    /** Whether an `extra` entry is a row this rule can run. The option schema refuses the others before it gets here. */
    private static isRow;
    /** The schema of the `match` of an `extra` row: one shape per type, each with its own field required. */
    private static matchSchema;
    /**
     * Whether `node` is assigned to or deleted, rather than read. A member that a destructuring pattern writes
     * (`[process.env.APP_ENV_A] = values`) counts as a read and is reported.
     */
    private static isWritten;
    private static readonly FALLBACK_KEYS;
    /** Whether `node` is the value used when another is missing. */
    private static isFallback;
    /** Whether an import declaration brings in types only. */
    private static isTypeOnly;
    /** One listener object: two rows that visit the same node both run. */
    private static merge;
    static readonly RULE: ILintRule;
    /**
     * `hooks: false` leaves out the rows of `BrowserAPIPatterns`, for code that is not React: a `use...` function of another
     * library reads as a hook. An entry that sets options replaces the earlier ones, so it states `hooks` again.
     */
    static build(opts?: {
        severity?: TLintSeverity;
        hooks?: boolean;
        ignore?: ReadonlyArray<string>;
        extra?: ReadonlyArray<IFrameworkAPIPattern>;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-framework-api.rule.ts`

## `PreferHTTPMethodRule`

*class*

`@venizia/prefer-http-method`. An HTTP method written by hand (`method: 'get'`) is `HTTP.Methods.GET`
(`@venizia/ignis-helpers/common`). Read where the syntax says it is one: `method`, `verb` or `httpMethod` in a route
config or a request, and a variable or parameter of those names.

The fix is offered for a string that is exactly the constant's value (lowercase), so what is sent does not change,
and for an uppercase one where the framework reads it (see `isFrameworkRead`). Anything else is reported only:
the constants are lowercase, and the platform `fetch` does not uppercase `patch`.

It reads syntax only. Another client reached through `require`, a dynamic `import()` or a sub-path of its package
is not seen, and neither is a `send` on a client socket that carries a `path`: check the diff `--fix` makes. It applies in a project that depends on an IGNIS
package. `source` is where `HTTP` is imported from; `null` turns the import, and so the fix, off.

```ts
export declare class PreferHTTPMethodRule {
    static readonly NAME = "@venizia/prefer-http-method";
    static readonly DEFAULT_SOURCE = "@venizia/ignis-helpers/common";
    static readonly RULE: ILintRule;
    static build(opts?: {
        severity?: TLintSeverity;
        source?: string | null;
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-http-method.rule.ts`

## `PreferNullishCoalescingRule`

*class*

`typescript/prefer-nullish-coalescing`, type-aware. Options are oxlint's, passed through.

```ts
export declare class PreferNullishCoalescingRule {
    static readonly NAME = "typescript/prefer-nullish-coalescing";
    static build(opts?: {
        severity?: TLintSeverity;
        ignoreConditionalTests?: boolean;
        ignoreMixedLogicalExpressions?: boolean;
        ignoreTernaryTests?: boolean;
        /** Allow `||` / `||=` where the left side is this primitive, e.g. `{ string: true, number: true }`. */
        ignorePrimitives?: {
            bigint?: boolean;
            boolean?: boolean;
            number?: boolean;
            string?: boolean;
        };
    }): TLintRuleEntry;
}
```

Source: `packages/dev-configs/src/linters/rules/prefer-nullish-coalescing.rule.ts`

## `PreferPromiseAllRule`

*class*

`@venizia/prefer-promise-all`. Two awaited declarations in a row where the second does not use what the first
declares start together: `const [a, b] = await Promise.all([f(), g()])`. It reports and never fixes: it cannot see
whether the second call depends on an effect of the first, only on its result. A `using` declaration is skipped
(the order of acquire and dispose matters), and so are two calls on one transaction or connection (an identifier
such as `tx`, `trx`, `transaction`, `conn` or `connection`, also as `this.tx`): they run one after the other.

```ts
export declare class PreferPromiseAllRule {
    static readonly NAME = "@venizia/prefer-promise-all";
    static readonly RULE: ILintRule;
    /**
     * What the awaited call chain of a declaration goes through: the name it starts on (`tx` in
     * `tx.insert(u).values(x)`, `trx` in `this.trx.run(x)`, the member read off `this`) and whether any call of the
     * chain is handed a `transaction` property in an options object.
     */
    private static chainOf;
    /** Whether an object literal among `nodes` has a `transaction` (or `tx`, `trx`) key, also in a nested object. */
    private static hasTransactionProperty;
    /** Two declarations whose calls go through the same transaction or connection, or both hand one in. */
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
