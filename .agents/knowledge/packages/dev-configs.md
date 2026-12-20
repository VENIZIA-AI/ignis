---
type: Package
title: dev-configs
description: Lint presets for bun lint, the house rules, the compiler helper and the TypeScript configuration consumed by every package in the IGNIS monorepo.
resource: packages/dev-configs
tags: [packages, dev-configs, tooling]
---

<!-- okf:generated:contents start -->
**Contents**

- [Exports](#exports)
- [bun lint and formatting](#bun-lint-and-formatting)
- [House rules](#house-rules)
- [What still needs ESLint](#what-still-needs-eslint)
- [Per-project `.configs/` folder](#per-project-configs-folder)
- [TypeScript - the critical setting](#typescript---the-critical-setting)
- [Gotcha: changes here are monorepo-wide](#gotcha-changes-here-are-monorepo-wide)
- [Shared checks (`devz check`, `./checks`)](#shared-checks-devz-check-checks)
- [Related](#related)
<!-- okf:generated:contents end -->

`@venizia/dev-configs` is the root of the IGNIS build dependency chain (`dev-configs -> inversion -> {filter, helpers} -> kernel -> core`) - it has no dependency on any other IGNIS package, and every other package depends on it for lint, format, and compiler settings. It ships a single CommonJS build.

## Exports

```typescript
import { BaseLintConfig, ReactLintConfig } from '@venizia/dev-configs/linters'; // the presets: `create()`
import houseEslintPlugin from '@venizia/dev-configs/linters/house-plugin'; // the @venizia rules, loaded by bun lint as a JS plugin
import { PurityManifest, PurityCheck } from '@venizia/dev-configs/checks'; // the engine behind `devz check` (Bun-only tooling)
```

The source is split by job: `compilers/` (`BunCompiler`; `compile({ entrypoint, workers, outfile, target, plugins, define })` - `workers` are extra entrypoints, the Bun Worker files the app starts, compiled into the same binary; `define` is passed to `Bun.build`, how a compile script bakes the build stamp, see [boot](/packages/boot.md)), `linters/` (`base.ts`, `browser.ts`, `react.ts`, `preset.ts`, `lint-types.ts`, `house/`, `rules/`) and `tsconfig/`. The subpaths `@venizia/dev-configs/compilers`, `/linters` and `/linters/house-plugin` expose them.

`/linters` exports `BaseLintConfig`, `BrowserLintConfig` and `ReactLintConfig` (each has one static method, `create({ jsPlugins?, rules?, overrides? })`, returning an `ILintConfig`), the lint types (`ILintConfig`, `ILintOverride`, `ILintRule`, `ILintPlugin`, `TLintRuleEntry`, `TLintSeverity`, `TLintJsPlugin`, `ILintPresetOptions`; types only) and every rule class of `rules/` and `house/` (`EqeqeqRule`, `NamingConventionRule`, `NoRestrictedImportsRule`, `PreferNullishCoalescingRule`, `SwitchCaseBracesRule`, ...). The native layers (`NativeBasePreset`, ...) and `AstNode` are not exported. Nothing there loads ESLint: the rule classes import ESLint types only, which the build erases, and `make build-checks` (`scripts/build/build-checks/linters-load-no-eslint.test.ts`) loads `/linters` and `/linters/house-plugin` in a fresh process and fails if an ESLint module appears. The root export `@venizia/dev-configs` re-exports `compilers` and `linters`. `oxlintConfigs`, base, `eslintConfigs`, `namingConventionConfigs`, `LintIgnore`, `/linters/oxlint` and `devz lint` are gone (0.5.1, breaking, no alias).

The preset files that `bun lint` reads sit in a static folder at the package root: `linters/base/oxlint.config.ts`, `linters/browser/oxlint.config.ts` and `linters/react/oxlint.config.ts` (listed in `files`, excluded from the package's tsconfig; each imports the package by its own name). The app, lib and shared presets ship a three-line `.configs/linters/oxlint.config.ts` that imports the matching class and exports `create()`; `lint.toml` points `config` at it (needs 0.5.1-7 or newer). A project may still point `config` at one of these files by path.

TypeScript configs are consumed by path, not by import: `@venizia/dev-configs/tsconfig.base.json`, `tsconfig.common.json`, `tsconfig.browser.json` and `tsconfig.react.json` are package.json `exports` entries that map to `src/tsconfig/` (`files` ships it). Every package's own `tsconfig.json` extends `tsconfig.common.json`, which in turn extends `tsconfig.base.json`. The package's own `tsconfig.json` extends its own `src/tsconfig/tsconfig.common.json`.

## bun lint and formatting

`bun lint` (Bun 1.5, oxlint inside) and `bun fmt` replaced oxlint, ESLint and `devz lint`. The package depends on neither `oxlint` nor `oxlint-tsgolint`: Bun carries both, and the type-aware rules (`no-floating-promises`, `await-thenable`, `return-await`, `prefer-nullish-coalescing`) run with nothing installed and no flag. `eslint` is an optional peer; `typescript` and `typescript-eslint` are no longer peers, and `oxc-parser` is a runtime dependency for reading `.d.ts` files.

- **Config file name picks the mode.** Bun reads `oxlint.config.ts`, `oxlint.config.mts` or `.oxlintrc.json` as an oxlint config; any other name is read as an ESLint flat config and ignores every file. That is the only reason the preset files are named `oxlint.config.ts`.
- **A project has three files.** `.configs/linters/oxlint.config.ts` (the preset, three lines), `.configs/linters/lint.toml` (only `[lint]`: `config`, `ignorePatterns`, `plugins`, `[lint.rules]`, `[[lint.overrides]]`) and `.configs/formatters/fmt.toml` (only `[fmt]`). The `lint` (with `--max-warnings=0`), `lint:fix` and `fmt` scripts pass them with `bun --config=<file> lint --no-script`, and the script is what makes a bare `bun lint` use them. The root `bunfig.toml` keeps only `telemetry` and `[test]`: a bare `bun test` reads nothing else. The names live in `make/lint-names.mk`.
- **Paths.** `config`, `ignorePatterns` and `overrides.files` in `lint.toml` are relative to the folder the command runs in (plain project paths, no `**/`); `plugins` is relative to the toml file's folder; inside an `oxlint.config.ts` globs are relative to that file's folder, so they start with `**/`. A `config` that does not exist exits 2 (no fallback). The preset is imported in `oxlint.config.ts`, so a hoisted workspace package needs no relative path.
- **A rule in `[lint.rules]` replaces the preset's entry for that rule**, options included: a bare `"warn"` resets `max-depth`'s `3`. It also wins over the preset's test-file rows, so it applies to tests too; a project that wants it off there adds an `[[lint.overrides]]` row (kernel does for `@venizia/no-shadow-framework-type`). A project's `plugins` add to the house plugin. `"rule" = "off"` switches a preset rule off.
- **A list or option rule** (an own plugin with options, a list of restricted paths) goes into the project's `.configs/linters/oxlint.config.ts`: `export default BaseLintConfig.create({ jsPlugins, rules, overrides })` (`core-worker` and `examples/browser-bff` hold their browser-purity rows this way).
- `prefer-nullish-coalescing` is strict in every preset except for a string left side: the base passes `ignorePrimitives: { string: true }`, because `value?.trim() || fallback` is mostly an intentional empty-string fallback and `??` keeps `''` (issue #1040). Objects, numbers, booleans and bigints still report. A project that wants number too writes `[lint.rules]` `"typescript/prefer-nullish-coalescing" = ["error", { ignorePrimitives = { string = true, number = true } }]` (the old `lenientFallback` option is gone). The rule fires only on a nullable left side, so a probe needs `name?: string`.
- Unused disable directives are not reported. `oxlint-disable` and `eslint-disable` comments both work. The semantic errors of the typescript-eslint parser (a duplicate declaration, say) are not reported by `bun lint`, and `bun check` covers only the files a tsconfig includes, so a `.js` or `.mjs` file outside one has neither.
- The format is the `[fmt]` table of `fmt.toml`: `printWidth = 100`, `singleQuote = true`, `arrowParens = "always"`, `flavor = "oxfmt"`. Bun's defaults give `tabWidth` 2, `trailingComma` `"all"`, `semi`, `bracketSpacing`. `flavor = "oxfmt"` keeps oxfmt's output once `oxfmt` is not in `package.json`. `[fmt]` has no rules of its own. `bun fmt` also sorts every `package.json`; `FORMAT_GLOB` and the make globs are `**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}` (no Markdown). Generated files go in `ignorePatterns` of `fmt.toml` (the examples list drizzle-kit's `migration/meta/**`). `npm version`, `bun add`, `bun update` and `bun remove` leave a sorted manifest sorted.
- `oxfmtConfigs`, `browserOxfmtConfigs`, `prettierConfigs` and the `./formatters` subpath were removed (2026-10-23, breaking). One style serves backend and frontend.

### Rule classes

`linters/rules/` holds one class per rule: `NamingConventionRule`, `EqeqeqRule`, `NoUnusedVarsRule`, `SwitchCaseBracesRule`, `NoRestrictedImportsRule`, `PreferNullishCoalescingRule`. Each has `static readonly NAME` and `static build(opts)`, which returns a rule entry. A `_name` variable (an omitted value, `{ page: _page, ...rest }`) passes both `NamingConventionRule` (underscore allowed, case still checked) and `NoUnusedVarsRule` (`varsIgnorePattern: ^_` by default). The types `TLintSeverity`, `TLintRuleEntry`, `TNamingSelector` and `IRestrictedImportPath` are exported too.

```typescript
rules: { [EqeqeqRule.NAME]: EqeqeqRule.build({ mode: 'always' }) }
NamingConventionRule.build({ extraSelectors: [/* ... */] })
NoRestrictedImportsRule.build({ extraPaths: [/* ... */] })
```

Some classes carry defaults (`NamingConventionRule.SELECTORS`, `NoRestrictedImportsRule.PATHS`).

### Browser and React tiers

There are three tiers. The backend tier is `BaseLintConfig` and `tsconfig.common.json`. The browser tier is for browser code without React. The React tier builds on the browser tier. ARDOR asked for the browser tier because it repeated the same overrides in every project (issue #163).

| Tool | Browser | React |
|---|---|---|
| lint | `BrowserLintConfig.create()` (`linters/browser.ts`): the base preset plus `NoRestrictedPropertiesRule` in the top-level `rules` | `ReactLintConfig.create()`, built on the browser preset |
| tsconfig | `tsconfig.browser.json`: extends the **base**, not `common`; `module: ESNext`, `moduleResolution: bundler`, lib `ES2025` + `DOM` + `DOM.Iterable`, `types: []` | `tsconfig.react.json`: the browser config plus `jsx: react-jsx` |

The backend presets did not change. `types: []` keeps Bun's globals out of a browser `dist`. Since 2026-10-24 one format serves backend and frontend: `arrowParens = "always"` (`(x) => x`), a choice the maintainer made.

Moving the ban into the browser tier changed the React preset in one way. The ban used to sit in an override limited to `js/jsx/ts/tsx/mts/cts`. It is now in the top-level `rules`, so it covers every file, `.mjs` and `.cjs` included. Every other rule is identical: 147 keys, checked by diffing against the 0.3.0 config.

### React preset

Every lint preset (backend, browser and React) lives here, and ARDOR consumes them. `ReactLintConfig.create()` is `BrowserLintConfig.create()` plus three groups of rules: the `react` / `jsx-a11y` rules, the hooks rules, and `consistent-type-imports`. `react/no-deprecated` is left out, because oxlint lacks it. The browser preset supplies the `crypto.randomUUID` ban, because that method is undefined outside a secure context. Nothing in the base is relaxed for a UI (decided 2026-10-16: frontend code meets the backend's standard - no floating promise, no `void`) and `exhaustive-deps` is an error. The values match what ARDOR measured for its strict variant. The React preset adds the PascalCase function selector for `.jsx` / `.tsx` files to the naming convention. The secure-context ban is `no-restricted-properties`.

## House rules

`houseEslintPlugin` (namespace `@venizia`, `linters/house/plugin.ts`, shipped as `@venizia/dev-configs/linters/house-plugin`) carries what the native rules do not express; `bun lint` loads it as a JS plugin. One class per rule in `linters/house/`, each with `NAME`, `RULE` (an `ILintRule` made by `LintRule.define`) and `build()`. `HouseRuleSet` (`house/rule-sets.ts`) lists which rule is on in which preset and which files it skips; the tables below say `base` and `react` for the two presets (browser = base).

| Rule | In | Notes |
|---|---|---|
| `max-params-own` | base, react | At most 5 positional parameters on a function we write |
| `no-call-in-loop-head` | both | `error`: the head of a `for...of` / `for...in` is a name, not a call; no fix |
| `max-depth` | both | ESLint core, `error` at 3 |
| `@venizia/arrow-body-style` | both | `error`: an arrow takes a block and an explicit `return`; `--fix` copies the body verbatim (replaces built-in `arrow-body-style`) |
| `no-new-error` | both | `getError`, never `new Error` / `Error()`; off in tests |
| `typed-route-context` | both | `error`, tests too, syntax only: wide `IAuthRouteConfig` annotation on an object literal; `valid<T>()` on a `TContextOf` param or an unannotated `defineRoute`/`bindRoute` handler; decorator vs `TContextOf` mismatch; same-class forward to another route |
| `prefer-http-method` | both; off in tests | a verb string under `method`/`verb`/`httpMethod` in a route config or request object, or assigned to such a variable, is `HTTP.Methods.X`; fix for the exact lowercase value, and for an uppercase one only where the framework reads it (a route config; an object with `url`/`path`/`paths`/`baseURL` passed to `.execute`/`.send`/`.request`, or the `params` of a `.send` with a `resource`, both only in a file importing no other HTTP client; never an object written into a `fetch` or `new Request` call). Syntax only: `require`, `import()`, a package sub-path and a client socket's `send` are not recognised; needs an `@venizia/ignis*` dependency; option `source` (`null` = no fix) |
| `zod-schema-convention` | both | zod schema const PascalCase + `Schema`; inferred type `TX`/`XType` (+ `Input`/`Output`); `z.object().strict()` (fix, `strictCall`) and `.passthrough()` (`noPassthrough`, only on a schema the file proves is zod's, not on an imported one) reported everywhere; `strictPaths`, `noAnyPaths` and `noCoercePaths` off until listed; schema found per file: zod imports, local schema consts, imported `*Schema`/`*_SCHEMA` through extend/pick/omit/partial/required/merge/array/safeExtend; options `schemaName`, `typeName`, `ignoreTests`, `ignore`. a number after the suffix stays with the name (`lateOrderSchema2` is `LateOrder2Schema`, its type `TLateOrder2`) |
| `NamingConventionRule` (type names) | both | a type alias starts with `T` or ends with `Type`, and an interface starts with `I`; `ValueOptional`, `ValueOptionalExcept` and `PGliteCRUDRepository` (a type that shares its name with a class value) keep their names, and so do the interfaces `declare module` adds to (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`), listed by name because the rule cannot see where an interface is declared. Another name passes through an `extraSelectors` entry with a `filter` and `format: null` |
| `prefer-tnullable` | both | `X \| null \| undefined` is `TNullable<X>`; fixer adds the import; option `source` (`null` = no fix); the `TNullable` definition itself is skipped |
| `prefer-shared-value-types` | both; off in tests | `X \| Promise<X>` is `TValueOrPromise<X>` and `X \| (() => X)` is `TValueOrResolver<X>`; no fixer; the `TValueOr...` aliases themselves are skipped |
| `no-unit-suffixed-quantity` | both; off in tests | V-C09-005: a `number` (or `number[]`, `readonly number[]`, or an unannotated numeric literal member) of an exported type or non-private class member named `ms`, `*Ms`, `*Seconds`, `*Minutes`, `*Hours`, `*Days`, `*Bytes`, a `*_MS`-style constant, or a time word (`timeout`, `delay`, `interval`, `ttl`, `maxAge`, `expiresIn`, `duration`, `lifetime`, `cooldown`, `window`...) is `IDuration` or `ISize`, named without the unit. Points in time (`offset*`, `atEpoch*`, `*EpochSec`, `expireAt`) pass; the `allowed` option replaces that pattern. Bare `seconds`, `minutes` and `days` are not caught: they are the parts of a calendar duration |
| `static-execution-reason` | both; off in tests | the `reason` of `Execution.run({ mode: ExecutionModes.SYSTEM })` is a literal, a template without expressions, a same-file `const` or `static readonly` field, not blank; syntax only |
| `restrict-execution-call-sites` | neither (an app turns it on) | `Execution.run` only in `allow` globs; `isRoot`, `ExecutionFrames.run`/`root` only in `allowRoot`; unreadable options and an unreadable computed method name count as root |
| `prefer-execution-sleep` | both; off in tests | the exact `new Promise(r => setTimeout(r, n))` shape is `Execution.sleep({ duration: { value: n, unit: DurationUnits.MILLISECOND } })`; fixer adds the `Execution` import and needs `DurationUnits` already imported (else report only); option `source` |
| `no-shadow-framework-type` | both; off in tests | a type alias or interface named like a type exported by a `@venizia/*` dependency (names read from the installed `.d.ts`, memoized per package); message only; options `allow`, `minLength` (4); the package's own declarations are skipped. Kernel allows its `TInjectOptions` wrapper |
| `prefer-framework-api` | base and react (all source, tests exempt) | rows anywhere in a file (`FrameworkAPIPatterns.TABLE` + option `extra`): `application-error-instanceof`, `env-boolean-comparison` (`AppEnvs.get(X) === 'true'`), `env-read-conversion` (`Number` / `parseInt` / `parseFloat` / `Parser.toNumber` / `Parser.toInteger` around an env read, `AppEnvs.get(X) ?? 'literal'`, or `` `${AppEnvs.get(X) ?? ''}` ``; a computed fallback passes; a blank value now gives the default instead of `''`), `process-env` (only reads of `APP_ENV_*` names; `AppEnvs` drops other keys and snapshots `process.env` at import) (all need an `@venizia/ignis*` dependency, skipped in the owning package), `promise-race-timeout` (`Promise.race` with a `setTimeout` inside the call; a timer built in a variable first is not seen), `parse-number` (`parseInt` / `parseFloat`, bare or on `Number`, with no radix or radix 10; any other radix passes; a parse of an env read is `env-read-conversion`'s), `raw-fetch`, `abort-signal-any`, `http-status-literal` (a 100-599 number as `status` / `statusCode` or in `.status(...)`; `ignis-filter` switches it off, it cannot import `HTTP`) (these five skipped in `@venizia/ignis-helpers`, which writes the APIs), `web-storage` (needs `@venizia/ardor*`; a member of it), `localhost-url` (only as a fallback; skipped in `vite.config.*` and `.configs/builders/**`); match types of an `extra` row: `path`, `member`, `selector`, `literal`, `import`. Hook rows only with option `hooks` (not `false`; base sets `false`) and not in `@venizia/ardor-react` itself (nearest `package.json` name): a browser API ardor-react wraps (matchMedia, innerWidth/innerHeight, window resize listener, ResizeObserver, IntersectionObserver, navigator.onLine, online/offline, visibilityState, visibilitychange, beforeunload, clipboard.writeText, confirm) names its hook; rows are `BrowserAPIPatterns.TABLE`; option `ignore` (ids); a name the file binds itself is skipped; reported only in a component (PascalCase + JSX) or a hook (`useX`), reads not inside an event handler, subscriptions even there; listeners only on window/document/self/globalThis |
| `no-parent-import` | no preset; a project turns it on, `warn` | `../` import; fixer writes `#src/...` only when the nearest `package.json` maps `#src/*` and the target is inside that folder. Enable: `{ files: ['**/*.{ts,tsx,mts,cts}'], rules: { '@venizia/no-parent-import': 'warn' } }` |
| `no-leaked-render` | react only, `.jsx`/`.tsx` | `cond && <X />` draws `0`; fixer writes `cond ? <X /> : null` |
| `const-class-values` | both, `warn` | V-C-08: a string-literal union in an exported declaration (alias, interface member, generic constraint, parameter or return type); skips `Pick`/`Omit`/`Extract`/`Exclude`/`Record` arguments and mapped-type keys; off in tests. `namePattern` narrows it to exported aliases with a matching name |
| `typescript/consistent-type-assertions` | both, `error`, `assertionStyle: never` | V-C-10: `as X` errors, `as const` and `satisfies` do not; off in tests |

### The padding rules

Two house rules own the blank-line padding, ports of `@stylistic/padding-line-between-statements` and `@stylistic/lines-between-class-members` (MIT; the notice is in `LICENSE.md`) with the options of the house fixed in: `@venizia/padding-line-between-statements` (a blank line after `import` except between two, before `return`, after and before `block-like`, and `any` between `case`/`default`; the last match wins; a labelled statement is read through its label) and `@venizia/lines-between-class-members` (`always`, `exceptAfterSingleLine`, `exceptAfterOverload`). Both are in base and react, fixable, and pinned against `@stylistic` 6.1.0 by `padding-stylistic-cases.test.ts` (17 sources with the lines reported and the fixed text written out, so the plugin need not stay installed). `@stylistic/eslint-plugin` is no longer a dependency of anything.

### The async style rules

Seven more rules, all at `error`, apply to test files too. The five async rules are in base and react (`HouseRuleSet.base()`); the two hook rules are in react only. `asyncStyleConfigs`, `reactAsyncStyleConfigs` and `asyncRuleConfigs` are gone, with no alias: a project points `lint.toml` at a preset and has them. The convention behind them is [async style](/conventions/async-style.md).

| Rule | In | Notes |
|---|---|---|
| `no-inline-await` | both | `await` only as a whole statement or as the whole initializer of a declaration; `return g(await f())` is the same report. The fixer hoists the `await` into a `const result = ...` in front of the statement, only when nothing that does more than read a value runs before it and it is not in a branch, a loop test, an unbraced `if` or an arrow expression body |
| `no-return-await` | both | `return await f()` becomes `return f()`; inside `try`, `catch` or `finally` it becomes `const result = await f(); return result;`. It stands beside `typescript/return-await`, which asks for an `await` only when a promise is returned inside a `try` |
| `no-await-new-chain` | both | an `await` whose operand (after `as`, `satisfies`, `!`, an optional chain) is a call of a method on a `new` instance, directly or through a chain of calls and member reads: `await new Runner(o).run()`, `await new Response(b).text()`, `await new SignJWT(c).setIssuer(i).sign(k)`. Not reported: `await new Promise(...)` (and a `.then` of it, which is `no-await-promise-chain`'s), `await new X().prop`, a declared instance. The fixer declares the receiver of the last call in a `const` named after the class in front of the statement, when the `await` is the whole statement or the whole initializer of a one-declarator declaration, or when nothing that does more than read a value runs before it. Oxlint 1.89 has no `no-restricted-syntax`, but loads JS plugins, so the same rule could run there; the repository enforces it through ESLint like the other house rules |
| `no-async-hook-callback` | react | an async arrow or function expression passed to any `use[A-Z]*` call (`React.useX` too): as the argument, as the value of a property of an object literal argument (`useMutation({ mutationFn: async () => {} })`, an async method too) or as an element of an array literal; report only. What a sync callback builds inside is not an argument and is not reported |
| `effect-cleanup-consistency` | react | the callback of `useEffect`, `useLayoutEffect`, `useInsertionEffect` returns nothing on every path or a cleanup on every path; uses ESLint code paths |
| `no-await-promise-chain` | both | an `await` whose operand (after `!`, `as`, `satisfies`, an optional chain) is a call of `.then`, `.catch` or `.finally`, `['then']` too; one report per `await`. The fixer covers only `const\|let x = await f().catch(() => <value>)` and writes `let x; try { x = await f(); } catch (error) { x = <value>; }`; the conditions are in [async style](/conventions/async-style.md#await-or-chain-never-both) |
| `blank-line-between-declarations` | both | two top-level statements with no blank line between them (imports, re-exports, directives and overloads exempt); the fix adds the line |
| `no-typed-request-json` | both | `req.json<T>()` and `context.req.json<T>()` with a type argument; use `valid('json')` or validate with zod; report only |
| `no-silent-catch` | both | a `.catch` handler or a `catch` block that is empty, comment-only, or only returns or assigns a constant without reading the error; report only. Not `no-empty`: that one passes a comment-only block and never sees `.catch(() => null)` |

`promise-chain-support.ts` (`PromiseChainSupport`) holds what the last two share: the chain-call test, what a constant is, what a silent block is.

`devz codemod` is removed in 0.5.2 and exits 1 with a message pointing to `@venizia/dev-configs` 0.5.1. The last version that ships the codemods is 0.5.1.

Checked against a downstream project's copies (2026-10-18): `max-params-own` gave the same hits on a 6-case snippet and on that project's frontend; `no-leaked-render` gave the same 48 hits and the same fixed output on 3755 `.tsx` files; `no-new-error` differs only in also catching a bare `Error('x')` call. that project's `pascal-case-tsx` was not taken: IGNIS and ARDOR name `.tsx` files in kebab-case (`about.page.tsx`, `product-list.tsx`), so PascalCase is that project's own rule.

`ReactLintConfig` runs 15 `jsx-a11y` rules: the nine basics plus `anchor-is-valid`, `click-events-have-key-events`, `heading-has-content`, `label-has-associated-control`, `no-noninteractive-element-interactions`, `no-static-element-interactions`.

`typescript/no-deprecated` (type-aware, a downstream project turns it on) is not in the base: `core-server` uses `SpawnOptions`, deprecated on purpose, and would fail lint.

### consistent-type-imports and decorated parameters

oxlint 1.88 ignores decorator metadata (its schema says "except when referenced by decorator metadata", but a decorated constructor parameter, property or method parameter is flagged all the same, and `--fix` writes `import { type X }`). There is no rule option. tsc then emits `Function` (`Object` under Bun) for that `design:paramtypes` entry. That is accepted: IGNIS never injects by the entry (`@inject` names a key, `@repository` skips `Object` and `Function`), so the preset keeps `fixStyle: 'inline-type-imports'` and `disallowTypeAnnotations: false`. typescript-eslint's rule does honour it when `emitDecoratorMetadata` + `experimentalDecorators` are in `parserOptions` (measured: decorated class clean, undecorated flagged), which is the way out for code that reads the paramtypes.

## What still needs ESLint

`bun lint` replaced ESLint for linting, and rule tests run through `bun lint` fixtures. `eslint` stays an optional peer for the ESLint rule API types that the house rule classes implement as a JS plugin; `typescript-eslint` is no longer a peer or dependency.

## Per-project `.configs/` folder

Every project (each package, `docs/wiki`, each example) splits `.configs/` by job:

| File | Content |
|---|---|
| `linters/lint.toml` | Only `[lint]`: `config` (the project's `.configs/linters/oxlint.config.ts`), `ignorePatterns`, `plugins`, `[lint.rules]`, `[[lint.overrides]]` |
| `linters/oxlint.config.ts` | `BaseLintConfig.create()` (or the browser or React class), and `create({ jsPlugins, rules, overrides })` for a rule that adds to a list (`core-worker`, `filter`, `examples/browser-bff`) |
| `formatters/fmt.toml` | Only `[fmt]`; the repository keeps one at the root (`.configs/formatters/fmt.toml`) and every `make` call passes it, a standalone project (the presets, the examples) has its own |
| `builders/tsconfig.*.json` | Every tsconfig but the root `tsconfig.json`: a built package's build program, or the app/node/test projects a solution `tsconfig.json` references; a Vite app also keeps `builders/vite.config.mts` |

No tool finds `.configs/` on its own, so every call passes `--config`: the `lint`, `lint:fix` and `fmt` scripts of an app (`bun --config=.configs/linters/lint.toml lint --no-script`; `lint` adds `--max-warnings=0`, `lint:fix` adds `--fix`) and the `BUN_LINT` and `BUN_FMT` variables of `make/project.mk` (names in `make/lint-names.mk`). See [build system](/process/build-system.md) for the commands.

## TypeScript - the critical setting

`tsconfig.base.json` sets `experimentalDecorators: true` and `emitDecoratorMetadata: true`. These two flags are not stylistic - they are load-bearing for the entire DI system. `@inject` and `@injectable` rely on `reflect-metadata` receiving constructor parameter type metadata that only `emitDecoratorMetadata` causes `tsc` to emit; without it, the DI container silently receives no parameter metadata at all; there is no compiler error, just an empty metadata array, and `@inject` stops working with no diagnostic pointing at the cause. `useDefineForClassFields: false` is required alongside them, since the default `true` setting breaks decorator-driven property initialization.

Other base settings worth knowing: `target: ES2025`, `module: esnext` with `moduleResolution: bundler` and `noUncheckedSideEffectImports: false`, `strict: true` with `noImplicitAny: true` and `useUnknownInCatchVariables: true`, `strictPropertyInitialization: false` (a DI-injected property has no initializer) (off, TypeScript stops inferring callback parameters on a union of array types and editors flag them as `any`), and `noEmitOnError: true` - a single type error in a package's build empties its `dist/` rather than emitting best-effort output, which matters because `dist/` is gitignored.

`tsconfig.common.json` is the consumer-facing simplification: it extends `tsconfig.base.json` and repeats `module: esnext` / `moduleResolution: bundler` (it was `nodenext` until 0.4.4: under `nodenext` a package whose `type` is unset is CommonJS and resolves drizzle's `.d.cts`, while IGNIS's ESM-only types resolve `.d.ts`, so every drizzle type is a second, incompatible declaration; `bundler` reads every import through the `import` condition). `packages/dev-configs/tsconfig.json` pins `nodenext` itself: Node loads its lint presets, so its own emit must stay CommonJS, and any package that emits CommonJS from these presets must do the same. The side-effect import check is off because TypeScript 6 would otherwise fail `import 'dotenv-flow/config'`.

Bun ignores an `extends` that names a package (`@venizia/dev-configs/...`), even one level deep, so none of these options reach `bun run` or `bun test`; `tsc` follows the chain and stays green. Every `tsconfig.json` Bun runs therefore restates `experimentalDecorators: true` and `useDefineForClassFields: false` - see [gotchas](/conventions/gotchas.md). Flattening the presets would not help: the package-specifier form is skipped outright. Decided 2026-10-16 (issue #167): fix it in the docs and the repo's own tsconfigs, keep the presets as they are.

## Gotcha: changes here are monorepo-wide

Because every package extends these configs directly, a change to `tsconfig.base.json` or to a preset (`BaseLintConfig`) affects every package's build and lint output simultaneously. There is no per-package override mechanism beyond what each package's own `tsconfig.json` and `.configs/linters/lint.toml` layer on top.

## Shared checks (`devz check`, `./checks`)

`devz check purity --claims <file> [package] [--json]` is the browser-purity gate, run from the IGNIS repo by `make purity`. The engine lives in `src/checks/purity/` (`probe.ts` bundles an entry with `bun build --target=browser` and reads the metafile; `manifest.ts` derives one row per runtime condition of each claimed package's `exports` map and guards stale claims, stale waivers and workspace `external`s; `run.ts` prints the report and the `--json` verdict). A repository supplies only a module that exports `PURITY_CLAIMS` and optionally `PURITY_OPTIONS` (`esmEntryPrefix`). The scratch file goes to `<cwd>/.agents/local/tmp`, and an entry whose bundle reaches `@venizia/dev-configs` fails. `devz check catalog [--glob]... [--pinned]... [--preset-prefix]`, `devz check module-cycles <dir> [--max]` and `devz check split-report [--dist] [folder...]` are the other checks (`catalog.ts`, `module-cycles.ts`, `split-report.ts`). `devz check test-controls <registry.json>` is the registry of positive-control tests (`test-controls.ts`, `scripts/checks/controls.json`, `make controls-check`, see [Testing](/process/testing.md)). `./checks` exports the engine functions; it is Bun-only and must never be reached from a browser entry (`probe.ts` enforces that). Its test fixtures are deliberately impure and are excluded from the package's lint and typecheck.

## Related

- [Build system](/process/build-system.md)
- [Coding style](/conventions/coding-style.md)
- [inversion](/packages/inversion.md)
- [Monorepo layout](/overview/monorepo-layout.md)
