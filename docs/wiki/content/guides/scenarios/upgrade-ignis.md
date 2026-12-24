---
title: Upgrade IGNIS With the Migration Blocks
description: Plan, install, codemod, and verify an IGNIS release upgrade using vulcan migrate.
---

# Upgrade IGNIS With the Migration Blocks

Moving your app to a newer IGNIS release? Every breaking change ships structured steps (a migration block) in the changelog, and `vulcan migrate` shows only what touches your code. The example below moves `services/core-api` from `0.4.8` to `0.5.0`. Run all commands at the project root unless noted.

## 1. Commit your work

Commit local changes first; `vulcan migrate apply` refuses a dirty tree unless you pass `--force`.

## 2. Check the plan

```bash
bun node_modules/.bin/vulcan migrate plan --package @venizia/ignis --to 0.5.0 --app services/core-api
```

The plan starts with a heading like `## @venizia/ignis: 0.4.8 to 0.5.0`, lists matches in your code first (with file and line), and puts remaining steps under "No mention found". Read any step with a `Data:` line even when no code file matches, because it covers stored data.

## 3. Bump versions and install

In your root `package.json` catalog, set `@venizia/ignis`, `@venizia/ignis-boot`, `@venizia/ignis-helpers` to `^0.5.0` and `@venizia/dev-configs` to exactly `0.5.1` (0.5.2 removes `devz codemod`, which step 4 runs), plus `hono` to `^5.0.1` (IGNIS 0.5.0 requires Hono 5). Bump `@venizia/ignis-connectors` to `^0.5.0` too if used, then install:

```bash
bun install
```

## 4. Commit and run codemods

Commit the version bump, then run:

```bash
bun node_modules/.bin/vulcan migrate apply --package @venizia/ignis --from 0.4.8 --to 0.5.0 --app services/core-api
```

The command rewrites what it can, stages the result, and prints manual steps left to do.

## 5. Run checks

```bash
cd services/core-api
bun run typecheck
bun run test
bun run lint
```

## Common errors

| Symptom | Fix |
|---|---|
| `devz is not installed in ... or above it` | Pass `--app services/core-api`. |
| Typecheck reports `Property '[OPENING_HANDLES]' is missing` | One `@venizia/*` package (often `@venizia/ignis-connectors`) is on another release line. Align every `@venizia/*` package and run `bun install`. |
| Lint reports `no-console` in `src/index.ts` after `@venizia/dev-configs` moves to `0.5.0` | Replace `console.error` with `LoggerFactory` from `@venizia/ignis-helpers` (below). |

```ts
LoggerFactory.getLogger(['main']).error('Application start failed | Error: %s', error);
```

## Next

- [Migrate an app between releases](https://vulcan.venizia.ai/guides/core-concepts/migrate-between-releases)
- [Changelog](../../changelogs/index.md)
