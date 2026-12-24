# Tooling Configuration

Want shared linting, formatting, and TypeScript checks across every IGNIS project without maintaining extra tool packages? Bun 1.5+ ships `bun lint` and `bun fmt` built in, and `@venizia/dev-configs` supplies the presets, house rules, tsconfig bases, and `devz` CLI.

## Setup

Install `@venizia/dev-configs` and `typescript` (`eslint` `^9.0.0 || ^10.0.0` is an optional peer for rule types only):

```bash
bun add -d @venizia/dev-configs typescript
```

Add three config files under `.configs/` and three scripts to `package.json`:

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
    "lint:fix": "bun --config=.configs/linters/lint.toml lint --no-script --fix",
    "fmt": "bun --config=.configs/formatters/fmt.toml fmt --no-script"
  }
}
```

With no custom rules in TypeScript, you can drop `oxlint.config.ts` and set `config = "node_modules/@venizia/dev-configs/linters/base/oxlint.config.ts"` (or `browser` / `react`) directly in `lint.toml`.

> [!IMPORTANT]
> **Use Bun only and never run bare npx or bunx for VENIZIA CLIs**
>
> Use Bun as the package manager (never npm, yarn, or pnpm). Run `bun check` to type-check; use `tsc` only to emit library builds.
>
> Run `devz`, `vulcan`, `ardor`, and `ignis` from the local install (`bun run devz` or `node_modules/.bin/devz`), never via `npx`, `bunx`, or `bun x` - those unscoped names on npm belong to unrelated packages. See [Run the tools with `bun run`](./tooling/devz#run-the-tools-with-bun-run).

## The `.configs/` layout

Keep tool configs in `.configs/` so the project root holds only `package.json`, `tsconfig.json`, and `src/`:

```text
my-app/
├── .configs/
│   ├── linters/       # lint.toml and optional oxlint.config.ts
│   ├── formatters/    # fmt.toml
│   └── builders/      # extra tsconfigs and bundler config (such as vite.config.mts)
├── src/
├── package.json
└── tsconfig.json
```

See [Several tsconfig files](./tooling/typescript#several-tsconfig-files) for split tsconfigs in `.configs/builders/`.

## Tooling guides

| Page | Covers |
| --- | --- |
| [Lint and format](./tooling/lint) | `bun lint`, presets, house rules, options, customising, `bun fmt`, editor, troubleshooting |
| [The `devz` command](./tooling/devz) | `devz clean`, `devz check` gates, browser purity, safe CLI invocation |
| [A browser or React frontend](./tooling/frontend) | Browser and React lint and tsconfig tiers |
| [TypeScript configuration](./tooling/typescript) | `tsconfig` presets and the Bun `extends` trap |
| [The `devz codemod` commands](./tooling/codemods) | Migration codemods (0.5.1 only; removed in 0.5.2) |

### Running lint and format

See [Running lint and format](./tooling/lint#running-lint-and-format).

### Checking browser purity

See [Checking browser purity](./tooling/devz#checking-browser-purity).

## See also

- [Naming Conventions](./naming-conventions)
- [Type Safety](./type-safety)
