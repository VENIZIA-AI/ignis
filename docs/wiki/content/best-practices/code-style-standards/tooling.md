# Tooling Configuration

IGNIS lints with **`bun lint`** and formats with **`bun fmt`**: both are part of Bun (1.5 or newer), so there is no linter to install. `@venizia/dev-configs` (0.5.1-7 or newer) supplies the rules. A project holds three small files and three scripts:

```toml
# .configs/linters/lint.toml - the lint settings of the project
[lint]
config = ".configs/linters/oxlint.config.ts"
```

```ts
// .configs/linters/oxlint.config.ts: exports the preset from @venizia/dev-configs/linters
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

```toml
# .configs/formatters/fmt.toml - the format of the project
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
    "lint:fix": "bun --config=.configs/linters/lint.toml lint --no-script --fix",
    "fmt": "bun --config=.configs/formatters/fmt.toml fmt --no-script"
  }
}
```

> [!IMPORTANT]
> **Bun is the only package manager** - never npm, yarn, or pnpm. **Compile with `tsc` directly**,
> through a package script; never reach for `npx` or `bun x`.
>
> `bunx` is only for a scoped or well-known package name, never for `vulcan`, `devz`, `ardor` or `ignis`: those names on npm belong to unrelated packages (see [Run the tools with `bun run`](#run-the-tools-with-bun-run)).

## Installation

```bash
bun add -d @venizia/dev-configs typescript
```

| Package | Job |
|------|-----|
| `@venizia/dev-configs` | The lint presets, the house rules, the compiler helper and the tsconfig presets |
| `typescript` | Type checking (`bun check`) and the build |

`eslint` and `typescript-eslint` are optional: only the `devz codemod` commands that run a lint fixer (`async-style`, `zod-schema-names`) need them, and they print the `bun add -d` line when one is missing.

## The `.configs/` layout

Every project keeps its tool settings in `.configs/`, one folder per job:

```
my-app/
├── .configs/
│   ├── linters/
│   │   ├── lint.toml          # the lint settings
│   │   └── oxlint.config.ts   # the preset, three lines
│   ├── formatters/
│   │   └── fmt.toml           # the format of the project
│   └── builders/              # only what the project builds with
│       └── vite.config.mts
├── src/
├── package.json
└── tsconfig.json
```

| Folder | Holds |
|---|---|
| `linters/` | `lint.toml`: only a `[lint]` table; `oxlint.config.ts`: the preset |
| `formatters/` | `fmt.toml`: only a `[fmt]` table. `[fmt]` has no rules of its own to switch |
| `builders/` | Every other tsconfig and the bundler config |

`builders/` holds a library's `tsconfig.build.json`, an app's `vite.config.mts`, and the projects a solution `tsconfig.json` references (`tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.test.json`).

`tsconfig.json` is the only tsconfig at the project root. Bun, the editor's TypeScript server and the type-aware lint rules only look for it there; without it, Bun silently stops applying legacy decorators. A project split into app, node and test programs keeps those in `.configs/builders/` and lists them in the root `tsconfig.json`:

```json
{
  "files": [],
  "references": [
    { "path": "./.configs/builders/tsconfig.app.json" },
    { "path": "./.configs/builders/tsconfig.node.json" }
  ]
}
```

Inside a file in `.configs/builders/`, every path is relative to that folder: `"include": ["../../src"]`. `bun check` follows the references, like `tsc -b`.

A monorepo root also keeps `.configs/vulcan.config.mts` and the group files in `.configs/vulcan/`, where VULCAN reads them. A monorepo keeps one `fmt.toml` at the root and a package without its own file passes it by a relative path (`bun --config=../../.configs/formatters/fmt.toml fmt --no-script`: a path that does not exist stops `bun fmt` with exit 2); each project keeps its own `lint.toml`. The app preset ships its own `fmt.toml`, because an app must work at any depth.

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

The async rules (`no-inline-await`, `no-return-await`, `no-await-new-chain`, `no-await-promise-chain`, `no-silent-catch`, ...) are in the base preset: see [async style](./async-style.md); the React preset adds the two hook rules.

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

## Formatting with `bun fmt`

Automatic code formatting eliminates style debates. `bun fmt` reads the `[fmt]` table of `.configs/formatters/fmt.toml` (the `fmt` script passes it with `--config`). A monorepo keeps one such file at its root and every project uses it by a relative path.

| Key | Value | Description |
|---------|-------|-------------|
| `printWidth` | `100` | Maximum line length |
| `singleQuote` | `true` | `'string'` (single quotes) |
| `arrowParens` | `"always"` | `(x) => x` not `x => x` |
| `flavor` | `"oxfmt"` | Keeps the output IGNIS was formatted with |
| `ignorePatterns` | `[]` | Paths of the project `bun fmt` skips, such as drizzle-kit's `migration/meta/**` |

Without `flavor`, Bun formats in its default flavor, which puts the first member of a long union on its own `|` line.

Bun's defaults already match the rest of the old IGNIS style: `tabWidth` 2, `trailingComma` `"all"`, `semi` `true`, `bracketSpacing` `true`. The same table serves a React app; there is no separate frontend style.

**What it formats.** The code (`.ts`, `.tsx`, `.mts`, `.js`, `.mjs`) and every `.json`, `.jsonc`, `.yml`, `.yaml`, `.css`, `.html` and `.vue` file; Markdown is left alone. `bun fmt --check` and `make lint` check all of them. Files a tool generates and rewrites on its own, such as drizzle-kit's `migration/meta/*_snapshot.json`, go in `ignorePatterns` of `fmt.toml` so a regenerate cannot turn lint red.

**`package.json` is sorted.** `bun fmt` sorts the keys of a `package.json` in the order `sort-package-json` uses (`name`, `version`, `description`, ..., `scripts`, `dependencies`, `devDependencies`, `peerDependencies`, ..., `engines`) and sorts the names inside the dependency blocks. It changes nothing else: the order of `exports`, `scripts`, `files` and `publishConfig` is kept. `bun fmt` rewrites them. `npm version`, `bun add`, `bun update` and `bun remove` keep a sorted file sorted. A project that wants its own key order sets `sortPackageJson = false` in `[fmt]`.

A monorepo's shared `fmt.toml` cannot skip a path of one package alone. Pass it on the command line, with `../` for the package's depth: `bun --config=../../.configs/formatters/fmt.toml fmt --no-script --ignore-pattern 'src/generated/**'`.

**Customization:** change a key in the table, or add `sortTailwindcss = true` where `tailwindcss` is installed.

> [!NOTE]
> Bun reads `fmt.toml`, not `oxfmt.config.mts`. Delete a leftover `oxfmt.config.mts`: it imports `@venizia/dev-configs/formatters`, which no longer exists.

## The `devz` command

`@venizia/dev-configs` ships a `devz` command for cleaning, the repository checks and the codemods. Linting and formatting are `bun lint` and `bun fmt` (above); `devz lint` is gone.

| Command | What it does |
|---|---|
| `devz clean` | Removes `dist`, `node_modules/.cache` and the `*.tsbuildinfo` files in the project root |
| `devz check <name>` | Runs one of the checks listed under [The `devz check` commands](#the-devz-check-commands) |
| `devz codemod <name>` | Runs one of the codemods listed under [The `devz codemod` commands](#the-devz-codemod-commands) |

`devz clean` takes no argument: `--help` prints the usage, and any other argument exits 2 and deletes nothing.

### Run the tools with `bun run`

<!-- runners: example -->
The npm names `vulcan`, `devz`, `ardor` and `ignis` belong to unrelated packages. `bunx devz`, `bun x devz` and `npx devz` can run that foreign code, and `--no-install` does not protect you: a copy that an earlier bare run cached is used anyway. Run the copy your project installed:

```bash
bun run devz clean
node_modules/.bin/devz clean
```

`node_modules/.bin/<bin>` is the strict form: `bun run <name>` falls back to your `$PATH` when no local bin matches, so a global copy of the same name would run. Remove any global copy (`bun pm ls -g`, `npm ls -g`).

Use the same form in a Makefile, a git hook and a workflow; inside a `package.json` script the bare `devz` is the linked bin and is fine. Every `devz ...` command on this page runs as `bun run devz ...`. A scoped package (`bun x @venizia/vulcan project init`) is ours; pin its version when a command repeats.

To drop a copy an earlier run cached, delete `~/.bun/install/cache/.bunx-*/{vulcan,devz,ardor,ignis,vulcan-atlas}@*` and `~/.npm/_npx/*/node_modules/{vulcan,devz,ardor,ignis}`. If you find one, assume the foreign code ran: check that machine and rotate the tokens it held.

### The `devz check` commands

**`devz check purity --claims <file> [package] [--json]`**

- Bundles every entry your claims file lists as browser-pure with `bun build --target=browser`.
- Fails on a Node builtin, a Node global, an unresolved import, or a path into `@venizia/dev-configs`.
- Needs a build. `[package]` limits it to one package and exits 1 when it matches nothing.
- `--json` prints the verdict without machine paths.
- See [Checking browser purity](#checking-browser-purity).

**`devz check module-cycles <dir> [--max <n>]`**

- Lists the import cycles of a built ES module folder, such as `packages/kernel/dist/esm`.
- Exits 1 when there are more than `--max` (no bound by default), 2 on a usage error.
- Bun turns every member of a cycle into a lazy initializer, so a barrel `export *` over one can leave its exports undefined.

**`devz check split-report [--dist <dir>] [folder...]`**

- A report, never a gate: hub files, `types.ts` outside `common/`, scope folders without a barrel, files over 500 lines, and the import cycles of `--dist` (default `dist`; `dist/esm` in IGNIS).
- With no folder it reads every `packages/*` and `examples/*` that has a `src/`.

**`devz check catalog [--glob <pattern>]... [--pinned <file>]... [--preset-prefix <prefix>]`**

Guards dependency ranges against the root `workspaces.catalog`:

- A catalogued dependency is `catalog:` (`npm publish` ships it verbatim).
- A `peerDependencies` range is never `catalog:`, and every catalog entry is used.
- `packages/*/package.json` is always read; `--glob` adds more.
- `--pinned` names a manifest outside the workspace, whose ranges must equal the catalog's.
- A file under `--preset-prefix` may use `catalog:` in its peers.

**`devz check test-weight [--top <n>] <junit.xml>...`**

- Reads the JUnit report of `bun test --reporter=junit`: totals, time per package, the heaviest files, how many files hold 80% of the time, the same suite and case name in more than one file, files with zero assertions, and skips.
- A `--parallel` run times each file under contention; re-time a suspect file alone.

**`devz check test-dead-code`**

- Lists the support files under `__tests__` (fixtures, helpers) that no other file refers to by name or path.
- They are candidates: delete one and run the suite before trusting it.

**`devz check test-mutate <ledger.json>`**

- Replays a mutation ledger: for each line it applies the break to a file, runs the survivor and the candidate test, and restores the file.
- The survivor must go red, or the line fails and exits 1.

**`devz check test-controls <registry.json>`**

- Fails when a registered positive-control test (a test that proves a gate can fail) has been deleted or renamed.

### The `devz codemod` commands

Every codemod below is a dry run unless you pass `--write`, and `--check` exits 1 while it still has work to do. `devz codemod --list` prints the name of every codemod, one per line, and nothing else; a tool that checks a migration's `codemod:` names reads it.

**`devz codemod drop-redundant-casts [paths...] [--write [--all] \| --check]`**

- Removes the `as X` casts the compiler no longer needs: a removal is kept only if the package still typechecks, checked in batches.
- `--write` needs a path or `--all` (the whole tree). `--check` exits 1 while a removable cast remains.
- `--project <tsconfig>` picks the tsconfig; `--include-tests` also tries test files.
- It never touches `as const`, `as unknown`, `x as unknown as T` or a cast of an `any` expression.
- [Details](/changelogs/2026-10-26-devz-codemod)

**`devz codemod const-classes [paths...] [--write [--all] \| --check]`**

- Turns a string-literal union in an exported type alias, or in a property of an exported interface or object type, into a const class (it extends `ConstClass`) plus `TConstValue<typeof X>`, the shape the `@venizia/const-class-values` rule asks for. It also moves an existing class with a `SCHEME_SET` and a plain `isValid` onto `ConstClass` and rewrites `X.SCHEME_SET.has(v)` to `X.isValid(v)` and `[...X.SCHEME_SET]` to `X.values()`; any other use of `SCHEME_SET` on a moved class is listed for you to change.
- It writes no comment of its own above the class.
- It proposes the class and member names and prints them; `--emit-map` writes them to a file you edit, `--map` applies your names.
- `--write` needs a path or `--all` (the whole tree). The values stay the same, so no call site changes.
- A union in a parameter, a return type or a generic is reported and left untouched.
- [Details](/changelogs/2026-10-26-devz-codemod)

**`devz codemod namespace-functions [paths...] [--write \| --check] [--reverse]`**

- Moves calls of an IGNIS function that now lives in a class to the class form with one options object: `oldName(a, b)` becomes `ClassName.method({ first: a, second: b })`.
- A function that already took one options object keeps its arguments and only the callee changes.
- It follows named, aliased and namespace imports of the modules its table lists, adds the class to the import and drops the old name once nothing else uses it. The old names are removed from the packages, so run it once after you upgrade.
- It also moves `ApplicationLogger` to `LoggerFactory.getLogger([scope])`: `.get('scope')`, `.get(NAME)` and `.get({ scope })`, with the import fixed.
- `--write` refuses a file with local changes. `--check` exits 1 while a call can be rewritten or is left untouched.
- A spread argument, a wrong argument count, the old name used as a value, a re-export or a name collision is reported with its file and line.
- `--reverse` applies the table backward for a downgrade: `ClassName.method({ first: a })` becomes `oldName(a)` and the import follows. A call that is not one object literal of the entry's keys is reported and left, and the `ApplicationLogger` rule is not reversed.

**`devz codemod connector-imports [paths...] [--write \| --check] [--reverse]`**

- Moves the removed connector sub-path imports of `@venizia/ignis` (`/postgres`, `/postgres/*`, `/relational`, `/sqlite`, `/sqlite/libsql`, `/search`, `/search/controllers`, `/meilisearch`, `/typesense`, `/typesense/controllers`) to the same names under `@venizia/ignis-connectors`.
- It rewrites the specifier of an import, an export from, a dynamic `import()`, a `require()`, an `import()` type and a `mock.module()` call, and names each `package.json` that does not list `@venizia/ignis-connectors`.
- `--write` refuses a file with local changes. `--check` exits 1 while a file would change.
- `--reverse` moves the specifiers back to `@venizia/ignis/<sub-path>` for a downgrade.

**`devz codemod execution-class [paths...] [--write [--all] \| --check] [--reverse]`**

- `PromiseUtility` is `Execution`; `executeWithLimit` is `withLimit` and `voidExecution` is `fireAndForget`.
- Reads files as `class-renames` does. A method taken apart from the class is left for the typecheck.

**`devz codemod execution-scope --map <file.json> [paths...] [--write [--all] \| --check] [--rewrite-nested]`**

- An application's own scope helpers, named in the map, become `Execution.run`. A helper from a package needs `"from"` in its entry; without it only your application's modules are read. A system call gets a `TODO: reason` string for you to write.
- Lists every call it cannot read, every system call inside a scoped one (rewritten only with `--rewrite-nested`), and event handlers and consumers as `review`.
- No `--reverse`.

**`devz codemod async-context [paths...] [--write [--all] \| --check]`**

- Removes `asyncContext: { enable }` and the comment above it from an application config (an object with another config key, under `config`, or typed `...ApplicationConfig`).
- Lists, and leaves to you, any other `asyncContext` property, an override of `getDefaultAsyncContextEnabled` and a read of `configs.asyncContext`. `--check` exits 1 while one remains.

**`devz codemod class-renames [paths...] [--write [--all] \| --check] [--reverse]`**

- Renames the exports IGNIS renamed: `trackableHeaders`, `countableHeaders` and `defaultRequestHeaders` to `TrackableHeadersSchema`, `CountableHeadersSchema` and `DefaultRequestHeadersSchema`, `TErrorResponse` to `TErrorOutput` (`@venizia/ignis-kernel`); `vaultAuthSchema` to `VaultAuthSchema`, `ISecretsRegistration` to `TSecretRegistration` (`@venizia/ignis-helpers`); `IRelationalDataSourceOpening` to `TRelationalDataSourceOpening` (`@venizia/ignis-connectors`); `RetryHelper` and `RetryUtility` (`@venizia/ignis-helpers`) to `Retry`, with `executeWithRetry`, `executeWithRetryUntil`, `computeBackoffDelayMs` and `isRetryTimeoutError` renamed `run`, `until`, `delayOf` and `isTimeout`, and `CredentialHelper` to `CredentialHash`; `RejectionHelper` and `SpawnHelper` (`@venizia/dev-configs/testing`) to `Rejection` and `Spawn`.
- It renames the name in the import (or re-export) from the owning package and every use of it in the file. An aliased import (`Old as Alias`) keeps its alias; a namespace import's member (`ns.Old`) is renamed too. It does not read `import('pkg').Old` or a `.js` file.
- `--write` refuses a file with local changes and needs a path or `--all`. `--check` exits 1 while a file would change. `--reverse` renames back for a downgrade to 0.5.0. Run it while 0.5.1 is still installed, then pin 0.5.0; it leaves the names 0.5.0 introduced (`TrackableHeadersSchema`, `CountableHeadersSchema`, `DefaultRequestHeadersSchema`, `TErrorOutput`, `TWebSocketServerOptions`).
- A file that already imports the new name has the old import merged into it. A file that declares the old name again as a type is listed and left.
- One table, `ClassRenameTable` in `cli/codemod/class-renames.ts`: a later rename adds a row.

**`devz codemod public-names [paths...] [--write [--all] \| --check]`**

- Renames `ValueOf` and `ValueOrPromise` to `TValueOf` and `TValueOrPromise`, `TConstructor` to `TClass` and `TAbstractConstructor` to `TAbstractClass`, where they are imported from `@venizia/ignis-inversion`, `@venizia/ignis-helpers` or `@venizia/ignis`. An aliased import keeps its alias.
- Moves each call of a former guard function to the static method of its class, such as `isPromiseLike(value)` to `Execution.isPromiseLike(value)`, and fixes the import.
- Lists, and leaves to you, a guard used as a value, a re-export or a type-only import of a guard, a type whose name is declared again in the same file, and an `import x = require('...')` of a `.cts` file that reaches an old name through `x`.
- It does not read `.js` files or `import('pkg').Name`, and does not follow a name through a barrel of your own. Run your typecheck afterwards.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a line is left to you. There is no `--reverse`.

**`devz codemod quantity-options [paths...] [--write [--all] \| --check]`**

- Moves the duration and size options of IGNIS from the old shape to `{ value, unit }`. It asks the TypeScript checker, so it touches only a property whose type is an IGNIS option, and it needs the 0.5.1 packages installed.
- A key the IGNIS types still declare as `?: never` (`timeoutMs`, `maxBytes`, `ms`, `scheduleMs`, `cacheTTLSeconds`...) moves to its new name and its value is wrapped in the unit the old name had: `{ timeoutMs: 5000 }` becomes `{ timeout: { value: 5000, unit: DurationUnits.MILLISECOND } }`. Any expression of type `number` is wrapped; one that can be `undefined` is listed.
- A key that kept its name and now takes an object (`shutdownTimeout`, `idleTimeout`, `maxSize`...) wraps a number literal in the unit that key had. A key whose unit differed between options (`expiresIn`, `ttl`, `interval`, `duration`, `cacheTTL`) is never guessed: it is listed, unless the type still carries one retired key (`seconds?: never`, `ms?: never`), which gives the unit. A negative number is listed too: it used to mean no limit and is an error now.
- Imports `DurationUnits` and `SizeUnits` from `@venizia/ignis-helpers/common` when the file lacks them.
- Lists, with the line, a number that is not a literal at a key that kept its name, a function value (`getDelayMs`, `readRetryAfterMs`) and a key the table has no row for. It does not read what a callback receives (`elapsedMs`), a property assigned later or a positional argument. Run your typecheck afterwards.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a line is left to you. There is no `--reverse`.

**`devz codemod typed-route-context [paths...] [--write [--all] \| --check]`**

- Writes a route config declared as `IAuthRouteConfig` with `satisfies`, so it keeps its schemas: `const A: IAuthRouteConfig = {...}` becomes `const A = {...} satisfies IAuthRouteConfig`. It covers `Record`, `Omit` and `Readonly` of it, a type alias of those in the same file, a `readonly` class property and `as IAuthRouteConfig` on an object literal.
- Then, in the same run, types the route handlers from those configs with `TContextOf`. See [typed route handlers](/references/base/controllers).
- Lists as `left`, with the reason, and keeps: `let`, `var`, a property that is not `readonly`, no initializer, a value that is no object literal, a destructuring pattern, an optional property, an assertion to another type, a type written as `import('...').IAuthRouteConfig`, a declaration the lint rule is turned off on, a binding that is written to later, a `Record` indexed with a key that is not a literal (without `noImplicitAny`, also with one it does not hold), and a config whose rewrite adds a type error. An empty `{}` filled later is not listed.
- A type error the rewrite adds is traced to its config through what the failing statement reads, a member such as `ALL.A` and what a function declaration returns included. Where that leads to several configs, the codemod writes the others at once, then those by halves. Where it leads to none, it writes the configs away from the failing file and its imports at once, then those near it by halves. It keeps what passes. Of two configs that only fail together, one is left.
- Each typecheck round prints a `proving` line. After 40 rounds the configs not tried are counted on one `not tried` line with their files. To try them, run with `--write`, then `git add` or commit the files (a file with local changes is refused), then run the codemod again.
- It typechecks only the projects (`tsconfig.json`) of the files it reads, and a package that imports a rewritten config through its build output is read as it was last built. Rebuild, then typecheck the packages that import it. A `Readonly<...>` type is checked by `satisfies` but no longer makes the value read-only.
- The summary counts the exported configs it rewrites: typecheck their importers outside the run.
- The run takes a few times as long as your typecheck, and each extra round adds about one typecheck of the projects that read a config. Nothing is remembered between runs, so every run, `--check` too, proves the left configs again.
- `--write` needs a path, or `--all`, and refuses a file with local changes. `--check` exits 1 while a file would change or a config is not tried; a config left as it is does not fail it. There is no `--reverse`.
- Unlike `public-names` above, a left config does not fail `--check`: some are kept on purpose, such as one built at run time or one whose reader depends on the annotation, so such a check could never pass. The lint rule `@venizia/typed-route-context` reports the left configs it can see.

**`devz codemod env-get [paths...] [--write [--all] \| --check]`**

- Rewrites the type arguments of `applicationEnvironment.get()` and `AppEnvs.get()` for the release where `get()` reads strings: `get<string>(key)` becomes `get(key)`, and `get<R, B>(key, { transform })` becomes `get<R>(key, { transform })`.
- Any other type argument (`get<number>(key)`) was a cast the new `get()` refuses: it is listed as `manual` with its file and line and left alone. Use a `transform`.
- `--write` needs a path, or `--all` for the whole tree, and refuses a file with local changes. `--check` exits 1 while a call would change or is manual. There is no `--reverse`: a downgrade restores the files from git.

**`devz codemod lint-scripts [paths...] [--write [--all] \| --check]`**

- Rewrites only a `lint` script of exactly `devz lint` and a `lint:fix` of exactly `devz lint --fix` in every `package.json`; any other script that holds `devz lint` is listed for you to edit, and a `package.json` merged in after a run needs a second run. It rewrites the scripts from `devz lint` to `bun --config=<lint.toml> lint --no-script` (`lint` also gets `--max-warnings=0`, as `devz lint` failed on a warning; `lint:fix` gets `--fix`; what stands before `devz lint` stays) and adds the `fmt` script when there is none. The paths are relative to each package: its own `.configs/linters/lint.toml`, and `fmt.toml` from the package or the nearest folder above it. A package with no `lint.toml` gets one that points at `.configs/linters/oxlint.config.ts`, and that three-line file too when it is missing (the preset its old `.configs/lints/oxlint.config.mts` used); a file that exists is never touched. A package with no `fmt.toml` above it is listed by name and left alone: create the file, then run it again. `node_modules` is skipped. There is no `--reverse`.

**`devz codemod zod-schema-names [paths...] [--write [--all] \| --check] [--ignore <name>]`**

- Fixes the two naming checks of `@venizia/zod-schema-convention`: a schema const becomes PascalCase ending in `Schema` (`userSchema` to `UserSchema`, `lateOrderSchema2` to `LateOrder2Schema`), and a type inferred from `XSchema` becomes `TX`, or `TXInput` for an input type next to an output type. When something else holds `TX`, it becomes `XType` (`XInputType`), which the rule accepts too. Of two types of one schema that want one name, the one declared first takes it and the other is listed. It runs the rule itself to find them. Pass the rule's `ignore` names with `--ignore`.
- Renames every reference with TypeScript's language service, in the whole git repository, whatever paths you give; the paths choose the declarations. Test files are rewritten too, although they declare nothing it renames.
- A shorthand property keeps its key (`{ user }` becomes `{ user: UserSchema }`), an export alias keeps its public name, and comments and strings are not edited (a `{@link}` follows the name). A const and a type that share one name become two: each use takes its side, and an import or export takes what it needs.
- Lists with a reason, and leaves alone:
  - a name nothing can be derived from (`schema`), and a type of a schema whose name holds no word (`schema2`): name the schema first;
  - a new name that is already visible where the old one is used;
  - a place that reads the name by a string;
  - an exported value whose module is read as a value (`Object.keys(namespace)`, `export * as`, a passed-on `import()`, `require`), since export names are keys there. A type is no key, so it is renamed;
  - an exported name that a JavaScript or template file imports, or that is imported through a specifier that resolves to no source file, such as a sibling package read from its `dist`;
  - an exported name of a package others can install (not `"private": true`, with `exports`, `main`, `module`, `types` or `typings`);
  - a rename after which the project would have a new type error.
- It cannot see a name built at run time, such as `import.meta.glob`, or code outside the repository. It leaves the rule's other checks (strict objects, `z.any`, `z.coerce`, `.passthrough`) and deprecated zod APIs to you.
- `--write` needs a path, or `--all`, and refuses a whole rename that reaches a file with local changes. A name it would never rename is listed with its own reason instead. There is no `--reverse`.
- `--check` exits 1 while a file would change, and also while a name is listed: pass a listed name you keep to `--ignore` (and to the rule's `ignore`) to get exit 0.
- It does not read your lint config: pass the rule's `ignore` names with `--ignore`. A schema declared in a test file is neither renamed nor listed, also with `ignoreTests: false`.

### Checking browser purity

`devz check purity` is the gate behind `make purity` in IGNIS and ARDOR. The engine ships in `@venizia/dev-configs`; a repository supplies only its claims, in a module that exports `PURITY_CLAIMS`:

```typescript
// scripts/checks/purity/manifest.ts
import type { IPurityClaim, IPurityOptions } from '@venizia/dev-configs/checks';

export const PURITY_CLAIMS: IPurityClaim[] = [
  { package: 'inversion' },
  { package: 'helpers', subpaths: ['./core', './common'] },
  { package: 'connectors', impure: { './typesense': ['default'] } },
];

// Optional: every claimed sub-path must publish its runtime entry below this prefix.
export const PURITY_OPTIONS: IPurityOptions = { esmEntryPrefix: './dist/esm/' };
```

```bash
bun run devz check purity --claims scripts/checks/purity/manifest.ts           # every claim
bun run devz check purity kernel --claims scripts/checks/purity/manifest.ts    # one package
```

| Claim field | Meaning |
|---|---|
| `package` | Directory under `packages/` whose `exports` map is probed |
| `subpaths` | Claim only these sub-paths, as spelled in `exports`. Each must still exist |
| `external` | Third-party specifiers kept out of the bundle for one sub-path. A name that starts with the workspace scope is refused |
| `impure` | Sub-paths and conditions expected to fail |

`package` rows come from the `exports` map, one per runtime condition, so a sub-path added later is probed at once. The `impure` waiver is exact: a waived entry that turns out pure fails as a stale waiver.

The scratch file goes to `.agents/local/tmp` under the folder you run in, never to the system temp. `@venizia/dev-configs/checks` also exports the engine classes (`PurityManifest.build`, `PurityProbe.probeEntry`, `PurityCheck.run`) for a repository that wants them in its own tests. It is Bun-only tooling, so a browser entry must never import it.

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


### A browser or React frontend

The presets so far target a backend. Code that runs in a browser swaps them for the browser tier, and a React app for the React tier, which builds on the browser one:

| Setting | Backend | Browser | React |
|---|---|---|---|
| Preset in `oxlint.config.ts` | `BaseLintConfig` | `BrowserLintConfig` | `ReactLintConfig` |
| `tsconfig.json` extends | `tsconfig.common.json` | `tsconfig.browser.json` | `tsconfig.react.json` |

A React app's `oxlint.config.ts` looks like this. The React, hooks and accessibility rules run natively, so there is no plugin to install:

```ts
// .configs/linters/oxlint.config.ts
import { ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create();
```

The browser tier adds one rule to the backend preset:

| Adds | Setting |
|---|---|
| `no-restricted-properties` | bans `crypto.randomUUID`, which is `undefined` on a plain-http origin or in a WebView |
| `tsconfig.browser.json` | `moduleResolution: bundler`, the `DOM` lib, `types: []` so no Bun types reach `dist` |

The React tier adds these on top of the browser tier:

| Adds | Setting |
|---|---|
| React correctness (`jsx-key`, `no-children-prop`, ... - 13 rules) and `jsx-a11y` (15 rules) | `error`, `.jsx`/`.tsx` |
| `@venizia/no-leaked-render` | `error`; `{count && <X />}` draws `0`, write `count ? <X /> : null` |
| `react/rules-of-hooks`, `react/exhaustive-deps` | `error`, every source file |
| `typescript/consistent-type-imports` | `['error', { prefer: 'type-imports' }]` |
| `typescript/naming-convention` | the base rule, plus PascalCase functions (`function App()`) on `.jsx`/`.tsx` |
| `tsconfig.react.json` | `jsx: react-jsx` |

Frontend code is held to the backend's standard: nothing in the base is relaxed, so a floating promise, a `void`, a use before declaration or a shadowed name fails the lint. An app that wants less sets the rule in `lint.toml`:

```toml
[lint.rules]
"typescript/no-floating-promises" = "warn"
```

A component is named before it is wrapped: `react/display-name` is on, so write `const PanelView = ...; export const Panel = memo(PanelView);`.

Generated or vendored paths go in `ignorePatterns` of `lint.toml` (see [Leave a folder or a file out](#leave-a-folder-or-a-file-out)) and, for the format, of `fmt.toml`.

The full tables are in the [package README](https://github.com/VENIZIA-AI/ignis/blob/main/packages/dev-configs/README.md).

## TypeScript Configuration

Use the centralized TypeScript configs:

**`tsconfig.json`:**
```json
{
  "$schema": "http://json.schemastore.org/tsconfig",
  "extends": "@venizia/dev-configs/tsconfig.common.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "experimentalDecorators": true,
    "useDefineForClassFields": false
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist"]
}
```

**What's Included:**

| Option | Value | Purpose |
|--------|-------|---------|
| `target` | `ES2025` | Modern JavaScript features |
| `experimentalDecorators` | `true` | Required for IGNIS decorators |
| `emitDecoratorMetadata` | `true` | Metadata reflection for DI |
| `useDefineForClassFields` | `false` | Decorator-compatible class fields |
| `strict` | `true` | Strict type checking |
| `skipLibCheck` | `true` | Faster compilation |
| `noEmitOnError` | `true` | A type error emits nothing - the build fails loudly |

Every package in the monorepo pins **TypeScript `^6.0.3`**; `@venizia/dev-configs` accepts
`^6.0.0`. Do not upgrade past 6 - `typescript-eslint` breaks. The type-aware lint engine is built on TypeScript 7 and still works with a project on 6.

> [!WARNING]
> Bun ignores an `extends` that names a package, so none of the options above reach `bun run` or
> `bun test`. `tsc` follows the chain, so typecheck and build stay green and nothing reports it. In
> every `tsconfig.json` that Bun runs, restate `"experimentalDecorators": true` and
> `"useDefineForClassFields": false` in `compilerOptions`. Without them `@inject` parameter decorators
> are dropped silently, and class fields get other semantics than the `tsc` build.


## IDE Integration

`bun lint` is the reference: what it reports is what CI reports. An editor extension is optional.

### VS Code

**Recommended extension:** Oxc (`oxc.oxc-vscode`).

**`.vscode/settings.json`:**
```json
{
  "oxc.configPath": ".configs/linters/oxlint.config.ts",
  "oxc.typeAware": true,
  "typescript.preferences.importModuleSpecifier": "relative"
}
```

The extension reads an oxlint config file, not `lint.toml`, so it shows the rules of the preset and not the rules, plugins and overrides your `lint.toml` adds; trust `bun lint` over what the editor shows. Point `oxc.configPath` at your `.configs/linters/oxlint.config.ts`. The path resolves against the folder VS Code opened: open the project folder itself. The editor has no `bun fmt` hook of its own here: run `bun fmt`.

### WebStorm / IntelliJ

Run `bun lint` and `bun fmt` through the `lint`, `lint:fix` and `fmt` scripts.

## Troubleshooting

### Which files `bun lint` reads

- A `.vue` or `.svelte` file: `bun lint` checks its script block.
- A file that git ignores: `bun lint` prints "No files found to lint". Pass the file path, or add `--no-ignore`.
- A folder outside your workspaces (such as `scripts/`) has no lint settings of its own. Give it `.configs/linters/lint.toml`, `.configs/linters/oxlint.config.ts` (`BaseLintConfig.create()`) and a `package.json` with the `lint`, `lint:fix` and `fmt` scripts; `fmt` passes a local `fmt.toml` or the root one by a relative path.

### Is my config used?

`bun lint` prints "No config file found ... Using oxlint's defaults" when a `package.json`, the project's own or one above it, lists both `eslint` and `oxlint`. The config you passed with `--config` still applies. To check, add `throw new Error('x')` to a non-test `.ts` file and run `bun lint` on it: `@venizia/no-new-error` must report it. Remove the line afterwards. Removing both packages from the `package.json` stops the message.

## See Also

- [Naming Conventions](./naming-conventions) - File and class naming
- [Type Safety](./type-safety) - TypeScript best practices
