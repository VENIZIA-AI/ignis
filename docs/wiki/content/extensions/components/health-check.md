# Health Check

A load balancer only needs to know whether your process is alive, while an operator debugging an incident needs the build commit, runtime version, and memory usage. `HealthCheckComponent` separates those two audiences: public liveness on `GET /health` and `POST /health/ping`, and a gated diagnostic endpoint on `GET /health/stats`.

## Quick start

Register the component in `preConfigure()`:

```typescript
import { BaseApplication, HealthCheckComponent, type TValueOrPromise } from '@venizia/ignis';

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.component(HealthCheckComponent);
  }
}
```

> [!NOTE] Public liveness vs gated diagnostics
> `GET /health` and `POST /health/ping` are public with no authentication - they return only status, clock, or echo payload. `GET /health/stats` is **fail-closed**: by default it mounts only when `NODE_ENV` is in `Environment.DEVELOPMENT_ENVS` (`local`, `debug`, `development`, `dev`, `sit`). In `staging`, `uat`, `production`, any unrecognized value, or with `NODE_ENV` unset, `/health/stats` is not mounted and does not appear in OpenAPI.

```bash
curl localhost:3000/health
# { "status": "ok", "timestamp": "2026-09-11T07:30:00.000Z" }

curl -X POST localhost:3000/health/ping \
  -H 'content-type: application/json' \
  -d '{"message":"hello"}'
# { "type": "PONG", "date": "2026-09-11T07:30:00.000Z", "message": "hello" }
```

## Common tasks

### Enable `/health/stats` in production behind a key

Read the secret key from `AppEnvs` so it never lives in source code:

```typescript
import { BaseApplication, HealthCheckComponent, type TValueOrPromise } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.component(HealthCheckComponent, {
      options: {
        restOptions: { path: '/health' },
        stats: {
          enable: true,
          secretKey: AppEnvs.getRequired('APP_ENV_HEALTH_SECRET_KEY'),
        },
      },
    });
  }
}
```

Send the key in the `x-health-key` header:

```bash
curl -H 'x-health-key: <secret>' localhost:3000/health/stats
```

Example response:

```json
{
  "status": "ok",
  "timestamp": "2026-09-11T07:30:00.000Z",
  "build": {
    "service": "my-api",
    "version": "1.4.2",
    "commit": "8f80b2a90d12",
    "branch": "develop",
    "builtAt": "2026-09-10T15:00:00.000Z"
  },
  "process": {
    "pid": 42,
    "uptime": 3600.5,
    "uptimeHuman": "1h 0m 0s",
    "runtime": "bun 1.5.0",
    "environment": "production"
  },
  "memory": { "rss": "64.2 MB", "heapUsed": "32.1 MB", "heapTotal": "48.0 MB" }
}
```

> [!WARNING] Enabling stats without a secretKey leaves it open
> Setting `stats.enable: true` without `stats.secretKey` bypasses the environment gate and exposes build, runtime, PID, and memory details to anyone who can reach the port. The component logs a warning at boot rather than refusing, because cluster-internal ports may intentionally allow keyless access. On a public port, always set `stats.secretKey`.

### Stamp build metadata

`HealthCheckReporter` never reads files or spawns `git` at request time. It resolves `build` fields in this order: `stats.buildInfo` -> `BuildInfoRegistry` -> `application.getAppInfo()` -> `'unspecified'`. Register the stamp once at your entrypoint (see [Stamping a build](/guides/core-concepts/application/build-info)):

```typescript
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

await BuildInfoStamp.register();
```

### Customize the base path

Pass `{ options: { restOptions: { path: '/health-check' } } }` to `this.component(HealthCheckComponent, ...)`, or bind `HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS` inside `preConfigure()`. Options passed directly to `this.component(...)` win over a separate binding.

## Security and subtle behavior

- **Refusals are indistinguishable from unmounted routes.** Missing `stats.secretKey` (`undefined`) leaves `/health/stats` **open**. A blank or non-string `stats.secretKey`, or a missing/wrong `x-health-key` header when `stats.secretKey` is set, fails closed and invokes `context.notFound()`, producing the exact same 404 body as an unmounted route. Key comparison runs in constant time via `Hash.equals`.
- **Non-boolean `stats.enable` is ignored.** A string such as `"false"` from untyped config is ignored and falls back to the environment default.
- **Concurrent multi-app boot path race.** Options and app info are per container, so sequential boots of multiple applications in one process are isolated. However, `HealthCheckComponent` writes the route path onto the shared `HealthCheckController` class metadata via `Reflect.decorate`, so booting two applications concurrently with different `restOptions.path` values can race.
- **Bun runtime required.** `HealthCheckReporter.buildStats()` reads `Bun.version` directly.

## Reference

Import from `@venizia/ignis`: `HealthCheckComponent`, `HealthCheckController`, `HealthCheckReporter`, `HealthCheckBindingKeys`, `HealthCheckHeaders`, `HealthCheckRESTPaths`, and type `IHealthCheckOptions`.

### Options (`IHealthCheckOptions`)

Bound at `HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS` (`@app/health-check/options`).

| Option | Type | Default | Description |
|---|---|---|---|
| `restOptions.path` | `string` | `'/health'` | Base path for health routes |
| `stats.enable` | `boolean` | `true` in `Environment.DEVELOPMENT_ENVS`, `false` otherwise | Mounts or unmounts `GET <path>/stats` |
| `stats.secretKey` | `string` | `undefined` (open when mounted) | Expected value for `x-health-key` (`HealthCheckHeaders.SECRET_KEY`); blank fails closed |
| `stats.buildInfo` | `IBuildInfo` | `BuildInfoRegistry.get()` | Overrides the build stamp for this application |

### Endpoints

| Method | Path (`HealthCheckRESTPaths`) | Validation / Auth | Response |
|---|---|---|---|
| `GET` | `<path>/` (`ROOT`) | Public | `{ status, timestamp }` |
| `GET` | `<path>/stats` (`STATS`) | Gated by `stats.enable` and `x-health-key` | Build, process, memory; `404` when unmounted or refused |
| `POST` | `<path>/ping` (`PING`) | Public; JSON `{ type?: string, message: string (1..255) }` | `{ type: "PONG", date, message }` |

### `HealthCheckReporter`

Reusable static helpers if you expose health data on a custom route:

| Method | Purpose |
|---|---|
| `buildSummary()` | Returns `{ status, timestamp }` |
| `buildStats({ options, appInfo })` | Builds the full `/health/stats` payload |
| `resolveBuildInfo({ options, appInfo })` | Resolves `build` fields with `'unspecified'` fallback |
| `isStatsEnabled({ options, environment? })` | Evaluates the mount gate |
| `isStatsUnguarded({ options, environment? })` | Returns `true` when mounted, keyless, and outside `DEVELOPMENT_ENVS` |
| `isStatsAuthorized({ options, header })` | Evaluates the per-request `x-health-key` check |
| `toHumanUptime({ seconds })` | Formats uptime seconds as `Xh Ym Zs` |

## See also

- [Stamping a build](/guides/core-concepts/application/build-info) - Baking commit and build time into binaries
- [Server Info](./server-info) - Public server clock route for clients
- [All Components](./index) - Built-in components list
