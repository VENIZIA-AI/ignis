# The `devz` command

`@venizia/dev-configs` ships a `devz` command for cleaning, the repository checks and the codemods. Linting and formatting are `bun lint` and `bun fmt`: see [Lint and format](./lint).

| Command | What it does |
|---|---|
| `devz clean` | Removes `dist`, `node_modules/.cache` and the `*.tsbuildinfo` files in the project root |
| `devz check <name>` | Runs one of the checks listed under [The `devz check` commands](#the-devz-check-commands) |
| `devz codemod <name>` | Runs one of the codemods listed under [The `devz codemod` commands](./codemods) |

`devz clean` takes no argument: `--help` prints the usage, and any other argument exits 2 and deletes nothing.

## Run the tools with `bun run`

<!-- runners: example -->
The npm names `vulcan`, `devz`, `ardor` and `ignis` belong to unrelated packages. `bunx devz`, `bun x devz` and `npx devz` can run that foreign code, and `--no-install` does not protect you: a copy that an earlier bare run cached is used anyway. Run the copy your project installed:

```bash
bun run devz clean
node_modules/.bin/devz clean
```

`node_modules/.bin/<bin>` is the strict form: `bun run <name>` falls back to your `$PATH` when no local bin matches, so a global copy of the same name would run. Remove any global copy (`bun pm ls -g`, `npm ls -g`).

Use the same form in a Makefile, a git hook and a workflow; inside a `package.json` script the bare `devz` is the linked bin and is fine. Every `devz ...` command on this page runs as `bun run devz ...`. A scoped package (`bun x @venizia/vulcan project init`) is ours; pin its version when a command repeats.

To drop a copy an earlier run cached, delete `~/.bun/install/cache/.bunx-*/{vulcan,devz,ardor,ignis,vulcan-atlas}@*` and `~/.npm/_npx/*/node_modules/{vulcan,devz,ardor,ignis}`. If you find one, assume the foreign code ran: check that machine and rotate the tokens it held.

## The `devz check` commands

**`devz check purity --claims <file> [package] [--json]`**

- Bundles every entry your claims file lists as browser-pure with `bun build --target=browser`.
- Fails on a Node builtin, a Node global, an unresolved import, or a path into `@venizia/dev-configs`.
- Needs a build. `[package]` limits it to one package and exits 1 when it matches nothing.
- `--json` prints the verdict without machine paths.
- See [Checking browser purity](#checking-browser-purity).

**`devz check module-cycles <dir> [--max <n>]`**

- Lists the import cycles of a built ES module folder, such as `packages/kernel/dist/esm`. `--dist <dir>` names the folder as an option instead.
- Exits 1 when there are more than `--max` (no bound by default), 2 on a usage error.
- Bun turns every member of a cycle into a lazy initializer, so a barrel `export *` over one can leave its exports undefined.

**`devz check split-report [--dist <dir>] [folder...]`**

- A report, never a gate: hub files, files with two or more exported classes, `types.ts` and `constants.ts` outside `common/`, scope folders without a barrel, files over 500 lines, and the import cycles of `--dist` (default `dist`; `dist/esm` in IGNIS).
- With no folder it reads every `packages/*` and `examples/*` that has a `src/`.

**`devz check catalog [--glob <pattern>]... [--pinned <file>]... [--preset-prefix <prefix>]`**

Guards dependency ranges against the root `workspaces.catalog`:

- A catalogued dependency in `dependencies` or `devDependencies` is `catalog:` (`npm publish` ships it verbatim).
- A `peerDependencies` range is never `catalog:`, and every catalog entry is used.
- `packages/*/package.json` is always read; `--glob` adds more.
- `--pinned` names a manifest outside the workspace, whose ranges must equal the catalog's.
- A file under `--preset-prefix` may use `catalog:` in its peers.

**`devz check test-weight [--top <n>] <junit.xml>...`**

- Reads the JUnit report of `bun test --reporter=junit`: totals, time per package, the heaviest files, how many files hold 80% of the time, the same suite and case name in more than one file, files with zero assertions, and skips.
- A `--parallel` run times each file under contention; re-time a suspect file alone.

**`devz check test-dead-code`**

- Lists the support files under `__tests__` (fixtures, helpers) that no other file refers to by name or path.
- It reads the tracked files with `git grep`, so it needs a git repository. A file only its folder path refers to is listed as `folder-referenced`, since a scan of that folder may load it; the rest are `unreferenced`. An argument exits 2.
- They are candidates: delete one and run the suite before trusting it.

**`devz check test-mutate <ledger.json>`**

- Replays a mutation ledger: for each line it applies the break to a file, runs the survivor and the candidate test, and restores the file.
- The survivor must go red, or the line fails and exits 1.
- A `vacuous` line works the other way: the candidate must stay green under the mutant and under a `secondMutant`, or it proves something.

**`devz check test-controls <registry.json>`**

- Fails when a registered positive-control (a test, or a negative fixture file, that proves a gate can fail) has been deleted or renamed. An entry is of type `test` or `file`.

## Checking browser purity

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

`IPurityOptions` also takes `workspaceScope` (default `@venizia/`): the scope `external` may not name.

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
