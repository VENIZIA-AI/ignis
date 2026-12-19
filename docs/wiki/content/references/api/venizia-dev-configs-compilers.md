---
title: "@venizia/dev-configs/compilers"
description: "Every export of @venizia/dev-configs/compilers, from the built declarations (generated)."
---

# `@venizia/dev-configs/compilers`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

3 exports, 3 with TSDoc.

## `BunCompiler`

*class*

Bundles and compiles a single Bun executable: minified, linked sourcemaps, target read from `BUN_TARGET`.
`build` and `compile` take every other Bun setting; the call without them is the default build.

```ts
export declare class BunCompiler {
    /**
     * `plugins` is a parameter, never resolved here - `dev-configs` sits below every other IGNIS
     * package (see the Makefile chain) and must not import a plugin factory such as
     * `PlatformaticKafkaPlugin.build()` from `helpers`, which would invert that chain.
     */
    static compile(opts?: {
        entrypoint?: string;
        /** Bun Worker files the entrypoint starts (`new Worker('./x.worker.ts')`): compiled into the same binary. */
        workers?: string[];
        outfile?: string;
        target?: string;
        plugins?: Bun.BunPlugin[];
        /** Compile-time constants: each key is replaced by its value, a JSON-encoded expression, wherever the bundle reads it. `process.env.NODE_ENV` is a runtime read unless you define it here. */
        define?: Record<string, string>;
        /** Type-check the bundle first; a type error stops the compile. Bun's own type: `true`, or its options. */
        check?: Bun.BuildConfig['check'];
        /** Any other `Bun.build` setting (`minify`, `external`, `bytecode`, `sourcemap`...); it replaces our default of the same name. */
        build?: TBunCompilerBuildOptions;
        /** Any other `compile` setting of Bun (`aot`, `assets`, `autoloadDotenv`...). `compile: { aot: true }` with no `target` and no `BUN_TARGET` builds for the host: AOT cannot cross-compile. */
        compile?: TBunCompilerCompileOptions;
    }): Promise<Bun.BuildOutput>;
}
```

Source: `packages/dev-configs/src/compilers/bun.ts`

## `TBunCompilerBuildOptions`

*type*

Any other `Bun.build` setting, with Bun's own type.

```ts
export type TBunCompilerBuildOptions = Omit<Bun.BuildConfig, TOwnedBuildKeys>;

/** What `BunCompiler` owns or sets itself (`throw` is always false, no `outdir` is used): `build` cannot set these. */
type TOwnedBuildKeys = 'entrypoints' | 'target' | 'compile' | 'plugins' | 'define' | 'check' | 'throw' | 'outdir';
```

Source: `packages/dev-configs/src/compilers/bun.ts`

## `TBunCompilerCompileOptions`

*type*

Any other `compile` setting of Bun, `aot` included, with Bun's own type. `target` and `outfile` are top-level options.

```ts
export type TBunCompilerCompileOptions = Omit<Bun.CompileBuildOptions, 'target' | 'outfile'>;
```

Source: `packages/dev-configs/src/compilers/bun.ts`
