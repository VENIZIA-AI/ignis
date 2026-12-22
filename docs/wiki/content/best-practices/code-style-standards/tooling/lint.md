# Lint and format

Check code with `bun lint` and format it with `bun fmt`; both are part of Bun 1.5 or newer. `@venizia/dev-configs` supplies the IGNIS presets and house rules, and the [tooling page](../tooling) lists the files and scripts that set them up.

## Running lint and format

| Command | What it does |
|---|---|
| `bun lint` | Checks the project |
| `bun lint --fix` | Fixes what has a fix |
| `bun lint src/a.ts src/b.tsx` | Checks only those files |
| `bun lint --staged` | Checks the staged files, for a pre-commit hook |
| `bun fmt --check` | Checks the format of the whole project |
| `bun fmt` | Formats the project |
| `bun fmt src/a.ts` | Formats only that file |

A bare `bun lint` runs the `lint` script of the `package.json`, and that script passes `lint.toml`. Without the script, Bun would lint with its own defaults and none of our rules. The same holds for `bun fmt`. `bun lint` exits 1 on an error; the `lint` script also passes `--max-warnings=0`, so a warning fails it too (`lint:fix` does not). When a listed file is ignored, or no file matches, `bun lint` fails with "No files found": add `--no-error-on-unmatched-pattern` in a hook.

`--config` goes before the command: `bun --config=<file> lint`, never after it. A `config` file that does not exist stops the run with exit 2; there is no fallback to the defaults.

## Choosing a preset

`config` points at your `oxlint.config.ts`, which exports one of three presets of `@venizia/dev-configs/linters`:

| Project | `oxlint.config.ts` exports |
|---|---|
| Backend, library, tooling | `BaseLintConfig.create()` |
| Browser code without React | `BrowserLintConfig.create()` |
| React app | `ReactLintConfig.create()` |

The import resolves like any other package import, so a hoisted monorepo (one `node_modules` at the root) needs no relative path.

## The rules of the base preset

The base preset is the ported ESLint and typescript-eslint rules; the type-aware rules (`no-floating-promises`, `await-thenable`, `return-await`, `prefer-nullish-coalescing`, which allows `||` on a string), which run with nothing extra installed and no flag; and these, all errors: `curly: all`, `unicorn/switch-case-braces`, `func-style` (expressions, so a function that needs overloads is a static method of a class), `no-console`, `default-case`, `max-depth` 3, `@venizia/arrow-body-style`, `typescript/consistent-type-imports` (a type is imported with `import type`, which Bun needs when it runs a decorated class) and the naming convention. `typescript/no-explicit-any` is off.

Three rules of the old ESLint preset are not ported: `prefer-optional-chain` (oxlint still has it in its nursery), `no-invalid-this` (`noImplicitThis` in the tsconfig preset covers it) and `n/prefer-node-protocol` (it is `unicorn/prefer-node-protocol` now).

