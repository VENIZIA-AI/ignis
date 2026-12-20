---
title: Artifact Index and Groups
description: IArtifactIndex, ArtifactGroup, @venizia/ignis-boot/auto, registerArtifacts(), discoverArtifacts, and the 16-step boot sequence
difficulty: advanced
---

# Artifact Index and Groups

`configs.artifacts` accepts one artifact index, a conditional entry, an `ArtifactGroup`, or nested arrays of them. `registerArtifacts()` flattens those inputs, filters by `when`, sorts by `order` and `after`, and binds every class in dependency order.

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

interface IArtifactGroup extends Partial<Record<keyof IArtifactIndex, never>> {
  readonly isArtifactGroup: true;
  readonly folder: string | undefined;
  readonly site: string | undefined;
  readonly content: IArtifactIndex | undefined;
  readonly categories?: ReadonlyArray<keyof IArtifactIndex>;
  readonly ignore?: ReadonlyArray<string>;
  resolve?(): Promise<IArtifactIndex>;
}

type TArtifactIndexInput =
  | IArtifactIndex
  | IConditionalArtifactIndex
  | IArtifactGroup
  | TArtifactIndexInput[];
```

`ArtifactIndexFields` holds the six built-in category names (`CONFIGURATIONS`, `DATA_SOURCES`, `COMPONENTS`, `REPOSITORIES`, `SERVICES`, `CONTROLLERS`).

A conditional entry includes its `index` subtree only when `when` returns `true`. Use it for run-mode gates so workers or migration scripts skip controllers and routes:

```typescript
import { ArtifactGroup } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';

const runMode = process.env.RUN_MODE ?? 'server';

