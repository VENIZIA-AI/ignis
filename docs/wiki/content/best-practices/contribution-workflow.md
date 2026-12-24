# Contribution Workflow

IGNIS is a nine-package Bun monorepo. Every change flows from a feature branch into `develop` (never directly to `main`), must build in dependency order, and must pass the repository Makefile gates.

## 1. Branching and Setup

- Target all pull requests at `develop` (`main` only merges from `develop`).
- Use `feature/<name>`, `fix/<name>`, `docs/<name>`, or `chore/<name>` branch names.
- Requires **Bun >= 1.5**.

```bash
git clone https://github.com/YOUR_USERNAME/ignis.git
cd ignis
make install
git remote add upstream https://github.com/VENIZIA-AI/ignis.git
make setup-hooks
```

`make install` runs `bun install` (no workspace package defines a `postinstall` script, so installing never bumps published versions). To pull the latest published npm dependencies for one package intentionally, run `make update-<pkg>`.

## 2. Package Build Order

Packages build along this dependency chain:

```
dev-configs -> inversion -> {filter, helpers} -> kernel -> connectors -> core-server
```

`boot` depends on `helpers` (and `inversion`) and is consumed by applications (`core-server` uses it only as a dev dependency for tests). `core-worker` depends on `kernel` and sits beside `connectors`, never depending on `core-server`.

| Directory | npm name | Build prerequisites | Role |
|-----------|----------|---------------------|------|
| `dev-configs` | `@venizia/dev-configs` | - | Shared lint presets and TypeScript configs |
| `inversion` | `@venizia/ignis-inversion` | `dev-configs` | IoC container and DI primitives |
| `filter` | `@venizia/ignis-filter` | `inversion` | Isomorphic filter language |
| `helpers` | `@venizia/ignis-helpers` | `inversion` | Utilities, loggers, crypto, Redis, queues, sockets |
| `boot` | `@venizia/ignis-boot` | `helpers` | Artifact scanner and Bun/Vite plugins |
| `kernel` | `@venizia/ignis-kernel` | `helpers`, `filter` | Browser-pure base classes, REST controllers, auth seam |
| `connectors` | `@venizia/ignis-connectors` | `kernel` | PostgreSQL, SQLite, Typesense, Meilisearch, HTTP |
| `core-worker` | `@venizia/ignis-worker` | `kernel` | Browser Worker host |
| `core-server` | `@venizia/ignis` | `connectors`, `boot` | Server framework (`make core` aliases `make core-server`) |

Modifying an upstream package (for example `inversion` or `kernel`) requires rebuilding downstream packages before running tests. The Makefile resolves those prerequisites automatically.

## 3. Makefile Commands

| Command | What it does |
|---------|--------------|
| `make install` / `make update` | Runs `bun install` |
| `make build` / `make build-all` | Rebuilds `core`, `core-worker`, `boot`, `docs`, then runs `wiki-links-check`, `wiki-anchors-check`, `api-check`, and `api-undocumented` |
| `make <pkg>` | Rebuilds one package after its prerequisites (`core` aliases `core-server`) |
| `make update-<pkg>` | Force-updates one package's dependencies from npm (available for all 9 packages) |
| `make clean` | Removes build artifacts from all packages |
| `make lint` | Lints and checks formatting for all 9 packages |
| `make lint-all` | Runs `lint-packages`, `lint-scripts`, `lint-files`, `lint-wiki`, and `changelog-check` (PR bar: zero warnings, zero errors) |
| `make lint-fix` / `make lint-fix-<pkg>` | Auto-fixes lint and formatting issues |
| `make test-all` / `make test-<pkg>` | Runs all 9 package test suites or one package suite |
| `make setup-hooks` | Points `core.hooksPath` at `.githooks` |
| `make help` | Prints every available target |

> [!IMPORTANT] Always run tests through Make
> Use `make test-all` or `make test-<pkg>` rather than a bare `bun test`. The Makefile sets `NODE_ENV=test APP_ENV_LOGGER_FOLDER_PATH=$PWD/app_data/logs` and passes `BUN_TEST_FLAGS` (default `--parallel=6`, which implies `--isolate`) plus `--max-concurrency=6`. All 9 packages have a `test-<pkg>` target (`test-dev-configs`, `test-inversion`, `test-filter`, `test-helpers`, `test-boot`, `test-kernel`, `test-connectors`, `test-core-worker`, `test-core-server`).

> [!NOTE] Tests run against built output
> A package's tests read its own `src/`, but the other `@venizia/*` packages it imports resolve to their built `dist/`. Always build before testing. Each package's `make rebuild` runs `typecheck` before deleting `dist/`, so a compile error stops the build before removing working output.

## 4. Commit and PR Rules

1. Open or reference a GitHub issue in `VENIZIA-AI/ignis` first.
2. Prefix every commit message and PR title with the issue number followed by a Conventional Commits subject (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`):

```bash
git commit -m "[#38] fix(helpers): encode copy source so non-ASCII keys copy"
git commit -m "[#42][#44] feat(kernel): validate route auth config at boot"
```

3. Before opening a PR against `develop`, run the full local check:

```bash
make lint-all
make build
make test-all
```

4. In the PR description, explain what changed and why, add `Closes #<issue>` for each resolved issue, and document any breaking change explicitly.

## See Also

- [Code Style Standards](./code-style-standards/) - Coding and linting rules enforced by `make lint-all`
- [Architectural Patterns](./architectural-patterns) - Package layering and boot design
- [Testing Strategies](./testing-strategies) - Writing isolated tests for IGNIS
