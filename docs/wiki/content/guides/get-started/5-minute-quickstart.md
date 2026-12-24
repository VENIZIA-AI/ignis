---
title: 5-Minute Quickstart
description: Generate a working IGNIS API with one command, run it locally, and add more apps or packages.
difficulty: beginner
---

# 5-Minute Quickstart

Generate a working IGNIS API in one command: a monorepo workspace, one controller, boot and smoke tests, and generated OpenAPI docs. Install [Bun](./setup) 1.5 or later first; no database is needed.

## 1. Create the project

```bash
bun x @venizia/vulcan project init --preset ignis
```

The prompt asks four questions:

```console
? Project name (the monorepo folder) > my-product
? Backend folder (holds every backend app) > services
? Name of this backend app > core-api
? Shared code folder (empty to skip) >
```

For scripts or CI, pass `--project`, `--backend-dir`, `--app`, and `--shared-dir` (plus optional `--scope` and `--key`). The command scaffolds the monorepo and app, installs dependencies with Bun, runs `git init -b develop`, writes agent adapter files, and runs app checks (`typecheck`, `lint`, `test`) plus workspace checks.

## 2. Run it

```bash
cd my-product && make dev
```

Every route mounts under `/api`:

- `http://localhost:3000/api/hello` returns `{"message":"Hello from IGNIS!"}`
- `http://localhost:3000/api/doc/explorer` serves the interactive API reference

## 3. Key files and scripts

- `services/core-api/src/application.ts`: sets `artifacts: AutoArtifacts`, registers `APIReferenceComponent`, and binds `WinstonLogger`.
- `services/core-api/src/index.ts`: calls `BuildInfoStamp.register()`, `application.init()`, and `application.start()`.
- `services/core-api/src/controllers/hello.controller.ts`: sample `GET /hello` controller (`override binding() {}` is required even when using decorators).
- `services/core-api/src/boot.test.ts` and `smoke.test.ts`: portless boot check via `ApplicationBootAssertion.assert` and HTTP smoke test.
- `services/core-api/.env.example`: copy to `.env` for local overrides (Bun loads `.env` automatically).
- `services/core-api/tsconfig.json`: restates decorator flags because Bun ignores package-scoped `extends`.

Run scripts inside `services/core-api/`: `server:dev`, `compile` (single binary at `dist/bin`), `typecheck` (`bun check`), `lint` (`--max-warnings=0`), `lint:fix` (same command without `--max-warnings=0`), `fmt`, `test`, and `clean`. Run `make help` at the root for workspace targets.

## 4. Build the Docker image

The generated `Dockerfile` stamps the git commit into the image:

```bash
git add -A && git commit -m "init"
docker build -f services/core-api/.configs/builders/Dockerfile -t core-api \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" .
docker run -p 3000:3000 core-api
```

## 5. Add more apps or libraries

```bash
bun node_modules/.bin/vulcan package add --preset ardor --app web --frontend-dir apps --api core-api
bun node_modules/.bin/vulcan package add --preset ignis --lib billing --dir libs
```

A frontend app requires either `--api <app>` or `--no-api`.

## Next steps

- [Building a CRUD API](../tutorials/building-a-crud-api)
- [REST Controllers](../core-concepts/rest-controllers)
- [Docker Deployment](/best-practices/deployment-strategies#docker-deployment-recommended)
