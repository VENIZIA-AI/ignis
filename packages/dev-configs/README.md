# @venizia/dev-configs

The lint presets, the house rules, the compiler helper and the TypeScript settings every IGNIS package is built with. Install
it as a dev dependency in an application that wants the same rules.

## Install

```bash
bun add -d @venizia/dev-configs typescript
```

Linting is `bun lint` and formatting is `bun fmt`, both part of Bun 1.5 or newer: no linter or formatter package to install.
`typescript` (6), `eslint` (9 or 10) and `typescript-eslint` are optional peers; `eslint` and `typescript-eslint` are only
for the `devz codemod` commands that run a lint fixer, which print the `bun add -d` line when one is missing.

## Use it

A project keeps three small files in a `.configs/` folder and three scripts in its `package.json`. The lint config needs `@venizia/dev-configs` 0.5.1-7 or newer.

```toml
# .configs/linters/lint.toml
[lint]
config = ".configs/linters/oxlint.config.ts"
```

```ts
// .configs/linters/oxlint.config.ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

```toml
# .configs/formatters/fmt.toml
[fmt]
printWidth = 100
singleQuote = true
arrowParens = "always"
flavor = "oxfmt"
```

```json
{
  "scripts": {
    "lint": "bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0",
    "lint:fix": "bun --config=.configs/linters/lint.toml lint --no-script --fix --rule=arrow-body-style:off",
    "fmt": "bun --config=.configs/formatters/fmt.toml fmt --no-script"
  }
}
```

```bash
bun lint            # check the project
bun run lint:fix    # fix what has a safe fix (skips arrow-body-style; a bare bun lint --fix drops casts)
bun lint --staged   # the staged files: what a pre-commit hook runs
bun fmt --check     # check the format
bun fmt             # format
```

A bare `bun lint` runs the `lint` script, and the script passes `lint.toml`. Without it Bun lints with its own defaults and none of these rules. `--config` goes before the command. A `config` file that does not exist stops with exit 2.

`tsconfig.json` stays at the project root. Bun, the editor and the type-aware lint rules only find it there.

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

The preset above targets a Bun backend. Code that runs in a browser swaps it for the browser version. A React project swaps it for the React version, which builds on the browser one.

| Setting  | Backend                | Browser                      | React                      |
| :------- | :--------------------- | :--------------------------- | :------------------------- |
| `oxlint.config.ts` exports | `BaseLintConfig.create()` | `BrowserLintConfig.create()` | `ReactLintConfig.create()` |
| tsconfig | `tsconfig.common.json` | `tsconfig.browser.json`      | `tsconfig.react.json`      |

The import resolves like any other, so a hoisted monorepo needs no path to edit. A `config` path that does not exist stops with exit 2.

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
| `@venizia/dev-configs/testing/tmpdir-preload` | A test preload (`bun test --preload`): a run keeps its temp folders in the repository (calls `RepoTmp.apply()`)                                                                                                                                                                                                                      |
| `@venizia/dev-configs/checks`                 | The engines behind `devz check <name>`: catalog, module cycles, purity, split report and the positive-control registry check. Bun-only tooling, never import it from browser code                                                                                                                                                           |
| `@venizia/dev-configs/linters`                | `BaseLintConfig`, `BrowserLintConfig`, `ReactLintConfig` (each with `create`), the rule classes and the lint types. No ESLint is loaded |
| `@venizia/dev-configs/linters/house-plugin`   | The `@venizia` rules as one plugin object (default export), what `bun lint` loads |
| `@venizia/dev-configs/tsconfig.base.json`     | Target and lib ES2025, `module` esnext with `moduleResolution` bundler, strict mode (`noImplicitAny` and `useUnknownInCatchVariables` on) with `strictPropertyInitialization` off (DI-injected properties have no initializer), `noEmitOnError`, tests excluded                                                                  |
| `@venizia/dev-configs/tsconfig.common.json`   | Extends the base and restates `module` as `esnext` and `moduleResolution` as `bundler`                                                                                                                                                                                                                                           |
| `@venizia/dev-configs/tsconfig.browser.json`  | Extends the base for a browser library built with a bundler: `module` ESNext, `moduleResolution` bundler, lib ES2025 + `DOM` + `DOM.Iterable`, `types: []` so no Bun types reach `dist`                                                                                                                                          |
| `@venizia/dev-configs/tsconfig.react.json`    | Extends `tsconfig.browser.json` and sets `jsx: react-jsx`                                                                                                                                                                                                                                                                        |


## What each config sets

### The presets

`BaseLintConfig`, `BrowserLintConfig` and `ReactLintConfig` (from `@venizia/dev-configs/linters`) each have one static method, `create({ jsPlugins?, rules?, overrides? })`, which returns the config the preset file under `linters/<name>/oxlint.config.ts` exports. Pass options to `create` only for rules, plugins or overrides `lint.toml` cannot express (see below); otherwise call `create()` with no arguments in the project's `.configs/linters/oxlint.config.ts`.

The base preset is the ported ESLint and typescript-eslint rules (the `typescript` and `unicorn` plugins), type-aware linting (`no-floating-promises`, `await-thenable`, `return-await`, `prefer-nullish-coalescing`; they run with nothing extra installed and no flag), the naming convention and the house rules below. It enforces `typescript/consistent-type-imports` (`prefer: type-imports`, `fixStyle: inline-type-imports`; `import('pkg').T` annotations stay allowed): a value import of a type becomes a runtime import when Bun runs a decorated class's source, and loading fails with `Export named 'X' not found`. `bun lint --fix` rewrites them.

The type-import rule does not read decorator metadata, so it also rewrites the import of a decorated constructor parameter's class to `import { type X }`. tsc then emits `Function` (or `Object` under Bun) as that parameter's `design:paramtypes` entry. IGNIS never injects by that entry - `@inject` names its key, and `@repository` skips `Object` and `Function` - so nothing breaks. Code that does read `design:paramtypes` must not take this rule's fix there.

Not ported from the old ESLint preset:

| Rule                                       | Why                                                                        |
| :----------------------------------------- | :------------------------------------------------------------------------- |
| `@typescript-eslint/prefer-optional-chain` | Still in oxlint's nursery                                                  |
| `no-invalid-this`                          | `noImplicitThis` in `tsconfig.base.json` covers it                         |
| `n/prefer-node-protocol`                   | Maps to `unicorn/prefer-node-protocol`                                     |

What `bun lint` does not report: a semantic error such as a duplicate declaration (the compiler does), and an unused disable comment. `bun check` reads only the files a tsconfig includes, so a `.js` or `.mjs` file outside one has neither check.

### Rules in `lint.toml`

```toml
[lint]
config = ".configs/linters/oxlint.config.ts"
ignorePatterns = ["src/generated/**"]           # project paths, no **/ in front
plugins = ["./acme-plugin.mjs"]                 # relative to the folder of lint.toml; added to the house plugin

