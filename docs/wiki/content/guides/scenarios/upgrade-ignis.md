# Upgrade IGNIS With the Migration Blocks

This page moves an app to a newer IGNIS release and applies what changed. Every breaking change ships steps, called a migration block, in the changelog. The command `vulcan migrate` reads the blocks and shows the ones that touch your code. The example below moves from 0.4.8 to the next release.

## Steps

Run at the project root unless said otherwise.

### 1. Commit your work

Commit your work before you start.

### 2. See the plan

```bash
bun node_modules/.bin/vulcan migrate plan --package @venizia/ignis --to next --app services/core-api
```

The plan lists the steps that name something in your code first, with file and line. The rest appear under "No mention found". A step with a "Data:" line is about stored data. Read it even when nothing in your code is named.

### 3. Change the versions and install from scratch

In the root `package.json` catalog, set `@venizia/ignis`, `@venizia/ignis-boot`, `@venizia/ignis-helpers` and `@venizia/dev-configs` to `next` and `hono` to `^5.0.1`. Set `@venizia/ignis-connectors` to `next` too if your app uses it. Then install from scratch:

```bash
rm -rf node_modules services/*/node_modules bun.lock
bun install
```

### 4. Commit and run the codemods

Commit, then run the codemods:

```bash
bun node_modules/.bin/vulcan migrate apply --package @venizia/ignis --from 0.4.8 --to next --app services/core-api
```

The command rewrites what it can, stages the result, and prints the steps left to do by hand.

### 5. Check

```bash
cd services/core-api
bun run typecheck
bun run test
bun run lint
```

## What you see

The plan starts with a heading like "## @venizia/ignis: 0.4.8 to 0.5.0-32".

## Common errors

| Symptom | Fix |
| --- | --- |
| `devz is not installed in ... or above it` | Pass `--app services/core-api`. |
| The typecheck says `Property '[OPENING_HANDLES]' is missing` | Two copies of a framework package are installed. Remove `node_modules` and `bun.lock` and install again. |
| Lint reports `no-console` in `src/index.ts` after `@venizia/dev-configs` moves to `next` | Replace `console.error` with the logger line below the table, and import `LoggerFactory` from `@venizia/ignis-helpers`. |
| Framework imports from `hono` fail after the move to 0.5.0 | IGNIS 0.5.0 needs Hono 5: set `"hono": "^5.0.1"`. |

```ts
LoggerFactory.getLogger(['main']).error('Application start failed | Error: %o', error);
```

## Next

- [Migrate an app between releases](https://vulcan.venizia.ai/guides/core-concepts/migrate-between-releases)
- [Changelog](../../changelogs/index.md)
