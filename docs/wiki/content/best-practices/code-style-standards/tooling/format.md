# Formatting with `bun fmt`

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
