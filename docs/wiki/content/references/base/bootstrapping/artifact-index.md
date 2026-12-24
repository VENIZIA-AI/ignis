---
title: Artifact Index and Groups
description: IArtifactIndex, ArtifactGroup, @venizia/ignis-boot/auto, registerArtifacts(), discoverArtifacts, and boot order
difficulty: advanced
---

# Artifact Index and Groups

`configs.artifacts` accepts an artifact index, a conditional entry, an `ArtifactGroup`, or nested arrays of them.

## `IArtifactIndex` and `TArtifactIndexInput`

```typescript
interface IArtifactIndex {
  configurations?: ReadonlyArray<TClass<unknown>>;
  dataSources?: ReadonlyArray<TClass<IDataSource>>;
  components?: ReadonlyArray<TClass<BaseComponent>>;
  repositories?: ReadonlyArray<TClass<IBaseRepository>>;
  services?: ReadonlyArray<TClass<IService>>;
  controllers?: ReadonlyArray<TClass<unknown>>;
  custom?: Readonly<Record<string, ReadonlyArray<TClass<unknown>>>>;
}

interface IConditionalArtifactIndex {
  when: TArtifactCondition;
  index: TArtifactIndexInput;
}

type TArtifactIndexInput =
  | IArtifactIndex
  | IConditionalArtifactIndex
  | IArtifactGroup
  | TArtifactIndexInput[];
```

`ArtifactIndexFields` holds the six built-in category names (`CONFIGURATIONS`, `DATA_SOURCES`, `COMPONENTS`, `REPOSITORIES`, `SERVICES`, `CONTROLLERS`). Conditional entries include `index` only when `when` returns `true`:

```typescript
import { ArtifactGroup } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

const runMode = process.env.RUN_MODE ?? 'server';

const artifacts = [
  ArtifactGroup.pick({ group: AutoArtifacts, categories: ['configurations', 'dataSources', 'repositories'] }),
  {
    when: () => {
      return runMode !== 'migrate';
    },
    index: ArtifactGroup.pick({ group: AutoArtifacts, categories: ['components', 'services'] }),
  },
  {
    when: () => {
      return runMode === 'server';
    },
    index: ArtifactGroup.pick({ group: AutoArtifacts, categories: ['controllers'] }),
  },
];
```

## `ArtifactGroup`

Browser-safe class in `@venizia/ignis-kernel` (re-exported by `@venizia/ignis`). Category fields on an unresolved group are typed `never` and throw if read directly.

| Member | Behavior |
|---|---|
| `define({ folder, content? })` | Every decorated class under `folder` inside the defining package's `src` |
| `application({ ignore?, content? })` | Every decorated class in the calling package's `src`, excluding `ignore` globs (must be string literals for build-time rewrite) |
| `pick({ group, categories })` | Slice keeping only named categories (`custom` keeps all custom types or none). Empty slices do not error |
| `resolveContent({ group })` | Returns inlined `content`, else `group.resolve()`, else the resolver registered by `@venizia/ignis-boot/auto` |
| `isGroup(value)` | Checks the `isArtifactGroup` brand across multiple kernel copies |
| `setResolver({ resolve })` / `getResolver()` | Installs or reads the source resolver |

- Resolving a group with no `content` and no resolver throws.
- A group defined without `pick` that resolves to zero classes throws.

## `@venizia/ignis-boot/auto`

Default export is an `AutoArtifactGroup` covering every decorated class under `src` beside the `package.json` of the entry module (`Bun.main`, or `process.cwd()` for `bun -e`).

- **Bun only:** Starting under Node throws `[@venizia/ignis-boot/auto] Auto artifacts need Bun ...`.
- **Source vs compiled output:** Always scans `src`. When running from `dist`, each class loads from its matching `.js` file; a missing file throws asking for a rebuild.
- **One app per process:** For multiple apps in one process, use `ArtifactGroup.application()` in each app (with one `import '@venizia/ignis-boot/auto'` when running from source).
- **Build replacement:** `IgnisArtifactsPlugin` and `IgnisArtifactsVitePlugin` replace the import with the pre-built index.

## `registerArtifacts`

```typescript
async registerArtifacts(index: TArtifactIndexInput): Promise<void>;
```

Steps executed in order:

1. Flattens nested arrays, resolves groups, and evaluates conditional `when` predicates.
2. Processes categories in dependency order: `configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`, `custom`.
3. De-duplicates classes (first mention wins), verifies each entry is a class, and evaluates class `when` predicates concurrently with `Promise.all` (categories run sequentially, so the first failing category stops boot before later ones run).
4. Stable-sorts by `order` (default `0`). Topologically sorts `configurations` by `after` (ties by class name).
5. Checks derived binding-key collisions (`bootChecks.allowDerivedKeyCollision`).
6. Registers in order: `configurations` (plus `@provide`), `dataSources`, `components` (plus `@provide`), `repositories`, `services`, `custom`, `controllers`.

- If a `when` throws, `ArtifactIndexHelper` wraps it with original `cause`, preserving `ApplicationError` fields (`code`, `args`, `statusCode`, `message`).
- Key precedence: call-site `opts.binding`, decorator `binding`, then `{ namespace, key: Class.name }`.
- Nothing is instantiated during `registerArtifacts()`. Construction happens in `registerConfigurations`, `registerDataSources`, and `registerComponents` after `preConfigure()`.
- A subclass without its own decorator inherits repository metadata (`model`, `dataSource`) but **not** own artifact metadata (`binding`, `scope`, `order`, `when`, `allowOverride`). Add a bare `@repository()` decorator so scanners include it.

## `registerConfiguredArtifacts` and `discoverArtifacts`

| `discoverArtifacts` | `artifacts` | Registered classes |
|---|---|---|
| unset / `false` | unset | nothing |
| unset / `false` | set | only `artifacts` |
| `true` | unset | every decorated class imported in the process |
| `true` | set | de-duplicated union |

Discovery records each `@injectable` class at import time. `@model` classes are skipped (repositories reference them).

> [!WARNING]
> The discovered list is process-wide. With `discoverArtifacts: true` and multiple apps in one process, a class without a `when` predicate registers in every app.

## Position in the boot sequence

`BootSteps.REGISTER_ARTIFACTS` runs between `staticConfigure` and `preConfigure` (step 5 of 16 in `BaseApplication`). See [initialize() boot sequence](/references/base/application#initialize-boot-sequence) for the full 16-step list. `RESTApplication.getBootSequence()` contains the 10 kernel steps (no startup info, env validation, default middlewares, secrets, or scope filter check).
