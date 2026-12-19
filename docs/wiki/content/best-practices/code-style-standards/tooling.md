# Tooling Configuration

IGNIS lints with **`bun lint`** and formats with **`bun fmt`**: both are part of Bun (1.5 or newer), so there is no linter to install. `@venizia/dev-configs` supplies the rules. A project holds three small files and three scripts:

```toml
# .configs/linters/lint.toml: the lint settings of the project
[lint]
config = ".configs/linters/oxlint.config.ts"
```

```ts
// .configs/linters/oxlint.config.ts: exports the preset from @venizia/dev-configs/linters
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

```toml
# .configs/formatters/fmt.toml: the format of the project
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
> **Bun is the only package manager**: never npm, yarn or pnpm. `bun check` type checks a project; `tsc` runs only to emit a library's build, through a package script.
>
> Run `devz`, `vulcan`, `ardor` and `ignis` from the installed copy (`bun run devz`), never with `npx`, `bunx` or `bun x`: those names on npm belong to unrelated packages (see [Run the tools with `bun run`](./tooling/devz#run-the-tools-with-bun-run)).

## Installation

```bash
bun add -d @venizia/dev-configs@next typescript
```

`@next` is needed until 0.5.1 is stable: the `latest` release does not have the files and exports this page uses.

| Package | Job |
|------|-----|
| `@venizia/dev-configs` | The lint presets, the house rules, the compiler helper and the tsconfig presets |
| `typescript` | Type checking (`bun check`) and a library's `tsc` build |

`eslint` and `typescript-eslint` are optional: only the `devz codemod` commands that run a lint fixer (`async-style`, `zod-schema-names`) need them, and they print the `bun add -d` line when one is missing.

## The `.configs/` layout

Every project keeps its tool settings in `.configs/`, one folder per job:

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

`builders/` holds a library's `tsconfig.build.json`, an app's `vite.config.mts`, and the projects a solution `tsconfig.json` references (see [Several tsconfig files](./tooling/typescript#several-tsconfig-files)). A monorepo root also keeps `.configs/vulcan.config.mts` and the group files in `.configs/vulcan/`, where VULCAN reads them.

## The pages of this section

| Page | Holds |
|---|---|
| [Lint and format](./tooling/lint) | `bun lint`, the presets, the house rules and their options, customising, `bun fmt`, the editor, troubleshooting |
| [The `devz` command](./tooling/devz) | `devz clean`, the `devz check` commands, browser purity, running the tools with `bun run` |
| [The `devz codemod` commands](./tooling/codemods) | Every codemod, what it needs and what to know before you run it |
| [A browser or React frontend](./tooling/frontend) | The browser and React lint tiers |
| [TypeScript configuration](./tooling/typescript) | The tsconfig presets and the Bun `extends` trap |

## Moved sections

These headings keep their old links.

### Running lint and format

See [Running lint and format](./tooling/lint#running-lint-and-format).

### Add to a list: `create()`

See [Add to a list: `create()`](./tooling/lint#add-to-a-list-create).

### The `devz codemod` commands

See [The `devz codemod` commands](./tooling/codemods).

### Checking browser purity

See [Checking browser purity](./tooling/devz#checking-browser-purity).

## See Also

- [Naming Conventions](./naming-conventions): File and class naming
- [Type Safety](./type-safety): TypeScript best practices
