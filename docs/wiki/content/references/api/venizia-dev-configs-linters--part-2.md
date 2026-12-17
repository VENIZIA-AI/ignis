---
title: "@venizia/dev-configs/linters (2 of 2)"
description: "Every export of @venizia/dev-configs/linters, from the built declarations (generated)."
---

# `@venizia/dev-configs/linters (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/dev-configs/linters`](/references/api/venizia-dev-configs-linters).

## `PreferFrameworkApiRule`

*class*

`@venizia/prefer-framework-api`. A browser API that `@venizia/ardor-react` wraps in a hook (`window.matchMedia`, a
`ResizeObserver`, `navigator.onLine`, a `beforeunload` listener, `navigator.clipboard.writeText`, `window.confirm`...) is
used through the hook, which owns the subscribe and cleanup. The rows are `BrowserApiPatterns.TABLE`; the message names
the hook. The rule is for apps: the package that ships the hooks (the nearest `package.json` is named
`@venizia/ardor-react`) is not reported.

The rows of `FrameworkApiPatterns.TABLE` and of the `extra` option are not about React: they report anywhere in a file,
with their own message, in a package their `dependsOn` and `owner` allow.

For the hook rows, only a reference to the global is reported: a `window`, `navigator` or `document` the file binds itself is not. And only
where a hook can be called: in a component (a PascalCase function that draws JSX) or a hook (`useX`), see `isInReact`. A
module function, a class and an event handler making a one-off call are left alone. Hooks the author wants to bypass on
purpose take an `eslint-disable-next-line` with the reason, or `ignore` lists pattern ids.

```ts
export declare class PreferFrameworkApiRule {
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
    static readonly RULE: Rule.RuleModule;
    /**
     * `hooks: false` leaves out the rows of `BrowserApiPatterns`, for code that is not React: a `use...` function of another
     * library reads as a hook. An entry that sets options replaces the earlier ones, so it states `hooks` again.
     */
    static build(opts?: {
        severity?: TRuleSeverity;
        hooks?: boolean;
        ignore?: ReadonlyArray<string>;
        extra?: ReadonlyArray<IFrameworkApiPattern>;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-framework-api.rule.ts`