| Rule | What it reports | Fix | Off in tests |
|---|---|---|---|
| `@venizia/blank-line-between-declarations` | Two module-level statements with no blank line between them | yes | |
| `@venizia/lines-between-class-members` | Two class members with no blank line between them, except after a one-line member | yes | |
| `@venizia/padding-line-between-statements` | A missing blank line after the imports, before a `return` that follows other statements and around block-like statements | yes | |
| `@venizia/max-params-own` | A function you write with more than 5 positional parameters: take one options object | | |
| `@venizia/no-call-in-loop-head` | A call in the head of a `for...of` or `for...in`: put the iterable in a `const` first | | |
| `@venizia/no-inline-await` | An `await` inside another expression: `await` stands alone or is the whole initializer | yes | |
| `@venizia/no-return-await` | `return await f()`: return the promise | yes | |
| `@venizia/no-await-new-chain` | `await new Runner().run()`: declare the instance first | yes | |
| `@venizia/no-await-promise-chain` | An `await` of `.then`, `.catch` or `.finally`: one expression uses one async style | yes | |
| `@venizia/no-silent-catch` | A `.catch` or `catch` that swallows the error and leaves no trace | | |
| `@venizia/prefer-promise-all` | Two awaited declarations in a row where the second does not use the first | | yes |
| `@venizia/no-new-error` | `new Error(...)`: throw through `getError` or an `ApplicationError` | | yes |
| `@venizia/no-typed-request-json` | `req.json<T>()`, a type nobody checked: use `valid('json')` or validate with zod | | |
| `@venizia/typed-route-context` | A route config declared `IAuthRouteConfig` instead of `satisfies`, `valid<T>()` on a typed context, a context typed from another route | | |
| `@venizia/prefer-tnullable` | `X \| null \| undefined`: write `TNullable<X>` | yes | |
| `@venizia/prefer-shared-value-types` | `X \| Promise<X>` and `X \| (() => X)`: write `TValueOrPromise<X>` and `TValueOrResolver<X>` | | yes |
| `@venizia/no-shadow-framework-type` | A type or interface named like a type the `@venizia/*` packages you depend on export | | yes |
| `@venizia/no-unit-suffixed-quantity` | A `number` in an exported type named `timeoutMs`, `maxBytes`, `ttlSeconds` or a bare `timeout`, `delay`, `interval`, `ttl`, `duration`: use `IDuration` or `ISize` | | yes |
| `@venizia/prefer-execution-sleep` | A hand-written `new Promise(resolve => setTimeout(resolve, ms))`: write `Execution.sleep({ duration })` | yes, when `DurationUnits` is imported as a value | yes |
| `@venizia/static-execution-reason` | The `reason` of a system `Execution.run` that is not a fixed, non-blank string | | yes |
| `@venizia/prefer-http-method` | A hand-written HTTP method (`method: 'get'`): write `HTTP.Methods.GET` | yes | yes |
| `@venizia/prefer-framework-api` | A hand-written version of something a framework API does (see its options) | | yes |
| `@venizia/const-class-values` | A union of string literals in an exported declaration: write a const class and `TConstValue` | | yes |
| `@venizia/zod-schema-convention` | A zod schema or inferred type named against the convention, `.strict()` instead of `z.strictObject`, `.passthrough()` | partly | |
| `typescript/consistent-type-assertions` | An `as X` cast (`as const` and `satisfies` pass) | | yes |

