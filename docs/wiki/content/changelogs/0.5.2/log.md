---
title: 0.5.2
version: 0.5.2
packages: ['@venizia/ignis-worker', '@venizia/ignis', '@venizia/ignis-kernel', '@venizia/ignis-helpers', '@venizia/dev-configs', '@venizia/ignis-boot', '@venizia/ignis-connectors', '@venizia/ignis-filter', '@venizia/ignis-inversion']
summary: "IGNIS 0.5.2 moves to TypeScript 7, removes devz codemod, and adds two house lint rules."
highlights:
  - "TypeScript 7 (^7.1.2) is the supported TypeScript version"
  - "devz codemod is removed; upgrade from 0.5.0 through 0.5.1 first"
  - "New house lint rules @venizia/arrow-body-style and @venizia/react-import-first"
  - "Type assertions (consistent-type-assertions) are now an error in the house preset"
  - "OpenAPISchema.idParams({ idType: 'number' }) coerces string path parameters"
---

IGNIS 0.5.2 moves all packages and presets to TypeScript 7, removes `devz codemod`, and adds two house lint rules (`@venizia/arrow-body-style` and `@venizia/react-import-first`). An app on 0.5.0 goes to 0.5.1 first and runs the codemods there; 0.5.2 has none. Remove `--rule=arrow-body-style:off` from your lint scripts only after `@venizia/dev-configs` is on 0.5.2, because the built-in rule on 0.5.1 still needs it.

## Breaking

- **TypeScript 7 is supported from 0.5.2** `typescript-7` (`@venizia/ignis-worker`, `@venizia/ignis`, `@venizia/ignis-kernel`, `@venizia/ignis-helpers`, `@venizia/dev-configs`, `@venizia/ignis-boot`, `@venizia/ignis-connectors`, `@venizia/ignis-filter`, `@venizia/ignis-inversion`): all packages and presets now target TypeScript 7 (`^7.1.2`), and new apps scaffolded from presets get `^7.1.2`. `typescript-eslint` does not run on TypeScript 7, and code that uses `import ts from 'typescript'` for the compiler API stops working. Raise `typescript` to `^7.1.2` with 0.5.2, drop `typescript-eslint`, and move compiler-API code to `oxc-parser` for syntax reads or `typescript/async` for type queries.
- **`devz codemod` is removed** `devz-codemod-removed` (`@venizia/dev-configs`): `devz codemod` no longer ships in 0.5.2. Running `devz codemod` prints `devz codemod: removed in 0.5.2; run the codemods from @venizia/dev-configs 0.5.1.` and exits 1. Run any codemod you still need on `@venizia/dev-configs` 0.5.1 before upgrading to 0.5.2. `devz clean` is unchanged.
- **`@venizia/arrow-body-style` replaces the built-in `arrow-body-style` rule** `arrow-body-style-house-rule` (`@venizia/dev-configs`): the new house rule reports the same expression-body arrows as before, and exports `ArrowBodyStyleRule` from `@venizia/dev-configs` and `@venizia/dev-configs/linters`. Its fixer copies the body verbatim, so `() => ({ id }) as X` keeps casts, `satisfies`, parentheses, and comments instead of dropping them. Remove `--rule=arrow-body-style:off` from your `lint:fix` script after upgrading to 0.5.2, and update any `arrow-body-style` rule override or disable comment to `@venizia/arrow-body-style`.
- **The cast rule `typescript/consistent-type-assertions` is now an error** `cast-rule-error` (`@venizia/dev-configs`): `x as T`, `as any`, and `as unknown as X` now fail `bun lint` as an error instead of a warning. `as const` and `satisfies` still pass, and test files stay exempt. The house lint script already failed on warnings because it passes `--max-warnings=0`, so nothing new fails there. Apps that lint without `--max-warnings=0` now see an error and a non-zero exit. Remove the cast, or lower the rule in `.configs/linters/lint.toml` or `oxlint.config.ts` (see the migration block).

## Added

- **New React lint rule `@venizia/react-import-first`** `react-import-first` (`@venizia/dev-configs`): enabled in the React preset and exported as `ReactImportFirstRule` from `@venizia/dev-configs` and `@venizia/dev-configs/linters`. In any file that imports React, `import React` (or `import * as React`) must be the first statement after directives, with a blank line after the last consecutive `react` import. Run `bun lint --fix` to move it; a type import above React with no blank line below needs two `--fix` runs. The fixer leaves the file unchanged and reports only when a comment sits above the first statement or above React, when React's line has a trailing comment or shares a line, or when a side-effect import sits between them (test files skip leading side-effect imports only); fix those files by hand.

## Changed

- **`@venizia/typed-route-context` reports hand-typed `TRouteContext` on decorated methods** `typed-route-context-hand-typed` (`@venizia/dev-configs`, `@venizia/ignis`): a decorated route handler whose context is typed `TRouteContext` by hand now reports that you should type it as `TContextOf<typeof X>`. A method with multiple route decorators is evaluated across all of its decorators, so an inline config beside a named config is no longer misreported. Type decorated route handlers as `TContextOf<typeof RouteConfigs.PING>` (as the health-check ping handler now does), so `context.req.valid('json')` needs no type argument.
- **`@venizia/dev-configs` drops `typescript` and `typescript-eslint` peer dependencies** `dev-configs-oxc-parser` (`@venizia/dev-configs`): rules that inspect framework `.d.ts` files now parse with `oxc-parser` (a runtime dependency) instead of loading TypeScript. `eslint` stays an optional peer. If the parser cannot load or a `.d.ts` file does not parse, the rule reports a finding once per package instead of staying silent. You may remove `typescript` and `typescript-eslint` entries installed only for `@venizia/dev-configs`.
- **`Retry.isTimeout` recognizes `Execution.withTimeout` errors** `execution-with-timeout-timeout-marker` (`@venizia/ignis-helpers`): `Retry.isTimeout(error)` now returns `true` for timeout errors from `Execution.withTimeout`, not only for per-attempt timeouts from `Retry.run`. The error carries `Symbol.for('@venizia/ignis-helpers:retry-timeout')`. Code that matched timeout error messages by text can switch to `Retry.isTimeout`.

## Fixed

- **`OpenAPISchema.idParams({ idType: 'number' })` coerces string path parameters** `id-params-coercion` (`@venizia/ignis-kernel`): path parameters arrive as strings, so `/accounts/7` now validates cleanly. The schema type is now `ZodCoercedNumber<unknown>` (input type `unknown`), matching the generated CRUD routes, where `''` and `' '` coerce to `0`, `'0x10'` to `16`, and `'1.5'` to `1.5`. Widen any annotation that typed this schema as `ZodNumber`, and remove local `z.coerce.number()` copies if you had one.
- **`AesEngine` refuses `SharedArrayBuffer`-backed bytes with a clear error** `aes-engine-shared-buffer` (`@venizia/ignis-helpers`): passing a `plain`, `cipherText`, `key`, or `iv` view backed by a `SharedArrayBuffer` (including across realms) now throws `<name> must not be backed by a SharedArrayBuffer` instead of failing inside Web Crypto. Views backed by a cross-realm `ArrayBuffer` continue to work. Copy shared bytes into a normal `Uint8Array` before calling `AesEngine`.
