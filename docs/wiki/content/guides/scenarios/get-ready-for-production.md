# Get Ready for Production

This page adds three things to the app from the [5-Minute Quickstart](../get-started/5-minute-quickstart.md): a health route for the load balancer, a clean stop on SIGTERM, and a container image.

These steps use IGNIS 0.5.0. A new preset app has 0.4.8: [move it to 0.5.0 first](./index.md#move-a-preset-app-to-0-5-0).

## Steps

### 1. Add the health check component

In `services/core-api/src/application.ts`, add `HealthCheckComponent` to the `'@venizia/ignis'` import. In `preConfigure`, add this:

```ts
this.component(HealthCheckComponent);
```

### 2. Handle the stop signal

In `services/core-api/src/index.ts`, add this after `await application.start()`:

```ts
application.installShutdownSignals();
```

Then run `bun run lint:fix`.

### 3. Build the image

Commit your changes. Then build the image from the project root:

```bash
docker build -f services/core-api/.configs/builders/Dockerfile -t core-api \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" .
```

### 4. Run the container

Run it:

```bash
docker run -p 3000:3000 -e NODE_ENV=production core-api
```

Pass secrets as environment variables. The image refuses to build with a `.env` file in the project.

If the app has the database from the CRUD page: the image holds one compiled binary, not the migration folder, and PGlite is for local work. Use a Postgres server and run migrations as a release step.

## What you see

Call the health route from another terminal:

```bash
curl http://localhost:3000/api/health
```

It answers `{"status":"ok","timestamp":"..."}`. `GET /api/health/stats` answers 404 in production.

On `docker stop`, the log shows "Signal SIGTERM received", "Server STOPPED", "Application stopped | exiting" and the container exits with code 0.

## Common errors

| Symptom | Fix |
|---|---|
| The build stops with "Pass --build-arg APP_BUILD_COMMIT" | Commit first and pass the argument. |
| The platform kills the container before it stops | Give it a grace period longer than 26 seconds. |

## Next

- [Health Check](../../extensions/components/health-check.md)
- [Application shutdown](../core-concepts/application/index.md)
- [Deployment](../../best-practices/deployment-strategies.md)
