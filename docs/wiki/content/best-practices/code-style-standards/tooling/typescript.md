# TypeScript configuration

`bun check` type checks a project. `tsc` runs only to emit a library's build, through a package script. Both read the `tsconfig.json` at the project root, and `@venizia/dev-configs` supplies four presets to extend:

| Preset | Extends | Sets | For |
|---|---|---|---|
| `@venizia/dev-configs/tsconfig.base.json` | | everything in the table below | the other presets |
| `@venizia/dev-configs/tsconfig.common.json` | base | `target` `ES2025`, `module` `esnext`, `moduleResolution` `bundler`, `rewriteRelativeImportExtensions` | a backend, a library, tooling |
| `@venizia/dev-configs/tsconfig.browser.json` | base | `lib` `ES2025`, `DOM`, `DOM.Iterable`; `types` `[]` so no Bun types reach `dist`; `moduleResolution` `bundler`; `verbatimModuleSyntax` | browser code |
| `@venizia/dev-configs/tsconfig.react.json` | browser | `jsx` `react-jsx` | a React app |

The app preset (`vulcan project init --preset ignis`) writes this `tsconfig.json`:

```json
{
  "$schema": "http://json.schemastore.org/tsconfig",
  "extends": "@venizia/dev-configs/tsconfig.common.json",
  "compilerOptions": {
    "module": "preserve",
    "noEmit": true,
    "declaration": false,
    "declarationMap": false,
    "moduleResolution": "bundler",
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "useDefineForClassFields": false
  },
  "include": ["src", ".configs/builders"],
  "exclude": ["node_modules", "dist"]
}
```

A library that emits its build sets `outDir` and `rootDir` instead of `noEmit`, and keeps `declaration` on.

## Bun ignores an `extends` that names a package

> [!WARNING]
> Bun ignores an `extends` that names a package, so none of the options of the presets reach `bun run` or
> `bun test`. `tsc` follows the chain, so typecheck and build stay green and nothing reports it. In
> every `tsconfig.json` that Bun runs, restate `"experimentalDecorators": true` and
> `"useDefineForClassFields": false` in `compilerOptions`. Without them `@inject` parameter decorators
> are dropped silently, and class fields get other semantics than the `tsc` build.

With the `extends` alone, Bun compiles standard decorators: `@inject` on a parameter never runs, and a method decorator such as `@provide` receives other arguments than it expects. A class field without a value is set to `undefined` in the subclass, so it hides what the base constructor stored.

## `emitDecoratorMetadata` is optional

IGNIS reads this metadata once, to check the constructor of a `@repository`, and skips the check when it is absent. Restate the option only if your own code reads `design:*` metadata. It has two effects to know:

- Under Bun, a constructor parameter typed with an interface becomes a runtime import, and loading fails with `Export named 'X' not found`. Import such a type with `import type`; `bun check` reports the ones it finds as TS1272.
- The lint rule `consistent-type-imports` also rewrites the import of a class that is only used as a parameter type. The metadata then holds `Function` or `Object` in place of the class. IGNIS skips both; code of yours that reads `design:paramtypes` must not take that fix.

## What the base preset sets

| Option | Value | Why |
|---|---|---|
| `target` | `ES2025` | Modern JavaScript |
| `experimentalDecorators` | `true` | IGNIS decorators |
| `emitDecoratorMetadata` | `true` | Optional: IGNIS injects by the key of `@inject`, not by this metadata (see [below](#emitdecoratormetadata-is-optional)) |
| `useDefineForClassFields` | `false` | Class fields that work with decorators |
| `strict` | `true` | Strict type checking |
| `strictPropertyInitialization` | `false` | A field the container injects has no initializer |
| `isolatedModules` | `true` | Every file can be compiled on its own |
| `noImplicitOverride` | `true` | A method that overrides says so |
| `noUncheckedSideEffectImports` | `false` | A side-effect import such as `dotenv-flow/config` has no types to find |
| `incremental` | `true` | Faster repeated checks |
| `skipLibCheck` | `true` | Faster compilation |
| `noEmitOnError` | `true` | A type error emits nothing; the build fails loudly |

## Versions

Every package in the monorepo pins TypeScript `^7.1.2`. `@venizia/dev-configs` no longer has `typescript` or `typescript-eslint` as peer dependencies, and the type-aware lint engine runs on TypeScript 7.


## Several tsconfig files

`tsconfig.json` is the only tsconfig at the project root: Bun, the editor's TypeScript server and the type-aware lint rules look for it only there, and without it Bun silently stops applying legacy decorators. A project split into app, node and test programs keeps those in `.configs/builders/` and lists them in the root `tsconfig.json`:

```json
{
  "files": [],
  "references": [
    { "path": "./.configs/builders/tsconfig.app.json" },
    { "path": "./.configs/builders/tsconfig.node.json" }
  ]
}
```

Inside a file in `.configs/builders/`, every path is relative to that folder: `"include": ["../../src"]`. `bun check` follows the references, like `tsc -b`.