The rules above are `error`; two warn (see [Warnings fail the `lint` script](#warnings-fail-the-lint-script)). Two more exist and are off until you turn them on: `@venizia/restrict-execution-call-sites` and `@venizia/no-parent-import` (an import that climbs out of its folder is written `#src/...`; the fix needs a `package.json` that maps `#src/*`).

The naming convention (`typescript/naming-convention`) asks that a type alias starts with `T` or ends with `Type` and an interface starts with `I`. `ValueOptional`, `ValueOptionalExcept`, `PGliteCRUDRepository` and the interfaces `declare module` adds to (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`) keep their names.

`bun lint` fixes what the **Fix** column marks. `@venizia/blank-line-between-declarations` is an error with a fix, so the first `bun lint --fix` of a project can rewrite many files: commit that change on its own. `@venizia/no-unit-suffixed-quantity` and `@venizia/prefer-shared-value-types` have no fix. To defer them, switch them off:

```toml
# .configs/linters/lint.toml
[lint.rules]
"@venizia/no-unit-suffixed-quantity" = "off"
"@venizia/prefer-shared-value-types" = "off"
```

The async rules are explained in [async style](../async-style); the React preset adds [the hook rules](./frontend#the-react-tier).

### Blank-line padding

`@venizia/padding-line-between-statements`, `@venizia/lines-between-class-members` and `@venizia/blank-line-between-declarations` are `error`s with fixes. They are our own ports of the `@stylistic` rules with the house options fixed in. Block-like means `if`, `for`, `while`, `do`, `switch`, `try`, a bare block, and a declaration whose value ends in a block, such as `const f = () => { ... }`. An `else` or `catch` chain is one statement, so the padding never splits it. Between `case` and `default` clauses the padding is left as written, because a blank line between stacked labels makes `no-fallthrough` read the empty one as a fall-through.

### Options of the house rules

Set an option in `lint.toml` as `"@venizia/<rule>" = ["error", { option = value }]`, or pass it to the rule's `build()` inside `create()`. A TOML table has no `null`: where a rule takes `source: null`, `source = false` is its TOML spelling.

| Rule | Option | Default | Meaning |
|---|---|---|---|
| `max-params-own` | `max` | `5` | Positional parameters a function may take |
| `no-shadow-framework-type` | `allow` | none | Names that may stay |
| `no-shadow-framework-type` | `minLength` | `4` | A shorter name is never reported |
| `prefer-tnullable` | `source` | `@venizia/ignis-helpers/common` | Where `TNullable` is imported from; `false` turns the import, and the fix, off |
| `prefer-execution-sleep` | `source` | `@venizia/ignis-helpers/core` | Where `Execution` is imported from; `false` turns the import, and the fix, off |
| `prefer-http-method` | `source` | `@venizia/ignis-helpers/common` | Where `HTTP` is imported from; `null` (in a `.ts` config) turns the import, and the fix, off |
| `no-unit-suffixed-quantity` | `allowed` | `^(offset\|atEpoch\|expireAt)\|EpochSec$` | A regular expression for names that are points in time or counts |
| `prefer-framework-api` | `ignore` | none | Row ids to skip (listed below) |
| `prefer-framework-api` | `extra` | none | Your own rows |
| `const-class-values` | `namePattern` | every exported union | A regular expression: only exported type aliases whose name matches are checked, so a project adopts the rule one name at a time |
| `zod-schema-convention` | `schemaName`, `typeName` | `true` | The schema name and the inferred type name checks |
| `zod-schema-convention` | `strictCall`, `noPassthrough` | `true` | `.strict()` becomes `z.strictObject`; `.passthrough()` is refused |
| `zod-schema-convention` | `strictPaths`, `noAnyPaths`, `noCoercePaths` | none | Globs, from the working directory, of the files where an object schema must be strict, `z.any()` is refused and `z.coerce` is refused |
| `zod-schema-convention` | `ignoreTests` | `true` | Skips test files |
| `zod-schema-convention` | `ignore` | none | Names of consts and types the two name checks leave alone |
| `restrict-execution-call-sites` | `allow` | none | Globs of the files that may call `Execution.run` without `isRoot` |
| `restrict-execution-call-sites` | `allowRoot` | none | Globs of the files that may also open a root frame: `isRoot`, `ExecutionFrames.run`, `ExecutionFrames.root` |

### What the house rules leave alone

- `max-params-own`: an inline callback passed to a call or a JSX prop, a signature a declared type fixes, a constructor whose parameters are all decorated (`@inject`). The callback of a hook (`useCallback(...)`) does count.
- `no-call-in-loop-head`: a call inside a function written in the loop head.
- `const-class-values`: a declaration that is not exported, a union with a member that is not a string (`null` and `undefined` are ignored), the keys given to `Pick`, `Omit`, `Extract`, `Exclude` or `Record`, and the keys of a mapped type.
- `prefer-framework-api`: an assignment to a name of `process.env` and a `delete` of it, a `parseInt` with a radix other than 10, and `localhost-url` in `vite.config.*` and `.configs/builders/**`. Most rows apply only in a package that depends on `@venizia/ignis*` (`web-storage`: `@venizia/ardor*`), and none in the package that ships the API.
- `zod-schema-convention`: a schema the file does not prove to be zod's, such as an imported schema whose name does not end in `Schema`, `this.schema.extend(...)`, the result of a factory, or a schema held in an object.

`zod-schema-convention` reads one file at a time, without types. A schema of another library (yup, mongoose) that is imported under a name ending in `Schema` and derived with `.pick` or `.omit` is therefore reported: list it in `ignore`. A number after the suffix stays with the name: `lateOrderSchema2` becomes `LateOrder2Schema`.

An entry that sets options for `prefer-framework-api` replaces the preset's, so state `hooks` again: `hooks = false` leaves the browser rows out, as the backend and browser presets do; without it they are on.

The `prefer-framework-api` rows. Application code: `application-error-instanceof`, `process-env`, `env-boolean-comparison`, `env-read-conversion`, `web-storage`, `localhost-url`, `promise-race-timeout`, `parse-number`, `raw-fetch`, `abort-signal-any`, `http-status-literal`. Browser code, reported only inside a component or a hook: `match-media`, `window-size`, `window-resize`, `resize-observer`, `intersection-observer`, `online-status`, `online-listener`, `document-visibility`, `visibility-listener`, `before-unload`, `clipboard-write`, `confirm`. The browser rows are on only in the React preset.

### Tests

Test files (`**/__tests__/**`, `**/*.test.{ts,tsx,mts,cts}`, `**/*.spec.{ts,tsx,mts,cts}`) are exempt from the rules marked in the last column, and from the native `func-style`, `no-console` and `default-case`. `no-useless-escape` stays on in tests.

### Warnings fail the `lint` script

Two rules warn in every preset: `no-useless-escape` and `@venizia/const-class-values`. `typescript/consistent-type-assertions` (an explicit `as` cast) is an `error`. The `lint` script passes `--max-warnings=0`, so warnings fail it too; `lint:fix` does not.

A level you set in `[lint.rules]` replaces the preset's whole entry, so repeat the options, and add a test override when tests stay exempt:

```toml
# .configs/linters/lint.toml
[lint.rules]
"typescript/consistent-type-assertions" = ["warn", { assertionStyle = "never" }]

[[lint.overrides]]
files = ["**/__tests__/**", "**/*.test.{ts,tsx,mts,cts}", "**/*.spec.{ts,tsx,mts,cts}"]

[lint.overrides.rules]
"typescript/consistent-type-assertions" = "off"
```

## Customising

### Switch a rule on, off or to another level

```toml
# .configs/linters/lint.toml
[lint]
config = ".configs/linters/oxlint.config.ts"

[lint.rules]
"typescript/no-deprecated" = "error"   # turn a rule on
"no-console" = "off"                    # turn a preset rule off
"max-depth" = ["error", 4]   # change its options
```

### Leave a folder or a file out

```toml
[lint]
ignorePatterns = ["src/components/shadcn/**", "src/registry/*.generated.ts"]
```

`ignorePatterns` entries are paths of the project, written as they are (no `**/` in front). `bun fmt` has its own list: `ignorePatterns` in `fmt.toml`. A package built with the IGNIS `make/project.mk` can set `LINT_IGNORE` in its Makefile instead, which reaches both. `dist` and `node_modules` are skipped through `.gitignore`.

### Change the rules of one folder

```toml
[[lint.overrides]]
files = ["src/services/tests/**/*.ts"]

[lint.overrides.rules]
"@venizia/prefer-promise-all" = "off"
```

### Add a plugin of your own

```toml
[lint]
config = ".configs/linters/oxlint.config.ts"
plugins = ["./acme-plugin.mjs"]   # relative to the folder of lint.toml

[lint.rules]
"acme/no-foo" = "error"
```

Your plugin is added to the house plugin, not instead of it.

### Allow `||` on a number

`prefer-nullish-coalescing` reports `||` on a value that can be missing, because `||` also replaces a real `0` or `false`. On a string it is allowed: `name?.trim() || 'guest'` replaces an empty text on purpose. A project where `0` falls back on purpose too says so:

```toml
[lint.rules]
"typescript/prefer-nullish-coalescing" = ["error", { ignorePrimitives = { string = true, number = true } }]
```

### Add to a list: `create()`

A rule whose option is a list (restricted imports, restricted globals), or a list built in code, does not fit on a TOML line. Pass the list to `create()` in `.configs/linters/oxlint.config.ts`. A rule with simple options (`"max-depth" = ["error", 4]`) stays in `lint.toml`:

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

### Rule classes

A rule class holds the name of a rule (`NAME`) and `build(options)`, which returns the entry with the IGNIS defaults. Use it inside `create()` to change one option and keep the others. Every `build` also takes a `severity`, `'error'` when you leave it out. Each house rule has a class too, such as `MaxParamsOwnRule`.

| Class | Rule | Options of `build` (default) |
|---|---|---|
| `EqeqeqRule` | `eqeqeq` | `mode`: `'always'` or `'smart'` (`'smart'`) |
| `NoUnusedVarsRule` | `no-unused-vars` | `vars` (`'all'`), `args` (`'none'`), `ignoreRestSiblings` (`false`), `varsIgnorePattern` (`'^_'`) |
| `SwitchCaseBracesRule` | `unicorn/switch-case-braces` | `mode`: `'always'` or `'avoid'` (`'always'`) |
| `NoRestrictedImportsRule` | `no-restricted-imports` | `extraPaths`, `extraPatterns` (none), added to the ban on the whole of `lodash` |
| `NoRestrictedPropertiesRule` | `no-restricted-properties` | `extraProperties` (none), added to the ban on `crypto.randomUUID` |
| `PreferNullishCoalescingRule` | `typescript/prefer-nullish-coalescing` | `ignoreConditionalTests`, `ignoreMixedLogicalExpressions`, `ignoreTernaryTests`, `ignorePrimitives` (none set) |
| `NamingConventionRule` | `typescript/naming-convention` | `extraSelectors` (none). To let a name through, give a selector a `filter` and `format: null` |

`NoUnusedVarsRule` also takes `argsIgnorePattern`, `caughtErrorsIgnorePattern` and `destructuredArrayIgnorePattern`, none of them set.

The types come from the same entry: `TLintSeverity`, `TLintRuleEntry`, `ILintConfig`, `ILintOverride`, `ILintPresetOptions`, `TNamingSelector`, `IRestrictedImportPath`, `IRestrictedImportPattern` and `IRestrictedProperty`.

### Preset options and what TOML cannot say

`create()` has no option for these; spread its result and set `options` yourself, in your `oxlint.config.ts`:

```ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default { ...BaseLintConfig.create(), options: { typeAware: false } };
```

Bun reads that `options` object: with it, a floating promise is no longer reported; with the preset file alone it is. TOML has no `null`, so an option whose value is `null` (the `format` of the naming rule) is set in a `.ts` config file; `source = false` is the TOML spelling of `source: null` for `@venizia/prefer-tnullable` and `@venizia/prefer-execution-sleep`.

### Traps

- **A rule you set replaces the preset's whole entry for it, options included.** `"max-depth" = "warn"` drops the `3` and the rule stops reporting depth 4. Repeat the options.
- **A rule you set applies to test files too.** The preset switches several rules off in tests; your line wins over that. To keep tests exempt, add an `[[lint.overrides]]` with `files = ["**/__tests__/**"]` and the rule `"off"`.
- **Two bases for paths.** In `lint.toml`, `config`, `ignorePatterns` and `files` are relative to the project (the folder you run in); `plugins` is relative to the folder of `lint.toml`. Inside an `oxlint.config.ts`, globs are relative to that file's folder, so they start with `**/`.
- **Only `ignorePatterns` in `lint.toml` skips paths.** An `ignorePatterns` inside an `oxlint.config.ts` is not read, so the presets skip nothing themselves. Bun skips what `.gitignore` names (`node_modules`, `dist`); `build/`, `release/` and `*.d.ts` files are linted unless `.gitignore` covers them or `lint.toml` says `ignorePatterns = ["**/*.d.ts", "build/**", "release/**"]`. The app preset and every example start with `**/*.d.ts`.
- **The file name matters.** Bun reads `oxlint.config.ts` (or `.mts`, or `.oxlintrc.json`) as an oxlint config; any other name is read as an ESLint config and lints nothing. That is why the presets keep the name `oxlint.config.ts`.
- **`bun check` and `bun lint` do not cover everything.** A semantic error such as a duplicate declaration is the compiler's to report, and `bun check` reads only the files a tsconfig includes: a `.js` or `.mjs` file outside one has neither check.
- **Unused disable comments are not reported.** `// oxlint-disable-next-line rule` and `// eslint-disable-next-line rule` both work.

## Formatting with `bun fmt`

`bun fmt` reads the `[fmt]` table of `.configs/formatters/fmt.toml`; the `fmt` script passes it with `--config`. The table of a new project sets four keys. The same table serves a React app.

| Key | Set in a new project | Default | Meaning |
|---|---|---|---|
| `printWidth` | `100` | `80` | Maximum line length |
| `singleQuote` | `true` | `false` | `'string'` instead of `"string"` |
| `arrowParens` | `"always"` | `"always"` | `(x) => x` rather than `x => x` |
| `flavor` | `"oxfmt"` | Bun's own | Pins the formatter flavor IGNIS is formatted with |
| `ignorePatterns` | | none | Paths `bun fmt` skips, such as drizzle-kit's `migration/meta/**` |
| `sortPackageJson` | | `true` | Sorts the keys of a `package.json` |
| `sortTailwindcss` | | off | Sorts Tailwind classes, where `tailwindcss` is installed |

The rest follow Bun's defaults: `tabWidth` 2, `trailingComma` `"all"`, `semi` `true`, `bracketSpacing` `true`. On Bun 1.5.0 a long union type formatted the same with and without `flavor`.

**What it formats.** The code (`.ts`, `.tsx`, `.mts`, `.js`, `.mjs`) and every `.json`, `.jsonc`, `.yml`, `.yaml`, `.css`, `.html`, `.vue` and `.md` file. A file a tool generates and rewrites on its own, such as drizzle-kit's `migration/meta/*_snapshot.json`, goes in `ignorePatterns`; Markdown you do not want reformatted goes there too (`"**/*.md"`).

**`package.json` is sorted.** `bun fmt` sorts the keys of a `package.json` in the order `sort-package-json` uses (`name`, `version`, `description`, ..., `scripts`, `dependencies`, `devDependencies`, `peerDependencies`, ..., `engines`) and the names inside the dependency blocks. The order of `exports`, `scripts`, `files` and `publishConfig` is kept. `npm version`, `bun add`, `bun update` and `bun remove` keep a sorted file sorted. Set `sortPackageJson = false` to keep your own order.

**A monorepo** keeps one `fmt.toml` at its root, and a package without its own file passes it by a relative path: `bun --config=../../.configs/formatters/fmt.toml fmt --no-script`. A path that does not exist stops `bun fmt` with exit 2. The app preset ships its own `fmt.toml`, because an app must work at any depth. The shared file cannot skip a path of one package alone; pass it on the command line, with `../` for the package's depth: `--ignore-pattern 'src/generated/**'`.


## Editor

`bun lint` is the reference: what it reports is what CI reports. An editor extension is optional.

**VS Code**: install Oxc (`oxc.oxc-vscode`) and add to `.vscode/settings.json`:

```json
{
  "oxc.configPath": ".configs/linters/oxlint.config.ts",
  "oxc.typeAware": true,
  "typescript.preferences.importModuleSpecifier": "relative"
}
```

The extension reads `oxlint.config.ts`, not `lint.toml`: it shows the rules of the preset, not the rules, plugins and overrides your `lint.toml` adds. Trust `bun lint` over the editor. The path resolves against the folder VS Code opened, so open the project folder itself. The editor has no `bun fmt` hook here: run `bun fmt`. A project that imports through `#src/*` sets `importModuleSpecifier` to `"non-relative"` instead, so the editor writes `#src/...` and not `../`.

**WebStorm and IntelliJ**: run `bun lint` and `bun fmt` through the `lint`, `lint:fix` and `fmt` scripts.

## Troubleshooting

### Which files `bun lint` reads

- A `.vue` or `.svelte` file: `bun lint` checks its script block.
- A file that git ignores: `bun lint` prints "No files found to lint". Pass the file path, or add `--no-ignore`.
- A folder outside your workspaces (such as `scripts/`) has no lint settings of its own. Give it `.configs/linters/lint.toml`, `.configs/linters/oxlint.config.ts` (`BaseLintConfig.create()`) and a `package.json` with the `lint`, `lint:fix` and `fmt` scripts; `fmt` passes a local `fmt.toml` or the root one by a relative path.

### Is my config used?

`bun lint` prints "No config file found ... Using oxlint's defaults" when a `package.json`, the project's own or one above it, lists both `eslint` and `oxlint`. The config you passed with `--config` still applies. To check, add `throw new Error('x')` to a non-test `.ts` file and run `bun lint` on it: `@venizia/no-new-error` must report it. Remove the line afterwards. Removing both packages from the `package.json` stops the message.
