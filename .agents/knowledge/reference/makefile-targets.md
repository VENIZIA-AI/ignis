---
type: Reference
title: Makefile targets
description: Every make target, its prerequisites, and what it does (generated).
resource: Makefile
tags: [reference, make, build]
generated:
  by: process:okf-gen
---

> Generated from source - do not edit; run `make okf-gen`. Playbook: [build system](/process/build-system.md).

**123 targets.**

| Target | Depends on | Description |
|---|---|---|
| `make all` | `build` | Rebuilds all packages (alias for 'build-all'). |
| `make api-check` | - | Gate: the API reference pages are fresh. Needs a build. |
| `make api-gen` | - | Write the API reference pages (docs/wiki/content/references/api) from the built .d.ts. |
| `make api-undocumented` | - | Gate: every export has TSDoc. Needs a build. |
| `make atlas-releases` | - | Print the releases atlas computes from the git tags. |
| `make atlas-symbols` | - | Print the symbols atlas reads from the built .d.ts. |
| `make boot` | `helpers` | Rebuild one package, after its dependencies. |
| `make build` | `build-all` | Rebuilds all packages (alias for 'build-all'). |
| `make build-all` | `core core-worker boot docs wiki-links-check wiki-anchors-check api-check api-undocumented` | Rebuilds all packages in order, then the wiki and its checks. |
| `make build-checks` | - | Gate: the built output - self-contained sourcemaps, the oxlint subpath loads no ESLint, every value typed in an entry exists at runtime. Needs a build. |
| `make catalog-check` | - | Gate: every catalogued dep is referenced as "catalog:", none drifted. |
| `make changelog-check` | - | Gate: every Breaking Change changelog entry since the cutover carries a valid migration block. |
| `make clean` | - | Clean build artifacts from all packages. |
| `make clean-install` | - | Load every published sub-path from packed tarballs in an empty project. |
| `make clean-install-boot` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-connectors` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-core` | `clean-install-core-server` | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-core-server` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-core-worker` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-dev-configs` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-filter` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-helpers` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-inversion` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make clean-install-kernel` | - | Load one package's sub-paths from a clean install. Needs a build. |
| `make conflict-markers-check` | - | Fail when a tracked file holds a git conflict marker |
| `make connectors` | `kernel` | Rebuild one package, after its dependencies. |
| `make controls-check` | - | Gate: every registered positive-control test still exists (scripts/checks/controls.json). Needs dev-configs built. |
| `make core` | `core-server` | Rebuild one package, after its dependencies. |
| `make core-server` | `connectors boot` | Rebuild one package, after its dependencies. |
| `make core-worker` | `kernel` | Rebuild one package, after its dependencies. |
| `make dev-configs` | - | Rebuild one package, after its dependencies. |
| `make docs` | - | Rebuilds wiki (VitePress) for GitHub Pages; fails on a server render error or a home page without footer and canvases. |
| `make examples-check` | - | Gate: every example type-checks against the built packages and passes its lint. Needs a build. |
| `make filter` | `inversion` | Rebuild one package, after its dependencies. |
| `make fmt-files` | - | Format check / write of package.json, .github, .agents, .configs, presets and examples. |
| `make fmt-scripts` | - | Format check + bun check type-check of scripts/ / format scripts/. |
| `make fmt-wiki` | - | Lint docs/wiki scripts and check its format / the same with --fix and write mode. |
| `make help` | - | Show this help message (a bare 'make' does the same). |
| `make helpers` | `inversion` | Rebuild one package, after its dependencies. |
| `make install` | - | Install all dependencies with bun. |
| `make inversion` | `dev-configs` | Rebuild one package, after its dependencies. |
| `make kernel` | `helpers filter` | Rebuild one package, after its dependencies. |
| `make lint` | `lint-packages` | lint-<pkg> for every package. |
| `make lint-all` | `lint-packages lint-scripts lint-files lint-wiki changelog-check` | lint-packages, lint-scripts, lint-files (package.json, .github, .agents, .configs, presets, examples), lint-wiki and changelog-check. |
| `make lint-boot` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-connectors` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-core` | `lint-core-server` | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-core-server` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-core-worker` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-dev-configs` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-files` | - | Format check / write of package.json, .github, .agents, .configs, presets and examples. |
| `make lint-filter` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-fix` | `lint-fix-packages fmt-files fmt-scripts fmt-wiki` | Fix what lint-all checks: lint-fix-<pkg> for every package, fmt-files, fmt-scripts and fmt-wiki. |
| `make lint-fix-boot` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-connectors` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-core` | `lint-fix-core-server` | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-core-server` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-core-worker` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-dev-configs` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-filter` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-helpers` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-inversion` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-kernel` | - | Apply oxlint --fix, ESLint --fix and bun fmt to one package. |
| `make lint-fix-packages` | `lint-fix-dev-configs lint-fix-inversion lint-fix-filter lint-fix-helpers lint-fix-boot lint-fix-kernel lint-fix-connectors lint-fix-core-worker lint-fix-core-server` | - |
| `make lint-helpers` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-inversion` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-kernel` | - | oxlint + ESLint (naming-convention) + bun fmt check of one package. |
| `make lint-packages` | `lint-dev-configs lint-inversion lint-filter lint-helpers lint-boot lint-kernel lint-connectors lint-core-worker lint-core-server` | lint-<pkg> for every package. |
| `make lint-scripts` | - | Format check + bun check type-check of scripts/ / format scripts/. |
| `make lint-wiki` | - | Lint docs/wiki scripts and check its format / the same with --fix and write mode. |
| `make okf-check` | - | Gate: OKF v0.2 conformance. |
| `make okf-check-strict` | - | Gate: OKF v0.2 plus the house rules - links, style, coverage, freshness. |
| `make okf-coverage` | - | Report bundle coverage against the source inventory. |
| `make okf-gen` | - | Regenerate source-derived reference content. |
| `make preset-build` | - | Write the VULCAN preset (packages/core-server/dist/presets) with this workspace's versions. |
| `make preset-smoke` | - | Gate: an app created from the packed preset typechecks, lints, tests and answers /api/hello. Needs a build. |
| `make purity` | - | Gate: every entry claimed browser-pure has no node builtin or global. |
| `make purity-boot` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-connectors` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-core` | `purity-core-server` | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-core-server` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-core-worker` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-dev-configs` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-filter` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-helpers` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-inversion` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-kernel` | - | Gate: one package's browser-pure entries. Needs a build. |
| `make purity-test` | - | Run the purity probe's own regression tests. |
| `make release` | - | Dispatch the release workflow once for the whole plan, e.g. ARGS="kernel --mode prerelease --yes"; a stable (patch, minor, major) releases from main with its own scope: ARGS="--mode patch --dry-run"; ARGS="--plan <printed plan> --yes" continues a run that stopped. |
| `make release-plan` | - | Print the release plan (dependency order), dispatch nothing. |
| `make runners-check` | - | Fail when a tracked file runs an unscoped package by name (bunx, bun x, npx, pnpm dlx) |
| `make setup-hooks` | - | Configure git to use .githooks directory. |
| `make split-report` | - | Report hub files, stray types, missing barrels, long files, cycles (informational). |
| `make surface-check` | - | Gate: the public surface equals the snapshot. Needs a build. |
| `make surface-gen` | - | Snapshot every exported symbol into .agents/knowledge/reference/public-surface.md. Needs a build. |
| `make test-all` | `test-dev-configs test-inversion test-filter test-helpers test-boot test-kernel test-connectors test-core-worker test-core-server` | test-<pkg> for every package with a suite (BUN_TEST_FLAGS, default --parallel=6). |
| `make test-boot` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-connectors` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-core` | `test-core-server` | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-core-server` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-core-worker` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-dev-configs` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-filter` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-helpers` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-inversion` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-kernel` | - | Run one package's suite with BUN_TEST_FLAGS. Needs a build. |
| `make test-scripts` | - | Run the repository gate scripts' own regression tests. |
| `make tmp-leak-check` | - | test-all and test-scripts, then fail if the run left anything in the system temp or in .agents/local/tmp. |
| `make update` | `install` | Alias of 'install'; to raise one package's deps use 'update-<pkg>'. |
| `make update-boot` | - | Force update one package's dependencies from NPM. |
| `make update-connectors` | - | Force update one package's dependencies from NPM. |
| `make update-core` | `update-core-server` | Force update one package's dependencies from NPM. |
| `make update-core-server` | - | Force update one package's dependencies from NPM. |
| `make update-core-worker` | - | Force update one package's dependencies from NPM. |
| `make update-dev-configs` | - | Force update one package's dependencies from NPM. |
| `make update-filter` | - | Force update one package's dependencies from NPM. |
| `make update-helpers` | - | Force update one package's dependencies from NPM. |
| `make update-inversion` | - | Force update one package's dependencies from NPM. |
| `make update-kernel` | - | Force update one package's dependencies from NPM. |
| `make vulcan-doctor` | - | Gate: the project follows VULCAN (config, Makefile include, rules, adapters). |
| `make vulcan-sync` | - | Write the gitignored agent adapters (CLAUDE.md, .claude/) with VULCAN. |
| `make wiki-anchors-check` | - | Gate: every wiki '#fragment' link resolves. Needs a build (make docs). |
| `make wiki-links-check` | `conflict-markers-check` | Gate: every source path the wiki and knowledge bundle name exists. |
