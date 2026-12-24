# Lint and format

How do you run, customize, or troubleshoot IGNIS lint and formatting? Bun 1.5+ ships `bun lint` and `bun fmt`, and `@venizia/dev-configs` supplies the presets and house rules. See [Tooling Configuration](../tooling) for starter files and scripts.

## Running lint and format

| Command | What it does |
| --- | --- |
| `bun lint` | Checks project (fails on warnings via `--max-warnings=0`) |
| `bun run lint:fix` | Applies safe fixes (without `--max-warnings=0`) |
| `bun lint src/a.ts src/b.tsx` | Checks specific files |
| `bun lint --staged` | Checks git-staged files |
| `bun fmt --check` | Checks formatting |
| `bun fmt` | Formats project in place |
| `bun fmt src/a.ts` | Formats one file |

`bun lint` and `bun fmt` invoke your `package.json` scripts (which pass `--config`). Without them, Bun uses its own defaults and skips IGNIS rules.

Place `--config` before the command (`bun --config=<file> lint`), never after. Missing config paths exit 2 with no fallback. When no files match (for example, all staged files are ignored), `bun lint` exits non-zero - add `--no-error-on-unmatched-pattern` in hooks.

## Choosing a preset

Point `config` in `.configs/linters/lint.toml` at your `oxlint.config.ts` exporting a preset from `@venizia/dev-configs/linters`, or directly at `node_modules/@venizia/dev-configs/linters/<tier>/oxlint.config.ts`:

| Project | Preset |
| --- | --- |
| Backend, library, tooling | `BaseLintConfig.create()` |
| Browser without React | `BrowserLintConfig.create()` |
| React app | `ReactLintConfig.create()` |

## The rules of the base preset

Enables recommended JS/TS rules, native type-aware rules (`typescript/no-floating-promises`, `typescript/await-thenable`, `typescript/return-await`, `typescript/prefer-nullish-coalescing` with `ignorePrimitives: { string: true }`), strict style rules (`curly: all`, `unicorn/switch-case-braces`, `unicorn/prefer-node-protocol`, `func-style: expression`, `no-console`, `default-case`, `max-depth: 3`, inline `typescript/consistent-type-imports`, `typescript/naming-convention`), and the house rules below.

Preset quirks:

- `typescript/no-explicit-any` is off, and `no-unused-private-class-members` is currently off (oxlint false positives on used TS `private` members; `tsc` `noUnusedLocals` covers unused privates).
- `typescript/naming-convention` requires `T*` or `*Type` for type aliases and `I*` for interfaces, exempting `ValueOptional`, `ValueOptionalExcept`, `PGliteCRUDRepository`, and module-augmentation interfaces (`ContextRenderer`, `ContextVariableMap`, `ImportMeta`, `ImportMetaEnv`, `Matchers`, `ProcessEnv`, `Register`, `Window`).

All rows are `error` unless noted:

| Rule | Reports | Fix | Off in tests |
| --- | --- | --- | --- |
| `@venizia/arrow-body-style` | Arrow function without `{ return ...; }` block body | yes | no |
| `@venizia/blank-line-between-declarations` | Missing blank line between module-level statements | yes | no |
| `@venizia/lines-between-class-members` | Missing blank line between class members (except after one-liners) | yes | no |
| `@venizia/padding-line-between-statements` | Missing blank line after imports, before non-solo `return`, around block-like statements | yes | no |
| `@venizia/max-params-own` | Function with >5 positional params | no | no |
| `@venizia/no-call-in-loop-head` | Call inside `for...of` / `for...in` head | no | no |
| `@venizia/no-inline-await` | `await` nested in another expression | yes | no |
| `@venizia/no-return-await` | `return await fn()` | yes | no |
| `@venizia/no-await-new-chain` | `await new Runner().run()` | yes | no |
| `@venizia/no-await-promise-chain` | `await` mixed with `.then`/`.catch`/`.finally` | yes | no |
| `@venizia/no-silent-catch` | Silent `catch` or `.catch` | no | no |
| `@venizia/prefer-promise-all` | Consecutive independent `await` declarations | no | yes |
| `@venizia/no-new-error` | `new Error(...)` instead of `getError` / `ApplicationError` | no | yes |
| `@venizia/no-typed-request-json` | Unchecked `req.json<T>()` | no | no |
| `@venizia/typed-route-context` | Route config typed `: IAuthRouteConfig` (not `satisfies`), `valid<T>()`, mismatched `TContextOf` | no | no |
| `@venizia/prefer-tnullable` | `X \| null \| undefined` instead of `TNullable<X>` | yes | no |
| `@venizia/prefer-shared-value-types` | `X \| Promise<X>` or `X \| (() => X)` instead of `TValueOrPromise`/`TValueOrResolver` | no | yes |
| `@venizia/no-shadow-framework-type` | Local type shadowing a `@venizia/*` export | no | yes |
| `@venizia/no-unit-suffixed-quantity` | Exported `number` named `*Ms`/`*Seconds`/`*Bytes`/`timeout`/`ttl`/`duration` instead of `IDuration`/`ISize` | no | yes |
| `@venizia/prefer-execution-sleep` | Hand-written `setTimeout` sleep instead of `Execution.sleep({ duration })` | yes (needs `DurationUnits` import) | yes |
| `@venizia/static-execution-reason` | Dynamic or blank `reason` in system `Execution.run` | no | yes |
| `@venizia/prefer-http-method` | Literal HTTP method (`method: 'get'`) instead of `HTTP.Methods.GET` | yes | yes |
| `@venizia/prefer-framework-api` | Raw pattern replaced by an IGNIS/ARDOR API | no | yes |
| `@venizia/const-class-values` | Exported string-literal union instead of `ConstClass` + `TConstValue` (`warn`) | no | yes |
| `@venizia/zod-schema-convention` | Non-conforming Zod names, `.strict()` instead of `z.strictObject`, `.passthrough()` | partly | yes |
| `typescript/consistent-type-assertions` | Explicit `as X` cast (`as const` and `satisfies` pass) | no | yes |

