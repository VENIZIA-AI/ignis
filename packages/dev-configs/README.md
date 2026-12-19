# @venizia/dev-configs

The oxlint, ESLint and TypeScript settings every IGNIS package is built with. Install
it as a dev dependency in an application that wants the same rules.

## Install

```bash
bun add -d @venizia/dev-configs oxlint oxlint-tsgolint eslint typescript
```

`oxlint` (>=1.89.0), `oxlint-tsgolint` (>=7.0.2004), `eslint` (9 or 10),
`typescript` (5 or 6) are optional peers. Install only the tools you use. Formatting is `bun fmt` (Bun 1.5 or newer), set in `bunfig.toml`: see [Formatting](#formatting). Keep the
ESLint config `.mjs`: a TypeScript one (`.mts`) makes ESLint require `jiti`, one more dependency. A
project that only wants the full ESLint preset installs `eslint` and skips the oxc tools.

## Use it

Each tool takes one file. IGNIS keeps them in a `.configs/` folder and passes `-c` to each tool.

```typescript
// .configs/lints/oxlint.config.mts
import { defineConfig } from 'oxlint';
import { oxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig(oxlintConfigs);
```

```typescript
// .configs/lints/eslint.config.mjs - what oxlint cannot run: naming convention + house rules
import { houseConfigs } from '@venizia/dev-configs/linters';

export default houseConfigs;
```

```bash
oxlint -c .configs/lints/oxlint.config.mts --deny-warnings
eslint -c .configs/lints/eslint.config.mjs .
bun fmt --check "**/*.{ts,tsx,mts,js,mjs}"
```

`tsconfig.json` stays at the project root. Bun, the editor and oxlint's type-aware engine only find it
there.

```json
// tsconfig.json
{
  "extends": "@venizia/dev-configs/tsconfig.common.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "experimentalDecorators": true,
    "useDefineForClassFields": false
  },
  "include": ["src"]
}
```

The two options in `compilerOptions` repeat the base on purpose - see
[Restate the runtime options](#restate-the-runtime-options-in-your-own-tsconfig).

### Browser and React projects

The presets above target a Bun backend. Code that runs in a browser swaps each one for its
browser version. A React project swaps it for the React version, which builds on the browser one.

| Tool     | Backend                | Browser                         | React                         |
| :------- | :--------------------- | :------------------------------ | :---------------------------- |
| oxlint   | `oxlintConfigs`        | `BrowserOxlintConfig.create()` | `ReactOxlintConfig.create()` |
| ESLint   | `houseConfigs`         | `houseConfigs`                  | `reactHouseConfigs`           |
| tsconfig | `tsconfig.common.json` | `tsconfig.browser.json`         | `tsconfig.react.json`         |

## Restate the runtime options in your own tsconfig

Bun ignores an `extends` that names a package. With `"extends": "@venizia/dev-configs/tsconfig.common.json"`,
`bun run` and `bun test` see none of the preset's options - even one level deep (measured on Bun 1.4.2).
Bun then compiles TC39 decorators: a parameter decorator such as `@inject` is dropped with no error,
and a method decorator such as `@provide` receives the wrong arguments. Class fields get define
semantics, while the `tsc` build uses assign semantics.

`tsc` follows the whole chain, so typecheck and build stay green. Only what Bun runs diverges, which
is why nothing reports it.

In every `tsconfig.json` that Bun runs - an application, a package whose tests run under
`bun test`, a browser or React project tested with Bun - restate the options that change the emitted
code:

```json
"experimentalDecorators": true,
"useDefineForClassFields": false
```

Every IGNIS package and example does.

| Flag                      | Base value | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| :------------------------ | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `experimentalDecorators`  | `true`     | `@inject`, `@controller`, `@repository` and the other decorators need it                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `emitDecoratorMetadata`   | `true`     | Optional - restate it only if your code reads `design:*` metadata. IGNIS reads `design:paramtypes` once, to validate a `@repository` constructor, and skips the check when the metadata is absent. Under Bun it turns an interface-typed constructor parameter into a runtime import (`Export named 'X' not found`), so import such names with `import type`; `bun check` (TS1272; the base tsconfig sets `isolatedModules`) finds most of them, loading `src/index.ts` under Bun the rest |
| `useDefineForClassFields` | `false`    | Class fields are assigned, not defined, so a subclass field initializer does not shadow a value the base constructor set                                                                                                                                                                                                                                                                                                                                                                   |

## Entry points

| Entry point                                   | What it gives                                                                                                                                                                                                                                                                                                                    |
| :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@venizia/dev-configs`                        | `/compilers` and `/linters`, re-exported. Not `/checks` or `/testing`                                                                                                                                                                                                                                                            |
| `@venizia/dev-configs/compilers`              | `BunCompiler`                                                                                                                                                                                                                                                                                                                    |
| `@venizia/dev-configs/testing`                | `Rejection` (`of`, `expect`), `Spawn` (`syncBounded`), `RepoTmp` (`findRoot`, `apply`) - test helpers (imports `bun:test`; tests only)                                                                                                                                                      |
| `@venizia/dev-configs/testing/tmpdir-preload` | A bunfig test preload: a bare `bun test` keeps its temp folders in the repository (calls `RepoTmp.apply()`)                                                                                                                                                                                                                      |
| `@venizia/dev-configs/checks`                 | The engines behind `devz check <name>`: catalog, module cycles, purity, split report and the test-trimming checks. Bun-only tooling, never import it from browser code                                                                                                                                                           |
| `@venizia/dev-configs/linters`                | `oxlintConfigs`, `BaseOxlintConfig`, `BrowserOxlintConfig`, `ReactOxlintConfig`, `LintIgnore`, `namingConventionConfigs`, `reactNamingConventionConfigs`, `houseConfigs`, `reactHouseConfigs`, `eslintConfigs`, `paddingConfigs`, the rule classes and their types                                                                |
| `@venizia/dev-configs/linters/oxlint`         | `oxlintConfigs`, `BaseOxlintConfig`, `IOxlintPresetOptions`, `BrowserOxlintConfig`, `ReactOxlintConfig`, `LintIgnore`, the rule classes and their types: everything an oxlint config needs, and nothing that loads ESLint. Loads in milliseconds: `/linters` also loads ESLint and its plugins, which an oxlint config never uses |
| `@venizia/dev-configs/tsconfig.base.json`     | Target and lib ES2025, `module` esnext with `moduleResolution` bundler, strict mode (`noImplicitAny` and `useUnknownInCatchVariables` on) with `strictPropertyInitialization` off (DI-injected properties have no initializer), `noEmitOnError`, tests excluded                                                                  |
| `@venizia/dev-configs/tsconfig.common.json`   | Extends the base and restates `module` as `esnext` and `moduleResolution` as `bundler`                                                                                                                                                                                                                                           |
| `@venizia/dev-configs/tsconfig.browser.json`  | Extends the base for a browser library built with a bundler: `module` ESNext, `moduleResolution` bundler, lib ES2025 + `DOM` + `DOM.Iterable`, `types: []` so no Bun types reach `dist`                                                                                                                                          |
| `@venizia/dev-configs/tsconfig.react.json`    | Extends `tsconfig.browser.json` and sets `jsx: react-jsx`                                                                                                                                                                                                                                                                        |

## What each config sets

### oxlintConfigs

`oxlintConfigs` (type `OxlintConfig`) is a static port of the `eslintConfigs` rules, generated with
`@oxlint/migrate`. It enables the `typescript` and `unicorn` plugins and type-aware linting, so it needs
`oxlint-tsgolint`. It also enforces `typescript/consistent-type-imports` (`prefer: type-imports`,
`fixStyle: inline-type-imports`; `import('pkg').T` annotations stay allowed): a value import of a type
becomes a runtime import when Bun runs a decorated class's source, and loading fails with
`Export named 'X' not found`. `oxlint --fix` rewrites them.

oxlint does not read decorator metadata, so it also rewrites the import of a decorated
constructor parameter's class to `import { type X }`. tsc then emits `Function` (or `Object` under Bun)
as that parameter's `design:paramtypes` entry. IGNIS never injects by that entry - `@inject` names its
key, and `@repository` skips `Object` and `Function` - so nothing breaks. Code that does read
`design:paramtypes` must not take this rule's fix there; typescript-eslint's
`consistent-type-imports` leaves decorated classes alone when `emitDecoratorMetadata` and
`experimentalDecorators` are in its `parserOptions`.

Not ported:

| Rule                                       | Why                                                                        |
| :----------------------------------------- | :------------------------------------------------------------------------- |
| `@typescript-eslint/naming-convention`     | oxlint has no equivalent yet - `namingConventionConfigs` runs it in ESLint |
| `@typescript-eslint/prefer-optional-chain` | In oxlint's nursery                                                        |
| `no-invalid-this`                          | `noImplicitThis` in `tsconfig.base.json` covers it                         |
| `n/prefer-node-protocol`                   | Maps to `unicorn/prefer-node-protocol`                                     |

#### lenientFallback

`prefer-nullish-coalescing` flags `||` on a nullable left side, because `||` also swallows a real `0`
or `false`. `||` on a string is allowed in every preset: `opts.name?.trim() || 'guest'` is an
intentional empty-string fallback, and `??` would keep the `''`. A project where `0` falls back on
purpose too opts in with one line:

```ts
// .configs/lints/oxlint.config.mts
import { defineConfig } from 'oxlint';
import { BaseOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig(BaseOxlintConfig.create({ lenientFallback: true }));
```

It allows `||` where the left side is a string or a number, and still flags it on objects and
booleans. `BrowserOxlintConfig.create()` and `ReactOxlintConfig.create()` take the same option.
`BaseOxlintConfig.create()` with no option is `oxlintConfigs`.

### houseConfigs and the house rules

`houseConfigs` is `namingConventionConfigs` plus the house rules oxlint cannot express, the four async style rules
and the blank-line padding rules (`paddingConfigs`, below); `reactHouseConfigs` is the same over
`reactNamingConventionConfigs`, plus the React rules. The house rules ship as the ESLint plugin
`houseEslintPlugin`, registered as `@venizia`:

| Class                                           | Rule                                   | Default                                                                           | What it enforces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :---------------------------------------------- | :------------------------------------- | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MaxParamsOwnRule`                              | `@venizia/max-params-own`              | `build({ max: 5 })`                                                               | A function we write takes at most `max` positional parameters. Not counted: an inline callback passed to a call or a JSX prop, a signature a declared type fixes, a constructor whose parameters are all `@inject`. A hook callback counts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `NoCallInLoopHeadRule`                          | `@venizia/no-call-in-loop-head`        | `error`                                                                           | The head of a `for...of` or `for...in` is a name: `for (const item of items)`, not `for (const entry of Object.entries(map))`. Put the iterable in a `const` first. A call inside a function written in the head is not looked at. No fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `NoNewErrorRule`                                | `@venizia/no-new-error`                | `error`                                                                           | Throw through `getError` (or an `ApplicationError`), never `new Error(...)` / `Error(...)`. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PreferFrameworkAPIRule`                        | `@venizia/prefer-framework-api`        | `build({ hooks: false })` in `houseConfigs`, `hooks: true` in `reactHouseConfigs` | A form the framework replaces, one row each. Anywhere in a file: `instanceof ApplicationError`, an `APP_ENV_` read of `process.env`, a comparison of `AppEnvs.get(...)` with `'true'` or `'false'`, and a number conversion or a literal `??` fallback around `AppEnvs.get` / `getRequired` (in a package that depends on `@venizia/ignis*`); `defaultValue` also applies to blank values, returning the default instead of `''` or `0`, a member of `localStorage` / `sessionStorage` (`@venizia/ardor*`), a `localhost` URL used as a fallback, a `Promise.race` with a `setTimeout` inside it (`Execution.withTimeout`), `parseInt` / `parseFloat` with no radix or radix 10 (`Parser.toInteger` / `toFloat`), a call of `fetch` (`NativeFetcher`), `AbortSignal.any` (`Cancellation.any`) and a 100-599 number as `status` / `statusCode` (`HTTP.ResultCodes`); the last five are skipped in `@venizia/ignis-helpers`. An assignment to a name of `process.env` and a `delete` of it pass. With `hooks`, in a component or a hook: the browser APIs `@venizia/ardor-react` wraps. Options `hooks`, `ignore` (row ids), `extra` (your rows: `{ id, match, message, dependsOn?, owner? }`, match `path`, `member`, `selector`, `literal` or `import`). Message only. Off in tests. An entry that sets options replaces the earlier ones, so state `hooks` again. `localhost-url` skips `vite.config.*` and `.configs/builders/**`, a dev tool's own configuration |
| `NamingConventionRule` (type names)             | `@typescript-eslint/naming-convention` | `error`                                                                           | Also: a type alias starts with `T` or ends with `Type`, and an interface starts with `I`; `ValueOptional`, `ValueOptionalExcept` and `PGliteCRUDRepository` (a type that shares its name with a class value) keep their names, and so do the interfaces `declare module` adds to (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`), listed by name because the rule cannot see where an interface is declared. Another name passes through an `extraSelectors` entry with a `filter` and `format: null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TypedRouteContextRule`                         | `@venizia/typed-route-context`         | `error`                                                                           | A route handler left unchecked: a config declared as `IAuthRouteConfig` instead of `satisfies`, `valid<T>()` on a context typed from its route, a `TContextOf` that names another route than the decorator or the handler that forwards to it. Syntax only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PreferHTTPMethodRule`                          | `@venizia/prefer-http-method`          | `error`                                                                           | A method written by hand (`'get'`) in a route config, a request or a `method` / `verb` variable is `HTTP.Methods.GET`; autofix for the exact lowercase value; only in a project depending on an IGNIS package; off in tests; option `source`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ZodSchemaConventionRule`                       | `@venizia/zod-schema-convention`       | `error`                                                                           | A zod schema const is PascalCase ending in `Schema`; a type inferred from `XSchema` is `TX` or `XType` (`TXInput` / `TXOutput` for two); a number after the suffix stays with the name (`lateOrderSchema2` is `LateOrder2Schema`). In every file, `z.object().strict()` is `z.strictObject()` (fixed when the call has no argument and no comment) and `.passthrough()` is refused. `.passthrough()` is reported only where the file proves the schema is zod's (a chain or a local const that starts at an import of zod), so one on an imported schema passes. In `strictPaths`, an object is `z.strictObject`; in `noAnyPaths`, no `z.any()`; in `noCoercePaths`, no `z.coerce`. Options `schemaName`, `typeName`, `strictCall`, `noPassthrough`, `strictPaths`, `noAnyPaths`, `noCoercePaths` (globs from the working directory), `ignoreTests`, `ignore` (names the two name checks leave alone). Schemas are recognised file by file, without types: an imported schema under a name that does not end in `Schema`, `this.x.extend`, a factory's result and a schema held in an object are not followed. A schema of another library imported under a name ending in `Schema` (yup, mongoose) and derived with a method of the same name (`.pick`, `.omit`, ...) is reported: list it in `ignore`. `devz codemod zod-schema-names` fixes the two name checks.                                                                                                 |
| `NoLeakedRenderRule`                            | `@venizia/no-leaked-render`            | `error`, in `reactHouseConfigs` only                                              | A JSX child is drawn with `cond ? <X /> : null`, never `cond && <X />`, which draws `0` when `cond` is `0`. `--fix` rewrites it. `disabled={a && b}` is a value, not a child, and passes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ConstClassValuesRule`                          | `@venizia/const-class-values`          | `warn` in both presets; `build({ severity, namePattern })`                        | V-C-08. A union of string literals in an exported declaration (a type alias, an interface member, a generic constraint, a parameter or return type) is a const class plus `TConstValue<typeof X>`. Not counted: `Pick`, `Omit`, `Extract`, `Exclude`, `Record` arguments and mapped-type keys, and a union with a non-string member. `namePattern` narrows it to exported type aliases whose name matches. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@typescript-eslint/consistent-type-assertions` | `assertionStyle: never`                | `warn` in both presets                                                            | V-C-10. `as X`, `as any` and `as unknown as X` warn; `as const` and `satisfies` do not. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

`const-class-values` and the cast rule only warn, so adopting them never fails a lint. Raise one to an error
with `[ConstClassValuesRule.NAME]: ConstClassValuesRule.build({ severity: 'error' })`. The 5-parameter
limit (V-C-02) is `@venizia/max-params-own`, an error.

#### Blank-line padding

`paddingConfigs` holds two `@stylistic` rules, both `error`, on `.ts`, `.tsx`, `.mts` and `.cts` files.
`houseConfigs`, `reactHouseConfigs` and `eslintConfigs` carry it. It has no parser of its own: it rides on the
TypeScript parser of `namingConventionConfigs` or `eslintConfigs`. oxlint has none of these rules, so a
project that lints with oxlint alone gets no padding check. `devz lint --fix` writes the blank lines.

| Rule                                         | What it enforces                                                                                                                                                                                                                                                                                    |
| :------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@stylistic/padding-line-between-statements` | A blank line after the imports (none needed between two imports), before a `return`, and around a block-like statement (a statement that ends in a block, such as `if`, `for`, `while`, `switch`, `try`, a function declaration or a bare block). Stacked `case` and `default` labels stay together |
| `@stylistic/lines-between-class-members`     | A blank line between class members, except after a one-line member, so a run of one-line properties stays together                                                                                                                                                                                  |

Turn one off after the preset with `'off'`. See the
[changelog](https://ignis.venizia.ai/changelogs/2026-11-04-blank-line-padding-rules).

### namingConventionConfigs

`namingConventionConfigs` (type `Linter.Config[]`) sets only `@typescript-eslint/naming-convention`, with
its 16 selectors. It targets `.ts`, `.tsx`, `.mts` and `.cts`, and ignores `dist`, `build`,
`coverage`, `*.d.ts` and plain JavaScript. ESLint does not report unused disable comments in this
config, because oxlint owns the other rules.

### Rule classes

Each rule has a class with `static readonly NAME` and `static build(options)`. `build` returns the rule
entry with the IGNIS defaults. Every `severity` defaults to `'error'`.

| Class                         | Rule name                              | `build` options (default)                                                                                                                                                              |
| :---------------------------- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EqeqeqRule`                  | `eqeqeq`                               | `mode`: `'always' \| 'smart'` (`'smart'`)                                                                                                                                              |
| `NoUnusedVarsRule`            | `no-unused-vars`                       | `vars` (`'all'`), `args` (`'none'`), `ignoreRestSiblings` (`false`), `argsIgnorePattern` / `varsIgnorePattern` / `caughtErrorsIgnorePattern` / `destructuredArrayIgnorePattern` (none) |
| `SwitchCaseBracesRule`        | `unicorn/switch-case-braces`           | `mode`: `'always' \| 'avoid'` (`'always'`)                                                                                                                                             |
| `NoRestrictedImportsRule`     | `no-restricted-imports`                | `extraPaths`: `IRestrictedImportPath[]` (none), added to `PATHS` (lodash)                                                                                                              |
| `NoRestrictedPropertiesRule`  | `no-restricted-properties`             | `extraProperties`: `IRestrictedProperty[]` (none), added to `SECURE_CONTEXT` (`crypto.randomUUID`)                                                                                     |
| `PreferNullishCoalescingRule` | `typescript/prefer-nullish-coalescing` | `ignoreConditionalTests`, `ignoreMixedLogicalExpressions`, `ignoreTernaryTests`, `ignorePrimitives` (`{ string: true, ... }`; oxlint's own defaults)                                   |
| `NamingConventionRule`        | `@typescript-eslint/naming-convention` | `extraSelectors`: `TNamingSelector[]` (none), added after `SELECTORS`                                                                                                                  |

Types: `TRuleSeverity`, `TOxlintRuleEntry`, `TNamingSelector`, `IRestrictedImportPath`.

Replace a rule by key. This makes `==` an error everywhere and bans one more import:

```typescript
// .configs/lints/oxlint.config.mts
import { defineConfig } from 'oxlint';
import {
  EqeqeqRule,
  NoRestrictedImportsRule,
  oxlintConfigs,
} from '@venizia/dev-configs/linters/oxlint';

export default defineConfig({
  ...oxlintConfigs,
  rules: {
    ...oxlintConfigs.rules,
    [EqeqeqRule.NAME]: EqeqeqRule.build({ mode: 'always' }),
    [NoRestrictedImportsRule.NAME]: NoRestrictedImportsRule.build({
      extraPaths: [{ name: 'moment', message: 'Use TemporalHelper instead.' }],
    }),
  },
});
```

### Formatting

There is no formatter preset to import: `bun fmt` reads the `[fmt]` table of `bunfig.toml` in the folder it runs in or any parent, so one table at the repository root serves every package. The same table serves backend, browser and React code.

```toml
[fmt]
printWidth = 100
singleQuote = true
arrowParens = "always"
flavor = "oxfmt"
```

`flavor = "oxfmt"` keeps the output IGNIS was formatted with; without it Bun formats in its default flavor, which puts the first member of a long union type on its own `|` line. Bun's defaults supply the rest: `tabWidth` 2, `trailingComma` `"all"`, `semi`, `bracketSpacing`. `devz lint` runs `bun fmt --no-script` and passes each pattern of `.configs/formatters/.ignore` as `--ignore-pattern`.

### eslintConfigs

`eslintConfigs` is the full ESLint preset: ESLint recommended, typescript-eslint, naming
conventions, `curly`, the padding rules, plus these IGNIS rules (the node-protocol check runs in `oxlintConfigs` only):

| Rule                                 | Setting                                                                                                                                      |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `@typescript-eslint/no-explicit-any` | `off`                                                                                                                                        |
| `@typescript-eslint/ban-ts-comment`  | `error` - `@ts-expect-error` with a description is still allowed                                                                             |
| `@typescript-eslint/no-namespace`    | `error`                                                                                                                                      |
| `max-depth` (ESLint core)            | `error`, `3` in `houseConfigs` and `reactHouseConfigs`: blocks nest at most three deep                                                       |
| `arrow-body-style` (ESLint core)     | `error`, `always` in `houseConfigs` and `reactHouseConfigs`: an arrow function has a block body with an explicit `return`; `--fix` writes it |
| `@venizia/no-unbraced-case`          | `error` - the ESLint twin of `unicorn/switch-case-braces` (`always`); the fix wraps the statements in `{ }`                                  |
| `@venizia/blank-line-between-declarations` | `error` in `houseConfigs` and `reactHouseConfigs`: two statements of a module one right under the other have a blank line between them (imports, re-exports, directives and function overloads stay together); the fix adds the line |

### BrowserOxlintConfig

`BrowserOxlintConfig.create()` is `oxlintConfigs` plus `NoRestrictedPropertiesRule.build()`. That
rule bans `crypto.randomUUID`, which exists only in a secure context (https, localhost). On a
plain-http origin or in a WebView, the method is `undefined`. Use this preset for browser code that
does not use React.

```ts
// .configs/lints/oxlint.config.mts
import { defineConfig } from 'oxlint';
import { BrowserOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig(BrowserOxlintConfig.create());
```

### ReactOxlintConfig and reactNamingConventionConfigs

The oxlint version of the React preset. oxlint runs the React, hooks and `jsx-a11y` rules natively, so
nothing is passed in. Pair it with `reactNamingConventionConfigs` on the ESLint side:

```ts
// .configs/lints/oxlint.config.mts
import { defineConfig } from 'oxlint';
import { ReactOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

export default defineConfig(ReactOxlintConfig.create());

// .configs/lints/eslint.config.mjs
import { reactNamingConventionConfigs } from '@venizia/dev-configs/linters';

export default reactNamingConventionConfigs;
```

`ReactOxlintConfig.create()` is `BrowserOxlintConfig.create()` plus the same rules as the ESLint
table above, as strict as the base. `react/no-deprecated` is left out: oxlint has no port of it.

Both React presets run the same fifteen `jsx-a11y` rules, including the six that need a human
decision (`click-events-have-key-events`, `no-static-element-interactions`,
`no-noninteractive-element-interactions`, `label-has-associated-control`, `heading-has-content`,
`anchor-is-valid`). `reactHouseConfigs` adds three house rules oxlint has no port of:

| Rule                                  | What it enforces                                                                   |
| :------------------------------------ | :--------------------------------------------------------------------------------- |
| `@venizia/no-leaked-render`           | See the table above. On JSX files                                                  |
| `@venizia/no-async-hook-callback`     | A hook never gets an async function. On all source files                           |
| `@venizia/effect-cleanup-consistency` | An effect callback returns a cleanup on every path or on none. On all source files |

The presets start strict. An application that wants less overrides the rule after the preset:

```ts
const base = ReactOxlintConfig.create();

export default defineConfig({
  ...base,
  rules: { ...base.rules, 'typescript/no-floating-promises': 'warn' },
});
```

`reactNamingConventionConfigs` is `namingConventionConfigs` plus PascalCase functions in `.jsx` and
`.tsx` files.

### Ignoring generated or vendored paths

A project that lints generated files or vendored code lists them once and gives the list to both tools.
oxlint cannot do it alone: its `ignorePatterns` resolve against the folder of the config file, so one
in `.configs/` never reaches a project path. The `ignore` option of any oxlint preset turns every rule
off for the paths instead, and `LintIgnore.eslint` is the ESLint `ignores` entry. A package with a
Makefile can set `LINT_IGNORE` instead (`make/project.mk` passes it as `--ignore-pattern`).

```ts
// .configs/lint-ignore.mjs
export const LINT_IGNORE = ['src/components/shadcn/**', 'dev-dist/**'];

// .configs/lints/oxlint.config.mts
export default defineConfig(ReactOxlintConfig.create({ ignore: LINT_IGNORE }));

// .configs/lints/eslint.config.mjs
export default [LintIgnore.eslint({ patterns: LINT_IGNORE }), ...reactHouseConfigs];
```

A pattern is a project path, as in `--ignore-pattern`. The off-override comes after the preset's own
overrides, so a rule you add after the preset is on again in an ignored path. Wrap the finished config
instead: `LintIgnore.oxlint({ config, patterns: LINT_IGNORE })`.

### BunCompiler

`BunCompiler.compile()` builds one Bun executable: minified, with a linked source map. The
compile target comes from `BUN_TARGET` and defaults to `bun-linux-x64`. `define` passes compile-time
constants to `Bun.build`; a compile script uses it to bake the build stamp.

```typescript
import { BunCompiler } from '@venizia/dev-configs';

await BunCompiler.compile({ entrypoint: './src/index.ts', outfile: './dist/app' });
```

Bake a value into the binary with `define`. Each value is a JSON-encoded expression:

```typescript
await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/app',
  define: { APP_FLAVOUR: JSON.stringify('blue') },
});
```

An app that starts a Bun Worker lists the worker file in `workers`, so it is compiled into the same binary. The entrypoint starts it by the path it has in the source:

```typescript
// src/index.ts: new Worker('./image-reader.worker.ts')
await BunCompiler.compile({
  entrypoint: './src/index.ts',
  workers: ['./src/image-reader.worker.ts'],
});
```

## The devz command

The package installs a `devz` binary. Run `devz --help` for the list, and `devz clean --help`,
`devz check --help` or `devz codemod --help` for the options of one command. A usage error in a command exits 2.

| Command                                                                                    | What it does                                                                                                                                                                                                                                               |
| :----------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devz lint [--fix] [files]`                                                                | Runs oxlint, ESLint and `bun fmt` from `.configs/lints/` and `.configs/formatters/.ignore`, and stops at the first tool that fails. With no file it checks the project; with files it handles only those, as a pre-commit hook passes them. `--fix` writes |
| `devz check purity --claims <file> [package] [--json]`                                     | Probes every entry claimed browser-pure. Needs a build                                                                                                                                                                                                     |
| `devz check module-cycles <dir> [--max <n>]`                                               | Lists the import cycles of a built ESM folder; exits 1 when there are more than `--max`                                                                                                                                                                    |
| `devz check split-report [--dist <dir>] [folder...]`                                       | Reports hub files, stray types, missing barrels, long files and cycles. Never a gate                                                                                                                                                                       |
| `devz check catalog [--glob <pattern>]... [--pinned <file>]... [--preset-prefix <prefix>]` | Guards dependency ranges against the root `workspaces.catalog`                                                                                                                                                                                             |
| `devz clean`                                                                               | Removes `dist`, `node_modules/.cache` and the `*.tsbuildinfo` files next to the tsconfig. It takes no argument                                                                                                                                             |
| `devz codemod <name> [paths...]`                                                           | Rewrites source files. A dry run unless `--write`; `--check` exits 1 while a rewrite remains                                                                                                                                                               |

`devz check` also runs the four tools of the test-trimming method: `test-weight`, `test-dead-code`,
`test-mutate` and `test-controls`.

The codemods are `drop-redundant-casts` (removes `as X` casts the compiler no longer needs),
`const-classes` (turns a string-literal union into a const class), `async-style` (applies the async style
fixers and lists the rest), `namespace-functions` (moves calls of a function that moved into a class to the
class form), `connector-imports` (moves `@venizia/ignis/<connector sub-path>` imports to
`@venizia/ignis-connectors`), `class-renames` (renames the classes IGNIS renamed, such as `RejectionHelper` to `Rejection`, at the import and every use), `public-names` (renames `ValueOf` and `ValueOrPromise` to `TValueOf` and `TValueOrPromise`, `TConstructor` to `TClass` and `TAbstractConstructor` to `TAbstractClass`, moves a call of a type guard function such as `isPromiseLike` to the static method of its class, and moves the members of `ParseUtility`, `RecordUtility` and `ErrorUtility` to `Parser` and `HrTimeUtility.getSeconds` to `PerformanceUtility.getSeconds` (`class-renames` then makes it `Timing.seconds`); it lists a guard function used as a value, the members that did not move, a member assigned or deleted (a member of `Parser` is read-only) and a class or a removed member taken out by destructuring, for you; no `--reverse`), `quantity-options` (moves the duration and size options of IGNIS to `{ value, unit }` by type: an old key such as `timeoutMs` or `maxBytes` gets its new name and a wrapped value, a number literal at a key that kept its name gets its old unit; it lists a non-literal number, a key whose unit varied, a function value and a value that can be undefined; no `--reverse`), `typed-route-context` (writes a config declared as `IAuthRouteConfig` with `satisfies` where it can prove that safe and lists the rest, then types a route handler's context from its route config with `TContextOf` and drops the `valid()` type arguments there) and `env-get` (strips the type arguments of `AppEnvs.get()`
for the string-reading `get()`; the receiver is a name the call's scope resolves to an import of `applicationEnvironment` or `AppEnvs` from the store module, or a const initialised from one; every other `get<...>(key)` call is listed as skipped, and a call it cannot place as manual, with its file and line), `function-to-arrow` (writes a `function` declaration as an arrow and lists, with the reason, each one it leaves), `zod-schema-names` (renames the schema consts and inferred types `@venizia/zod-schema-convention` reports, with every reference, and lists what it cannot rename safely), `binding-keys` (writes the raw binding keys of `get`, `bind`, `@inject` and the like as `BindingKey.build<T>({ key })`, for the call the TypeScript checker resolves to the framework's container; run it from the project root, with the dependencies installed), `execution-class` (turns `PromiseUtility` into `Execution`: `executeWithLimit` is `withLimit`, `voidExecution` is `fireAndForget`; `--reverse` undoes it), `execution-scope` (turns an application's own scope helpers into `Execution.run`, from a `--map <file.json>` that names them), `async-context` (removes `asyncContext: { enable }` from an application config and lists what it leaves) and `any-aliases` (replaces the removed `AnyType` and `AnyObject` aliases by what they stood for, `any` and `Record<string | symbol | number, any>`, so no type changes, and drops them from the imports; `--strict` writes `unknown` and `Record<string, unknown>` instead; it reads imports from `@venizia/ignis`, `-helpers`, `-inversion`, and from `@venizia/ardor` and `-kernel`, which re-exported them).

## Where it sits

The root of the chain, with no IGNIS dependency: **dev-configs** -> inversion -> {filter, helpers}
-> {boot, kernel} -> connectors -> {core-worker, core-server}.

## Links

- [Tooling configuration](https://ignis.venizia.ai/best-practices/code-style-standards/tooling)
- [TypeScript 6 and toolchain changelog](https://ignis.venizia.ai/changelogs/2026-03-31-typescript-6-and-toolchain)
- [oxlint and oxfmt changelog](https://ignis.venizia.ai/changelogs/2026-10-16-oxlint-oxfmt-migration)
- [Changelog](https://ignis.venizia.ai/changelogs/)
- [Source](https://github.com/VENIZIA-AI/ignis/blob/main/packages/dev-configs)

MIT licensed - see [LICENSE.md](./LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>@venizia/dev-configs is part of IGNIS, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
