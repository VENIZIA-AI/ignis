---
title: Complete Installation
description: Assemble the ignis app preset by hand on Bun 1.5+, including linting, formatting, OpenAPI docs, and single-binary compilation.
difficulty: beginner
---

# Complete Installation

Want to see every file behind [the quickstart](../get-started/5-minute-quickstart) before adopting a template? Think of this walkthrough as assembling a workbench from lumber instead of buying it flat-packed: you wire Bun, IGNIS, the linter, one controller, and the compile script by hand so you know what each piece does.

You need [Bun 1.5 or newer](../get-started/setup) and basic TypeScript.

## 1. Initialize the project

```bash
mkdir my-app
cd my-app
bun init -y
```

Delete the root `index.ts` that `bun init` writes - your app starts from `src/index.ts`. Keep `"type": "module"` in `package.json`: IGNIS ships ES modules only.

## 2. Install packages and configure `package.json`

```bash
bun add hono @hono/zod-openapi @scalar/hono-api-reference @venizia/ignis @venizia/ignis-helpers \
  @venizia/ignis-boot winston winston-transport winston-daily-rotate-file
bun add -d typescript @types/bun @venizia/dev-configs
```

`@venizia/ignis-boot` supplies `AutoArtifacts` (Bun-only class discovery so decorated classes register automatically), `@venizia/dev-configs` holds the shared TypeScript, lint, and format presets, and `@venizia/ignis` peer dependencies (`drizzle-orm`, `drizzle-zod`, `jose`, and others) install automatically with `bun add`. Database drivers come later in [Building a CRUD API](./building-a-crud-api).

Merge these fields into `package.json` (`getAppInfo()` reads `version`, and `imports` resolves `#src/*` paths):

```json
{
  "name": "my-app",
  "version": "0.1.0",
  "description": "My IGNIS application",
  "imports": {
    "#src/*.json": "./src/*.json",
    "#src/*": "./src/*.js"
  },
  "scripts": {
    "server:dev": "NODE_ENV=development bun --watch src/index.ts",
    "compile": "bun .configs/builders/compile.ts",
    "typecheck": "bun check",
    "lint": "bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0",
    "lint:fix": "bun --config=.configs/linters/lint.toml lint --no-script --fix",
    "fmt": "bun --config=.configs/formatters/fmt.toml fmt --no-script",
    "test": "bun test --preload @venizia/dev-configs/testing/tmpdir-preload",
    "clean": "devz clean"
  }
}
```

Run `bun run fmt` once after editing `package.json` - the formatter sorts its keys, and `bun run fmt --check` fails on unsorted files. `devz clean` removes `dist` and tool caches.

## 3. Configure TypeScript, linting, and formatting

Bun 1.5 ships `bun lint` and `bun fmt` built in. Both read config files under `.configs/` and ignore `dist` and `node_modules` through `.gitignore`.

Create `tsconfig.json` in the project root:

```json
{
  "$schema": "http://json.schemastore.org/tsconfig",
  "extends": "@venizia/dev-configs/tsconfig.common.json",
  "compilerOptions": {
    "module": "preserve",
    "noEmit": true,
    "declaration": false,
    "declarationMap": false,
    "moduleResolution": "bundler",
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "useDefineForClassFields": false
  },
  "include": ["src", ".configs/builders"],
  "exclude": ["node_modules", "dist"]
}
```

> [!WARNING] Restate decorator flags in tsconfig.json
> Bun ignores package-scoped `extends` entries at runtime. If you drop `experimentalDecorators`, `emitDecoratorMetadata`, or `useDefineForClassFields: false` from `tsconfig.json`, `bun run` silently ignores `@inject` metadata.

Create `.configs/linters/oxlint.config.ts`:

