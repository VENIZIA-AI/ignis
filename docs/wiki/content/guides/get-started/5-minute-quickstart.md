# 5-Minute Quickstart

Build a working IGNIS API in one command: monorepo layout, one controller, one route, tests, and generated API docs.

**Time to complete:** ~5 minutes

> **Prerequisite:** [Install Bun](./setup) 1.5 or later before you start.
>
> 0.5.1 is a prerelease, so the commands use `@next`; without it you get 0.5.0, which generates a different project.

## 1. Create the project

Run the initializer:

```bash
bun x @venizia/vulcan@next project init --preset ignis@next
```

In a terminal it asks four names:

```console
? Project name (the monorepo folder) > my-product
? Backend folder (holds every backend app) > services
? Name of this backend app > core-api
? Shared code folder (empty to skip) >
```

You can pass the same names as flags for scripts: `--project`, `--backend-dir`, `--app`, `--shared-dir`.

The command runs these steps in order:

- Writes the monorepo and copies the IGNIS app, with a root `.dockerignore` that keeps `.env` files out of every image.
- Installs dependencies.
- Runs `git init -b develop`.
- Sets up the agent files.
- Runs the app's checks (typecheck, lint, test).
- Runs `vulcan project doctor` and the knowledge-bundle check.

## 2. Run it

Start the dev server:

```bash
cd my-product && make dev
```

Open the endpoints in your browser:

- `http://localhost:3000/api/hello` returns `{"message":"Hello from IGNIS!"}`
- `http://localhost:3000/api/doc/explorer` serves the API reference.

Note: the app serves under `/api`.

## 3. What it created

The command produces this tree, plus the files of the coding agents on your machine (`CLAUDE.md`, `.claude/` and `.mcp.json` for Claude Code), which VULCAN keeps out of git:

```text
./.agents/knowledge/index.md
./.agents/knowledge/packages/core-api.md
./.agents/rules/README.md
./.configs/formatters/fmt.toml
./.configs/vulcan.config.mts
./.configs/vulcan/agent.mts
./.configs/vulcan/board.mts
./.configs/vulcan/check.mts
./.configs/vulcan/common.mts
./.configs/vulcan/guard.mts
./.configs/vulcan/index.mts
./.configs/vulcan/knowledge.mts
./.configs/vulcan/project.mts
./.dockerignore
./.gitignore
./AGENTS.md
./Makefile
./README.md
./bun.lock
./bunfig.toml
./package.json
./services/core-api/.configs/builders/Dockerfile
./services/core-api/.configs/builders/compile.ts
./services/core-api/.configs/formatters/fmt.toml
./services/core-api/.configs/linters/lint.toml
./services/core-api/.configs/linters/oxlint.config.ts
./services/core-api/.env.example
./services/core-api/package.json
./services/core-api/src/application.ts
./services/core-api/src/boot.test.ts
./services/core-api/src/controllers/hello.controller.ts
./services/core-api/src/index.ts
./services/core-api/src/smoke.test.ts
./services/core-api/tsconfig.json
```

The app root holds only `.configs/`, `src/`, `package.json`, `tsconfig.json` and `.env.example`. Every other setting lives in `.configs/`: `linters/` for the `bun lint` settings, `formatters/` for the `bun fmt` format, `builders/` for the compile script and the Dockerfile.

Important files:

- `package.json`: the workspaces and the catalog of package versions.
- `Makefile`: `make dev` starts every app, and VULCAN's shared targets; `make help` lists them.
- `AGENTS.md` and `.agents/`: the rules and knowledge for coding agents.
- `.configs/vulcan.config.mts` and `.configs/vulcan/`: the VULCAN settings of the repo, one file per group (`project`, `agent`, `guard`, `board`, `knowledge`, `check`, `common`).
- `.configs/formatters/fmt.toml`: the format of the files at the repo root.
- `services/core-api/src/application.ts`: the application. `AutoArtifacts` finds decorated classes, and `APIReferenceComponent` serves the docs.
- `services/core-api/src/controllers/hello.controller.ts`: the sample controller:

```ts
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
  type TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/hello' })
export class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name });
  }

  // binding() is abstract - leave it empty when every route uses @get/@post decorators.
  override binding() {}

  @get({
    configs: {
      path: '/',
      responses: {
        [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.jsonContent({
          description: 'Says hello',
          schema: z.object({ message: z.string() }),
        }),
      },
    },
  })
  sayHello(context: TRouteContext) {
    return context.json({ message: 'Hello from IGNIS!' }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

- `services/core-api/src/index.ts`: initializes and starts the application.
- `services/core-api/src/boot.test.ts`: proves the application boots, with no database, port or network, through `ApplicationBootAssertion.assert` from `@venizia/ignis/testing`.
- `services/core-api/src/smoke.test.ts`: exercises the running server with a smoke test.
- `services/core-api/.env.example`: lists every `APP_ENV_*` key the app reads (application, server, logger), each with a comment. Copy it to `.env` for a local run: bun loads `.env` on start.
- `services/core-api/.configs/linters/oxlint.config.ts`: the lint rules, from `BaseLintConfig.create()`. `lint.toml` points `bun lint` at it and holds your own rules and ignored paths, with a comment on how to add a rule. `fmt.toml` next to them is the format.
- `services/core-api/tsconfig.json`: restates the decorator flags, because Bun ignores a package-scoped `extends`.
- `services/core-api/.configs/builders/`: the compile script and the Dockerfile.

The app's scripts are the same in every IGNIS and ARDOR app:

| Script | Runs |
|---|---|
| `server:dev` | `NODE_ENV=development bun --watch src/index.ts` |
| `compile` | `bun .configs/builders/compile.ts`, which builds one binary, `dist/bin` |
| `typecheck` | `bun check` |
| `lint`, `lint:fix` | `bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0`, and the same with `--fix` |
| `fmt` | `bun --config=.configs/formatters/fmt.toml fmt --no-script` |
| `test` | `bun test --preload @venizia/dev-configs/testing/tmpdir-preload` |
| `clean` | `devz clean` |

## 4. Build the image

The app ships its Dockerfile. The image records the commit it runs, so make the first commit, then build from the project root:

```bash
git add -A && git commit -m init
docker build -f services/core-api/.configs/builders/Dockerfile -t core-api \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" .
docker run -p 3000:3000 core-api
```

See [Docker deployment](/best-practices/deployment-strategies#docker-deployment-recommended) for the build arguments.

## 5. Add more apps

Each new app or package comes from a preset, never by hand. From the project root, add a frontend that calls `core-api`, and a library other IGNIS apps import:

```bash
bun node_modules/.bin/vulcan package add --preset ardor --app web --frontend-dir apps --api core-api
bun node_modules/.bin/vulcan package add --preset ignis --lib billing --dir libs
```

A frontend needs `--api <app>` (the backend it calls) or `--no-api`. Run `vulcan package add` with neither `--app` nor `--lib` in a terminal and it asks what to create.

## Next steps

- Add a database: [Building a CRUD API](../tutorials/building-a-crud-api.md)
- Build the same project by hand: [Complete Installation](../tutorials/complete-installation.md)
- Add more routes and methods: [REST Controllers](../core-concepts/rest-controllers.md)
- Ship a single-file binary: [Compiling with `bun build --compile`](../core-concepts/application/bootstrapping.md#compiling-with-bun-build-compile)
- Understand the application lifecycle: [Core Concepts: Application](../core-concepts/application/)
