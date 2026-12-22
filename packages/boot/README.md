<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-boot.webp" alt="@venizia/ignis-boot - Finds your decorated classes at build time, and stamps the build."></a></h1>

Build-time tools for an IGNIS application: `@venizia/ignis-boot/auto` finds your decorated classes and registers them (a Bun plugin scans `src` at start and inlines the list in a binary), and `BuildInfoStamp` stamps the build. Install it as a devDependency of the application, or as a dependency if production runs the source unbundled.

## Install

```bash
bun add -d @venizia/ignis-boot
```

The scanner reads your source with `oxc-parser` and finds files with `oxc-resolver`, both regular dependencies: your project does not need `typescript` for boot, so it can use any TypeScript version, TypeScript 7 included.

## Register your classes

Decorate the classes you want registered:

```typescript
import { BaseService, service } from '@venizia/ignis';

@service()
export class PricingService extends BaseService {
  constructor() {
    super({ scope: PricingService.name });
  }
}
```

Hand `AutoArtifacts` to the application. The `registerArtifacts` boot step binds every class the scan finds:

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const configs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

`bun src/index.ts` and `bun test` need nothing else. A compiled binary adds the plugin to its build, which inlines the list because a binary has no source tree to scan:

```typescript
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';

await Bun.build({
  entrypoints: ['src/index.ts'],
  compile: { outfile: 'dist/app' },
  plugins: [IgnisArtifactsPlugin.create()],
});
```

The scanner reads source text and never imports a module. No decorator runs and no import side effect fires, so a datasource that opens a pool at import stays inert.

A published package that ships no `src`, an application on Node and one bundled with a bundler other than Bun or Vite have nothing to scan: list the classes by hand in `configs.artifacts`, one array per kind.

### What gets registered

A class is registered when all of these hold. The scan warns about a decorated class it skips, on every start.

- It is a named export (`export class` or `export { Name }`), not `export default`.
- It is not `abstract`.
- It carries exactly one of `@configuration`, `@component`, `@controller`, `@service`, `@repository` or `@datasource`, imported by name from `@venizia/ignis` or `@venizia/ignis-kernel`, or from a module that re-exports them (aliases resolved). `@injectable({ type })` counts when `type` is a string literal or `ArtifactTypes.<NAME>`.

`@model` classes are recognized and never registered - a repository registers its model. Two stereotypes on one class fail the scan. The scan skips `**/__tests__/**`, `**/*.test.{ts,tsx}`, `**/*.spec.{ts,tsx}` and `**/generated/**`; `ArtifactGroup.application({ ignore })` leaves more classes out.

## The build stamp

A running service cannot say which commit it is. `BuildInfoStamp` (from `@venizia/ignis-boot/build-info`) bakes the commit, branch and build time into a compiled binary, and resolves them from git when you run from source. Nothing is generated, so a clean checkout typechecks, tests and boots.

```typescript
// scripts/compile.ts
import { BunCompiler } from '@venizia/dev-configs/compilers';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/service',
  define: await BuildInfoStamp.define(),
});
```

```typescript
// src/index.ts
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

await BuildInfoStamp.register();
```

`register()` uses the baked stamp when the compile defined it, else `BuildInfoResolver`, then calls `BuildInfoRegistry.set`. It sets `commit`, `branch` and `builtAt`; `service` and `version` stay with `getAppInfo()`. The health-check component's `/stats` route reports it.

The resolver reads each field from the environment first (first non-blank key wins), then its fallback. A field nothing resolves reads `unspecified`.

| Field | Environment keys, in order | Fallback |
|---|---|---|
| `service` | - | `package.json` `name` |
| `version` | `APP_ENV_BUILD_VERSION`, `APP_BUILD_VERSION`, `CI_COMMIT_TAG`, `GITHUB_REF_NAME` | `package.json` `version` |
| `commit` | `APP_ENV_BUILD_COMMIT_TAG`, `APP_BUILD_COMMIT`, `CI_COMMIT_SHA`, `GITHUB_SHA`, `COMMIT_SHA` | `git rev-parse --short=12 HEAD` |
| `branch` | `APP_BUILD_BRANCH`, `CI_COMMIT_REF_NAME`, `GITHUB_REF_NAME`, `BRANCH_NAME` | `git rev-parse --abbrev-ref HEAD` |
| `builtAt` | `APP_ENV_BUILD_DATE`, `APP_BUILD_DATE` | the time the stamp was resolved |

## Entry points

| Subpath | What it gives |
|---|---|
| `@venizia/ignis-boot` | Everything from `/generator` and `/build-info` |
| `@venizia/ignis-boot/generator` | `ArtifactScanner`, `ArtifactIndexEmitter`, `ArtifactStereotypes`, `ArtifactTypes`, `ArtifactIndexFields` |
| `@venizia/ignis-boot/build-info` | `BuildInfoStamp`, `BuildInfoResolver`, `BuildInfoEnvironmentKeys` |
| `@venizia/ignis-boot/bun` | `IgnisArtifactsPlugin` (a Bun plugin that serves the `ignis:artifacts` module for `Bun.build`), `AutoArtifactGroup`, `AutoArtifactsLoader`, `GroupArtifactsResolver` |
| `@venizia/ignis-boot/auto` | Default export `AutoArtifacts`: the application's decorated classes, found by the scanner at start. Pass it in `configs.artifacts`. Importing it has a side effect, so the package marks it in `sideEffects` |
| `@venizia/ignis-boot/vite` | `IgnisArtifactsVitePlugin`: the same `ignis:artifacts` module for Vite, and it replaces `/auto` with an eager import so a browser bundle can be tree-shaken |

The package ships ES modules and no binary.

## Where it sits

`dev-configs -> inversion -> {filter, helpers} -> {boot, kernel} -> connectors -> {core-worker, core-server}`. Boot depends on `@venizia/ignis-helpers` and `@venizia/ignis-inversion`; no IGNIS package depends on boot, so the application declares it.

A compiled binary carries the list of classes the plugin inlined, so it scans no file system at startup.

## Links

- [Registering artifacts (guide)](https://ignis.venizia.ai/guides/core-concepts/application/bootstrapping)
- [Artifact registration (reference)](https://ignis.venizia.ai/references/base/bootstrapping)
- [Build info](https://ignis.venizia.ai/guides/core-concepts/application/build-info)
- [Runtime boot API removed](https://ignis.venizia.ai/changelogs/2026-09-03-deprecated-boot-api-removed)
- [Changelogs](https://ignis.venizia.ai/changelogs/)
- [Source](https://github.com/VENIZIA-AI/ignis/blob/main/packages/boot)

MIT licensed - see [LICENSE.md](./LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>@venizia/ignis-boot is part of IGNIS, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