## `PreferHttpMethodRule`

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
export declare class PreferHttpMethodRule {
    static readonly NAME = "@venizia/prefer-http-method";
    static readonly DEFAULT_SOURCE = "@venizia/ignis-helpers/common";
    static readonly RULE: Rule.RuleModule;
    static build(opts?: {
        severity?: TRuleSeverity;
        source?: string | null;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-http-method.rule.ts`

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
    static readonly RULE: Rule.RuleModule;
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
        severity?: TRuleSeverity;
    }): TRuleSeverity;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-promise-all.rule.ts`

## `PreferPromiseTailRule`

*class*

`@venizia/prefer-promise-tail`. A function whose only `await` is its last step returns the promise:
`const user = await load(); return format(user);` is
`return load().then((user) => { return format(user); })`. Not reported: two or more awaits, an await inside
`try` or a loop, a `throw` statement in the function's own body (`async` turns it into a rejection), a `using` declaration anywhere in the body (the rewrite would dispose it before the promise settles), and any shape other than the await
being the statement right before the final `return`.

It reports, and fixes nothing by default: `houseConfigs`, `devz lint --fix` and fix-on-save never touch a file.
The rewrite has a gap a lint rule cannot close. If the awaited call throws synchronously (a bad argument it
validates before it returns a promise), the original function rejects and the rewrite throws, past any `.catch`
of the caller; and a value that is not a promise (typed `any`) has no `.then`. A call that can throw is wrapped first in `new Promise((resolve) => { resolve(work()); })`, which runs on every engine (`Promise.try` only where the runtime has it; see `no-useless-async`). `devz codemod async-style --tail`
turns the fix on (option `isFixing`) and lists every site it rewrites, so the diff gets read. It rewrites only
when the await is the first statement, its operand is a call, no comment sits inside and the body does not read
`arguments`, and it drops `async`. A `return result` collapses to `return load()` only where the return type is
written down: otherwise the inferred type would change.

```ts
export declare class PreferPromiseTailRule {
    static readonly NAME = "@venizia/prefer-promise-tail";
    static readonly RULE: Rule.RuleModule;
    /** The one declarator of `const x = await ...` (also `let` and `var`, never `using`), or `undefined`. */
    private static awaitedDeclarator;
    private static rewrite;
    /** At error, report only; `isFixing` turns the fix on (the codemod does). */
    static build(opts?: {
        severity?: TRuleSeverity;
        isFixing?: boolean;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-promise-tail.rule.ts`

## `PreferTNullableRule`

*class*

`@venizia/prefer-tnullable`. `X | null | undefined` is `TNullable<X>`, the framework's own name for it
(`@venizia/ignis-helpers/common`). A union with only `null` or only `undefined` is not reported: those say
something different.

The fix rewrites the union and adds the import. `source` is where `TNullable` comes from (default the helpers
`common` entry); `null` turns the import, and so the fix, off for a project that has no such package.

```ts
export declare class PreferTNullableRule {
    static readonly NAME = "@venizia/prefer-tnullable";
    static readonly DEFAULT_SOURCE = "@venizia/ignis-helpers/common";
    /**
     * The source of a union member with the parentheses that belong to it: a function, constructor or conditional type is
     * written `(...)` inside a union, and the member text alone (`() => void`) would change the type or not parse.
     */
    private static textOf;
    static readonly RULE: Rule.RuleModule;
    static build(opts?: {
        severity?: TRuleSeverity;
        source?: string | null;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/prefer-tnullable.rule.ts`

## `PromiseChainSupport`

*class*

The shared parts of the promise chain rules: what a chain call is, what a constant is, what a silent handler body is.

```ts
export declare class PromiseChainSupport {
    /** `node` without the wrappers that do not change its value (`!`, `as`, `satisfies`, `<T>`, an optional chain). */
    static unwrap(opts: {
        node: unknown;
    }): unknown;
    /** The name a member access reads: `a.name`, `a['name']`, ``a[`name`]``; `undefined` for a computed key. */
    static memberName(opts: {
        member: unknown;
    }): string | undefined;
    /**
     * `then`, `catch` or `finally` when `node` (after `unwrap`) is a call of that method - `p.then(f)`, `p?.catch(f)`,
     * `p['finally'](f)` - and `undefined` for anything else. It reads the syntax only, so a thenable counts too.
     */
    static chainMethodOf(opts: {
        node: unknown;
    }): string | undefined;
    /**
     * Whether a chain call (`.then`, `.catch`, `.finally`) sits anywhere on the spine of `node`: the receivers and
     * callees a call chain is built from (`a.then(f).limit(1)` has one, `a.where(x).limit(1)` has none).
     */
    static hasChainOnSpine(opts: {
        node: unknown;
    }): boolean;
    /**
     * A value that is the same every time and reads nothing: a literal, `undefined`, a template with no `${}`, `-1`,
     * `void 0`, and an array or object literal built only from those (`[]`, `{}`, `{ items: [] }`).
     */
    static isConstant(opts: {
        node: unknown;
    }): boolean;
    /**
     * Whether the statements of a handler or a `catch` block leave no trace of the error: none at all (a comment does
     * not count), or only `return;`, `return <constant>;` and `<name or member> = <constant>;`. Anything else - a
     * call, a `throw`, a read of a variable - is a decision someone made, and counts as handled.
     */
    static isSilentBlock(opts: {
        statements: unknown;
    }): boolean;
    /** `name`, `this.name`, `a.b.c`: an assignment target that reads no computed key and calls nothing. */
    static isPlainTarget(opts: {
        node: unknown;
    }): boolean;
    /** `node` without the type-only wrappers (`as`, `satisfies`, `!`, `<T>`), keeping an optional chain. */
    static unwrapTypes(opts: {
        node: unknown;
    }): unknown;
}
```

Source: `packages/dev-configs/src/linters/house/promise-chain-support.ts`

## `reactHouseConfigs`

*const*

`houseConfigs` for a React project: `reactNamingConventionConfigs`, the house rules, the async style rules, `no-leaked-render` and the hook rules.

```ts
export declare const reactHouseConfigs: Linter.Config[];
```

Source: `packages/dev-configs/src/linters/house/configs.ts`

## `reactNamingConventionConfigs`

*const*

`namingConventionConfigs` for a React project: the base rule plus PascalCase functions in .jsx and
.tsx files, where a component is declared as `function App()`.

```ts
export declare const reactNamingConventionConfigs: Linter.Config[];
```

Source: `packages/dev-configs/src/linters/react-eslint.ts`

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
    static readonly RULE: Rule.RuleModule;
    static build(opts?: {
        severity?: TRuleSeverity;
        allow?: string[];
        allowRoot?: string[];
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/restrict-execution-call-sites.rule.ts`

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
    static readonly RULE: Rule.RuleModule;
    static build(opts?: {
        severity?: TRuleSeverity;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/static-execution-reason.rule.ts`

## `TBrowserApiMatch`

*type*

How a hand-written browser API shows up in code.

```ts
export type TBrowserApiMatch = 
/** A property of the global object read or called: `window.matchMedia(...)`, `matchMedia(...)`. */
{
    type: 'global';
    names: ReadonlyArray<string>;
}
/** A member path under a global: `navigator.onLine`, `navigator.clipboard.writeText`. */
 | {
    type: 'path';
    paths: ReadonlyArray<string>;
}
/** `new X(...)` of a global class. */
 | {
    type: 'new';
    callees: ReadonlyArray<string>;
}
/** `<object>.addEventListener('<event>', ...)`; `objects` names the objects it counts for (the globals `window`, `document`, `self` and `globalThis` when absent). */
 | {
    type: 'listener';
    events: ReadonlyArray<string>;
    objects?: ReadonlyArray<string>;
};
```

Source: `packages/dev-configs/src/linters/house/browser-api-patterns.ts`

## `TFrameworkApiMatch`

*type*

How a hand-written form shows up in code.

```ts
export type TFrameworkApiMatch = TBrowserApiMatch
/**
 * A member of a global object read or called: `localStorage.getItem`; `window.` in front is the same object. With
 * `property`, the source of a regular expression, only a member whose name matches it. With `isReadOnly`, an
 * assignment to it and a `delete` of it pass.
 */
 | {
    type: 'member';
    objects: ReadonlyArray<string>;
    property?: string;
    isReadOnly?: boolean;
}
/**
 * A string or a template whose text matches `pattern`, the source of a regular expression. With
 * `isFallbackOnly`, only where it stands in for a missing value: after `??`, `||`, `??=` or `||=`, a
 * parameter default, or a `default`, `defaultValue` or `fallback` property.
 */
 | {
    type: 'literal';
    pattern: string;
    isFallbackOnly?: boolean;
}
/** An `import` or `import()` of one of these modules; `import type` is not one. */
 | {
    type: 'import';
    sources: ReadonlyArray<string>;
}
/** Every node an ESLint selector matches. */
 | {
    type: 'selector';
    selector: string;
};
```

Source: `packages/dev-configs/src/linters/house/framework-api-patterns.ts`

## `TypedRouteContextRule`

*class*

`@venizia/typed-route-context`: reports what compiles and still leaves a route handler unchecked. It reads syntax
only, so a context passed on to another file, stored, or passed further than one method is not followed.

- a route config object declared as `IAuthRouteConfig` (or in a `Record` of it) instead of `satisfies`;
- `valid<T>()` with a type argument on a context typed from its route;
- a decorated method whose `TContextOf` names another route than its decorator;
- a handler that passes its context straight to a method of the same class typed for another route.

```ts
export declare class TypedRouteContextRule {
    static readonly NAME = "@venizia/typed-route-context";
    static readonly RULE: Rule.RuleModule;
    static build(opts?: {
        severity?: TRuleSeverity;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/typed-route-context.rule.ts`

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
    static readonly RULE: Rule.RuleModule;
    static build(opts?: IZodSchemaConventionOptions & {
        severity?: TRuleSeverity;
    }): Linter.RuleEntry;
}
```

Source: `packages/dev-configs/src/linters/house/zod-schema-convention.rule.ts`
