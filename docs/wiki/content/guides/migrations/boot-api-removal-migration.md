---
title: Boot API removal migration
description: Remove override boot(), .boot() calls, and bootOptions when upgrading past the runtime boot API removal
---

# Upgrading past the runtime boot removal (ignis 0.2.0-13 to the next release)

> **Audience:** the team maintaining **an application** still on `@venizia/ignis` 0.2.0-13. One upgrade of the whole `@venizia/*` chain brings three changes at once: artifacts register from a generated index, the runtime boot API is gone, and the framework's `zod` moved to 4.5.4. This page lists what stops compiling and the order to fix it.

## What breaks

| Symptom after `bun install` | Fix |
|---|---|
| `TS4113` - `boot` does not exist in the base class | Delete the whole `override async boot()` method |
| `TS2339` - property `boot` does not exist | Delete the `await app.boot();` line |
| Compiles silently (`IApplicationConfigs` keeps an index signature), ignored | Delete the `bootOptions` key |
| Duplicate `zod` types | Raise the root `overrides.zod` to `^4.4.3` |

`override async boot()` does not need `super.boot()` and is removed entirely. `initialize()` and `start()` are unchanged. Where a file contains both an `override async boot()` method and a `.boot()` call, delete both in one edit so the call does not surface after the override is removed.

`bootOptions` compiles silently because `IApplicationConfigs` keeps an index signature, so grep for it. A schema passed into `@venizia/ignis` shows the duplicate `zod` types.

The two changelogs behind this upgrade are [Artifacts register from a generated index](/changelogs/2026-09-02-decorator-artifact-registration) and [The deprecated boot API is removed](/changelogs/2026-09-03-deprecated-boot-api-removed).

## Step 1 - pin the new versions

In the root `package.json` `overrides`, replace the six `@venizia/*` versions with the ones the IGNIS release printed. One library pin is required and the rest are recommended - they are the versions the release was built and tested against, and the published peer ranges still accept the older pins:

| Override | Raise to | Required? |
|---|---|---|
| `zod` | 4.5.4 | yes |
| `hono` | 4.13.5 | recommended (peer range `^4.12.30`) |
| `@hono/zod-openapi` | 1.6.2 | recommended (peer range `^1.5.1`) |
| `@scalar/hono-api-reference` | 0.11.16 | recommended (peer range `^0.11.11`) |
| `pg` | 8.23.0 | recommended (peer range `^8.21.0`) |
| `typesense` | 3.0.6 | recommended (peer range `^3.0.3`) |
| `bullmq` | 5.81.4 | recommended (peer range `^5.80.8`) |
| `tsc-alias` | 1.9.4 | recommended (build tool only) |

Every `@venizia/*` package depends on `zod ^4.5.4`, and an override below it forces two incompatible zod type trees.

One zod 4.5 change breaks at module load, not at compile time. Spreading a `ZodObject` and calling a
method on its `.shape` (`z.object({ ...schema }).shape.optional()`) worked on 4.3.x only because the
spread copied methods onto the plain object; on 4.5.x `.shape.optional` is `undefined`, and every
module importing the file fails to load while `tsc` stays green. Write the derivation on the schema
itself: `Schema.omit({ ... }).partial().optional()`.

`drizzle-orm` 0.45.2 and `typescript` 6.0.3 are unchanged. Then:

```bash
bun install
```

## Step 2 - register artifacts from a generated index

> [!NOTE]
> The `ignis-artifacts` command and `ArtifactIndexGenerator` are removed in 0.5.1. Today you pass `artifacts: AutoArtifacts` instead of a generated file; see [Registering artifacts](/guides/core-concepts/application/bootstrapping). The steps below are kept as they were for the version this guide was written for.

Each application that still lists its artifacts by hand follows the [bootstrapping guide](/guides/core-concepts/application/bootstrapping):

1. Add `@venizia/ignis-boot` as a devDependency and the two scripts:

```json
"generate:artifacts": "ignis-artifacts generate --root src --out src/generated/artifacts.ts",
"check:artifacts": "ignis-artifacts check --root src --out src/generated/artifacts.ts"
```

2. Put `@service()` on services and `@component()` on components.
3. Run `bun run generate:artifacts` and commit `src/generated/artifacts.ts`.
4. Set `artifacts: GeneratedArtifacts` in the application config.

An application that keeps registering by hand in `preConfigure()` still works. Only the boot code below has to go.

## Step 2b - gate the index by run mode

`registerArtifacts` runs at boot step 5, before `preConfigure()`. A gate that used to skip `configureControllers()` or `configureSecurity()` in `preConfigure()` now runs too late: the index has already bound the controllers, and a worker boot mounts them with no authentication strategy. A migration run starts every component the same way.

Put the gate in the config with a conditional entry. Its `when` may ignore the application and read the environment:

```typescript
const runMode = process.env.RUN_MODE ?? 'server';

artifacts: [
  { dataSources: GeneratedArtifacts.dataSources, repositories: GeneratedArtifacts.repositories },
  { when: () => runMode !== 'migrate', index: { services: GeneratedArtifacts.services, components: GeneratedArtifacts.components } },
  { when: () => runMode === 'server', index: { controllers: GeneratedArtifacts.controllers } },
],
```

A false `when` drops the whole subtree, so nothing behind it is bound or verified. Check it with `debug: { shouldShowRoutes: true }`: a worker boot lists zero routes.

## Step 3 - delete the boot code

```bash
grep -rn "override async boot\|\.boot()\|bootOptions" packages apps --include='*.ts' | grep -v node_modules
```

Delete every hit: override methods, `await app.boot()` calls, and `bootOptions` keys. Start with `await application.start()` where the chain used to be `boot()` then `start()`.

## Step 4 - verify

```bash
bun check --all
```

Run it in each package. Zero errors means the upgrade is complete. `--all` shows every error, so use it when you count what is left. A failing run exits with code 1, so a script tests for `!= 0`, not for a specific code. A `TS2307` on `@venizia/ignis-boot` at this point means a runtime-boot import survived (`Bootstrapper`, `BootMixin`, a `*Booter` class, `discoverFiles`, `loadClasses`) - those exports no longer exist and have no replacement; the generated index does their job.

## Why the boot API went away

The file-glob boot discovered artifacts at runtime, which cannot work inside `bun build --compile`. The generated index is read at build time, so a compiled binary and a `bun run` start register the same artifacts. Details live in the [artifact registration reference](/references/base/bootstrapping).
