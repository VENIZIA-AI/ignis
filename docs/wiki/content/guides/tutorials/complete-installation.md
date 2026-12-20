# Complete Installation

Build the project that [the quickstart](../get-started/5-minute-quickstart) generates, by hand: a Bun project with IGNIS, the lint and format setup, one controller and the API reference. It takes about 20 minutes. The files are the ones the `ignis` preset writes, so you can compare your project with a generated one.

You need [Bun 1.5 or newer](../get-started/setup) and basic TypeScript.

## 1. Initialize your project

```bash
mkdir my-app
cd my-app
bun init -y
```

`bun init` also writes an `index.ts` in the project root. Delete it: the application starts from `src/index.ts`. Keep `"type": "module"`: IGNIS ships ES modules only.

## 2. Install dependencies

0.5.1 is a prerelease, so the commands use `@next`; without it you get 0.5.0, which does not have the files this page creates.

```bash
bun add hono @hono/zod-openapi @scalar/hono-api-reference @venizia/ignis@next @venizia/ignis-helpers@next \
  @venizia/ignis-boot@next winston winston-transport winston-daily-rotate-file
bun add -d typescript @types/bun @venizia/dev-configs@next
```

| Package | What it does |
|---|---|
| `hono`, `@hono/zod-openapi` | The web framework IGNIS builds on, and OpenAPI with Zod validation |
| `@scalar/hono-api-reference` | The interactive API reference page |
| `@venizia/ignis` | The framework: application, controllers, repositories, dependency injection |
| `@venizia/ignis-helpers` | HTTP constants, the logger, environment helpers |
| `@venizia/ignis-boot` | `AutoArtifacts`, which finds your decorated classes so you never register them by hand (Bun only) |
| `winston` and its two companions | The server's logger |
| `@venizia/dev-configs` | The lint presets, the house rules, the formatter settings and the shared TypeScript base config |

`@venizia/ignis` lists its other required libraries (`drizzle-orm`, `drizzle-zod`, `jose` and more) as peer dependencies, and `bun add` installs them. The database driver and `drizzle-kit` come with the [CRUD tutorial](./building-a-crud-api).

Merge these fields into the `package.json` that `bun init` wrote. `getAppInfo()` reads `version` and `description`, and `imports` is what the `#src/...` paths resolve through:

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

The scripts name the config files, so a bare `bun lint` and `bun fmt` use them. `devz clean` removes `dist` and the tool caches. Run `bun run fmt` once after you edit `package.json`: the formatter sorts its keys, and `bun run fmt --check` fails on an unsorted file.

## 3. Configure the tools

Each tool reads its settings from `.configs/`. `bun lint` and `bun fmt` are part of Bun 1.5: nothing to install for them.

`tsconfig.json`, in the project root:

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

`@venizia/dev-configs/tsconfig.common.json` brings decorator support, strict mode and ES2025 settings. Bun ignores an `extends` that names a package, so `experimentalDecorators`, `emitDecoratorMetadata` and `useDefineForClassFields` are restated: without them `bun run` drops `@inject` silently. Keep the file in the project root, where Bun, your editor and the type-aware lint rules look for it.

`.configs/linters/oxlint.config.ts` holds the IGNIS rules: the naming convention, the house rules (at most 5 positional parameters, errors through `getError`) and the type-aware rules:

```ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

`.configs/linters/lint.toml` points `bun lint` at it:

```toml
# The lint settings of this project, read by `bun lint` through `--config` (the `lint` script in package.json).
# `config` and the paths below are relative to the project folder; `plugins` is relative to this folder.
[lint]
# The preset is imported by .configs/linters/oxlint.config.ts, so it resolves from wherever the package is installed (a hoisted workspace needs no edit).
config = ".configs/linters/oxlint.config.ts"
ignorePatterns = ["**/*.d.ts"]

# Rules of your own: a rule here replaces the preset's entry for that rule, options included, so repeat them.
# [lint.rules]
# "typescript/no-deprecated" = "error"
#
# A rule that adds to a list (an own plugin with options, a list of paths) goes into oxlint.config.ts:
# `export default BaseLintConfig.create({ jsPlugins, rules, overrides })`.
```

`.configs/formatters/fmt.toml` sets the formatting, in the `[fmt]` table that `bun fmt` reads:

```toml
# The format of this project, read by `bun fmt` through `--config` (the `fmt` script in package.json). Only `[fmt]` lives here.
[fmt]
printWidth = 100
singleQuote = true
arrowParens = "always"
flavor = "oxfmt"
```

To change a format option, change its key in `[fmt]`. To change a lint rule, see [Lint and format](/best-practices/code-style-standards/tooling/lint). `bun lint` and `bun fmt` skip `dist` and `node_modules` through your `.gitignore`.

## 4. Build your first application

### Create the application class

`src/application.ts` configures the application and holds the hooks:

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

// A compiled binary cannot load the default provider at run time; only a class reference carries it into the bundle.
// It is registered before the application below is built, because building it already logs.
LoggerFactory.use({ provider: WinstonLogger });

// The server resolves its own address from HOST and PORT, then these two (.env.example lists
// them). Without a value the app listens on every interface, on its dev port.
// `AppEnvs` copied process.env when it was imported, so it does not see these
// defaults.
process.env.APP_ENV_SERVER_HOST ||= '0.0.0.0';

process.env.APP_ENV_SERVER_PORT ||= '3000';

export const application = new Application({
  scope: 'Application',
  config: {
    path: { base: '/api', isStrict: false },
    artifacts: AutoArtifacts,
  },
});
```

