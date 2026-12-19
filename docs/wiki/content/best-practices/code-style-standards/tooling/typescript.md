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

## What the base preset sets

| Option | Value | Why |
|---|---|---|
| `target` | `ES2025` | Modern JavaScript |
| `experimentalDecorators` | `true` | IGNIS decorators |
| `emitDecoratorMetadata` | `true` | Metadata reflection for DI |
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

Every package in the monorepo pins TypeScript `^6.0.3`, and `@venizia/dev-configs` accepts `^6.0.0`. Do not upgrade past 6, because `typescript-eslint` breaks. The type-aware lint engine is built on TypeScript 7 and still works with a project on 6.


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
