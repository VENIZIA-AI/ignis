# The `devz` command

Need to clean build output or run repository quality gates? `@venizia/dev-configs` ships the `devz` CLI for cleaning and repo checks (linting and formatting use `bun lint` and `bun fmt` instead - see [Lint and format](./lint)).

| Command | Behavior |
| --- | --- |
| `devz clean` | Deletes `dist`, `node_modules/.cache`, and root `*.tsbuildinfo`; takes no arguments (`--help` prints usage; any other arg exits 2 and deletes nothing) |
| `devz check <name>` | Runs one of the repository checks below |
| `devz codemod <name>` | Removed in 0.5.2 (exits 1); run on 0.5.1 before upgrading ([codemods](./codemods)) |

## Run the tools with `bun run`

> [!CAUTION]
> **Never invoke devz, vulcan, ardor, or ignis with bunx, bun x, or npx**
>
> The unscoped npm names `vulcan`, `devz`, `ardor`, and `ignis` belong to unrelated third-party packages. `bunx devz`, `bun x devz`, and `npx devz` can run foreign code, and `--no-install` does not block an already-cached copy.

Always execute the local project copy:

```bash
bun run devz clean
node_modules/.bin/devz clean
```

`node_modules/.bin/<bin>` is strictest because `bun run <name>` falls back to `$PATH` when no local binary matches. Remove any global installs (`bun pm ls -g`, `npm ls -g`). Use the local form in Makefiles, git hooks, and CI; bare `devz` is safe only inside `package.json` scripts. Scoped commands like `bun x @venizia/vulcan project init` target VENIZIA's scope (pin the version when repeating).

Delete any cached unscoped copies at `~/.bun/install/cache/.bunx-*/{vulcan,devz,ardor,ignis,vulcan-atlas}@*` and `~/.npm/_npx/*/node_modules/{vulcan,devz,ardor,ignis}`. If any exist, assume foreign code ran and rotate tokens on that machine.

## The `devz check` commands

Run every check via `bun run devz check ...`:

- **`purity [package] --claims <file> [--json]`:** Bundles claimed entries with `bun build --target=browser --format=esm --env=disable`. Fails on Node builtins (`node:` or bare), unguarded globals (`process.`, `globalThis.process.`, `__dirname`, `__filename`, `createRequire(`, `require(`, `Bun.`), unresolved externals, or paths reaching `@venizia/dev-configs`. Needs built output; `[package]` filters to one package (exits 1 on no match); `--json` strips machine paths. See [Checking browser purity](#checking-browser-purity).
- **`module-cycles <dir> [--max <n>]`:** Lists import cycles in a built ESM directory (`--dist <dir>` works instead of positional `<dir>`). Exits 1 when cycles exceed `--max` (unbounded by default), 2 on usage errors. Bun compiles cycle members into lazy initializers, so barrel `export *` across a cycle can leave exports `undefined`.
- **`split-report [--dist <dir>] [folder...]`:** Non-gating report: `types.ts`/`constants.ts` hubs (>10 exports), files with 2+ exported classes (except `Abstract*`/`Base*` pairs), `types.ts`/`constants.ts` outside `common/`, folders without `index.ts`, files >500 lines, and import cycles in `--dist` (default `dist`; `dist/esm` in IGNIS). No folder scans every `packages/*` and `examples/*` with `src/`.
- **`catalog [--glob <pattern>]... [--pinned <file>]... [--preset-prefix <prefix>]`:** Enforces `workspaces.catalog` across `packages/*/package.json` (plus `--glob` matches): catalogued `dependencies`/`devDependencies` must use `catalog:` (always publish with `bun publish`, never `npm publish`, which ships `catalog:` verbatim), `peerDependencies` must never use `catalog:` (except under `--preset-prefix`), every catalog entry must be referenced, and `--pinned` manifests outside the workspace must match the exact catalog range.
- **`test-controls <registry.json>`:** Reads `{ "controls": [...] }` and fails (exit 1) if a registered positive-control test (`type: "test"`, default, matching `titlePattern` with `min` default `1`) or negative fixture (`type: "file"`) is missing or renamed.

## Checking browser purity

Supply a claims file exporting `PURITY_CLAIMS` (and optionally `PURITY_OPTIONS`):

```typescript
// scripts/checks/purity/manifest.ts
import type { IPurityClaim, IPurityOptions } from '@venizia/dev-configs/checks';

export const PURITY_CLAIMS: IPurityClaim[] = [
  { package: 'inversion' },
  { package: 'helpers', subpaths: ['./core', './common'] },
  { package: 'connectors', impure: { './typesense': ['default'] } },
];

export const PURITY_OPTIONS: IPurityOptions = { esmEntryPrefix: './dist/esm/' };
```

```bash
bun run devz check purity --claims scripts/checks/purity/manifest.ts
bun run devz check purity kernel --claims scripts/checks/purity/manifest.ts
```

| Field | Default | Meaning |
| --- | --- | --- |
| `claim.package` | required | Directory under `packages/` whose `exports` map is probed |
| `claim.subpaths` | all published | Restrict to listed `exports` keys; every listed key must exist |
| `claim.external` | none | Third-party specifiers excluded per sub-path (workspace-scoped names are refused) |
| `claim.impure` | none | Sub-paths and conditions expected to fail; stale waivers fail loudly |
| `options.esmEntryPrefix` | none | Prefix every claimed runtime entry must publish under (such as `./dist/esm/`) |
| `options.workspaceScope` | `'@venizia/'` | Scope prefix blocked in `external` |

Rows derive automatically from `exports`, so new sub-paths are probed immediately. Temporary metafiles live under `.agents/local/tmp` in the working directory (never system temp) and are removed after probing. `@venizia/dev-configs/checks` exports `PurityManifest.build`, `PurityProbe.probeEntry`, and `PurityCheck.run` for tests; it is Bun-only and must never enter browser code.
