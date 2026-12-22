<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-dev-configs.webp" alt="@venizia/dev-configs - The lint, format and TypeScript settings every IGNIS package is built with."></a></h1>

The lint presets, the house rules, the TypeScript settings and the compiler helper every IGNIS package is built with. Install it as a dev dependency in an application that wants the same rules.

## Install

```bash
bun add -d @venizia/dev-configs typescript
```

`bun lint` and `bun fmt` are part of Bun 1.5 or newer, so there is no linter or formatter to install. `eslint` (9 or 10) is an optional peer, for its rule types only.

## Use it

A project keeps three small files in a `.configs/` folder and three scripts in its `package.json`. The lint config needs `@venizia/dev-configs` 0.5.1 or newer.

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

```bash
bun lint            # check the project
bun run lint:fix    # fix what has a safe fix
bun lint --staged   # the staged files: what a pre-commit hook runs
bun fmt --check     # check the format
bun fmt             # format
```

The `tsconfig.json` stays at the project root:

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

Keep the two last options of `compilerOptions`, although the preset sets them too: Bun ignores an `extends` that names a package, and without them `@inject` is dropped with no error. [Why](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/typescript#bun-ignores-an-extends-that-names-a-package).

### Browser and React projects

| Setting | Backend | Browser | React |
| :--- | :--- | :--- | :--- |
| `oxlint.config.ts` exports | `BaseLintConfig.create()` | `BrowserLintConfig.create()` | `ReactLintConfig.create()` |
| `tsconfig.json` extends | `tsconfig.common.json` | `tsconfig.browser.json` | `tsconfig.react.json` |

## What you get

- **[Lint presets](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/lint)**: one for a backend, one for a browser and one for React, with type-aware rules and nothing else to install.
- **[House rules](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/lint#the-rules-of-the-base-preset)**: the `@venizia/*` rules, their options and what they leave alone.
- **[Your own rules](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/lint#customising)**: switch a rule off, change one folder, skip a path, or add to a list with `create()` and the rule classes.
- **[Formatting](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/lint#formatting-with-bun-fmt)**: the `[fmt]` table for `bun fmt`.
- **[TypeScript presets](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/typescript)**: what each one sets, and why.
- **[`devz`](https://ignis.venizia.ai/best-practices/code-style-standards/tooling/devz)**: `devz clean`, and checks for browser purity, import cycles, dependency ranges and file layout.
- **[`BunCompiler`](https://ignis.venizia.ai/guides/core-concepts/application/compiled-binary)**: one executable from your application.

## Entry points

| Entry point | What it gives |
| :--- | :--- |
| `@venizia/dev-configs` | `/compilers` and `/linters`, re-exported |
| `@venizia/dev-configs/linters` | The three presets, the rule classes and the lint types. Loads no ESLint |
| `@venizia/dev-configs/linters/house-plugin` | The `@venizia` rules as one plugin, which `bun lint` loads |
| `@venizia/dev-configs/compilers` | `BunCompiler` |
| `@venizia/dev-configs/checks` | The engines behind `devz check <name>`. Runs on Bun only |
| `@venizia/dev-configs/testing` | `Rejection`, `Spawn` and `RepoTmp`, helpers for tests under `bun:test` |
| `@venizia/dev-configs/testing/tmpdir-preload` | A preload for `bun test` that keeps temp folders in the repository |
| `@venizia/dev-configs/tsconfig.*.json` | `base`, `common`, `browser` and `react` |

## Where it sits

The root of the chain, with no IGNIS dependency: **dev-configs** -> inversion -> {filter, helpers}
-> {boot, kernel} -> connectors -> {core-worker, core-server}.

MIT licensed - see [LICENSE.md](./LICENSE.md), which also credits the `@stylistic` rules two of the house rules are ported from. Changes are in the [changelog](https://ignis.venizia.ai/changelogs/).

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