Opt-in rules (off by default): `@venizia/restrict-execution-call-sites` and `@venizia/no-parent-import` (rewrites `../` to `#src/...`; requires `#src/*` in `package.json` `imports`; `NoParentImportRule.build()` defaults severity to `'warn'`).

Commit the first `bun run lint:fix` pass on its own (`@venizia/blank-line-between-declarations` and `@venizia/arrow-body-style` touch many lines). See [Async Style](../async-style) and [The React tier](./frontend#the-react-tier) for async and React rules.

### Options of the house rules

Set in `lint.toml` as `"@venizia/<rule>" = ["error", { option = value }]`, or via `<Rule>.build(opts)` in `oxlint.config.ts`. TOML lacks `null`: `prefer-tnullable` and `prefer-execution-sleep` accept `source = false` in TOML.

**Quirk:** `@venizia/prefer-http-method` only accepts `string | null` for `source` (not `false`), so disabling its auto-import requires `source: null` in `oxlint.config.ts`.

| Rule | Option | Default | Meaning |
| --- | --- | --- | --- |
| `max-params-own` | `max` | `5` | Max positional params |
| `no-shadow-framework-type` | `allow` / `minLength` | `[]` / `4` | Allowed names / minimum length checked |
| `prefer-tnullable` | `source` | `'@venizia/ignis-helpers/common'` | `TNullable` import; `null`/`false` disables fix |
| `prefer-execution-sleep` | `source` | `'@venizia/ignis-helpers/core'` | `Execution` import; `null`/`false` disables fix |
| `prefer-http-method` | `source` | `'@venizia/ignis-helpers/common'` | `HTTP` import; `null` (TS only) disables fix |
| `no-unit-suffixed-quantity` | `allowed` | `'^(offset\|atEpoch\|expireAt)\|EpochSec$'` | Regex for allowed numeric timestamps/counts (replaces default) |
| `prefer-framework-api` | `hooks` | `true` (`false` in base/browser) | Browser hook rows (re-state `hooks = false` when overriding options in `lint.toml`) |
| `prefer-framework-api` | `ignore` / `extra` | `[]` / `[]` | Skipped pattern IDs / custom pattern rows |
| `const-class-values` | `namePattern` | all exported unions | Regex for gradual adoption |
| `zod-schema-convention` | `schemaName`, `typeName`, `strictCall`, `noPassthrough`, `ignoreTests` | `true` | Toggle naming, `z.strictObject`, `.passthrough()`, and test skip |
| `zod-schema-convention` | `strictPaths`, `noAnyPaths`, `noCoercePaths`, `ignore` | `[]` | Cwd-relative globs for strict/no-any/no-coerce checks, plus ignored names |
| `restrict-execution-call-sites` | `allow` / `allowRoot` | `[]` / `[]` | Globs allowed to call `Execution.run` or open root frames (`isRoot`, `ExecutionFrames.run`/`root`) |

**`prefer-framework-api` pattern IDs:**

- App: `application-error-instanceof`, `process-env`, `env-boolean-comparison`, `env-read-conversion`, `web-storage`, `localhost-url`, `promise-race-timeout`, `parse-number`, `raw-fetch`, `abort-signal-any`, `http-status-literal`.
- Browser hooks (React preset, inside components/hooks only): `match-media`, `window-size`, `window-resize`, `resize-observer`, `intersection-observer`, `online-status`, `online-listener`, `document-visibility`, `visibility-listener`, `before-unload`, `clipboard-write`, `confirm`.

### What the house rules leave alone

- `max-params-own`: inline callbacks in calls/JSX props, signatures fixed by a type, constructors whose params are all `@inject` (`useCallback` callbacks still count).
- `no-call-in-loop-head`: calls inside a function defined in the loop head.
- `const-class-values`: unexported types, unions with non-strings (`null`/`undefined` ignored), `Pick`/`Omit`/`Extract`/`Exclude`/`Record` keys, mapped types.
- `prefer-framework-api`: `process.env` writes/deletes, non-radix-10 `parseInt`, `localhost-url` in `vite.config.*` and `.configs/builders/**`, packages without the relevant `@venizia/*` dependency (or owning the API).
- `zod-schema-convention`: file-local, type-free check - skips `this.schema.extend(...)`, factory results, and schemas in objects; add non-Zod `*Schema` imports to `ignore` if `.pick`/`.omit` triggers.

### Warnings fail the `lint` script

Tests (`**/__tests__/**`, `**/*.test.{ts,tsx,mts,cts}`, `**/*.spec.{ts,tsx,mts,cts}`) are exempt from rules marked `yes` above plus `func-style`, `no-console`, and `default-case` (`no-useless-escape` stays on).

Two rules warn in every preset: `no-useless-escape` and `@venizia/const-class-values`. `bun lint` passes `--max-warnings=0`, so warnings fail CI while `lint:fix` ignores them. When overriding a rule in `[lint.rules]`, repeat its options and re-add test exemptions:

```toml
[lint.rules]
"typescript/consistent-type-assertions" = ["warn", { assertionStyle = "never" }]

[[lint.overrides]]
files = ["**/__tests__/**", "**/*.test.{ts,tsx,mts,cts}", "**/*.spec.{ts,tsx,mts,cts}"]

[lint.overrides.rules]
"typescript/consistent-type-assertions" = "off"
```

## Customising

Use `.configs/linters/lint.toml` for rule severities, overrides, plugins, and ignores:

```toml
[lint]
config = ".configs/linters/oxlint.config.ts"
plugins = ["./acme-plugin.mjs"]   # added alongside @venizia; relative to lint.toml

[lint.rules]
"typescript/no-deprecated" = "error"
"no-console" = "off"
"max-depth" = ["error", 4]
"typescript/prefer-nullish-coalescing" = ["error", { ignorePrimitives = { string = true, number = true } }]

[[lint.overrides]]
files = ["src/services/tests/**/*.ts"]

[lint.overrides.rules]
"@venizia/prefer-promise-all" = "off"
```

### Leave a folder or a file out

```toml
[lint]
ignorePatterns = ["**/*.d.ts", "src/components/shadcn/**", "src/registry/*.generated.ts"]
```

Use project-relative paths for folders and files (no leading `**/`); extension globs such as `**/*.d.ts` match at any depth. `bun fmt` has its own `ignorePatterns` in `fmt.toml`; `.gitignore` covers `dist` and `node_modules`.

### Add to a list: `create()`

For list options or programmatic rules, pass them to `create()` in `.configs/linters/oxlint.config.ts` using rule classes from `@venizia/dev-configs/linters`:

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

`BrowserLintConfig.create` and `ReactLintConfig.create` accept the same `ILintPresetOptions`. Every rule class exposes `NAME` and `build(opts)` (`severity` defaults to `'error'`, except `NoParentImportRule` which defaults to `'warn'`):

| Rule class | Native rule | `build(opts)` options | Default |
| --- | --- | --- | --- |
| `EqeqeqRule` | `eqeqeq` | `mode` (`'always'` \| `'smart'`) | `'smart'` |
| `NoUnusedVarsRule` | `no-unused-vars` | `vars`, `args`, `ignoreRestSiblings`, `varsIgnorePattern`, optional ignore patterns | `'all'`, `'none'`, `false`, `'^_'` |
| `SwitchCaseBracesRule` | `unicorn/switch-case-braces` | `mode` (`'always'` \| `'avoid'`) | `'always'` |
| `NoRestrictedImportsRule` | `no-restricted-imports` | `extraPaths`, `extraPatterns` (added to full `lodash` ban) | `[]` |
| `NoRestrictedPropertiesRule` | `no-restricted-properties` | `extraProperties` (added to `randomUUID` ban) | `[]` |
| `PreferNullishCoalescingRule` | `typescript/prefer-nullish-coalescing` | `ignoreConditionalTests`, `ignoreMixedLogicalExpressions`, `ignoreTernaryTests`, `ignorePrimitives` | unset |
| `NamingConventionRule` | `typescript/naming-convention` | `extraSelectors` (`filter` + `format: null` to allow names) | `[]` |

Set top-level oxlint options by spreading `create()`:

```ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default { ...BaseLintConfig.create(), options: { typeAware: false } };
```

See the [`@venizia/dev-configs/linters` API reference](/references/api/venizia-dev-configs-linters) for all exported rule classes and types.

### Traps

- **Overriding replaces all options.** `"max-depth" = "warn"` drops `3`; always repeat options.
- **Overriding affects tests too.** Re-add a test `[[lint.overrides]]` block to keep tests exempt.
- **Two path bases.** In `lint.toml`, `config`/`ignorePatterns`/`files` resolve from project root, while `plugins` resolves from `lint.toml`'s folder. In `oxlint.config.ts`, globs resolve from that file's folder - prefix them with `**/`.
- **Only `lint.toml` `ignorePatterns` works.** `ignorePatterns` inside `oxlint.config.ts` is ignored; list `**/*.d.ts`, `build/**`, and `release/**` in `lint.toml` if not git-ignored.
- **Filename must stay `oxlint.config.ts`.** Bun treats other names (outside `.mts` / `.oxlintrc.json`) as legacy configs and lints nothing.
- **Unincluded `.js`/`.mjs` files skip `bun check`.** Semantic errors only report on files covered by `tsconfig.json`.
- **Unused disable comments are not reported.** Both `// oxlint-disable-next-line` and `// eslint-disable-next-line` work.

## Formatting with `bun fmt`

Reads `[fmt]` from `.configs/formatters/fmt.toml` (defaults: `tabWidth: 2`, `trailingComma: "all"`, `semi: true`, `bracketSpacing: true`). Formats `.ts`, `.tsx`, `.mts`, `.js`, `.mjs`, `.json`, `.jsonc`, `.yml`, `.yaml`, `.css`, `.html`, `.vue`, and `.md`.

| Key | Starter value | Default | Meaning |
| --- | --- | --- | --- |
| `printWidth` | `100` | `80` | Max line length |
| `singleQuote` | `true` | `false` | Single quotes |
| `arrowParens` | `"always"` | `"always"` | Parenthesize arrow params |
| `flavor` | `"oxfmt"` | Bun default | Pins shared formatter style |
| `ignorePatterns` | none | `[]` | Generated files to skip (`migration/meta/**`, `**/*.md`) |
| `sortPackageJson` | unset | `true` | Sorts `package.json` keys/deps (keeps `exports`, `scripts`, `files`, `publishConfig` order) |
| `sortTailwindcss` | unset | `false` | Sorts Tailwind classes when installed |

IGNIS `fmt.toml` templates also configure `[fmt.sortImports]` (`newlinesBetween = false`, custom `"react"` group first followed by a blank line, then subpath/internal, builtin/external, parent/sibling/index). Monorepo packages can share a root `fmt.toml` via `--config=../../.configs/formatters/fmt.toml` and pass package ignores with `--ignore-pattern 'src/generated/**'`.

## Editor and troubleshooting

**VS Code:** install `oxc.oxc-vscode` and set in `.vscode/settings.json`:

```json
{
  "oxc.configPath": ".configs/linters/oxlint.config.ts",
  "oxc.typeAware": true,
  "typescript.preferences.importModuleSpecifier": "relative"
}
```

The extension reads `oxlint.config.ts` and ignores `lint.toml`, so trust `bun lint` over editor squiggles. Use `"non-relative"` when importing via `#src/*`.

- **Git-ignored file prints "No files found to lint":** pass the file path explicitly or `--no-ignore`.
- **Folders outside workspaces (`scripts/`):** add `.configs/linters/` and `package.json` scripts in that folder.
- **Spurious "No config file found ... Using oxlint's defaults":** happens when a `package.json` (local or ancestor) lists both `eslint` and `oxlint`; `--config` still applies. Verify with a temporary `throw new Error('x')` (`@venizia/no-new-error` must fire) and remove the unused packages.
