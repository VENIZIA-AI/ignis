# Deployment Strategies

Deploy your IGNIS application reliably, securely, and efficiently.

## 1. Building for Production

Compile the application to one executable before deploying:

```bash
bun run compile
```

**What this does:** `bun .configs/builders/compile.ts`, which bundles `src/index.ts` with `BunCompiler`, registers the artifacts plugin, bakes in the build stamp and type-checks first (`check: true`): a type error stops the build. See [Stamping a build](/guides/core-concepts/application/build-info).

**Output:** `dist/bin`, a standalone binary for `bun-linux-x64`. Set `BUN_TARGET` to build for another target, such as `bun-linux-x64-musl` for Alpine. `bun run clean` (`devz clean`) removes `dist/`.

### Build options and AOT

The default build is the one above. `BunCompiler.compile` also takes two scoped options that carry any other Bun setting with Bun's own types: `build` (a `Bun.build` setting) and `compile` (a `compile` setting). A value you pass replaces our default of the same name; the keys `BunCompiler` owns or sets itself (`entrypoints`, `target`, `compile`, `plugins`, `define`, `check`, `throw`, `outdir`, and `target` and `outfile` inside `compile`) are refused in `build` and `compile` by the types.

```typescript
const output = await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create()],
  define: await BuildInfoStamp.define(),
  check: true,
  build: { minify: false, external: ['sharp'] },
  compile: { aot: true, assets: ['./src/resources'] },
});
```

It returns Bun's `BuildOutput`, so you can read `logs` and `metafile`. A build with warnings prints those of your own code in full and one line with the count of the ones from `node_modules`.

| I want to | Write this |
|---|---|
| Keep the code readable in the binary | `build: { minify: false }` |
| Leave a package out of the bundle | `build: { external: ['sharp'] }` |
| Build for the machine I am on, with AOT | `compile: { aot: true }` with no `target` and no `BUN_TARGET` |
| Read `.env` when the binary starts | `compile: { autoloadDotenv: true }` (AOT turns it off) |
| Put a folder in the binary | `compile: { assets: ['./src/resources'] }` (with AOT) |
| Let the binary load code from `node_modules` on disk | `compile: { aot: true, aotAllowCodeFromDisk: true }` |

**AOT is opt-in.** `compile: { aot: true }` makes Bun compile ahead of time and remove the parts of the runtime your program does not use. It is experimental in Bun 1.5.

**Read this before you switch it on: optional peers.** IGNIS loads an optional peer (`ioredis` for Redis, `@platformatic/kafka`, `@connectrpc/connect` for gRPC) by name when it starts. A default binary and an AOT binary have no `node_modules`, so the load fails with a message that names both ways out:

```text
[Modular.load] ioredis cannot be loaded in this compiled binary, resolved from /app | Error: ... | Import 'ioredis' statically in the entrypoint and hand it over with Modular.register({ modules: { 'ioredis': <the import> } }), or in an AOT build set compile: { aot: true, aotAllowCodeFromDisk: true } and keep node_modules, with the package in it, next to the binary
```

The first way, which is the one to use, is to import the package yourself, so it is in the binary, and give it to `Modular` before the component starts (the entrypoint, ahead of `application.start()`). This Redis example was built with `aot: true` and run:

```typescript
import { Modular } from '@venizia/ignis-helpers';
import * as ioredis from 'ioredis';

Modular.register({ modules: { ioredis } });

const { default: Redis } = await Modular.load<typeof ioredis>({ module: 'ioredis' });
const client = new Redis({ lazyConnect: true });
```

An app that uses no optional peer needs none of this, and a build never fails for a missing peer: the loader's import path is not a constant, so AOT only warns.

Measured on four services of a real application (Bun 1.5.0, Alpine images, time to the first configuration error, not a full start):

| Service | Default build | With AOT |
|---|---|---|
| Service 1 | 283 MB, 620 ms | 230 MB, 150 ms |
| Service 2 | 274 MB, 520 ms | 207 MB, 130 ms |
| Service 3 | 278 MB | 218 MB |
| Service 4 | 275 MB | 208 MB |

The four AOT builds above started from an already bundled `.js` file; start from `./src/index.ts`. A small example app: 161 MB default, 72 MB with AOT.

