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
| `target` | `BUN_TARGET`, else `'bun-linux-x64'`. With `compile.aot: true` and neither `target` nor `BUN_TARGET`, Bun builds for the host | Bun compile target (for example `bun-linux-x64-musl`) |
| `plugins` | `[]` | `BunPlugin` array (pass `IgnisArtifactsPlugin.create()`, plus `...PlatformaticKafkaPlugin.build()` if using Kafka) |
| `define` | `{}` | Compile-time constant replacements merged over `{ 'process.env.NODE_ENV': 'process.env.NODE_ENV' }` |
| `check` | `false` | Type-check the bundle before emitting; stops the build on type errors |
| `build` | `{ minify: { whitespace: true, syntax: true }, sourcemap: 'linked' }` | Additional `Bun.build` options replacing defaults of the same name |
| `compile` | `{}` | Additional `Bun.CompileBuildOptions` (`aot`, `trim`, `assets`, `autoloadDotenv`, and so on). `target` and `outfile` are top-level options above |

`BunCompiler.compile()` returns Bun's `BuildOutput`. Warnings from your code print as `[BunCompiler] warning: <message> (<file>:<line>)`; warnings from `node_modules` print as one count line (inspect `output.logs` for details).

An invalid `target` or `BUN_TARGET` throws `[BunCompiler] "<value>" is not a compile target | expected ...`. A failed build throws `[BunCompiler] compile failed for entrypoint "<entrypoint>":` followed by one `[<level>] <message>` line per log entry.

An app that starts a Bun Worker lists the worker file in `workers` and starts it by its source path (`new Worker('./image-reader.worker.ts')`):

```typescript
await BunCompiler.compile({
  entrypoint: './src/index.ts',
  workers: ['./src/image-reader.worker.ts'],
});
```

## Five rules for compiled binaries

1. **Keep `process.env.NODE_ENV` a runtime read.** `BunCompiler` passes `define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' }` so bare reads stay dynamic instead of baking `"production"` at build time (caller `define` wins). Set `ENV NODE_ENV=production` in your container or unit file so bundled dependencies do not take development branches. On the raw CLI, pass `--env=disable` or `--define process.env.NODE_ENV=process.env.NODE_ENV` (`Bun.build` with `env: 'disable'` alone still bakes `"production"`). To drop development branches in dependencies, pass `define: { 'process.env.NODE_ENV': '"production"' }` (the binary then ignores `NODE_ENV` at runtime). In app code, read `Environment.ambient` or `Environment.current`.
2. **Do not enable identifier minification.** Full `--minify` renames classes, which breaks binding keys derived from `Class.name`. `BunCompiler` sets `minify: { whitespace: true, syntax: true }`, and `IgnisArtifactsPlugin` pins `Class.name` for stereotype-decorated classes.
3. **Leave the default logger alone.** `ServerLoggerStartup.selectDefault()` loads Winston during `initialize()` when installed, and keeps `ConsoleLogger` otherwise. Call `LoggerFactory.use({ provider: PinoLogger })` at the top of `src/index.ts` only if you want Pino.
4. **Never hardcode binding key strings from class names.** Bun may rename classes when bundling (`UserService` to `UserService2`). Inject by class (`@inject({ target: UserService })`) or build keys from `Class.name`.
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

| Option | Default | Effect |
|---|---|---|
| `compile.aot` | `false` | Compiles JS/TS to machine code at build time (no JIT). Built-in prototypes such as `Object.prototype` become read-only (assigning throws `TypeError`). Incompatible with `bytecode`, cannot cross-compile, turns `autoloadDotenv` off by default, and type-checks even when `check: false`. |
| `compile.trim` | `false` | Removes Bun and Node.js APIs the compiler sees as unused (without `aot`, only CLI tools). Calling a removed feature throws `ERR_FEATURE_REMOVED` or exits with code `70`. Use `trim: { allow, remove, locales, log }` to keep named features. |

Both options are experimental in Bun. `trim` is untested against full IGNIS apps (IGNIS loads optional peers like Redis, BullMQ, Kafka, and gRPC dynamically by name, so `trim.allow` may be required), and `aot` is untested with Kafka, Casbin text models, gRPC with `@connectrpc/connect`, and Pino text format. Test the compiled binary against your own application before shipping; see [Deployment strategies](/best-practices/deployment-strategies).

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

If the application imports any Kafka helper, spread `PlatformaticKafkaPlugin.build()` from `@venizia/ignis-helpers/kafka` into `plugins`:

```typescript
plugins: [IgnisArtifactsPlugin.create(), ...PlatformaticKafkaPlugin.build()],
```

`PlatformaticKafkaPlugin.build()` returns `[PlatformaticKafkaPlugin.buildWASM(), PlatformaticKafkaPlugin.buildRequire()]` to inline `@platformatic/wasm-utils`'s `native.wasm` and hoist module-scope `createRequire` calls. See [Kafka: Compiling to a Single Binary](/extensions/helpers/kafka/compile-binary).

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

Run the binary with placeholder hosts and refused ports to verify module loading and artifact registration (Postgres pools connect late, so a start does not prove database reachability):

```bash
APP_ENV_POSTGRES_HOST=127.0.0.1 APP_ENV_POSTGRES_PORT=1 ./dist/bin
```

The check passes when the binary logs `Server STARTED` or stops with `ECONNREFUSED` from a boot-time database query. It fails if it stops on an import or `[Modular.load...] ... cannot be loaded in this compiled binary` (see [Optional peers](#optional-peers-modular)).

## See also

- [Registering artifacts](./bootstrapping)
- [Stamping a build](./build-info)
- [Kafka: Compiling to a Single Binary](/extensions/helpers/kafka/compile-binary)
