# Lint with `bun lint`

## Running lint and format

| Command | What it does |
|---|---|
| `bun lint` | Checks the project |
| `bun lint --fix` | Fixes what has a fix |
| `bun lint src/a.ts src/b.tsx` | Checks only those files |
| `bun lint --staged` | Checks the staged files - what a pre-commit hook runs |
| `bun fmt --check` | Checks the format of the whole project |
| `bun fmt` | Formats the project |
| `bun fmt src/a.ts` | Formats only that file |

A bare `bun lint` runs the `lint` script of the `package.json`, and that script passes `lint.toml`. Without the script, Bun would lint with its own defaults and none of our rules. The same holds for `bun fmt`. `bun lint` exits 1 on an error; the `lint` script also passes `--max-warnings=0`, so a warning fails it too (`lint:fix` does not). When a listed file is ignored, or no file matches, `bun lint` fails with "No files found": add `--no-error-on-unmatched-pattern` in a hook.

`@venizia/blank-line-between-declarations` is an error with an autofix, so the first `bun lint --fix` of a project can rewrite many files: commit that change on its own. `@venizia/no-unit-suffixed-quantity` and `@venizia/prefer-shared-value-types` are errors with no autofix. To defer them, switch them off:

```toml
# .configs/linters/lint.toml
[lint.rules]
"@venizia/no-unit-suffixed-quantity" = "off"
"@venizia/prefer-shared-value-types" = "off"
```

`--config` goes before the command: `bun --config=<file> lint`, never after it. A `config` file that does not exist stops the run with exit 2; there is no fallback to the defaults.

## Choosing a preset

`config` points at your `oxlint.config.ts`, which exports one of three presets of `@venizia/dev-configs/linters`:

| Project | `oxlint.config.ts` exports |
|---|---|
| Backend, library, tooling | `BaseLintConfig.create()` |
| Browser code without React | `BrowserLintConfig.create()` |
| React app | `ReactLintConfig.create()` |

The import resolves like any other package import, so a hoisted monorepo (one `node_modules` at the root) needs no relative path. A `config` path that does not exist stops with exit 2.

The base preset is the ported ESLint and typescript-eslint rules, the type-aware rules (`no-floating-promises`, `await-thenable`, `return-await`, `prefer-nullish-coalescing`, which run with nothing extra installed and no flag), `unicorn/switch-case-braces` and `curly: all`, `func-style`, `no-console` and `default-case` as errors (off in test files; `func-style` asks for expressions, so a function that needs overloads is a static method of a class), the naming convention and the house rules below. `typescript/no-explicit-any` is off.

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

`ignorePatterns` entries are paths of the project, written as they are (no `**/` in front). `bun fmt` has its own list: `ignorePatterns` in `fmt.toml`. `dist` and `node_modules` are skipped through `.gitignore`.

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

### Add to a list: `create()`

A rule whose option is a list (restricted imports, restricted globals), or a list built in code, does not fit on a TOML line. Pass the list to `create()` in `.configs/linters/oxlint.config.ts`. A rule with simple options (`"max-depth" = ["error", 4]`) stays in `lint.toml`:

```typescript
// .configs/linters/oxlint.config.ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create({
  jsPlugins: ['./acme-plugin.mjs'],
  rules: { 'typescript/no-deprecated': 'error' },
  overrides: [{ files: ['**/src/legacy/**'], rules: { 'acme/no-foo': 'off' } }],
});
```

`BrowserLintConfig.create` and `ReactLintConfig.create` take the same options. `core-worker` and `examples/browser-bff` use this to ban Node globals and imports in browser code.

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

## Naming and the house rules

