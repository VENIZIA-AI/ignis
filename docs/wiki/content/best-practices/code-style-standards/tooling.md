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
> `bunx` is only for a scoped or well-known package name, never for `vulcan`, `devz`, `ardor` or `ignis`: those names on npm belong to unrelated packages (see [Run the tools with `bun run`](./tooling/devz#run-the-tools-with-bun-run)).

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

## The pages of this section

| Page | Holds |
|---|---|
| [Lint](./tooling/lint) | `bun lint`, the presets, customising, the house rules, the Makefile targets, troubleshooting |
| [Format](./tooling/format) | `bun fmt` and `fmt.toml` |
| [The `devz` command](./tooling/devz) | `devz clean`, the `devz check` commands, checking browser purity, running the tools with `bun run` |
| [The `devz codemod` commands](./tooling/codemods) | Every codemod, with its flags |
| [A browser or React frontend](./tooling/frontend) | The browser and React lint tiers |
| [TypeScript configuration](./tooling/typescript) | `tsconfig.json` and the Bun `extends` trap |
| [IDE integration](./tooling/ide) | VS Code and WebStorm |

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

- [Naming Conventions](./naming-conventions) - File and class naming
- [Type Safety](./type-safety) - TypeScript best practices