- `artifacts: AutoArtifacts` registers every decorated class (`@controller`, `@service`, `@repository`, `@datasource`, `@model`), so `preConfigure()` only registers framework components such as `APIReferenceComponent`.
- `LoggerFactory.use({ provider: WinstonLogger })` puts the logger in the bundle: a compiled binary cannot load it at run time.
- The server resolves its address from `HOST` and `PORT`, then `APP_ENV_SERVER_HOST` and `APP_ENV_SERVER_PORT`. The two lines set a default for the second pair.
- `getAppInfo()` is not a boot step: components call it for your application's name, version and description (shown in the API docs).

**Boot sequence.** `initialize()` runs sixteen steps in this fixed order. You override a few; the framework runs the rest.

| # | Step | Purpose |
|---|------|---------|
| 1 | `printStartUpInfo` | Auto. Logs the application name, version and environment |
| 2 | `validateEnvs` | Skipped by default. Set `ALLOW_EMPTY_ENV_VALUE=false` to reject empty `APP_ENV_*` values |
| 3 | `registerDefaultMiddlewares` | Auto. Installs the request frame, request id, error handler, 404 handler, request tracker and favicon |
| 4 | `staticConfigure` | Optional. Serves static folders |
| 5 | `registerArtifacts` | Auto. Registers what `configs.artifacts` names: `AutoArtifacts` or a hand-written index |
| 6 | `preConfigure` | **Main hook.** Whatever the artifacts cannot express: registry calls, hand-made bindings |
| 7 | `hydrateSecrets` | Auto. Pulls secrets from the bound provider into configuration |
| 8 | `registerConfigurations` | Auto. Configures bound configuration artifacts |
| 9 | `registerDataSources` | Auto. Configures bound datasources |
| 10 | `registerComponents` | Auto. Configures bound components |
| 11 | `registerContributedDataSources` | Auto. Configures datasources a component added |
| 12 | `wireSecretRotatables` | Auto. Subscribes rotatable datasources to secret rotation |
| 13 | `registerControllers` | Auto. Mounts REST controller routes on the root router, and registers gRPC controllers when `transports` lists `grpc` |
| 14 | `postConfigure` | Optional. Seed data, background jobs |
| 15 | `verifyBindings` | Auto. Resolves every service and repository when `bootChecks.binding.doVerify` is on |
| 16 | `validateScopeFilterSupport` | Auto. Refuses to boot when a model's `access` setting cannot take effect |

`setupMiddlewares()` is not a step either: `start()` runs it after `initialize()`, just before the server binds its socket. See the [Application guide](../core-concepts/application/) for the lifecycle.

### Create a controller

`src/controllers/hello.controller.ts`:

```typescript
// src/controllers/hello.controller.ts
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

`@controller` gives the class its path, `@get` declares a route with its OpenAPI response, and `binding()` stays empty because every route uses a decorator. See [REST controllers](../core-concepts/rest-controllers) for the other decorators and for manual routes.

### Create Entry Point

`src/index.ts`:

```typescript
// src/index.ts
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { LoggerFactory } from '@venizia/ignis-helpers';
import { application } from '#src/application';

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

Call `init()` before `start()`. `init()` binds `CoreBindings.APPLICATION_INSTANCE`, which every built-in component injects: without it the first component fails with `Binding key: @app/instance is not bounded in context!`.

### Create the compile script

`.configs/builders/compile.ts` builds one binary, `dist/bin`. `check: true` makes a type error stop the build:

```typescript
// .configs/builders/compile.ts
import { BunCompiler } from '@venizia/dev-configs/compilers';
import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';

const define = await BuildInfoStamp.define();

await BunCompiler.compile({
  entrypoint: './src/index.ts',
  outfile: './dist/bin',
  plugins: [IgnisArtifactsPlugin.create()],
  define,
  check: true,
});
```

## 5. Run your application

```bash
bun run server:dev
```

```bash
curl http://localhost:3000/api/hello
# {"message":"Hello from IGNIS!"}
```

Open `http://localhost:3000/api/doc/explorer` for the interactive API reference. Both routes sit under `/api`, the `path.base` you set.

You now have a running IGNIS application.

## Next steps

1. [Build a CRUD API](./building-a-crud-api): add a database and a full REST resource.
2. [Core concepts](../core-concepts/application/): the application architecture.
3. [Best practices](/best-practices/architectural-patterns): recommended patterns.
