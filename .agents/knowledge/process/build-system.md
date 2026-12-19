---
type: Playbook
title: Build system
description: How to build IGNIS packages with the Makefile, in the right order.
resource: Makefile
tags: [process, build]
---

<!-- okf:generated:contents start -->
**Contents**

- [Steps](#steps)
- [Related](#related)
<!-- okf:generated:contents end -->

## Steps

1. On a fresh clone or worktree, build before doing anything else. `dist/` is gitignored in every
   package, and every package's `exports` field points at `dist/` - `packages/core-server` importing
   `@venizia/ignis-helpers` resolves to `packages/helpers/dist/...`. Skip this and you get a wall
   of module-resolution errors that have nothing to do with your change.
2. To rebuild everything: `make build` (alias `make build-all`). This runs
   `core core-worker boot docs wiki-links-check wiki-anchors-check api-check api-undocumented` - the `core`
   target pulls in the full dependency chain first, so this also rebuilds `dev-configs`,
   `inversion`, `helpers`, `filter`, and `kernel`.
3. To build one package plus its dependencies: `make <package>`, e.g. `make helpers` runs
   `dev-configs -> inversion -> helpers` in order (each Makefile target declares its dependencies
   as prerequisites). The chain is a DAG, not a line:
   `dev-configs -> inversion -> {filter, helpers} -> kernel -> connectors -> core`, with `boot`
   hanging off `helpers` and `core-worker` off `kernel` beside `connectors`, as leaves that
   `core` does not reach - only applications consume them, which is why `make build-all`
   names both explicitly. `filter` branches off `inversion` alone - it is isomorphic and
   deliberately does not sit after `helpers`. `kernel` needs both `helpers` and `filter`. This
   concept is the canonical copy of the chain - other concepts link here rather than restate it.
4. To build a single package without walking its dependency chain (they're already built):
   `make -C packages/<name> rebuild`, or `make rebuild` inside the package. The root `Makefile` only
   sets `PACKAGES` and includes one file per job: `make/build.mk`, `knowledge.mk`, `release.mk`,
   `lint.mk`, `test.mk` and `help.mk`. The root `Makefile` also includes
   `node_modules/@venizia/vulcan/base/make/vulcan.mk` (with `-include`, so a fresh clone can still
   `bun install`), which supplies `okf-*`, `surface-*`, `symbols-*`, `releases-*`, `vulcan-sync` and
   `vulcan-doctor` from the pinned `@venizia/vulcan` package. Every per-package target (`<pkg>`, `update-`, `lint-`, `fmt-`,
   `test-`, `purity-`, `clean-install-<pkg>`) is generated from `PACKAGES`, so a new package needs only
   that list and, for `make <pkg>`, its line in the dependency graph in `build.mk`. Every package has a
   `Makefile` that sets a few variables and includes `make/project.mk`, which defines `typecheck`,
   `build`, `clean`, `rebuild`, `lint` and `lint-fix`. `rebuild` is `typecheck`, then `clean`, then
   `build`. The type-check comes first on purpose - see step 6. The package `package.json` no
   longer has `build`, `clean`, `rebuild` or `typecheck` scripts, and no `prepublishOnly` (the release
   publishes a tarball packed after the build, with `--ignore-scripts`; a hand-run `npm publish`
   builds nothing, so run `make <package>` first); only `force-update` (the shared
   `scripts/build/force-update.sh`) and, for `boot` and `core-server`, `test` (`bun test ./src`). Examples keep their own scripts.
5. The Makefile variables are `FORMATS` (`esm` by default, or `plain`), `ESM_TSCONFIG`
   (default `.configs/builders/tsconfig.build.json`) and `POST_BUILD` (a package-only shell step
   after the emit). `dev-configs` is `plain` (`tsc` on `tsconfig.json`, output in `dist/`); `boot`
   sets `POST_BUILD := chmod +x dist/esm/clis/*.js`. Every other package builds `esm`, and `core-server`
   and `filter` have a Makefile that only includes `make/project.mk`.
   `build` runs `bun check -p tsconfig.json` first (type-checks `src` AND `src/__tests__`; same
   diagnostics as `tsc --noEmit`, about 10x faster), then
   the one build program: `tsc -p .configs/builders/tsconfig.build.json` (ESNext modules, `bundler`
   resolution, output in `dist/esm`, tests excluded: `__tests__`, `*.test.ts`, `*.spec.ts`), then
   `bun ../../scripts/build/esm-marker.ts`. There is no alias step: sources import each other as
   `#src/...` (the package `package.json` has `"imports": { "#src/*": "./src/*.js" }`, which Bun, `bun test`,
   Vite and TypeScript read) and write relative imports with `.ts`; `rewriteRelativeImportExtensions` in
   `tsconfig.common.json` makes `tsc` emit `.js`. The marker writes `dist/esm/package.json` with
   `"type": "module"`, `"imports": { "#src/*": "./*.js" }` (the `#src` tsc leaves in the emitted `.js` and
   `.d.ts` resolves inside `dist/esm`, for Bun, Node and TypeScript) and the package's `sideEffects` re-rooted - so a bundler and TypeScript (a
   `nodenext` consumer reading the `.d.ts` files) treat everything there as ES modules. Then `POST_BUILD`, then
   `DONE | Build completed successfully!`. Every tool is called by absolute path from the package's
   `node_modules/.bin`, so a recipe never depends on `PATH`. `clean` removes `dist`,
   `*.tsbuildinfo` and `.configs/builders/*.tsbuildinfo`. A package that must skip paths in `lint`/`lint-fix`
   (generated files, bundles) sets `LINT_IGNORE := src/generated.ts dev-dist/**` before the include:
   `--ignore-pattern` for `bun lint` and for `bun fmt`, resolved from the package root (a package may also list paths in `ignorePatterns` of its `lint.toml`). No package ships its
   tests in `dist` - they stay sources under `src/__tests__/` that `bun test` runs directly. A
   package that emits them into `dist` makes a bare `bun test` execute every test once per copy -
   `inversion` reported 111 for 37 tests until its `.configs/builders/tsconfig.build.json` excluded them.
6. Make stops a recipe at the first failing command, and every package's tsconfig inherits
   `noEmitOnError: true` from `packages/dev-configs/src/tsconfig/tsconfig.base.json`. A type error
   anywhere aborts the build and the closing `DONE | Build completed successfully!` never prints.
   `rebuild` runs `typecheck` *before* `clean`, and `typecheck` covers `tsconfig.json` plus every
   program `build` emits (`.configs/builders/tsconfig.build.json`). So a failure leaves the previous `dist/`
   intact instead of emptying it - that ordering is what closes the empty-`dist/` trap. There is
   no exception: `dev-configs` (`FORMATS := plain`) type-checks `tsconfig.json` first like every
   package. Do not trust a scrollback that got truncated; if a build's success is in doubt, rerun
   `bun check -p tsconfig.json` directly in the package and check its exit code.
7. Gotcha: the type-check pass covers `src/__tests__/` too, even though those tests never ship in
   `dist`. A type error in a test file blocks the build of production code that never touches it -
   in both `rebuild` and `build`, for every package.
8. `make purity` bundles every entry in `scripts/checks/purity/manifest.ts` with
   `bun build --target=browser` and fails on node builtins or node globals (`process.`,
   `__dirname`, `__filename`, `createRequire`). Six packages claim a browser-pure surface:
   `inversion`, `filter`, `helpers` (`/core` and `/common` only), `kernel`, `core-worker` and
   `connectors` (engine-client rows waived in the manifest); `make purity-<package>` for the others
   prints a no-op. It reads `dist/`, so run it after a build, never instead of one. Run it on
   Bun >= 1.4.1: `connectors/postgres/supabase [import]` is pure on 1.4.1 and red on 1.4.0. The
   workflows pin `bun-version: '1.5.0'`.
9. Two details keep that gate honest - do not "simplify" them away. It inspects the `--metafile`
   module graph instead of grepping the bundle for a `node:` prefix, because
   `bun build --target=browser` silently stubs unpolyfillable builtins to an empty object, exits 0,
   and leaves no specifier in the output; builtins are matched against `node:module`'s
   `builtinModules`, so a bare `fs` import is caught as well as `node:fs`. And it passes
   `--env=disable`, because Bun otherwise inlines `process.env.NODE_ENV` at compile time and erases
   the exact read the gate exists to catch.
10. `make lint` / `make lint-all` (packages only vs. packages + scripts + `lint-files` for the root package.json, `.github`, `.agents`, `.configs`, the preset templates and the examples + `lint-wiki`) do not build
    anything - run them after a build, not instead of one. `make lint-<package>` takes the directory
    name (`lint-kernel`): it `cd`s into the package and runs `bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0 .` and then `bun fmt --no-script --check` with the root `.configs/formatters/fmt.toml` (`BUN_LINT` and `BUN_FMT` in `make/project.mk`; the two file names are in `make/lint-names.mk`). A warning fails the gate. `make lint-fix` and
    `make lint-fix-<package>` do the same with fixes. `make lint-wiki` lints `docs/wiki/scripts` and
    format-checks the wiki. Packages carry no lint scripts in `package.json`; apps (the
    examples and the VULCAN preset) carry the app script standard in step 13. make does not drive the
    examples; each one runs its own `bun run lint`, `bun run typecheck` and `bun test` from its folder. No project lists `eslint`, `oxlint` or `oxlint-tsgolint`: `bun lint` carries them. The root declares `@venizia/dev-configs` for `scripts/`, and `@venizia/vulcan` for the
    knowledge, atlas and agent tooling. Versions are pinned in
    the root `workspaces.catalog`. Unused disable directives are not reported.
11. Repository scripts under `scripts/` are TypeScript run by Bun with no build; `scripts/tsconfig.json`
    (bun types, bundler resolution, `noEmit`) is what the editor and `make lint-scripts` check - that
    target runs `bun fmt --check` and `bun check -p scripts/tsconfig.json` and is part of `make lint-all`.
    `make test-scripts` runs their unit tests (the `__tests__` directories under each `scripts/<group>/`, positive and negative case per gate).
12. `make clean-install` packs every package and installs each one alone into an empty project
    under the system `tmpdir()` (the one gate that does not use the repository's `.agents/local/tmp`), with its required peers plus the peers `scripts/checks/clean-install/manifest.ts`
    grants a sub-path. It does not build, and it refuses to start when its result could be wrong:
    - a package's newest `src/` file (outside `__tests__`) is newer than its newest `dist/` file -
      run `make build` first. The stamp is the whole `dist/`, not `index.js`, because the build is
      incremental and re-emits only the files a change reaches;
    - a `node_modules` sits in any ancestor of the gate root, or `NODE_PATH`, `~/.node_modules` or
      `~/.node_libraries` exists - any of them would satisfy a missing peer;
    - a non-private package has no claim - a config-only package such as `dev-configs` carries an
      explicit `configOnly` claim and gets no row;
    - a browser-claimed ESM entry (from `scripts/checks/purity/manifest.ts`) matches no row, which would
      skip its browser build.

    After each install it also checks every `@venizia/*` entry in the sandbox `bun.lock` resolves to
    the packed tarball, not the registry. One blind spot remains: a granted peer brings its own
    required peers (granting `@hono/zod-openapi` also installs `hono`), so the gate cannot see a
    leak of such a transitive peer into the entry it was granted to.
13. **Apps share one script standard**, backend or frontend: the examples and the app preset of
    `presets/app`. `server:dev` runs the app (`NODE_ENV=development bun run
    src/index.ts`, or the Vite dev server), `compile` is `bun scripts/compile.ts` for a backend example (the app preset runs
    `bun .configs/builders/compile.ts`; the two frontend examples keep `sh scripts/compile.sh`),
    `typecheck` is
    `bun check`; `lint` is `bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0` and `lint:fix` the same without that flag and with `--fix`; `fmt` is `bun --config=.configs/formatters/fmt.toml fmt --no-script` (a script, so a bare `bun lint` and `bun fmt` use the project's files), `test` is `bun test` and `clean`
    is `sh scripts/clean.sh`. There is no `dev`, `start`, `build`, `rebuild`, `preview`, `server:prod` or
    `compile:linux`; domain extras (`migrate:dev`, `seed:authz`, `generate`) stay beside them. The other
    logic lives in `scripts/*.sh` (POSIX `sh`, `set -eu`, run with `sh`). A backend `compile` runs
    `compile.ts` straight from the package script, with no `compile.sh` wrapper (compile an example with
    `bun run compile` in its folder): `BunCompiler.compile` with `define: await BuildInfoStamp.define()` writes
    `dist/bin` (the target comes from `BUN_TARGET`), and `src/index.ts` calls `await
    BuildInfoStamp.register()`, so `@venizia/ignis-boot` is a runtime dependency. `tsconfig.json`
    includes `scripts` and uses `module: preserve` with `moduleResolution: bundler`: under `nodenext` a
    package without `"type": "module"` is CommonJS and `compile.ts` cannot use top-level `await`
    (TS1309). `make preset-smoke` runs typecheck, lint, test and compile on a generated app, checks
    the stamp is inside `dist/bin`, calls `/api/hello` on the binary and checks `clean` removes `dist`.

`make examples-check` type-checks every example (its `typecheck` script, `bun check`, which follows the project references of a solution `tsconfig.json`; `tsc --noEmit -p` on one checks nothing) and runs its `lint` script (which carries `--max-warnings=0`), against the built
packages and reports every failing example before it fails; CI runs it after `make build-all` and the workspace
bin link. `make lint-all` only format-checks the examples, so a lint error or a type a package forgot to export
breaks here first. An error fails the gate, and so does a warning (the type-cast rule).

## Related

- [Makefile targets](/reference/makefile-targets.md)
- [Gotchas](/conventions/gotchas.md)
- [Testing](/process/testing.md)
- [Debugging](/process/debugging.md)
- [Git workflow](/process/git-workflow.md)
