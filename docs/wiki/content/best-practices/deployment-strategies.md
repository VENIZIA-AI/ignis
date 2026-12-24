---
title: Deployment Strategies
description: Build standalone binaries, ship Docker images safely, configure production settings, and run CI checks for IGNIS applications.
difficulty: intermediate
---

# Deployment Strategies

How do you ship an IGNIS service without dragging `node_modules`, `.git`, or `.env` files into production? Compile the app into one standalone binary, wrap it in a minimal Alpine image, and let environment variables supply every runtime secret.

Think of the binary as a sealed lunchbox instead of a full kitchen: you pack the server once at build time, so the container that runs in production holds only the executable and two small C++ runtime libraries. IGNIS requires Bun 1.5 or later.

## Build the production binary

Compile the application before building an image or copying it to a host:

```bash
bun run compile
```

This runs `BunCompiler.compile()` with `IgnisArtifactsPlugin`, `BuildInfoStamp`, and `check: true` (a type error stops the build), emitting `dist/bin` for `bun-linux-x64`. Set `BUN_TARGET` to target another platform, such as `bun-linux-arm64` or `bun-linux-x64-musl` for Alpine.

For the full `BunCompiler.compile` options, worker bundling, `compile.aot` and `compile.trim` rules, and `Modular.register`, see [Compiling to a Single Binary](/guides/core-concepts/application/compiled-binary).

### Measured AOT builds

Ahead-of-time compilation (`compile: { aot: true }`) is opt-in and experimental in Bun 1.5. Measured on Alpine images with Bun 1.5.0 (startup timed to the first configuration error, not a full boot):

| App | Default build | With AOT |
|---|---|---|
| Service 1 | 283 MB, 620 ms | 230 MB, 150 ms |
| Service 2 | 274 MB, 520 ms | 207 MB, 130 ms |
| Service 3 | 278 MB | 218 MB |
| Service 4 | 275 MB | 208 MB |
| Small example app | 161 MB | 72 MB |

Not run with AOT: Kafka, a Casbin text model, gRPC with `@connectrpc/connect`, `pino` with the text format, and `pino-roll`. Verify your own binary before shipping AOT.

## Docker deployment (recommended)

An app created with `vulcan package add --preset ignis --app <name>` includes a two-stage Dockerfile at `.configs/builders/Dockerfile`. Build it from the project root and pass the commit hash:

```bash
docker build -f services/api/.configs/builders/Dockerfile -t api:release-1 \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" \
  --build-arg APP_BUILD_BRANCH="$(git rev-parse --abbrev-ref HEAD)" .

docker run -p 3000:3000 \
  -e NODE_ENV=production \
  -e APP_ENV_APPLICATION_SECRET \
  api:release-1
```

Pass secret values from your shell or orchestrator secret store rather than typing literals into commands. The builder stage copies the project, runs `bun install --frozen-lockfile --ignore-scripts`, and compiles `dist/bin` for `bun-linux-<arch>-musl`. The production stage copies only the binary, `libstdc++`, and `libgcc`, and runs as the non-root `app` user.

| Stage | Base image | Role |
|---|---|---|
| `builder` | `docker.io/oven/bun:1.5.0-alpine` | Installs workspace packages and compiles `dist/bin` |
| `production` | `docker.io/alpine:3.24` | Runs `./bin` as non-root `app` with `NODE_ENV=production` and `HOST=0.0.0.0` |

| Build argument | Default | Meaning |
|---|---|---|
| `APP_BUILD_COMMIT` | required | Lowercase hex commit SHA (7 or more characters); lands in the build stamp and `org.opencontainers.image.revision` label |
| `APP_BUILD_BRANCH` | empty | Optional branch name baked into the build stamp |
| `APP_BUILD_VERSION` | empty | Optional version baked into the build stamp |
| `BUN_CONFIG_REGISTRY` | empty | Optional private npm mirror for `bun install` |

`git rev-parse HEAD` prints the literal `HEAD` before a first commit, which the Dockerfile rejects. The build context is the whole project so workspace packages resolve; copy only the `package.json` files and folders your service imports if you need faster layer caching.

> [!WARNING] Keep secrets out of the Docker build context
> The builder stage copies the project root, so a `.env` file in the context lands in a cached layer. Keep these rules in the root `.dockerignore`:
>
> ```text
> **/.env
> **/.env.*
> !**/.env.example
> ```
>
> The preset Dockerfile refuses any `.env*` file other than `.env.example` in the context and prints its path. Pass private registries via `BUN_CONFIG_REGISTRY`; never copy `.npmrc` or token files into the image.

### Compiled binaries and optional peers

You do not need `LoggerFactory.use` for the default logger: `@venizia/ignis` imports Winston at `initialize()` so the bundler sees it, and falls back to console if Winston is not installed. To ship Pino instead, select it once at the top of `src/index.ts`:

```typescript
import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
```

