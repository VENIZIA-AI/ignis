---
title: Compiling to a Single Binary
description: Compile an IGNIS server into a standalone Bun binary with BunCompiler, handle NODE_ENV, optional peers, Kafka plugins, and Docker
difficulty: intermediate
---

# Compiling to a Single Binary

Use `BunCompiler.compile()` from `@venizia/dev-configs/compilers` with `IgnisArtifactsPlugin` and `BuildInfoStamp` to build a single executable binary. A compiled binary ships no `node_modules` and no `.git`, so artifacts, build metadata, and optional peers must be wired at build time.

```typescript
// .configs/builders/compile.ts
import { BunCompiler } from '@venizia/dev-configs/compilers';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';

const define = await BuildInfoStamp.define();

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create()],
  define,
  check: true,
});
```

Run it from `package.json`:

```json
{
  "scripts": {
    "compile": "bun .configs/builders/compile.ts"
  }
}
```

## `BunCompiler.compile` options

| Option | Default | Meaning |
|---|---|---|
| `entrypoint` | `'./dist/index.js'` | Entry module to bundle and compile |
| `workers` | `[]` | Bun Worker files compiled into the same binary |
| `outfile` | `'./dist/bin'` | Output binary path |
| `target` | `BUN_TARGET`, else `'bun-linux-x64'`. With `compile.aot: true` and neither `target` nor `BUN_TARGET`, no target is passed and Bun builds for the host | Bun compile target (for example `bun-linux-x64-musl`) |
| `plugins` | `[]` | `BunPlugin` array (pass `IgnisArtifactsPlugin.create()`, plus `PlatformaticKafkaPlugin.build()` if using Kafka) |
| `define` | `{}` | Compile-time constant replacements merged over `{ 'process.env.NODE_ENV': 'process.env.NODE_ENV' }` |
| `check` | `false` | Type-check the bundle before emitting; stops the build on type errors |
| `build` | `{ minify: { whitespace: true, syntax: true }, sourcemap: 'linked' }` | Additional `Bun.build` options replacing defaults of the same name |
| `compile` | `{}` | Additional `Bun.CompileBuildOptions` (`aot`, `trim`, `assets`, `autoloadDotenv`, and so on). `target` and `outfile` are the top-level options above |

`BunCompiler.compile()` returns Bun's `BuildOutput`. Warnings from your code print as `[BunCompiler] warning: <message> (<file>:<line>)`; warnings from `node_modules` are summarized as one count line (inspect `output.logs` for full details).

An invalid `target` or `BUN_TARGET` throws `[BunCompiler] "<value>" is not a compile target | expected ...`. A failed build throws `[BunCompiler] compile failed for entrypoint "<entrypoint>":` followed by one `[<level>] <message>` line per log entry.

An app that starts a Bun Worker lists the worker file in `workers`. The entrypoint starts it by the path it has in the source:

```typescript
// src/index.ts: new Worker('./image-reader.worker.ts')
await BunCompiler.compile({
  entrypoint: './src/index.ts',
  workers: ['./src/image-reader.worker.ts'],
});
```

## Five rules for compiled binaries

1. **Keep `process.env.NODE_ENV` a runtime read.** `BunCompiler` passes `define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' }` so bare reads stay dynamic instead of baking `"production"` at build time (caller `define` wins). Set `ENV NODE_ENV=production` in your container or unit file so bundled dependencies do not take development branches. On the raw CLI, pass `--env=disable` or `--define process.env.NODE_ENV=process.env.NODE_ENV`. In app code, read `Environment.ambient` or `Environment.current`.

   The define has a cost: a dependency with a `NODE_ENV !== 'production'` branch keeps that development branch, because the bundler cannot drop it. To drop those branches, pass `define: { 'process.env.NODE_ENV': '"production"' }` to `BunCompiler.compile`; the binary then no longer reads `NODE_ENV` at run time. `Bun.build` with `env: 'disable'` alone does not keep the read: it still bakes `"production"`.