What differs with AOT, each checked on Bun 1.5.0:

- It builds only for the machine it runs on: a foreign `target` stops with Bun's error "compile.aot can't cross-compile". The default build keeps `bun-linux-x64` on every host.
- It type-checks the code even with `check: false`, and a type error stops the build. An `import()` of a package that is not installed is a type error too, even inside `try/catch`.
- `NODE_ENV`, `define` values, embedded assets, a worker from `workers` and the stack trace (file and line) work as in the default build. `.env` is read only with `autoloadDotenv: true`.
- A file the program reads from disk is not in the binary: list it in `compile.assets`.
- A package that IGNIS loads as an optional peer is not in the binary: see the Redis example above.
- A pino transport (`pino-pretty`, `pino-roll`) runs in a worker thread, which `Modular.register` does not reach and which is not in the binary: use `aotAllowCodeFromDisk: true` with `node_modules` next to the binary, or a setup without a transport. `pino` without a transport works.
- Start the build from `./src/index.ts`, not from a bundled file.
- It is slower once warm: Bun reports about 11 % fewer requests per second for Express and 20 % for Fastify.
- There is no OpenTelemetry auto-instrumentation, and `aot` does not go together with `bytecode`.
- A glibc machine builds a glibc binary: build inside the image family you ship (Alpine in Alpine).

Not run for this page: Kafka, a Casbin text model, gRPC with `@connectrpc/connect`, `pino` with the text format, and `pino-roll`. Do not assume they work with AOT; try your build before you ship it.

## 2. Environment Configuration

Use environment variables for all configuration - never hard-code.

**Production Environment Variables:**
| Variable | Value | Purpose |
|----------|-------|---------|
| `NODE_ENV` | `production` | Enables performance optimizations (see the note below) |
| `APP_ENV_APPLICATION_SECRET` | Strong random string | Application secret |
| `APP_ENV_JWT_SECRET` | Strong random string | JWT signing key |
| `APP_ENV_POSTGRES_HOST` / `_PORT` / `_USERNAME` / `_PASSWORD` / `_DATABASE` | Production DB credentials | Database connection |
| `APP_ENV_SERVER_HOST` | `0.0.0.0` | Accept connections from any IP |
| `APP_ENV_SERVER_PORT` | `3000` or cloud-assigned | Server port (`PORT` is also honoured) |
| `APP_ENV_LOGGER_LEVEL` | `info` | Logger floor - `debug` \| `info` \| `warn` \| `error` \| `emerg` |
| `APP_ENV_LOGGER_FOLDER_PATH` | Writable path | Opt-in rotating file output; unset means console only |

Error responses are fail-closed: an unset or unrecognized `NODE_ENV` is treated as production.

> [!WARNING]
> Leave `APP_ENV_LOGGER_DO_REDACT` unset in production. Setting it to `false` disables secret-key redaction in logs - a local-debugging switch only.

**Where to store:**
- **Docker:** Use environment variables in `docker-compose.yml` or secrets
- **Kubernetes:** ConfigMaps and Secrets
- **Cloud Platforms:** AWS Secrets Manager, Azure Key Vault, Google Secret Manager

## 3. Deployment Methods

### Docker Deployment (Recommended)

An app created by `vulcan package add --preset ignis --app <name>` already has its Dockerfile, in `.configs/builders/Dockerfile`. Build it from the project root, and pass the commit:

```bash
docker build -f services/api/.configs/builders/Dockerfile -t api \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" \
  --build-arg APP_BUILD_BRANCH="$(git rev-parse --abbrev-ref HEAD)" .

docker run -p 3000:3000 -e NODE_ENV=production -e APP_ENV_APPLICATION_SECRET=xxx api
```

The `builder` stage copies the whole project, runs `bun install --frozen-lockfile --ignore-scripts`, then `bun run compile` for `bun-linux-<arch>-musl`. The `production` stage adds `libstdc++` and `libgcc` and runs on the app's port. `git rev-parse HEAD` prints the literal `HEAD` before a first commit, and the build refuses it.