Optional peers loaded by name (`ioredis`, `bullmq`, `@platformatic/kafka`, `@connectrpc/connect`, `socket.io-client`) are absent from a compiled binary because `node_modules` is not shipped. Calling them without registration throws `[Modular.load] <pkg> cannot be loaded in this compiled binary...` (or `[Modular.loadSync] ...`). Import the peer statically in `src/index.ts` and register it with `Modular.register({ modules: { ioredis } })` before `application.start()`. See [Compiled binaries](/references/utilities/module#compiled-binaries).

> [!NOTE] Pino transports in AOT binaries
> `pino-pretty` and `pino-roll` run inside worker threads, which `Modular.register` cannot reach. In a compiled binary, either omit those transports or use an AOT build with `compile: { aot: true, aotAllowCodeFromDisk: true }` and keep `node_modules` beside the binary.

## Production environment and shutdown

IGNIS reads only a small set of framework variables directly. Application secrets and database credentials (`APP_ENV_APPLICATION_SECRET`, `APP_ENV_JWT_SECRET`, `APP_ENV_POSTGRES_*`) are convention keys that your own code reads via `AppEnvs.getRequired(...)` (`AppEnvs` drops any variable without the `APP_ENV` prefix).

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | unset (fail-closed) | Error responses and request-body logging treat any unset or non-development value as production |
| `HOST` / `APP_ENV_SERVER_HOST` | `'localhost'` | Bind host (`configs.host` > `HOST` > `APP_ENV_SERVER_HOST`); the preset Dockerfile sets `HOST=0.0.0.0` |
| `PORT` / `APP_ENV_SERVER_PORT` | `3000` | Bind port (`configs.port` > `PORT` > `APP_ENV_SERVER_PORT`; unusable values are skipped) |
| `APP_ENV_LOGGER_LEVEL` | `'debug'` (Winston/Pino) | Logger threshold: `debug`, `info`, `warn`, `error`, or `emerg` |
| `APP_ENV_LOGGER_FOLDER_PATH` | unset (console only) | Enables opt-in rotating file logs when set to a writable folder |

> [!WARNING] Never disable log redaction in production
> Leave `APP_ENV_LOGGER_DO_REDACT` unset in production. Setting it to the literal string `false` disables secret-key redaction in logs and error formatting.

### Graceful shutdown

Signal handling is opt-in: nothing traps `SIGTERM` or `SIGINT` until you call `installShutdownSignals()` after `start()`.

```typescript
// src/index.ts
import { Application, appConfigs } from './application';

const application = new Application({ scope: 'Api', config: appConfigs });
application.init();
await application.start();
application.installShutdownSignals();
```

On the first `SIGTERM` or `SIGINT`, IGNIS calls `application.stop()` once: it aborts the shutdown signal, stops accepting new requests (draining begins), runs post-stop hooks (while in-flight requests may still be draining), waits up to `configs.server.shutdownTimeout` (default `15s`) plus a 1 s grace period (or until post-stop hooks finish, if later), closes registered datasources in `finally`, and exits `0` (or `1` if shutdown fails or exceeds its timeout).

## Health checks and production logging

Register `HealthCheckComponent` in `preConfigure()` to expose liveness probes for containers and load balancers:

```typescript
import { BaseApplication, HealthCheckComponent } from '@venizia/ignis';

export class Application extends BaseApplication {
  // ...getAppInfo() and the other required methods

  override preConfigure(): void {
    this.component(HealthCheckComponent);
  }
}
```

By default this mounts `GET /health` (public status and timestamp), `POST /health/ping`, and `GET /health/stats` (closed outside development environments unless enabled).

> [!WARNING] Protect the stats endpoint in production
> Setting `stats: { enable: true }` without `stats.secretKey` exposes build metadata, runtime version, and memory stats to anyone who can reach the port. Always set `stats.secretKey` or leave `stats.enable` unset. See [Health Check Component](/extensions/components/health-check).

Set `APP_ENV_LOGGER_LEVEL=info` (or `LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO })`) in production. Keep these logging defaults in mind:

- `debug()` stays off unless `DEBUG` is set to a non-false value and `NODE_ENV` is unset, in the recognized environment list (which includes `production` and `staging`), or in `APP_ENV_EXTRA_LOG_ENVS` - `LoggerFactory.use({ level })` overrides that gate.
- Log every `Error` with `%s`; `%j` drops the stack trace.
- Without `APP_ENV_LOGGER_FOLDER_PATH`, nothing writes to disk.

## CI pipeline checks

Pin both the Bun version and image tags in CI so builds stay reproducible:

```yaml
name: Build and Verify
on: [push, pull_request]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: 1.5.0
      - run: bun install --frozen-lockfile
      - run: bun run lint
      - run: bun run typecheck
      - run: bun run compile
      - run: bun run test
      - run: bun audit
      - run: |
          docker build -f services/api/.configs/builders/Dockerfile \
            -t my-app:${{ github.sha }} \
            --build-arg APP_BUILD_COMMIT="${{ github.sha }}" \
            --build-arg APP_BUILD_BRANCH="${{ github.ref_name }}" .
```

## See also

- [Compiling to a Single Binary](/guides/core-concepts/application/compiled-binary)
- [Security Guidelines](./security-guidelines)
- [Performance Optimization](./performance-optimization)
