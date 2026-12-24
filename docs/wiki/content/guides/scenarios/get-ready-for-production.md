---
title: Get Ready for Production
description: Add a health probe, handle SIGTERM cleanly, and build a minimal production container image for core-api.
---

# Get Ready for Production

Preparing `core-api` for a load balancer? This recipe adds a health probe, clean `SIGTERM` shutdown, and a production container image to the app from the [5-Minute Quickstart](../get-started/5-minute-quickstart.md).

## 1. Mount the health check

In `services/core-api/src/application.ts`, import `HealthCheckComponent` from `@venizia/ignis` and add it in `preConfigure`:

```ts
this.component(HealthCheckComponent);
```

This serves `GET /api/health` (public liveness probe) and `POST /api/health/ping`. Outside development, `GET /api/health/stats` returns `404` unless enabled explicitly.

## 2. Handle shutdown signals

In `services/core-api/src/index.ts`, add this right after `await application.start()`, then run `bun run lint:fix` inside `services/core-api`:

```ts
application.installShutdownSignals();
```

On `SIGTERM` or `SIGINT`, IGNIS stops taking requests, runs post-stop hooks, drains in-flight work (`15s` default plus `1s` grace), closes datasources (`10s` default timeout), and exits `0` (or forces exit `1` after `26s`; post-stop hooks are not counted separately).

## 3. Build and run the container

Commit your changes first, then build and run from the project root:

```bash
docker build -f services/core-api/.configs/builders/Dockerfile -t core-api \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" .
docker run -p 3000:3000 core-api
```

The Dockerfile refuses builds without a 7+ hex `APP_BUILD_COMMIT` or with any `.env*` file (other than `.env.example`) in the Docker build context. The image already sets `NODE_ENV=production`, `HOST=0.0.0.0`, and `PORT=3000`; pass runtime secrets via `-e` or your orchestrator.

For persistent apps, switch from local PGlite to a Postgres server and run migrations as a release step; the container ships only the compiled binary, not `migration/`.

## 4. Verify

```bash
curl http://localhost:3000/api/health
```

Expect `{"status":"ok","timestamp":"..."}` and `404` on `/api/health/stats`. On `docker stop`, logs print `Signal SIGTERM received`, `Server STOPPED`, and `Application stopped | exiting`, and the container exits `0`.

## Common errors

| Symptom | Fix |
|---|---|
| `Pass --build-arg APP_BUILD_COMMIT=...` | Commit first and pass `--build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)"`. |
| `Secrets in the build context` | Add `**/.env` and `**/.env.*` to the root `.dockerignore`. |
| Platform kills the container early | Set the termination grace period above `26` seconds. |

## Next

- [Health Check](../../extensions/components/health-check.md)
- [Application Lifecycle](../core-concepts/application/index.md)
- [Deployment Strategies](../../best-practices/deployment-strategies.md)
