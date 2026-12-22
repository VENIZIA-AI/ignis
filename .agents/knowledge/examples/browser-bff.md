---
type: Example
title: browser-bff
description: An IGNIS controller answering its own REST routes from PGlite inside a browser Worker, with no server running - and the data surviving a page reload in OPFS.
resource: examples/browser-bff
tags: [examples, browser, bff, worker, pglite, opfs]
---

<!-- okf:generated:contents start -->

**Contents**

- [What it demonstrates](#what-it-demonstrates)
- [The one workaround left, and the two that were removed](#the-one-workaround-left-and-the-two-that-were-removed)
- [The artifacts plugin sits in two places](#the-artifacts-plugin-sits-in-two-places)
- [The datasource opens on first use](#the-datasource-opens-on-first-use)
- [Migrations are inlined, and the ledger is atomic](#migrations-are-inlined-and-the-ledger-is-atomic)
- [Notable / non-obvious](#notable--non-obvious)
- [Related](#related)

<!-- okf:generated:contents end -->

`browser-bff` is `examples/pglite-quickstart` moved into a browser tab. The model, repository and
controller are copied across with **no change to a single line of class body, decorator, column
definition or `super()` call** - only their import specifiers differ. That is the claim the example
exists to prove.

```bash
bun install && bun run server:dev     # http://localhost:5173
```

The page calls `bff.fetch(...)`, a dedicated Worker answers from PGlite in OPFS, and nothing crosses
a network. `curl` against the dev server returns the SPA shell; the routed URL is
`http://ignis.internal/api/notes`.

## What it demonstrates

- **The domain tier is host-neutral.** Only the datasource is browser-aware: `dataDir` becomes
  `opfs-ahp://ignis-browser-bff` and the `mkdirSync` call goes, because there is no filesystem.
- **OPFS persists across a reload.** Write rows, reload the page, read them back. A reload destroys
  the JS heap and the Worker, and the data never crosses HTTP, so neither memory nor cache can
  explain the rows coming back. Measured on a fresh origin three separate times, dev server and
  production build alike.
- **The error envelope is identical to the server's.** A thrown `ApplicationError` renders the same
  shape here as on Bun - see [error handling flow](/architecture/error-handling-flow.md).
- **A second tab works.** One tab holds the Worker and the OPFS handle; the rest reach it through
  `SharedBFFTransport`. Close the leading tab and a follower is promoted in place, no reload.
- **react-admin talks to it unmodified.** `DefaultRestDataProvider` points at `/api` and reaches the
  network through the global `fetch`, which `BFFFetchBridge.install` answers. Nothing in the front end knows
  a Worker exists.

## The one workaround left, and the two that were removed

`optimizeDeps.exclude: ['@electric-sql/pglite']` stays - Vite's pre-bundling mangles PGlite's WASM
asset resolution, which is that package's packaging, not IGNIS's.

`optimizeDeps.include` and `define: { __filename }` are gone. Both were downstream of ONE fact: every
IGNIS package shipped CommonJS only. Vite serves a linked workspace dependency as-is, so the browser
met a bare `require()` - hence one `include` line per sub-path, added by hand, and forgotten the day
a new sub-path was imported. Rolldown's CommonJS interop shim then read `__filename` on the branch it
takes inside a Worker, hence the second.

Every package in `PURITY_CLAIMS` now ships ES modules only, and
`PurityManifest.assertBrowserEsmEntry` in `scripts/checks/purity/manifest.ts` fails the gate if a claimed sub-path stops publishing a runtime entry in `dist/esm`. Measured
on the production build: the page chunk fell from **682 KB to 54 KB**, because the ESM entry is
tree-shakeable where the CommonJS one was not.

There was a third: an alias pointing `hono/context-storage` at `src/shims/hono-context-storage.ts`,
because `@venizia/ignis-connectors/postgres` imported that module and its body constructs an
`AsyncLocalStorage`. It replaced the module for the entire build, not one call site, so a model using
`PostgresUserAuditEnricher.enrich` had `createdBy` and `modifiedBy` written as `null` on every row with no error. Both
the alias and the shim are gone: the enricher now reads
[`RequestContextRegistry`](/packages/kernel.md), and this Worker installs no resolver, which the
enricher reads as "no request context" - the state its `allowAnonymous` branch already handled.

## The artifacts plugin sits in two places

Vite applies `worker.plugins` to a build only; its dev server runs the top-level `plugins` for a Worker. So
`.configs/builders/vite.config.ts` lists `IgnisArtifactsVitePlugin` in both. With `worker.plugins` alone, `server:dev`
answered 500 for the Worker's `ignis:artifacts` import while the build and the Bun smoke test passed.
`test/dev-server.test.ts` starts the dev server and pins it; CI runs the example's tests in "Built package checks".

## The datasource opens on first use

`@datasource({ driver: PGliteDriver, open: { on: 'first-use' } })` keeps the ~16 MB WASM boot off the first screen: the Worker listens first, and the first request that needs the database runs `configure()` (PGlite, then the migrations). Concurrent first requests share that one open; a failed open is reported to all and retried by the next request. `test/lazy-open.test.ts` boots the application in-process and pins "not open after boot, opened by the first call, one open for concurrent calls". The `opfs-ahp://` and `idb://` data directories need a browser: Bun runs the example on an in-memory PGlite, so those two are exercised by hand in the browser, not by the test.

## Migrations are inlined, and the ledger is atomic

Drizzle's PGlite migrator is `node:fs`-bound, so the SQL arrives through Vite's `?raw` and a small
ledger table records what ran.

The runner is the framework's `RelationalMigrationRunner`, not this example's - it was 70 lines of
transaction handling with a documented crash analysis, which is framework work living in an example.
The example keeps only its `MIGRATIONS` array, and passes `ledger: { schema: 'public', table: 'ignis_browser_migrations' }`
because that is the table its own earlier ledger used and the database lives in the visitor's OPFS.

The DDL and the ledger row go in **one** transaction. Run as two statements they would not: a bare
exec commits when it returns, so an interruption between them leaves the table present and the ledger
empty. The next boot re-runs a bare `CREATE TABLE` and `configure()` rejects forever, with no
recovery inside the application - the user has to clear OPFS by hand. The window lands on the first
ever visit, while the page downloads roughly 16 MB of WASM and data.

Two consequences of wrapping it, both stated on `RelationalMigrationRunner`: PostgreSQL refuses
`CREATE INDEX CONCURRENTLY` inside a transaction block, which Drizzle emits for any `.concurrently()`
index; and the ledger keys on the migration name with no content hash, so editing an already-applied
file is skipped rather than reported.

## Notable / non-obvious

- **PGlite must be `>= 0.5.5`.** 0.5.4 calls a provided filesystem's `init()` twice on first create
  and trips OPFS handle contention. The pin lives in the **root** `package.json` as an
  `overrides` entry - see [gotchas](/conventions/gotchas.md) for why a per-package pin was not
  enough.
- **Many tabs, one Worker.** `src/bff.ts` uses `SharedBFFTransport`, so a second tab is forwarded to
  whichever tab holds the lock instead of failing on the OPFS handle. Without it the second tab is
  dead - see [core-worker](/packages/core-worker.md) for the election and its trade-offs.
- **A failed migration closes its client.** `configure()` used to assign `this.client` only after
  the migrations resolved, so a migration failure orphaned a live `PGlite` still holding its
  OPFS access handles - and every retry then reported `NoModificationAllowedError` instead of the
  real cause. The client is closed before the error is rethrown, so the retry surfaces the migration
  failure itself.
- **No COOP/COEP headers, and no CSP without `unsafe-eval`.** PGlite ships no `SharedArrayBuffer` so
  it needs no cross-origin isolation, but it does call raw `eval()` through Emscripten and dies at
  WASM init without it.
- **`optimizeDeps.exclude: ['@electric-sql/pglite']`** matters: Vite's pre-bundling mangles PGlite's
  WASM asset resolution.
- Errors arrive sanitised unless the application declares an environment. The middleware is
  fail-closed and a browser has no ambient one, so `worker.ts` sets `config.error.environment` from
  `import.meta.env.MODE`, which Vite replaces with the literal `production` in a build. This used to
  be a Hono middleware assigning `context.env`, because the seam was a `protected` hook an
  application could not reach; it is a constructor option now.
- `/favicon.ico` returns the JSON 404 envelope where the server returns an icon. Deliberate - a BFF
  inside a Worker serves no favicon, the page does.

## Related

- [pglite-quickstart](/examples/pglite-quickstart.md)
- [core-worker](/packages/core-worker.md)
- [connectors](/packages/connectors.md)
