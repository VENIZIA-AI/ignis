---
title: Scanner, Build Plugins, and Build Stamp
description: IgnisArtifactsPlugin, IgnisArtifactsVitePlugin, oxc scanner detection rules, programmatic API, and BuildInfoStamp
difficulty: advanced
---

# Scanner, Build Plugins, and Build Stamp

`@venizia/ignis-boot` scans source files with `oxc-parser` and `oxc-resolver` (no `typescript` peer dependency required), supplies plugins for Bun and Vite, and resolves build stamps.

## `IgnisArtifactsPlugin` (`@venizia/ignis-boot/bun`)

```typescript
class IgnisArtifactsPlugin {
  static readonly NAME: 'ignis-artifacts';
  static readonly VIRTUAL: 'ignis:artifacts';
  static readonly EXPORT_NAME: 'GeneratedArtifacts';
  static create(opts?: {
    root?: string;
    entry?: string;
    isRuntime?: boolean;
    lazyIndex?: boolean;
  }): BunPlugin;
  static registerRuntime(opts?: { root?: string }): Promise<void>;
  static defaultRoot(opts?: { from?: string }): string;
  static entryDirectory(): string;
  static render(opts: { root: string; entry?: string }): string;
  static rewriteGroups(opts: { filePath: string; source: string }): string;
}
```

| Option (`create`) | Default | Meaning |
|---|---|---|
| `root` | `src` beside the entry's `package.json` | Directory to scan |
| `entry` | first build entrypoint, else `Bun.main` | Entry file used to pick `src` vs compiled `dist` |
| `isRuntime` | `false` | Serves `ignis:artifacts` via `Bun.plugin` (`registerRuntime()` sets this) |
| `lazyIndex` | `true` for server targets; `false` for `target: 'browser'` | `true` loads the index lazily on first resolve; `false` uses a static import so browser bundles tree-shake |

In `Bun.build`, the plugin serves `ignis:artifacts`, replaces `@venizia/ignis-boot/auto`, pins `Class.name` for every class carrying an IGNIS stereotype decorator in the application and its workspace dependencies (so minifiers do not break derived binding keys), and rewrites every `ArtifactGroup.define()` and `ArtifactGroup.application()` call in the app and its workspace dependencies to inline `content`. Rewritten imports are inserted after any BOM and `#!` shebang line. A group resolving to zero classes fails the build.

## `IgnisArtifactsVitePlugin` (`@venizia/ignis-boot/vite`)

```typescript
class IgnisArtifactsVitePlugin {
  static readonly RESOLVED_VIRTUAL: string;
  static create(opts?: { root?: string }): IIgnisVitePlugin;
}
```

| Option (`create`) | Default | Meaning |
|---|---|---|
| `root` | `src` beside Vite's `package.json` | Directory to scan |

The Vite plugin excludes `@venizia/ignis-boot` from `optimizeDeps`, replaces `@venizia/ignis-boot/auto` with an eager import of `ignis:artifacts`, inlines `ArtifactGroup` calls, and pins scanned class names. It scans once at dev-server start; adding or removing a decorated class or group requires a restart. A Worker that uses `AutoArtifacts` needs the plugin in `plugins` (dev server) and in `worker.plugins` (build).

## What the scan registers

The scanner skips `**/__tests__/**`, `**/*.test.{ts,tsx}`, `**/*.spec.{ts,tsx}`, and `**/generated/**` by default.

### Detection rules

A class is emitted when all of the following hold:

- It is a **named export** (`export class`) of a `.ts` or `.tsx` file under the scanned `src`. Default exports and private classes are skipped.
- It is not `abstract`.
- It carries a built-in stereotype decorator (`configuration`, `component`, `controller`, `service`, `repository`, `datasource`) imported from `@venizia/ignis`, `@venizia/ignis-kernel` (or their subpaths), or a module in `sourceModules`.
- Or it carries `@injectable({ type })` with a string literal or `ArtifactTypes.<NAME>`.
- Or it carries a decorator returned by `ArtifactTypes.define({ type: '<string literal>', ... })` reachable in source (not a built package).

`@model` classes are recognized and never emitted. When `followReexports` is enabled (as in `AutoArtifacts`), the scanner follows `export *` and renaming re-exports using `oxc-resolver`.

### Resolver and syntax limits