2. **Do not enable identifier minification.** Full `--minify` renames classes to short identifiers, which breaks binding keys derived from `Class.name`. `BunCompiler` sets `minify: { whitespace: true, syntax: true }`. `IgnisArtifactsPlugin` pins `Class.name` for classes that carry a stereotype decorator, so the derived keys of those classes survive a rename.
3. **Leave the default logger alone.** `ServerLoggerStartup.selectDefault()` loads Winston during `initialize()` when installed, and keeps `ConsoleLogger` otherwise. Call `LoggerFactory.use({ provider: PinoLogger })` at the top of `src/index.ts` only if you want Pino.
4. **Never hardcode binding key strings from class names.** Bun may rename classes when bundling (`UserService` to `UserService2`). `IgnisArtifactsPlugin` pins the name of every class that carries a stereotype decorator, but inject by class (`@inject({ target: UserService })`) or build keys from `Class.name` anyway.
5. **Use Postgres, not embedded file databases.** [SQLite](/guides/core-concepts/persistent/sqlite#not-in-a-compiled-binary) and [PGlite](/guides/core-concepts/persistent/pglite#not-in-a-compiled-binary) rely on native or WASM files that are not embedded in the binary.

## AOT and trim (opt-in, experimental)

Both are off by default. `BunCompiler` passes them to Bun only when you set them under `compile`.

```typescript
await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create()],
  define,
  compile: { aot: true, trim: true },
});
```

| Option | Default | What Bun says it does |
|---|---|---|
| `compile.aot` | `false` | Compiles the program's JavaScript and TypeScript to machine code at build time. The executable has no JIT, built-in prototypes such as `Object.prototype` are read-only (assigning throws a `TypeError`), and it cannot be combined with `bytecode`. It needs a target that matches the platform and Bun version running the build, so it cannot cross-compile. It turns `autoloadDotenv` off by default. |
| `compile.trim` | `false` | Removes the Bun and Node.js APIs the program never calls. With `aot`, the compiler knows which APIs the program uses; without it, Bun only removes the command-line tools. A call to a removed feature throws an `Error` with `code` `ERR_FEATURE_REMOVED`, and other ways of reaching one end the process with exit code `70`. `trim: { allow, remove, locales, log }` keeps or removes named features and locales. |

What was checked in this repository, with Bun 1.5.0 on linux x64: a one-line program compiled through `BunCompiler` with `{ trim: true }`, with `{ aot: true }` and with both, and each binary read `NODE_ENV` when it started. An `aot` build type-checks the code even with `check: false` and stops on a type error.

What is not proven:

- No IGNIS application was compiled with `trim`. `trim` removes what the compiler cannot see being used, and IGNIS loads optional peers (Redis, BullMQ, Kafka, gRPC) by name at start. Whether a trimmed binary keeps what such a peer needs is untested; `trim.allow` is the way to keep a feature by hand.
- `aot` with Kafka, a Casbin text model, gRPC with `@connectrpc/connect` and `pino` with the text format was not run. The deployment guide lists what was run and measured: [Deployment strategies](/best-practices/deployment-strategies).
- No size or speed figure for an IGNIS application with `trim` exists in this repository.
- Both options are marked experimental by Bun. Run the compiled binary against your own application before you ship it.

## Optional peers (`Modular`)

Optional peers (such as Redis, BullMQ, Kafka, or Pino) loaded dynamically fail inside a binary when `node_modules` is absent. Either import them statically in the entrypoint and register them before booting:

```typescript
// src/index.ts
import { Modular } from '@venizia/ignis-helpers';
import * as ioredis from 'ioredis';

Modular.register({ modules: { ioredis } });
```

Or use an AOT build with `compile: { aot: true, aotAllowCodeFromDisk: true }` and keep `node_modules` beside the binary.

Callers that resolve modules inside their own worker thread cannot read `Modular.register()`. Those require `aotAllowCodeFromDisk: true` with `node_modules` on disk, or a setup without that module.

`Modular.register()` does not log, so it is safe to call before `LoggerFactory.use()`.

## Kafka plugins

If the application imports any Kafka helper, add `PlatformaticKafkaPlugin.build()` from `@venizia/ignis-helpers/kafka` to `plugins`:

```typescript
import { BunCompiler } from '@venizia/dev-configs/compilers';
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';
import { PlatformaticKafkaPlugin } from '@venizia/ignis-helpers/kafka';

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create(), ...PlatformaticKafkaPlugin.build()],
});
```

`PlatformaticKafkaPlugin.build()` returns `[PlatformaticKafkaPlugin.buildWASM(), PlatformaticKafkaPlugin.buildRequire()]`. They inline `@platformatic/wasm-utils`'s `native.wasm` and hoist module-scope `createRequire` calls to static imports. See [Kafka: Compiling to a Single Binary](/extensions/helpers/kafka/compile-binary) for version details.

## Docker multi-stage build

Build the binary on Alpine with `oven/bun:1.5.0-alpine` and copy it into `alpine:3.24` with `libstdc++` and `libgcc_s`:

```dockerfile
FROM docker.io/oven/bun:1.5.0-alpine AS base
WORKDIR /home/bun/project
RUN chown bun:bun /home/bun/project
USER bun

FROM base AS builder
ARG APP_BUILD_COMMIT=
ARG APP_BUILD_BRANCH=
ARG APP_BUILD_VERSION=
COPY --chown=bun . .
RUN bun install --frozen-lockfile --ignore-scripts
WORKDIR /home/bun/project/services/api
RUN BUN_TARGET="bun-linux-$([ "$(uname -m)" = aarch64 ] && echo arm64 || echo x64)-musl" bun run compile

FROM docker.io/alpine:3.24 AS production
ARG APP_BUILD_COMMIT=
LABEL org.opencontainers.image.revision="${APP_BUILD_COMMIT}"
COPY --from=builder /usr/lib/libstdc++.so.6* /usr/lib/
COPY --from=builder /usr/lib/libgcc_s.so.1* /usr/lib/
RUN addgroup -S app && adduser -S app -G app
WORKDIR /home/app
USER app
COPY --from=builder --chown=app /home/bun/project/services/api/dist/bin ./bin
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["./bin"]
```

Pass `--build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)"` because `.git` is excluded from the Docker context. Keep the builder and production stages on the same Alpine version so `libstdc++` and `libgcc_s` match.

## Verify the binary

Run the binary with placeholder hosts and refused ports. This proves module loading and artifact registration, not the database:

```bash
APP_ENV_POSTGRES_HOST=127.0.0.1 APP_ENV_POSTGRES_PORT=1 ./dist/bin
```

A Postgres pool connects late, so a start proves nothing about the database. The check passes when either of these happens:

- The binary logs `Server STARTED`.
- The binary stops because the application itself asks the database during boot (`ECONNREFUSED`).

The check fails when the binary stops at an import, or with `[Modular.load...] ... cannot be loaded in this compiled binary`. In that case see [Optional peers](#optional-peers-modular).

## See also

- [Registering artifacts](./bootstrapping)
- [Stamping a build](./build-info)
- [Scanner, Build Plugins, and Build Stamp](/references/base/bootstrapping/generator)
- [Kafka: Compiling to a Single Binary](/extensions/helpers/kafka/compile-binary)