[lint.rules]
"typescript/no-deprecated" = "error"            # on
"no-console" = "off"                            # off
"max-depth" = ["error", 4]                      # other options: repeat them all

[[lint.overrides]]
files = ["src/services/tests/**/*.ts"]          # the rules of one folder

[lint.overrides.rules]
"@venizia/prefer-promise-all" = "off"
```

- A rule you set **replaces the preset's entry for that rule, options included**: `"max-depth" = "warn"` drops the `3`, and depth 4 stops being reported.
- A rule you set **applies to test files too**; it wins over the preset's own test exemptions. Add an `[[lint.overrides]]` row with `files = ["**/__tests__/**"]` and the rule `"off"` to keep tests exempt.
- In `lint.toml`, `config`, `ignorePatterns` and `files` are relative to the project; `plugins` is relative to `lint.toml`. Inside an `oxlint.config.ts` globs are relative to that file and start with `**/`.
- Bun reads `oxlint.config.ts`, `.mts` and `.oxlintrc.json` as an oxlint config; any other file name is read as an ESLint config and lints nothing.
- `[fmt]` has no rules of its own.

### Adding to a list: `create()`

A rule whose option is a list (restricted imports, restricted globals), or a list built in code, does not fit on a TOML line. Give `create()` the list in your `.configs/linters/oxlint.config.ts`:

```typescript
// .configs/linters/oxlint.config.ts
import { BaseLintConfig, NoRestrictedImportsRule } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create({
  jsPlugins: ['./acme-plugin.mjs'],
  rules: {
    [NoRestrictedImportsRule.NAME]: NoRestrictedImportsRule.build({
      extraPaths: [{ name: 'moment', message: 'Use TemporalHelper instead.' }],
    }),
  },
  overrides: [{ files: ['**/src/legacy/**'], rules: { 'acme/no-foo': 'off' } }],
});
```

`BrowserLintConfig.create` and `ReactLintConfig.create` take the same options.

### `prefer-nullish-coalescing` and strings

`prefer-nullish-coalescing` flags `||` on a nullable left side, because `||` also swallows a real `0` or `false`. `||` on a string is allowed in every preset: `opts.name?.trim() || 'guest'` is an intentional empty-string fallback, and `??` would keep the `''`. A project where `0` falls back on purpose too writes, in `lint.toml` (the old `lenientFallback` option is gone):

```toml
[lint.rules]
"typescript/prefer-nullish-coalescing" = ["error", { ignorePrimitives = { string = true, number = true } }]
```

### The house rules

The house rules ship as the plugin `houseEslintPlugin`, registered as `@venizia` (`@venizia/dev-configs/linters/house-plugin`); `bun lint` loads it as a JS plugin. The tables say which preset has which.

| Class                                           | Rule                                   | Default                                                                           | What it enforces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :---------------------------------------------- | :------------------------------------- | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MaxParamsOwnRule`                              | `@venizia/max-params-own`              | `build({ max: 5 })`                                                               | A function we write takes at most `max` positional parameters. Not counted: an inline callback passed to a call or a JSX prop, a signature a declared type fixes, a constructor whose parameters are all `@inject`. A hook callback counts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `NoCallInLoopHeadRule`                          | `@venizia/no-call-in-loop-head`        | `error`                                                                           | The head of a `for...of` or `for...in` is a name: `for (const item of items)`, not `for (const entry of Object.entries(map))`. Put the iterable in a `const` first. A call inside a function written in the head is not looked at. No fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `NoNewErrorRule`                                | `@venizia/no-new-error`                | `error`                                                                           | Throw through `getError` (or an `ApplicationError`), never `new Error(...)` / `Error(...)`. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PreferFrameworkAPIRule`                        | `@venizia/prefer-framework-api`        | `build({ hooks: false })` in the base preset, `hooks: true` in the React preset | A form the framework replaces, one row each. Anywhere in a file: `instanceof ApplicationError`, an `APP_ENV_` read of `process.env`, a comparison of `AppEnvs.get(...)` with `'true'` or `'false'`, and a number conversion or a literal `??` fallback around `AppEnvs.get` / `getRequired` (in a package that depends on `@venizia/ignis*`); `defaultValue` also applies to blank values, returning the default instead of `''` or `0`, a member of `localStorage` / `sessionStorage` (`@venizia/ardor*`), a `localhost` URL used as a fallback, a `Promise.race` with a `setTimeout` inside it (`Execution.withTimeout`), `parseInt` / `parseFloat` with no radix or radix 10 (`Parser.toInteger` / `toFloat`), a call of `fetch` (`NativeFetcher`), `AbortSignal.any` (`Cancellation.any`) and a 100-599 number as `status` / `statusCode` (`HTTP.ResultCodes`); the last five are skipped in `@venizia/ignis-helpers`. An assignment to a name of `process.env` and a `delete` of it pass. With `hooks`, in a component or a hook: the browser APIs `@venizia/ardor-react` wraps. Options `hooks`, `ignore` (row ids), `extra` (your rows: `{ id, match, message, dependsOn?, owner? }`, match `path`, `member`, `selector`, `literal` or `import`). Message only. Off in tests. An entry that sets options replaces the earlier ones, so state `hooks` again. `localhost-url` skips `vite.config.*` and `.configs/builders/**`, a dev tool's own configuration |
| `NamingConventionRule` (type names)             | `typescript/naming-convention`         | `error`                                                                           | Also: a type alias starts with `T` or ends with `Type`, and an interface starts with `I`; `ValueOptional`, `ValueOptionalExcept` and `PGliteCRUDRepository` (a type that shares its name with a class value) keep their names, and so do the interfaces `declare module` adds to (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`), listed by name because the rule cannot see where an interface is declared. Another name passes through an `extraSelectors` entry with a `filter` and `format: null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TypedRouteContextRule`                         | `@venizia/typed-route-context`         | `error`                                                                           | A route handler left unchecked: a config declared as `IAuthRouteConfig` instead of `satisfies`, `valid<T>()` on a context typed from its route, a `TContextOf` that names another route than the decorator or the handler that forwards to it. Syntax only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PreferHTTPMethodRule`                          | `@venizia/prefer-http-method`          | `error`                                                                           | A method written by hand (`'get'`) in a route config, a request or a `method` / `verb` variable is `HTTP.Methods.GET`; autofix for the exact lowercase value; only in a project depending on an IGNIS package; off in tests; option `source`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ZodSchemaConventionRule`                       | `@venizia/zod-schema-convention`       | `error`                                                                           | A zod schema const is PascalCase ending in `Schema`; a type inferred from `XSchema` is `TX` or `XType` (`TXInput` / `TXOutput` for two); a number after the suffix stays with the name (`lateOrderSchema2` is `LateOrder2Schema`). In every file, `z.object().strict()` is `z.strictObject()` (fixed when the call has no argument and no comment) and `.passthrough()` is refused. `.passthrough()` is reported only where the file proves the schema is zod's (a chain or a local const that starts at an import of zod), so one on an imported schema passes. In `strictPaths`, an object is `z.strictObject`; in `noAnyPaths`, no `z.any()`; in `noCoercePaths`, no `z.coerce`. Options `schemaName`, `typeName`, `strictCall`, `noPassthrough`, `strictPaths`, `noAnyPaths`, `noCoercePaths` (globs from the working directory), `ignoreTests`, `ignore` (names the two name checks leave alone). Schemas are recognised file by file, without types: an imported schema under a name that does not end in `Schema`, `this.x.extend`, a factory's result and a schema held in an object are not followed. A schema of another library imported under a name ending in `Schema` (yup, mongoose) and derived with a method of the same name (`.pick`, `.omit`, ...) is reported: list it in `ignore`. `devz codemod zod-schema-names` fixes the two name checks.                                                                                                 |
| `NoLeakedRenderRule`                            | `@venizia/no-leaked-render`            | `error`, in the React preset only                                              | A JSX child is drawn with `cond ? <X /> : null`, never `cond && <X />`, which draws `0` when `cond` is `0`. `--fix` rewrites it. `disabled={a && b}` is a value, not a child, and passes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ConstClassValuesRule`                          | `@venizia/const-class-values`          | `warn` in both presets; `build({ severity, namePattern })`                        | V-C-08. A union of string literals in an exported declaration (a type alias, an interface member, a generic constraint, a parameter or return type) is a const class plus `TConstValue<typeof X>`. Not counted: `Pick`, `Omit`, `Extract`, `Exclude`, `Record` arguments and mapped-type keys, and a union with a non-string member. `namePattern` narrows it to exported type aliases whose name matches. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@typescript-eslint/consistent-type-assertions` | `assertionStyle: never`                | `warn` in both presets                                                            | V-C-10. `as X`, `as any` and `as unknown as X` warn; `as const` and `satisfies` do not. Off in tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

`const-class-values` and the cast rule only warn; `make lint` and CI run `--max-warnings=0`, so a warning fails them. Raise or lower one with `[lint.rules]`. The 5-parameter limit (V-C-02) is `@venizia/max-params-own`, an error.

#### Blank-line padding

Two house rules, ports of `@stylistic/padding-line-between-statements` and `@stylistic/lines-between-class-members` (MIT, see `LICENSE.md`) with the house options fixed in, both `error` and fixed by `bun lint --fix`, in the base and React presets:

| Rule                                         | What it enforces |
| :------------------------------------------- | :--------------- |
| `@venizia/padding-line-between-statements`   | A blank line after the imports (none needed between two imports), before a `return`, and around a block-like statement (a statement that ends in a block, such as `if`, `for`, `while`, `switch`, `try`, a function declaration, a bare block). A labelled statement is read through its label |
| `@venizia/lines-between-class-members`       | A blank line between class members, except after a one-line member, so a run of one-line properties stays together |

Turn one off with `"off"` under `[lint.rules]`. See the
[changelog](https://ignis.venizia.ai/changelogs/2026-11-04-blank-line-padding-rules).

### Naming convention

`typescript/naming-convention` carries 20 selectors. It targets `.ts`, `.tsx`, `.mts` and `.cts` files; a `.d.ts` is linted unless `ignorePatterns` skips it. The React preset adds PascalCase functions in `.jsx` and `.tsx` files.

### Rule classes

Each rule has a class with `static readonly NAME` and `static build(options)`. `build` returns the rule entry with the IGNIS defaults. Every `severity` defaults to `'error'`. Use them inside `create({ rules })`.

| Class                         | Rule name                              | `build` options (default)                                                                                                                                                              |
| :---------------------------- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EqeqeqRule`                  | `eqeqeq`                               | `mode`: `'always' \| 'smart'` (`'smart'`)                                                                                                                                              |
| `NoUnusedVarsRule`            | `no-unused-vars`                       | `vars` (`'all'`), `args` (`'none'`), `ignoreRestSiblings` (`false`), `varsIgnorePattern` (`'^_'`), `argsIgnorePattern` / `caughtErrorsIgnorePattern` / `destructuredArrayIgnorePattern` (none) |
| `SwitchCaseBracesRule`        | `unicorn/switch-case-braces`           | `mode`: `'always' \| 'avoid'` (`'always'`)                                                                                                                                             |
| `NoRestrictedImportsRule`     | `no-restricted-imports`                | `extraPaths`: `IRestrictedImportPath[]` and `extraPatterns`: `IRestrictedImportPattern[]` (none), added to `PATHS` (lodash)                                                                                                              |
| `NoRestrictedPropertiesRule`  | `no-restricted-properties`             | `extraProperties`: `IRestrictedProperty[]` (none), added to `SECURE_CONTEXT` (`crypto.randomUUID`)                                                                                     |
| `PreferNullishCoalescingRule` | `typescript/prefer-nullish-coalescing` | `ignoreConditionalTests`, `ignoreMixedLogicalExpressions`, `ignoreTernaryTests`, `ignorePrimitives` (`{ string: true, ... }`)                                   |
| `NamingConventionRule`        | `typescript/naming-convention`         | `extraSelectors`: `TNamingSelector[]` (none), added after `SELECTORS`                                                                                                                  |


Types: `TLintSeverity`, `TLintRuleEntry`, `ILintConfig`, `ILintOverride`, `ILintPresetOptions`, `TNamingSelector`, `IRestrictedImportPath`.

### Formatting

There is no formatter preset to import: `bun fmt` reads the `[fmt]` table of the file the `fmt` script passes with `--config`. A monorepo keeps one such file at its root. The same table serves backend, browser and React code.

`flavor = "oxfmt"` keeps the output IGNIS was formatted with; without it Bun formats in its default flavor, which puts the first member of a long union type on its own `|` line. `ignorePatterns` in the table lists project paths `bun fmt` skips.

### The browser preset

`BrowserLintConfig.create()` is the base preset plus `NoRestrictedPropertiesRule.build()`. That rule bans `crypto.randomUUID`, which exists only in a secure context (https, localhost). On a plain-http origin or in a WebView, the method is `undefined`. Use this preset for browser code that does not use React.

### The React preset

`ReactLintConfig.create()` is the browser preset plus the React, hooks and `jsx-a11y` rules, which run natively, so nothing is passed in, as strict as the base. `react/no-deprecated` is left out: oxlint has no port of it. `react/display-name` is on: name a component before wrapping it (`const PanelView = ...; export const Panel = memo(PanelView);`).

It runs fifteen `jsx-a11y` rules, including the six that need a human decision (`click-events-have-key-events`, `no-static-element-interactions`, `no-noninteractive-element-interactions`, `label-has-associated-control`, `heading-has-content`, `anchor-is-valid`), and three more house rules:

| Rule                                  | What it enforces                                                                   |
| :------------------------------------ | :--------------------------------------------------------------------------------- |
| `@venizia/no-leaked-render`           | See the table above. On JSX files                                                  |
| `@venizia/no-async-hook-callback`     | A hook never gets an async function. On all source files                           |
| `@venizia/effect-cleanup-consistency` | An effect callback returns a cleanup on every path or on none. On all source files |

The presets start strict. An application that wants less sets the rule in `lint.toml`: `"typescript/no-floating-promises" = "warn"`.

### Ignoring generated or vendored paths

List them in `ignorePatterns` of `lint.toml` (for `bun lint`) and of `fmt.toml` (for `bun fmt`). A package with a Makefile can set `LINT_IGNORE` instead (`make/project.mk` passes it as `--ignore-pattern` to both).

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
| `devz check purity --claims <file> [package] [--json]`                                     | Probes every entry claimed browser-pure. Needs a build                                                                                                                                                                                                     |
| `devz check module-cycles <dir> [--max <n>]`                                               | Lists the import cycles of a built ESM folder; exits 1 when there are more than `--max`                                                                                                                                                                    |
| `devz check split-report [--dist <dir>] [folder...]`                                       | Reports hub files, stray types, missing barrels, long files and cycles. Never a gate                                                                                                                                                                       |
| `devz check catalog [--glob <pattern>]... [--pinned <file>]... [--preset-prefix <prefix>]` | Guards dependency ranges against the root `workspaces.catalog`                                                                                                                                                                                             |
| `devz clean`                                                                               | Removes `dist`, `node_modules/.cache` and the `*.tsbuildinfo` files next to the tsconfig. It takes no argument                                                                                                                                             |
| `devz codemod <name> [paths...]`                                                           | Rewrites source files. A dry run unless `--write`; `--check` exits 1 while a rewrite remains                                                                                                                                                               |

`devz check test-controls <registry.json>` fails when a registered positive-control test is gone.

The codemods are `drop-redundant-casts` (removes `as X` casts the compiler no longer needs),
`const-classes` (turns a string-literal union into a const class), `async-style` (applies the async style
fixers and lists the rest), `namespace-functions` (moves calls of a function that moved into a class to the
class form), `connector-imports` (moves `@venizia/ignis/<connector sub-path>` imports to
`@venizia/ignis-connectors`), `class-renames` (renames the classes IGNIS renamed, such as `RejectionHelper` to `Rejection`, at the import and every use), `public-names` (renames `ValueOf` and `ValueOrPromise` to `TValueOf` and `TValueOrPromise`, `TConstructor` to `TClass` and `TAbstractConstructor` to `TAbstractClass`, moves a call of a type guard function such as `isPromiseLike` to the static method of its class, and moves the members of `ParseUtility`, `RecordUtility` and `ErrorUtility` to `Parser` and `HrTimeUtility.getSeconds` to `PerformanceUtility.getSeconds` (`class-renames` then makes it `Timing.seconds`); it lists a guard function used as a value, the members that did not move, a member assigned or deleted (a member of `Parser` is read-only) and a class or a removed member taken out by destructuring, for you; no `--reverse`), `quantity-options` (moves the duration and size options of IGNIS to `{ value, unit }` by type: an old key such as `timeoutMs` or `maxBytes` gets its new name and a wrapped value, a number literal at a key that kept its name gets its old unit; it lists a non-literal number, a key whose unit varied, a function value and a value that can be undefined; no `--reverse`), `typed-route-context` (writes a config declared as `IAuthRouteConfig` with `satisfies` where it can prove that safe and lists the rest, then types a route handler's context from its route config with `TContextOf` and drops the `valid()` type arguments there) and `env-get` (strips the type arguments of `AppEnvs.get()`
for the string-reading `get()`; the receiver is a name the call's scope resolves to an import of `applicationEnvironment` or `AppEnvs` from the store module, or a const initialised from one; every other `get<...>(key)` call is listed as skipped, and a call it cannot place as manual, with its file and line), `function-to-arrow` (writes a `function` declaration as an arrow and lists, with the reason, each one it leaves), `lint-scripts` (rewrites the `devz lint` scripts of every package.json to `bun lint` and `bun fmt`, with the config paths each package can run; lists a package that has no `lint.toml`), `zod-schema-names` (renames the schema consts and inferred types `@venizia/zod-schema-convention` reports, with every reference, and lists what it cannot rename safely), `binding-keys` (writes the raw binding keys of `get`, `bind`, `@inject` and the like as `BindingKey.build<T>({ key })`, for the call the TypeScript checker resolves to the framework's container; run it from the project root, with the dependencies installed), `execution-class` (turns `PromiseUtility` into `Execution`: `executeWithLimit` is `withLimit`, `voidExecution` is `fireAndForget`; `--reverse` undoes it), `execution-scope` (turns an application's own scope helpers into `Execution.run`, from a `--map <file.json>` that names them), `async-context` (removes `asyncContext: { enable }` from an application config and lists what it leaves) and `any-aliases` (replaces the removed `AnyType` and `AnyObject` aliases by what they stood for, `any` and `Record<string | symbol | number, any>`, so no type changes, and drops them from the imports; `--strict` writes `unknown` and `Record<string, unknown>` instead; it reads imports from `@venizia/ignis`, `-helpers`, `-inversion`, and from `@venizia/ardor` and `-kernel`, which re-exported them).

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