- `oxc-resolver` reads nearest `tsconfig.json` `paths`, maps `.js` specifiers to `.ts`, uses conditions `['types', 'import', 'default']`, and checks main fields `['types', 'typings', 'main']`.
- It does not read `customConditions`, `rootDirs`, `moduleSuffixes`, or `node_modules/@types`. A decorator or `ArtifactTypes.define` reached only through those is silently absent from the index; list such classes in `configs.artifacts` by hand.
- A decorated class that is only re-exported (`export { X } from './other'`) or exported as a type (`export type { X }`, `export { type X }`) is skipped with `not a named export`.
- A kept source file whose parse yields an empty body with syntax errors throws `[SourceSyntax] <file>:<line> | syntax error: <message>`. An ignored file only warns.
- The scan cache (`node_modules/.cache/ignis-artifacts/<hash>.json` beside `src`, format version 3) is valid while the path, size and modification time of every `.ts` and `.tsx` file under `src`, the `package.json` beside `src` and the nearest lockfile (`bun.lock`, `bun.lockb` or `package-lock.json`, searched upward) are unchanged. The file name is a hash of the `src` path. A missing, stale or unreadable cache is a miss and costs one scan. Warm starts still emit the skip warnings, except for classes hidden by an `ignore` pattern.

### Output format

The emitted index starts with `// AUTO-GENERATED by @venizia/ignis-boot - do not edit.`. Imports are sorted by path, classes are sorted by name within each field, fields appear in `configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`, then `custom` (only when non-empty). Fields wider than 100 columns wrap one entry per line so the output passes `bun fmt --check`.

## Programmatic API (`@venizia/ignis-boot/generator`)

```typescript
import { ArtifactIndexEmitter, ArtifactScanner } from '@venizia/ignis-boot/generator';

const { artifacts, skipped } = ArtifactScanner.getInstance().scanWithReport({ root: 'src' });
const source = ArtifactIndexEmitter.render({
  artifacts,
  outFile: 'src/artifacts.ts',
  exportName: 'GeneratedArtifacts',
});
```

```typescript
interface IScannedArtifact {
  type: string;
  className: string;
  filePath: string;
}

class ScanSkipReasons extends ConstClass {
  static readonly ABSTRACT = 'abstract';
  static readonly NOT_EXPORTED = 'not-exported';
  static readonly IGNORED = 'ignored';
  static readonly UNREADABLE_TYPE = 'unreadable-type';
  static readonly NOT_LITERAL = 'not-literal';
}
```

`ArtifactScanner.getInstance().scan({ root, ignore?, sourceModules?, followReexports? })` returns `IScannedArtifact[]`. `scanWithReport(...)` returns `{ artifacts, ignored, skipped }`: `ignored` lists the decorated classes only a caller's `ignore` pattern hid, and each `skipped` entry carries `{ className, filePath, reason, detail? }` (a class under an `ignore` pattern is in `skipped` with reason `ignored`). `ArtifactIndexEmitter.render({ artifacts, outFile, exportName, absoluteImports? })` returns the rendered module source.

## Build stamp

`@venizia/ignis-boot/build-info` resolves `service`, `version`, `commit`, `branch`, `builtAt`, and `frameworks` (installed `@venizia/*` versions from `dependencies` and `devDependencies`). It imports no TypeScript scanner. For the how-to, see [Stamping a build](/guides/core-concepts/application/build-info).

```typescript
class BuildInfoStamp {
  static readonly GLOBAL_NAME: 'IGNIS_BUILD_INFO';
  static define(opts?: { root?: string }): Promise<Record<string, string>>;
  static register(): Promise<void>;
}

class BuildInfoResolver {
  static getInstance(): BuildInfoResolver;
  resolve(opts?: { root?: string }): Promise<TBuildStamp>;
}
```

`register()` sets only `commit`, `branch`, and `builtAt` in `BuildInfoRegistry`; `service` and `version` remain with the application's `getAppInfo()`. `GET /health/stats` reports the stamp ([Health check](/extensions/components/health-check)).

Each field reads the environment first, then its fallback:

| Field | Environment (first non-blank wins) | Then | Default when missing |
|---|---|---|---|
| `version` | `APP_ENV_BUILD_VERSION`, `APP_BUILD_VERSION`, `CI_COMMIT_TAG`, `GITHUB_REF_NAME` | `package.json#version` | `'unspecified'` |
| `commit` | `APP_ENV_BUILD_COMMIT_TAG`, `APP_BUILD_COMMIT`, `CI_COMMIT_SHA`, `GITHUB_SHA`, `COMMIT_SHA` (sliced to 12 chars) | `git rev-parse --short=12 HEAD` | `'unspecified'` |
| `branch` | `APP_BUILD_BRANCH`, `CI_COMMIT_REF_NAME`, `GITHUB_REF_NAME`, `BRANCH_NAME` | `git rev-parse --abbrev-ref HEAD` | `'unspecified'` |
| `builtAt` | `APP_ENV_BUILD_DATE`, `APP_BUILD_DATE` | current ISO timestamp | - |
| `service` | - | `package.json#name` | `'unspecified'` |

`git` runs through `execFile` without a shell from `root` (default `process.cwd()`). Non-zero exits (such as exit 128 on a repository with no commits, where git prints `HEAD` on stdout) are rejected and degraded to `'unspecified'` with a debug log.
