# TypeScript configuration

Which `tsconfig` preset should your project extend, and why do IGNIS decorators silently fail if you rely on `extends` alone?

`bun check` type-checks your project; `tsc` runs only to emit library builds. Both read the root `tsconfig.json`, extending one of four presets from `@venizia/dev-configs`:

| Preset | Extends | Key additions | Use for |
| --- | --- | --- | --- |
| `@venizia/dev-configs/tsconfig.base.json` | none | `ES2025`, `module: "esnext"`, `moduleResolution: "bundler"`, `types: ["bun"]`, strict mode, decorators | Base for all presets |
| `@venizia/dev-configs/tsconfig.common.json` | base | `rewriteRelativeImportExtensions: true` | Backends, libraries, tooling |
| `@venizia/dev-configs/tsconfig.browser.json` | base | `lib: ["ES2025", "DOM", "DOM.Iterable"]`, `types: []`, `verbatimModuleSyntax: true` | Browser libraries |
| `@venizia/dev-configs/tsconfig.react.json` | browser | `jsx: "react-jsx"` | React apps |

Standard backend app `tsconfig.json` (libraries replace `noEmit` with `outDir`/`rootDir` and keep `declaration: true`):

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

## Bun ignores an `extends` that names a package

> [!WARNING]
> **Always restate decorator and class-field options in your root tsconfig**
>
> Bun ignores `extends` pointing at a package specifier, so preset options never reach `bun run` or `bun test`. `tsc` follows `extends`, leaving builds and type checks green while runtime breaks silently.
>
> Restate `"experimentalDecorators": true` and `"useDefineForClassFields": false` in every `tsconfig.json` Bun executes.

Without them, Bun compiles standard decorators instead of legacy ones (`@inject` is silently dropped, method decorators get wrong arguments) and uninitialized subclass fields overwrite base constructor values with `undefined`.

## `emitDecoratorMetadata` is optional

IGNIS reads `design:paramtypes` only once - `@repository` validates the first constructor parameter against its data source and skips the check when metadata is absent. Restate `emitDecoratorMetadata` only if your own code reads `design:*`.

Two side effects when enabled:

- Under Bun, interface-typed constructor parameters emit runtime imports and fail with `Export named 'X' not found`. Use `import type` (`bun check` flags misses as `TS1272`).
- `typescript/consistent-type-imports` converts class imports used only as parameter types to `import type`, recording `Object` or `Function` in `design:paramtypes`. IGNIS ignores both; skip that auto-fix on classes where your own code reads `design:paramtypes`.

## Notable base settings

| Option | Value | Reason |
| --- | --- | --- |
| `strict` | `true` | Full strict checking (`noImplicitAny`, `strictNullChecks`, `noImplicitThis`, ...) |
| `strictPropertyInitialization` | `false` | Injected fields have no inline initializer |
| `noImplicitOverride` | `true` | Subclass overrides must declare `override` |
| `noUncheckedSideEffectImports` | `false` | Allows untyped side-effect imports (`dotenv-flow/config`) |
| `isolatedModules` | `true` | Single-file transpilation safety |
| `incremental` / `skipLibCheck` | `true` / `true` | Faster repeat checks (`devz clean` removes root `*.tsbuildinfo`) |
| `noEmitOnError` | `true` | Blocks partial output on type errors |

IGNIS pins TypeScript `^7.1.2` in its workspace catalog; `@venizia/dev-configs` has no `typescript` peer dependency, and `bun lint`'s type-aware rules run on TypeScript 7.

## Several tsconfig files

Keep `tsconfig.json` at the project root - Bun, language servers, and type-aware lint look only there, and moving it silently disables legacy decorators in Bun. Store split configs in `.configs/builders/` and reference them from the root:

```json
{
  "files": [],
  "references": [
    { "path": "./.configs/builders/tsconfig.app.json" },
    { "path": "./.configs/builders/tsconfig.node.json" }
  ]
}
```

Paths inside `.configs/builders/` are relative to that folder (`"include": ["../../src"]`). `bun check` follows project references like `tsc -b`.