The base preset carries the `@venizia/*` rules. `@typescript-eslint/naming-convention` (as `typescript/naming-convention`) also asks that a type alias starts with `T` or ends with `Type`, and an interface starts with `I`; `ValueOptional`, `ValueOptionalExcept` and `PGliteCRUDRepository` (a type that shares its name with a class value) keep their names, and so do the interfaces `declare module` adds to (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`), listed by name because the rule cannot see where an interface is declared. The house rules:
`@venizia/max-params-own` (a function we write takes at most 5 positional parameters; beyond that, one options object), `@venizia/no-new-error` (throw through `getError`, never `new Error`), `@venizia/prefer-tnullable` (`X | null | undefined` is `TNullable<X>`, autofixed with its import), `@venizia/prefer-shared-value-types` (`X | Promise<X>` is `TValueOrPromise<X>`, `X | (() => X)` is `TValueOrResolver<X>`; off in tests), `@venizia/no-unit-suffixed-quantity` (a number named `timeoutMs`, `maxBytes`, `ttlSeconds` or a bare `timeout`, `delay`, `interval` in an exported type is `IDuration` or `ISize`; `allowed` is a regular expression for points in time and counts; off in tests), `@venizia/static-execution-reason` (the `reason` of a system `Execution.run` is a fixed, non-blank string: a literal, a template without expressions, a `const` of the file or a `static readonly` field; off in tests), `@venizia/restrict-execution-call-sites` (off by default: `Execution.run` only in the files of `allow`, and `isRoot`, `ExecutionFrames.run` and `ExecutionFrames.root` only in the files of `allowRoot`), `@venizia/prefer-execution-sleep` (a hand-written `new Promise(resolve => setTimeout(resolve, ms))` is `Execution.sleep({ duration })`, autofixed; off in tests), `@venizia/no-shadow-framework-type` (a type or interface named like a type the `@venizia/*` packages you depend on export, such as `TNullable` or `TValueOrPromise`, is imported instead; message only, option `allow`; off in tests; it reads the installed packages once per run, so restart the editor after an upgrade), `@venizia/prefer-framework-api` (anywhere in a file: `instanceof ApplicationError` and an `APP_ENV_` read of `process.env` in a package that depends on `@venizia/ignis*`, a member of `localStorage` or `sessionStorage` with `@venizia/ardor*`, and a `localhost` URL used as a fallback; your own rows go in the `extra` option; in the React preset also a browser API that `@venizia/ardor-react` wraps in a hook - `window.matchMedia`, a `ResizeObserver`, `navigator.onLine`, a `beforeunload` listener, `navigator.clipboard.writeText`, `window.confirm` - is used through the hook; message only, and only inside a component or a hook; option `ignore` takes row ids; off in tests, and silent in the `@venizia/ardor-react` package itself), `@venizia/zod-schema-convention` (a zod schema const is PascalCase ending in `Schema`, a type inferred from `XSchema` is `TX` or `XType`, `z.object().strict()` is written `z.strictObject()` and `.passthrough()` is refused; `noCoercePaths` refuses `z.coerce` in the files you list; strict objects and no `z.any()` in the files you list), and two that only warn: `@venizia/const-class-values` (a string-literal union in an exported declaration is a const class plus `TConstValue`) and `typescript/consistent-type-assertions` (`as X` casts; `as const` and `satisfies` pass).

`@venizia/no-parent-import` (an import starting with `../` is written `#src/...`; autofixed when `package.json` maps `#src/*`) is off in every preset. Turn it on in `lint.toml`: `"@venizia/no-parent-import" = "warn"` under `[lint.rules]`.

The async rules (`no-inline-await`, `no-return-await`, `no-await-new-chain`, `no-await-promise-chain`, `no-silent-catch`, ...) are in the base preset: see [async style](../async-style.md); the React preset adds the two hook rules.

`make lint` runs with `--max-warnings=0`, so the two warning rules fail it too. `const-class-values` skips key sets (`Pick`, `Omit`, `Extract`, `Exclude`, `Record` arguments and mapped-type keys). `const-class-values` and the cast rule are off in tests.

`max-params-own` does not count a signature that belongs to someone else: a callback passed inline to a call (`map`, `sort`, a library handler) or to a JSX prop, a function a declared type fixes, or a constructor whose parameters are all `@inject`. A hook callback (`useCallback(...)`) is yours, so it counts. Tests are exempt from `no-new-error`, because a test throws a plain `Error` to stand in for a driver. For a bootstrap that cannot import `getError`, disable the rule on that line and give the reason.

To change the allowed names, build the rule with extra selectors in your own `oxlint.config.ts` (see [Add to a list](#add-to-a-list-create)). An extra selector beats a base selector of the same kind only when it is more specific, so give it a `filter` - `{ selector: 'property', format: ['snake_case'] }` alone changes nothing, because the base `property` selector still wins:

```typescript
import { BaseLintConfig, NamingConventionRule } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create({
  rules: {
    [NamingConventionRule.NAME]: NamingConventionRule.build({
      extraSelectors: [{ selector: 'variable', format: null, filter: '^__' }],
    }),
  },
});
```

### Blank-line padding

Two rules keep a statement list readable, both at `error` and both fixed by `bun lint --fix`:

| Rule | A blank line |
|---|---|
| `@venizia/padding-line-between-statements` | after the import block, around `return` and around block-like statements |
| `@venizia/lines-between-class-members` | between class members, except after a one-line member |

They are our own ports of `@stylistic/padding-line-between-statements` and `@stylistic/lines-between-class-members`, with the house options fixed in. The first asks for a blank line after the import block; before a `return` that follows other statements; after every block-like statement when another statement follows; and before one that follows other statements.

Block-like means `if`, `for`, `while`, `do`, `switch`, `try`, a bare block, and a declaration whose value ends in a block, such as `const f = () => { ... }`. An `else` or `catch` chain is one statement, so the padding never splits it. Between `case` and `default` clauses the padding is left as written, because a blank line between stacked labels makes `no-fallthrough` read the empty one as a fall-through.

To turn one off, set it to `"off"` under `[lint.rules]`.

### What the preset leaves off in tests

Test files (`**/__tests__/**`, `**/*.test.{ts,tsx,mts,cts}`, `**/*.spec.{ts,tsx,mts,cts}`) are exempt from:

- native rules: `func-style`, `no-console`, `default-case`, `typescript/consistent-type-assertions`
- house rules: `@venizia/no-unit-suffixed-quantity`, `@venizia/prefer-shared-value-types`, `@venizia/no-new-error`, `@venizia/no-shadow-framework-type`, `@venizia/prefer-execution-sleep`, `@venizia/static-execution-reason`, `@venizia/prefer-http-method`, `@venizia/prefer-framework-api`, `@venizia/const-class-values`, `@venizia/prefer-promise-all`

### Warnings fail the `lint` script

Three rules warn in every preset: `no-useless-escape`, `@venizia/const-class-values` and `typescript/consistent-type-assertions` (an explicit `as` cast). The `lint` script passes `--max-warnings=0`, so a warning fails it; `lint:fix` does not.

A level you set in `[lint.rules]` replaces the preset's whole entry, so repeat the options, and add a test override when tests stay exempt:

```toml
# .configs/linters/lint.toml
[lint.rules]
"typescript/consistent-type-assertions" = ["error", { assertionStyle = "never" }]

[[lint.overrides]]
files = ["**/__tests__/**", "**/*.test.{ts,tsx,mts,cts}", "**/*.spec.{ts,tsx,mts,cts}"]

[lint.overrides.rules]
"typescript/consistent-type-assertions" = "off"
```

## Linting the IGNIS repository

In the IGNIS repository, the Makefile runs each package with its own tools:

| Command | What it does |
|---------|--------------|
| `make lint-<pkg>` | Lint one package by directory name, e.g. `make lint-kernel`: `bun lint` with the package's `lint.toml`, then a `bun fmt --check` |
| `make lint-fix-<pkg>` | Same tools with `--fix` and write mode |
| `make lint-packages` | Every package |
| `make lint-fix` | Fixes everything `lint-all` checks |
| `make lint-all` | Packages, `scripts/`, the files no package reaches and the wiki |
| `make lint-wiki` | Lint and format-check `docs/wiki/scripts` |

`make lint-fix` covers every package, the files no package reaches, `scripts/` and `docs/wiki/scripts` (`fmt-files`, `fmt-scripts`, `fmt-wiki`).

Packages carry no lint scripts of their own. Examples keep `lint`, `lint:fix` and `fmt` because they are templates you copy.

## Troubleshooting

## Which files `bun lint` reads

- A `.vue` or `.svelte` file: `bun lint` checks its script block.
- A file that git ignores: `bun lint` prints "No files found to lint". Pass the file path, or add `--no-ignore`.
- A folder outside your workspaces (such as `scripts/`) has no lint settings of its own. Give it `.configs/linters/lint.toml`, `.configs/linters/oxlint.config.ts` (`BaseLintConfig.create()`) and a `package.json` with the `lint`, `lint:fix` and `fmt` scripts; `fmt` passes a local `fmt.toml` or the root one by a relative path.

## Is my config used?

`bun lint` prints "No config file found ... Using oxlint's defaults" when a `package.json`, the project's own or one above it, lists both `eslint` and `oxlint`. The config you passed with `--config` still applies. To check, add `throw new Error('x')` to a non-test `.ts` file and run `bun lint` on it: `@venizia/no-new-error` must report it. Remove the line afterwards. Removing both packages from the `package.json` stops the message.