The commit is required: the root `.dockerignore` leaves `.git` out, so the [build stamp](/guides/core-concepts/application/build-info) cannot read it inside the image. A build without `APP_BUILD_COMMIT` stops with the command to run. The commit also lands in the image's `org.opencontainers.image.revision` label, so `docker inspect` shows it.

| Stage | What it does |
|---|---|
| `builder` | `oven/bun:1.5.0-alpine`: installs and compiles the binary |
| `production` | `alpine:3.24` with the binary, `NODE_ENV=production` set (a `-e NODE_ENV=staging` still overrides it), run as a non-root user |

| Build argument | Meaning |
|---|---|
| `APP_BUILD_COMMIT` | Required: a hex commit sha of 7 or more characters |
| `APP_BUILD_BRANCH`, `APP_BUILD_VERSION` | Optional, read by the build stamp |
| `BUN_CONFIG_REGISTRY` | Optional: a private npm mirror for `bun install` |

> [!WARNING]
> The build copies the whole project, so a `.env` in the context would put its secrets into the builder layer, and a CI layer cache can keep that layer. The root `.dockerignore` must exclude them:
>
> ```
> **/.env
> **/.env.*
> !**/.env.example
> ```
>
> `vulcan project init` writes these lines from VULCAN 0.3.7 on, and `vulcan project doctor` warns when they are missing. The Dockerfile also refuses a context that still holds a `.env` file and names it. Pass a private registry through `BUN_CONFIG_REGISTRY`; never copy a token file such as `.npmrc` into the image.

The build context is the whole project, trimmed by the root `.dockerignore` that `vulcan project init` writes, because the preset cannot know which workspace packages the app imports. For better layer caching, copy only the `package.json` files and folders the app needs, then install.

### Docker Compose (Full Stack)

For complete development and staging environments with database:

**docker-compose.yml:**
```yaml
version: '3.8'

services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - APP_ENV_APPLICATION_SECRET=${APP_SECRET}
      - APP_ENV_JWT_SECRET=${JWT_SECRET}
      - APP_ENV_POSTGRES_HOST=db
      - APP_ENV_POSTGRES_PORT=5432
      - APP_ENV_POSTGRES_USERNAME=ignis
      - APP_ENV_POSTGRES_PASSWORD=${DB_PASSWORD}
      - APP_ENV_POSTGRES_DATABASE=ignis_db
      - APP_ENV_REDIS_HOST=redis
      - APP_ENV_REDIS_PORT=6379
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_started
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3000/health"]
      interval: 30s
      timeout: 10s
      retries: 3

  db:
    image: postgres:16-alpine
    environment:
      - POSTGRES_USER=ignis
      - POSTGRES_PASSWORD=${DB_PASSWORD}
      - POSTGRES_DB=ignis_db
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ignis -d ignis_db"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    command: redis-server --appendonly yes
    volumes:
      - redis_data:/data

volumes:
  postgres_data:
  redis_data:
```

**Deploy with docker-compose:**
```bash
# Create .env file with secrets
echo "APP_SECRET=$(openssl rand -base64 32)" > .env
echo "JWT_SECRET=$(openssl rand -base64 32)" >> .env
echo "DB_PASSWORD=$(openssl rand -base64 24)" >> .env

# Start all services
docker-compose up -d

# View logs
docker-compose logs -f app

# Scale app (for load testing)
docker-compose up -d --scale app=3
```

### Bun Single Executable (Without Docker)

`bun run compile` already produced a single standalone binary at `dist/bin`. Build for another platform with `BUN_TARGET`:

```bash
BUN_TARGET=bun-linux-arm64 bun run compile
```

**Pros:** No dependencies needed on server, simple deployment
**Cons:** Platform-specific, newer technology (test thoroughly)

