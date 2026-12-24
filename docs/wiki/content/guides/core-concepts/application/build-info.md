---
title: Stamping a build
description: Bake the commit, branch and build time into the binary at compile, resolve them from git when you run from source, and read them back from GET /health/stats
difficulty: beginner
---

# Stamping a build

A running service cannot say which commit it is. `BuildInfoStamp` fixes that with no generated file: the compile bakes the stamp into the binary, and a run from source resolves it from git when the application starts. `GET /health/stats` reports it.

```typescript
// .configs/builders/compile.ts - the compile bakes the stamp in
import { BunCompiler } from '@venizia/dev-configs/compilers';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/service',
  define: await BuildInfoStamp.define(),
});
```

```typescript
// src/index.ts - register once before the application starts
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

await BuildInfoStamp.register();
```

If you call `Bun.build` directly, pass `define: await BuildInfoStamp.define()` there too. Pass `define({ root })` when a build runs outside the package root.

## Before you start

- `@venizia/ignis-boot` and `@venizia/dev-configs` in the application. `@venizia/ignis-boot/build-info` imports no TypeScript, so importing it at runtime does not pull the scanner into the bundle.
- The resolver runs under **bun** and calls `git` with `execFile` (no shell).

## How it works

| Where it runs | `register()` uses |
|---|---|
| A compiled binary | The stamp `define()` baked in at compile (never runs `git` or reads disk) |
| `bun run src/index.ts`, `bun --watch`, a test | `BuildInfoResolver`: CI variables, then `git`, then `package.json` |

`define()` reads the stamp once when the compile starts (so `builtAt` is compile time) and returns `{ IGNIS_BUILD_INFO: '<JSON>' }`. `BuildInfoStamp.GLOBAL_NAME` holds that name. Because a compiled binary ships no `node_modules`, no `.git`, and no readable `package.json` (and Distroless images have no `git`), baking at compile avoids any runtime disk read.

`register()` sets `commit`, `branch`, and `builtAt` in a `globalThis` slot keyed by `Symbol.for`, so duplicate package copies in one process still see one stamp. It leaves `service` and `version` to each application's `getAppInfo()`.

The baked record also holds `frameworks`: the installed version of each `@venizia/*` package in `dependencies` and `devDependencies` (read from `node_modules` above the package root, omitting uninstalled packages). `register()` does not register `frameworks` and `/health/stats` does not report it; read `BuildInfoResolver.getInstance().resolve()` or `IGNIS_BUILD_INFO` when a tool needs it.

## Read it back

`GET /health/stats` reports the stamp with process and memory figures. The route is closed unless you open it - see [Health check](/extensions/components/health-check).

```json
"build": {
  "service": "@acme/orders", "version": "1.4.2",
  "commit": "8f80b2a90d12", "branch": "develop",
  "builtAt": "2026-09-10T15:00:00.000Z"
}
```

## Wire the CI variables when `git` will not be there

The resolver reads environment variables **first**, then `git`, then `package.json`. A tarball or Docker build has no `.git`, so export these variables in the compile step where `define()` runs:

| Your pipeline exports | Fills |
|---|---|
| `APP_ENV_BUILD_VERSION` or `APP_BUILD_VERSION` | `version` |
| `APP_ENV_BUILD_COMMIT_TAG` or `APP_BUILD_COMMIT` | `commit` |
| `APP_BUILD_BRANCH` | `branch` |
| `APP_ENV_BUILD_DATE` or `APP_BUILD_DATE` | `builtAt` |

GitLab and GitHub names (`CI_COMMIT_SHA`, `GITHUB_SHA`, and the rest) are read automatically. See the [reference table](/references/base/bootstrapping/generator#build-stamp) for the full precedence order.

## A field reading `unspecified` is telling you something

Anything the resolver cannot find becomes the literal `unspecified`, except `builtAt`, which falls back to the current time.

| You see | It means |
|---|---|
| `commit: "unspecified"` in a CI build | No `.git` and no commit variable at compile; export one from the table above |
| Every field `unspecified` | `register()` never ran; `getAppInfo()` still supplies `service` and `version` |
| `branch: "unspecified"` in a fresh repository | No commit yet (`git` exits 128 and the resolver refuses its output) |

## A frontend or a shell build

A Vite app or a Tauri shell cannot import the resolver. Write the record to a file in your build script and fetch it:

```typescript
import { BuildInfoResolver } from '@venizia/ignis-boot/build-info';

const stamp = await BuildInfoResolver.getInstance().resolve();
await Bun.write('public/build-info.json', JSON.stringify(stamp, null, 2));
```

## See also

- [Build stamp reference](/references/base/bootstrapping/generator#build-stamp) - API and precedence table
- [Registering artifacts](/guides/core-concepts/application/bootstrapping) - the other tool `@venizia/ignis-boot` ships
- [Health check](/extensions/components/health-check) - the route that reports the stamp