const artifacts = [
  ArtifactGroup.pick({ group: AutoArtifacts, categories: ['configurations', 'dataSources', 'repositories'] }),
  { when: () => runMode !== 'migrate', index: ArtifactGroup.pick({ group: AutoArtifacts, categories: ['components', 'services'] }) },
  { when: () => runMode === 'server', index: ArtifactGroup.pick({ group: AutoArtifacts, categories: ['controllers'] }) },
];
```

## `ArtifactGroup`

`ArtifactGroup` lives in `@venizia/ignis-kernel` (re-exported by `@venizia/ignis`) and is browser-safe. A group carries its classes only when artifacts are registered. Its category fields are typed `never`, and reading one throws `[ArtifactGroup] '<folder>' is resolved when artifacts are registered`.

| Member | Meaning |
|---|---|
| `define({ folder, content? })` | Declares every decorated class under a directory named `folder` inside the defining package's `src`. Records the calling module as `site`. |
| `application({ ignore?, content? })` | Declares every decorated class in the calling package's `src`, excluding globs in `ignore`. |
| `pick({ group, categories })` | Returns a slice carrying only the named categories (`custom` keeps all custom types or none). Empty slices do not error. |
| `resolveContent({ group })` | Returns inlined `content`, else `group.resolve()`, else the resolver registered by `@venizia/ignis-boot/auto`. |
| `isGroup(value)` | Checks the `isArtifactGroup` brand across multiple installed copies of the kernel. |
| `setResolver({ resolve })` | Installs the source resolver for groups without inlined `content`. `@venizia/ignis-boot/auto` calls this on import. |
| `getResolver()` | Returns the currently installed resolver, or `undefined`. |

When `registerArtifacts()` resolves a group with no `content` and no installed resolver, it throws and tells you to import `@venizia/ignis-boot/auto` or enable `IgnisArtifactsPlugin`. A group defined without `pick` that resolves to zero classes also throws. Each resolved group logs `[ArtifactGroup] <folder> -> <Class, ...>`.

`ignore` patterns in `ArtifactGroup.application({ ignore })` are read by the build plugin at compile time, so they must be string literals.

## `@venizia/ignis-boot/auto`

The default export of `@venizia/ignis-boot/auto` is an `AutoArtifactGroup` covering every decorated class under the `src` beside the `package.json` of the entry module (`Bun.main`, or `process.cwd()` for `bun -e`).

- **Runtime rule:** It requires Bun. Starting under Node throws `[@venizia/ignis-boot/auto] Auto artifacts need Bun (a Bun plugin builds the index) | Run the application with Bun, or list the classes by hand in configs.artifacts`.
- **Source vs compiled tree:** The scan always reads `src`. When the entry runs from compiled output (`dist`), each class is loaded from the matching `.js` file in `dist`; a missing compiled file throws asking for a rebuild.
- **One app per process:** Because `AutoArtifacts` is rooted at the entry module, a process hosting multiple applications uses `ArtifactGroup.application()` in each application instead (with `import '@venizia/ignis-boot/auto'` once in the process when running from source).
- **Build replacement:** `IgnisArtifactsPlugin` and `IgnisArtifactsVitePlugin` replace the import with the pre-built index so binaries and browser bundles never scan.

## `registerArtifacts`

```typescript
async registerArtifacts(index: TArtifactIndexInput): Promise<void>;
```

`ArtifactApplication.registerArtifacts()` runs these steps:

1. Flattens nested arrays, resolves groups, and evaluates conditional entry `when` predicates.
2. Resolves each category in dependency order: `configurations`, `dataSources`, `components`, `repositories`, `services`, `controllers`, then `custom`.
3. Within each category, de-duplicates classes (first mention wins), verifies every entry is a class (catching import cycles), evaluates each class's `when` concurrently with `Promise.all`, and logs skipped classes at debug.
4. Stable-sorts survivors by `order` (default `0`). `configurations` are then sorted topologically by `after`, with siblings in class-name order, so `order` does not decide their sequence.
5. Checks derived binding-key collisions across all categories (`bootChecks.allowDerivedKeyCollision`).
6. Registers each surviving class in order: `configurations` (plus `@provide`), `dataSources`, `components` (plus `@provide`), `repositories`, `services`, `custom` types, and `controllers`.

If a `when` predicate throws or rejects, `ArtifactIndexHelper` wraps the error with ``[ArtifactIndexHelper] the `when` of <subject> threw | ...`` and preserves the original error as `cause`. When the thrown error is an `ApplicationError`, its `code`, `args`, `statusCode`, and template `message` are preserved.

Each registration resolves its binding key in order: explicit call-site `opts.binding`, decorator `binding`, then `{ namespace, key: Class.name }`. It writes that key to `MetadataRegistry` (for `@inject({ target })`), stores `opts.options`, checks `assertNoBindingCollision`, and binds `.toClass(target).setScope(declared?.scope ?? defaultScope)`.

Nothing is instantiated during `registerArtifacts`. Configurations are constructed at `registerConfigurations`, datasources at `registerDataSources`, and components at `registerComponents`, all after `preConfigure()`.

### Composing indexes

A library can ship its own hand-written index, one array per kind, and the application lists it beside `AutoArtifacts`:

```typescript
artifacts: [InventoryArtifacts, AutoArtifacts, { components: [HealthCheckComponent] }],
```

- Arrays nest to any depth.
- A class listed twice registers once, at its first position.
- A class registered by hand before the step keeps its earlier position, and the index registration overwrites it. With `allowOverride: false` (on the class or in `bootChecks.binding`) that overwrite throws instead.

A subclass without its own decorator inherits repository metadata (`model`, `dataSource`) through the prototype chain, not own artifact metadata (`binding`, `scope`, `order`, `when`, `allowOverride`). Add a bare `@repository()` decorator on the subclass (or list it by hand) so the scanner includes it.

## `registerConfiguredArtifacts` and `discoverArtifacts`

`registerConfiguredArtifacts()` is the boot step that calls `registerArtifacts()` with `configs.discoverArtifacts` and `configs.artifacts`.

| `discoverArtifacts` | `artifacts` | What registers |
|---|---|---|
| unset / `false` | unset | nothing |
| unset / `false` | set | only what `artifacts` lists |
| `true` | unset | every decorated class imported in the process |
| `true` | set | the de-duplicated union |

Leaving `artifacts` unset registers nothing. Discovery happens at import time: `@injectable` records each decorated class when its module loads. `@model` classes are recorded and skipped because their repositories reference them.

> [!WARNING]
> The discovered list is process-wide. A class without a `when` predicate registers in every application running in that process.

When running multiple applications in one process with `discoverArtifacts: true`, guard application-specific classes with `when`:

```typescript
import { BaseRESTController, controller } from '@venizia/ignis';

@controller({ path: '/search', when: ({ application }) => application instanceof SearchApplication })
export class SearchController extends BaseRESTController {}
```

IGNIS ships no stereotype-decorated framework component, so discovery never enables one on its own. The framework's own decorated classes are a static-asset base `@model` (`migration: { use: false }`) and the controller the authentication controller factory creates when you call it.

## Position in the boot sequence

`BootSteps.REGISTER_ARTIFACTS` runs between `staticConfigure` and `preConfigure`. The full 16-step `BaseApplication` sequence (`ServerBootSteps`):

| # | Step | # | Step |
|---|---|---|---|
| 1 | `printStartUpInfo` | 9 | `registerDataSources` |
| 2 | `validateEnvs` | 10 | `registerComponents` |
| 3 | `registerDefaultMiddlewares` | 11 | `registerContributedDataSources` |
| 4 | `staticConfigure` | 12 | `wireSecretRotatables` |
| 5 | **`registerArtifacts`** | 13 | `registerControllers` |
| 6 | `preConfigure` | 14 | `postConfigure` |
| 7 | `hydrateSecrets` | 15 | `verifyBindings` |
| 8 | `registerConfigurations` | 16 | `validateScopeFilterSupport` |

`runBootSequence()` logs `Boot step n/16 <name>` at `debug` via `Timing.measure`. The kernel defines 11 step names on `BootSteps`; `ServerBootSteps` adds `printStartUpInfo`, `validateEnvs`, `hydrateSecrets`, `wireSecretRotatables`, and `validateScopeFilterSupport`. Subclasses insert custom steps with `BootSequence.insertAfter({ steps, target, step })`.