> [!IMPORTANT]
> **A compiled binary needs no `LoggerFactory.use` for the logger.** The console is the default provider, and `@venizia/ignis` selects Winston at `initialize()` through an import the bundler sees. If `winston` is not installed, the console stays. To choose Pino, or Winston in a script that never builds an application, name the class yourself at the entrypoint:
>
> ```typescript
> import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers';
> import { PinoLogger } from '@venizia/ignis-helpers/pino';
>
> LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });
> ```
>
> The same rule applies to any optional peer: only a value import of the class carries it into the bundle. Naming a driver class in `@datasource({ driver: NodePostgresDriver })` is what pulls `pg` in.
>
> A peer a helper loads by name - `ioredis` for the Redis helpers, `bullmq`, `socket.io-client`, a mail transport's library - is not in the binary either, and the first client throws `[Modular.loadSync] ioredis is required`. Import it statically and pass it as the helper's `module` option, or register it once at the entrypoint. See [Compiled binaries](/references/utilities/module#compiled-binaries).

**Deploy:**
```bash
# Copy executable and .env to server
scp dist/bin .env user@server:/app/

# Run
./bin
```

## 4. Production Best Practices

**Use a process manager:**
- **systemd** - Linux service management (recommended for Bun)
- **Docker/Kubernetes** - Built-in orchestration
- **PM2** - Alternative option

**Example with systemd (Recommended for Bun):**
```ini
# /etc/systemd/system/my-app.service
[Unit]
Description=My IGNIS Application
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/app
ExecStart=/app/bin
Restart=on-failure
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
# Enable and start the service
sudo systemctl enable my-app
sudo systemctl start my-app
sudo systemctl status my-app
```

**Example with PM2 (Alternative):**
```bash
pm2 start ./bin --name my-app
pm2 save
pm2 startup
```

**Health checks:**
Add health check endpoint for load balancers:
```typescript
// In application.ts
this.component(HealthCheckComponent);
```

Access at `/health` (default path, configurable) for liveness/readiness probes.

## 5. Build Debugging

When builds fail or behave unexpectedly, use TypeScript's extended diagnostics:

```bash
# Show detailed build timing and statistics
tsc -p tsconfig.json --extendedDiagnostics
```

**Output includes:**
- File I/O time
- Parse time
- Program time
- Bind time
- Check time
- Emit time
- Total time

**Example output:**
```
Files:              245
Lines:            89432
Nodes:           412856
Identifiers:     156234
Symbols:          98765
Types:            34567
Instantiations:  123456
Memory used:    245678K
I/O Read time:     0.23s
Parse time:        1.45s
Program time:      2.34s
Bind time:         0.56s
Check time:        4.23s
Emit time:         0.89s
Total time:        8.47s
```

**Common issues:**
- High "Check time" → Type errors or complex type inference
- High "I/O Read time" → Too many files, check `include`/`exclude` patterns
- High "Instantiations" → Complex generic types, consider simplifying

## 6. Dependency Management

### Force Update Strategy

Keep dependencies in sync with the NPM registry using the shared `scripts/build/force-update.sh`, exposed as the `force-update` script in every package:

```bash
# Update to latest stable versions (from a package directory)
bun run force-update latest

# Update to pre-release versions (for testing new features)
bun run force-update next
```

**What it does:**
1. Queries NPM registry for the specified tag (`latest`, `next`, or `highest`)
2. Rewrites the package's `@venizia/*` dependencies in `package.json` to a caret range on the resolved version (`^1.2.3`), not an exact pin

**When to use:**
| Tag | Use Case |
|-----|----------|
| `latest` | Production deployments, stable releases |
| `next` | Testing new features, pre-release validation |
| `highest` | Highest released version by semver sort |

**Makefile shortcuts (repo root):**
```bash
make update           # Same as make install (bun install); no force-update
make update-core      # Update only @venizia/ignis
make update-helpers   # Update only @venizia/ignis-helpers
```

## 7. Test Environment Setup

Configure separate environment for testing:

### Create `.env.test`

```bash
# .env.test - Test environment variables
NODE_ENV=test
APP_ENV_APPLICATION_SECRET=test-secret-key
APP_ENV_JWT_SECRET=test-jwt-secret-of-at-least-32-bytes
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5433
APP_ENV_POSTGRES_USERNAME=test_user
APP_ENV_POSTGRES_PASSWORD=test_password
APP_ENV_POSTGRES_DATABASE=test_db
```

### Running Tests

```bash
# Run all tests with test environment
NODE_ENV=test bun test --env-file=.env.test

# Run tests in watch mode
NODE_ENV=test bun test --watch --env-file=.env.test

# Run specific test file
NODE_ENV=test bun test --env-file=.env.test src/__tests__/user.test.ts
```

### Test Database Setup

For integration tests, use a separate database:

```bash
# Docker: Start test database
docker run -d \
  --name ignis-test-db \
  -e POSTGRES_USER=test_user \
  -e POSTGRES_PASSWORD=test_password \
  -e POSTGRES_DB=test_db \
  -p 5433:5432 \
  postgres:16

# Run migrations on test database
NODE_ENV=test bun run migrate --env-file=.env.test
```

## 8. CI/CD Security

### Dependency Auditing

Integrate security audits into your CI/CD pipeline:

```yaml
# GitHub Actions example
name: Security Audit

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]
  schedule:
    - cron: '0 0 * * 1'  # Weekly on Monday

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: latest

      - name: Install dependencies
        run: bun install

      - name: Run security audit
        run: bun audit

      - name: Check for vulnerabilities
        run: |
          if bun audit --json | jq '.vulnerabilities | length' | grep -v '^0$'; then
            echo "Vulnerabilities found!"
            exit 1
          fi
```

### Pre-deployment Checklist

```yaml
# GitHub Actions - Full CI pipeline
jobs:
  build-and-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2

      - name: Install
        run: bun install

      - name: Lint
        run: bun run lint

      - name: Typecheck
        run: bun run typecheck

      - name: Compile
        run: bun run compile

      - name: Test
        run: bun test --env-file=.env.test

      - name: Security Audit
        run: bun audit

      - name: Build Docker Image
        run: docker build -t my-app:${{ github.sha }} .
```

### Critical Packages to Monitor

| Package | Why | Check |
|---------|-----|-------|
| `hono` | Web framework, HTTP handling | Security advisories |
| `drizzle-orm` | Database queries, SQL injection | Version updates |
| `jose` | JWT handling, crypto | Vulnerability patches |
| `@venizia/ignis` | Framework core | Latest stable release |

## 9. Cloud Platform Deployments

### Railway

Railway provides simple deployments with automatic builds:

**railway.json:**
```json
{
  "$schema": "https://railway.app/railway.schema.json",
  "build": {
    "builder": "DOCKERFILE",
    "dockerfilePath": "Dockerfile"
  },
  "deploy": {
    "startCommand": "./bin",
    "healthcheckPath": "/health",
    "healthcheckTimeout": 30,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 3
  }
}
```

```bash
# Deploy to Railway
railway login
railway init
railway up
```

### Fly.io

**fly.toml:**
```toml
app = "my-ignis-app"
primary_region = "sjc"

[build]
  dockerfile = "Dockerfile"

[http_service]
  internal_port = 3000
  force_https = true
  auto_stop_machines = true
  auto_start_machines = true
  min_machines_running = 1

[[services]]
  protocol = "tcp"
  internal_port = 3000

  [[services.ports]]
    port = 80
    handlers = ["http"]

  [[services.ports]]
    port = 443
    handlers = ["tls", "http"]

  [[services.http_checks]]
    interval = 10000
    grace_period = "5s"
    method = "get"
    path = "/health"
    protocol = "http"
    timeout = 2000
```

```bash
# Deploy to Fly.io
fly auth login
fly launch
fly deploy
fly secrets set APP_ENV_APPLICATION_SECRET=xxx
```

### Render

**render.yaml:**
```yaml
services:
  - type: web
    name: my-ignis-app
    runtime: docker
    dockerfilePath: ./Dockerfile
    envVars:
      - key: NODE_ENV
        value: production
      - key: APP_ENV_APPLICATION_SECRET
        generateValue: true
      - key: APP_ENV_JWT_SECRET
        generateValue: true
    healthCheckPath: /health
    autoDeploy: true

databases:
  - name: ignis-db
    databaseName: ignis
    user: ignis
    plan: starter
```

### Kubernetes

**k8s/deployment.yaml:**
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ignis-app
  labels:
    app: ignis
spec:
  replicas: 3
  selector:
    matchLabels:
      app: ignis
  template:
    metadata:
      labels:
        app: ignis
    spec:
      containers:
        - name: ignis
          image: my-ignis-app:latest
          ports:
            - containerPort: 3000
          env:
            - name: NODE_ENV
              value: "production"
            - name: APP_ENV_APPLICATION_SECRET
              valueFrom:
                secretKeyRef:
                  name: ignis-secrets
                  key: app-secret
            - name: APP_ENV_JWT_SECRET
              valueFrom:
                secretKeyRef:
                  name: ignis-secrets
                  key: jwt-secret
            - name: APP_ENV_POSTGRES_HOST
              valueFrom:
                configMapKeyRef:
                  name: ignis-config
                  key: db-host
          livenessProbe:
            httpGet:
              path: /health
              port: 3000
            initialDelaySeconds: 10
            periodSeconds: 30
          readinessProbe:
            httpGet:
              path: /health
              port: 3000
            initialDelaySeconds: 5
            periodSeconds: 10
          resources:
            requests:
              memory: "256Mi"
              cpu: "200m"
            limits:
              memory: "512Mi"
              cpu: "500m"
---
apiVersion: v1
kind: Service
metadata:
  name: ignis-service
spec:
  selector:
    app: ignis
  ports:
    - protocol: TCP
      port: 80
      targetPort: 3000
  type: LoadBalancer
```

**Deploy to Kubernetes:**
```bash
# Create secrets
kubectl create secret generic ignis-secrets \
  --from-literal=app-secret=$(openssl rand -base64 32) \
  --from-literal=jwt-secret=$(openssl rand -base64 32)

# Create configmap
kubectl create configmap ignis-config \
  --from-literal=db-host=postgres-service

# Apply deployment
kubectl apply -f k8s/

# Check status
kubectl get pods -l app=ignis
kubectl logs -l app=ignis -f
```

## 10. Monitoring & Observability

### Health Check Endpoints

IGNIS provides built-in health checks:

```typescript
// In application.ts
import { HealthCheckComponent } from '@venizia/ignis';

this.component(HealthCheckComponent);
```

**Endpoints (default path `/health`, configurable via component options):**
- `GET /health` - Basic liveness check
- `POST /health/ping` - Echo/ping check (send `{ "message": "..." }`, get a PONG back)

### Logging in Production

Configure structured logging:

```typescript
import type { ILogger } from '@venizia/ignis-helpers';
import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

// One line at the entrypoint chooses the provider and the level. Omit it and
// @venizia/ignis selects winston at initialize() (the console when winston is not installed).
LoggerFactory.use({ provider: PinoLogger, level: LogLevels.INFO });

const logger: ILogger = LoggerFactory.getLogger(['MyService']);
logger.info('Service started | port: %d | env: %s', 3000, 'production');

// Method-scoped child logger
logger.for('start').warn('Slow boot | took: %d ms', 1420);
```

**Operational notes:**
- Five levels, each a direct method: `debug`, `info`, `warn`, `error`, `emerg`
- `debug()` is off unless `DEBUG` is set to something other than a false word and `NODE_ENV` is a development env, or `LoggerFactory.use({ level })` says otherwise - the environment is read once, so restart to change it
- Log an `Error` with `%s`; `%j` swallows the stack
- Secret-looking keys redact to `[REDACTED]` automatically
- File output is opt-in: without `APP_ENV_LOGGER_FOLDER_PATH` nothing is written to disk

### Metrics Collection

Add Prometheus metrics endpoint:

```typescript
// src/controllers/metrics.controller.ts
@controller({ path: '/metrics' })
export class MetricsController extends BaseRESTController {
  @get({ configs: { path: '/', responses: { 200: { description: 'Prometheus metrics' } } } })
  getMetrics(context: Context) {
    return context.text(`
# HELP http_requests_total Total HTTP requests
# TYPE http_requests_total counter
http_requests_total{method="GET",status="200"} ${requestCount}

# HELP process_uptime_seconds Process uptime
# TYPE process_uptime_seconds gauge
process_uptime_seconds ${process.uptime()}
    `);
  }
}
```

## Summary

| Deployment Method | Best For | Complexity |
|-------------------|----------|------------|
| **Docker** | General production | Low |
| **Docker Compose** | Full stack with DB | Low |
| **Bun Executable** | Simple servers | Very Low |
| **Railway/Render** | Quick deployments | Very Low |
| **Fly.io** | Edge deployments | Low |
| **Kubernetes** | Enterprise scale | High |

Choose based on your scale and operational requirements.