```typescript
// .configs/linters/oxlint.config.ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

Create `.configs/linters/lint.toml`:

```toml
[lint]
config = ".configs/linters/oxlint.config.ts"
ignorePatterns = ["**/*.d.ts"]
```

Create `.configs/formatters/fmt.toml`:

```toml
[fmt]
printWidth = 100
singleQuote = true
arrowParens = "always"
flavor = "oxfmt"
```

See [Lint and format](/best-practices/code-style-standards/tooling/lint) to customize rules or import sorting.

## 4. Build the application

### Application class

Create `src/application.ts`:

```typescript
// src/application.ts
import { APIReferenceComponent, BaseApplication, type IApplicationInfo } from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { LoggerFactory } from '@venizia/ignis-helpers';
import { WinstonLogger } from '@venizia/ignis-helpers/winston';
import packageJSON from '../package.json';

export class Application extends BaseApplication {
  getAppInfo(): IApplicationInfo {
    return {
      name: packageJSON.name,
      version: packageJSON.version,
      description: 'My IGNIS application',
    };
  }

  staticConfigure() {}

  preConfigure() {
    this.component(APIReferenceComponent);
  }

  postConfigure() {}

  setupMiddlewares() {}
}

// Register the logger provider before constructing Application because construction logs,
// and compiled binaries cannot load the default provider dynamically.
LoggerFactory.use({ provider: WinstonLogger });

export const application = new Application({
  scope: 'Application',
  config: {
    path: { base: '/api', isStrict: false },
    artifacts: AutoArtifacts,
  },
});
```

- `artifacts: AutoArtifacts` discovers `@controller`, `@service`, `@repository`, `@datasource`, and `@model` classes automatically, so `preConfigure()` registers only framework components like `APIReferenceComponent`.
- Omitting `host` and `port` lets `BaseApplication` resolve them from `HOST` / `PORT`, then `APP_ENV_SERVER_HOST` / `APP_ENV_SERVER_PORT`, defaulting to `localhost:3000` (loopback only, unreachable outside a container; the app preset binds `0.0.0.0`).
- `initialize()` runs the full boot sequence, and `start()` calls `setupMiddlewares()` right before binding the socket. See the [Application guide](../core-concepts/application/) for the step-by-step lifecycle.

### Controller

Create `src/controllers/hello.controller.ts`:

```typescript
// src/controllers/hello.controller.ts
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  get,
  type IAuthRouteConfig,
  OpenAPIResponse,
  type TContextOf,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const RouteConfigs = {
  SAY_HELLO: {
    path: '/',
    responses: OpenAPIResponse.json({
      description: 'Says hello',
      schema: z.object({ message: z.string() }),
    }),
  },
} satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>;

@controller({ path: '/hello' })
export class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name });
  }

  // binding() is abstract - leave it empty when every route uses decorators.
  override binding() {}

  @get({ configs: RouteConfigs.SAY_HELLO })
  sayHello(context: TContextOf<typeof RouteConfigs.SAY_HELLO>) {
    return context.json({ message: 'Hello from IGNIS!' }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Routes without `authenticate` are **public by default**. Add `authenticate` (and `authorize`) to any route that must not serve anonymous callers.

### Create Entry Point

Create `src/index.ts`:

```typescript
// src/index.ts
import { application } from '#src/application';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { LoggerFactory } from '@venizia/ignis-helpers';

const main = async () => {
  await BuildInfoStamp.register();
  application.init();
  await application.start();
};

main().catch((error: unknown) => {
  LoggerFactory.getLogger(['main']).error('Application start failed | Error: %s', error);
  process.exit(1);
});
```

Always call `application.init()` before `application.start()`. `init()` binds `CoreBindings.APPLICATION_INSTANCE` (`@app/instance`); without it, the first component throws `Binding key: @app/instance is not bounded in context!`.

### Compile script

Create `.configs/builders/compile.ts` to bundle a single executable at `dist/bin` (`check: true` stops compilation on type errors):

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

## 5. Run the application

```bash
bun run server:dev
```

```bash
curl http://localhost:3000/api/hello
# {"message":"Hello from IGNIS!"}
```

Open `http://localhost:3000/api/doc/explorer` for the interactive Scalar API reference. Both routes mount under `/api` because `path.base` is `'/api'`.

## Next steps

- [Building a CRUD API](./building-a-crud-api) - connect PostgreSQL and generate REST endpoints
- [Testing](./testing) - verify boot and routes without opening a port
- [REST Controllers](../core-concepts/rest-controllers) - manual routes, validation, and authentication
