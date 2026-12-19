# Complete Installation

This guide walks you through creating a new web application with IGNIS and setting up a professional development environment.

**Time to Complete:** ~20 minutes

> **Prerequisites:** Ensure you have [Bun installed and basic TypeScript knowledge](../get-started/setup.md) before starting.

## 1. Initialize Your Project

```bash
mkdir my-app
cd my-app
bun init -y
```

`bun init` also writes an `index.ts` in the project root: delete it, the application starts from `src/index.ts`. It writes `"type": "module"` into `package.json`. Delete that line - the examples stay CommonJS (see [Module settings](#module-settings) below).

`bun init` also leaves out `version` and `description`, and `getAppInfo()` reads both. Add them to `package.json`, together with the `imports` field that the `#src/...` paths of the tutorials resolve through:

```json
{
  "name": "my-app",
  "version": "0.1.0",
  "description": "My IGNIS application",
  "imports": { "#src/*": "./src/*.js" }
}
```

## 2. Install Dependencies

### Production Dependencies

0.5.1 is a prerelease, so the commands use `@next`; without it you get 0.5.0, which does not have the files this page creates.

```bash
bun add hono @hono/zod-openapi @scalar/hono-api-reference @venizia/ignis@next @venizia/ignis-helpers@next \
  @venizia/ignis-boot@next winston winston-transport winston-daily-rotate-file
```

**What each package does:**
- `hono` - The web framework IGNIS builds on
- `@hono/zod-openapi` - OpenAPI schema generation with Zod validation
- `@scalar/hono-api-reference` - Interactive API documentation UI
- `@venizia/ignis` - Core IGNIS framework (application, controllers, repositories, DI)
- `@venizia/ignis-helpers` - Utilities (HTTP constants, logger, environment helpers)
- `@venizia/ignis-boot` - `AutoArtifacts`, which finds your decorated classes so you never register them by hand (Bun only)
- `winston` and its two companions - the server's logger. `@venizia/ignis` selects it at startup; without them the console logs instead

### Development Dependencies

```bash
bun add -d typescript @types/bun @venizia/dev-configs@next
```

**What `@venizia/dev-configs` provides:**
- The lint presets for `bun lint` (lint rules)
- Formatting with `bun fmt`, configured in `fmt.toml`
- The house rules and the naming convention, loaded by `bun lint` as a plugin
- Shared TypeScript base configs
- Consistent code style across all IGNIS projects

> **Note:** `drizzle-orm` arrives as a peer of `@venizia/ignis`. The database driver (`pg`) and `drizzle-kit` are added in the [CRUD Tutorial](./building-a-crud-api.md).

## 3. Configure Development Tools

All development configurations are centralized in the `@venizia/dev-configs` package for consistency and ease of maintenance.

### TypeScript

Create `tsconfig.json` in your project root:

```json
{
  "$schema": "http://json.schemastore.org/tsconfig",
  "extends": "@venizia/dev-configs/tsconfig.common.json",
  "compilerOptions": {
    "module": "preserve",
    "moduleResolution": "bundler",
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "useDefineForClassFields": false,
    "noEmit": true,
    "declaration": false,
    "declarationMap": false
  },
  "include": ["src", ".configs/builders"],
  "exclude": ["node_modules", "dist"]
}
```

> **Note:** The `extends` field pulls in all TypeScript configuration from `@venizia/dev-configs/tsconfig.common.json`, which includes decorator support, strict mode, and ES2025 target settings. `tsc` reads it, but Bun ignores an `extends` that names a package - so the three options that change the emitted code, `experimentalDecorators`, `emitDecoratorMetadata` and `useDefineForClassFields`, are restated here. Without them `bun run` drops `@inject` silently. The `#src/...` alias is not in this file: it is the `imports` field of `package.json` (`"imports": { "#src/*": "./src/*.js" }`), which Bun and TypeScript both read. Keep `tsconfig.json` at the project root: Bun, your editor and the type-aware lint rules only look for it there.

### Module settings

`module: "preserve"` with `moduleResolution: "bundler"` matches how Bun resolves and bundles your code. Imports need no file extension, `#src/` resolves through the `imports` field of `package.json`, and `compile.ts` can use top-level `await`. Nothing is emitted: `bun check` only type-checks, and `bun run compile` builds the binary.

### Tool configs

Each tool reads its settings from a `.configs/` folder. `bun lint` and `bun fmt` are part of Bun (1.5 or newer): nothing to install for them. Create three files:

`.configs/linters/oxlint.config.ts` holds the IGNIS rules (the naming convention, the house rules such as at most 5 positional parameters and errors through `getError`, and the type-aware rules). It needs `@venizia/dev-configs` 0.5.1-7 or newer:

```ts
import { BaseLintConfig } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create();
```

`.configs/linters/lint.toml` points `bun lint` at it:

```toml
[lint]
config = ".configs/linters/oxlint.config.ts"
ignorePatterns = ["**/*.d.ts"]
```

`.configs/formatters/fmt.toml` sets the formatting, in the `[fmt]` table that `bun fmt` reads:

```toml
[fmt]
printWidth = 100
singleQuote = true
arrowParens = "always"
flavor = "oxfmt"
```

`bun lint` and `bun fmt` skip `dist` and `node_modules` through your `.gitignore`, so no ignore list is needed. The scripts below pass the two files to Bun.

> **Customization:** To override a formatting option, change its key in `[fmt]`, for example `printWidth = 120`.
> To change a lint rule, set it under `[lint.rules]` in `lint.toml`. See [Tooling Configuration](/best-practices/code-style-standards/tooling).

> **Deep Dive:** See [Code Style Standards](/best-practices/code-style-standards/) for detailed configuration options.

:::tip Coming from plain Hono?
This setup might seem verbose next to a bare Hono app. The trade-off: some config upfront gives you structure that holds as the endpoint count grows. For quick prototypes of a few endpoints, use plain Hono instead.
:::

## 4. Build Your First Application

### Create Project Structure

```bash
mkdir -p src/{common,components,configurations,controllers/hello,datasources,helpers,models/{entities,requests,responses},repositories,services,utilities}
```

Your structure will look like:
```
src/
├── index.ts                # Entry point
├── application.ts          # Application class
├── common/
│   └── index.ts            # Shared constants, types, bindings
├── components/
│   └── index.ts            # Reusable modules (auth, swagger, etc.)
├── configurations/
│   └── index.ts            # App configuration files
├── controllers/
│   ├── index.ts            # Export all controllers
│   └── hello/
│       ├── definitions.ts  # Route configs, schemas, constants
│       ├── hello.controller.ts
│       └── index.ts        # Barrel export
├── datasources/
│   └── index.ts            # Database connections
├── helpers/
│   └── index.ts            # Helper functions and classes
├── models/
│   ├── index.ts            # Export all models
│   ├── entities/           # Drizzle schema definitions
│   ├── requests/           # Request DTOs (Zod schemas)
│   └── responses/          # Response DTOs (Zod schemas)
├── repositories/
│   └── index.ts            # Data access layer
├── services/
│   └── index.ts            # Business logic
└── utilities/
    └── index.ts            # Utility functions
```

Each controller gets its own folder: `definitions.ts` for route configs and Zod schemas, the controller file itself, and an `index.ts` barrel export. This keeps things organized as controllers grow with custom routes, validations, and transformations.

> **Note:** For this guide, we only use `controllers/`. Other folders will be used in the [CRUD Tutorial](./building-a-crud-api.md) when you add database support.

### Create Application Class

Create `src/application.ts` - this is where you configure and register all your application resources:

```typescript
import {
  BaseApplication,
  type IApplicationConfigs,
  type IApplicationInfo,
  APIReferenceComponent,
  type TValueOrPromise,
} from '@venizia/ignis';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import packageJSON from '../package.json';

// Define application configurations
export const appConfigs: IApplicationConfigs = {
  host: process.env.HOST ?? '0.0.0.0', // Where your server listens
  port: +(process.env.PORT ?? 3000), // Port number
  path: { base: '/api', isStrict: true }, // All routes will be under /api
  artifacts: AutoArtifacts, // Registers every decorated class found under src
};

export class Application extends BaseApplication {
  // Required: Tell the framework about your app (used for API docs)
  override getAppInfo(): TValueOrPromise<IApplicationInfo> {
    // Option 1: Read from package.json (recommended for consistency)
    return packageJSON;

    // Option 2: Static app info (if package.json doesn't have correct fields)
    // return {
    //   name: 'my-app',
    //   version: '1.0.0',
    //   description: 'My IGNIS application',
    // };
  }

  // Hook 1: Configure static file serving (e.g., serve images from /public)
  staticConfigure(): void {
    // Example: this.static({ folderPath: './public' })
  }

  // Hook 2: Add global middlewares. CORS is not added here: set `middlewares.cors` in the
  // application config (`appConfigs`), where the framework installs it before its own early exits.
  override async setupMiddlewares(): Promise<void> {
    const server = this.getServer();
    const { compress } = await import('hono/compress');

    server.use('*', compress());
  }

  // Hook 3: Register your resources (THIS IS THE MOST IMPORTANT ONE)
  preConfigure(): TValueOrPromise<void> {
    // Register APIReferenceComponent for API documentation at /api/doc/explorer
    this.component(APIReferenceComponent);

    // Controllers, services, repositories and datasources need no call here:
    // their decorators mark them and AutoArtifacts registers them.
    // Framework components such as the one above are not your classes, so you register them here.
  }

  // Hook 4: Do cleanup or extra work after everything is set up
  postConfigure(): TValueOrPromise<void> {
    // Example: Seed database, start background jobs, etc.
  }
}
```

> [!NOTE] IApplicationInfo
> **Required fields in `package.json`:**
> - `name` - App name (shown in API docs title)
> - `version` - App version (shown in API docs)
> - `description` - App description (shown in API docs)
>
> **No proper `package.json`?** Use static app info instead (see Option 2 in code above).
>
> **Recommendation:** Read from `package.json` for consistency between app metadata and API docs.

**Key takeaway:** Your classes carry decorators (`@controller`, `@service`, `@repository`, `@datasource`, `@model`) and `artifacts: AutoArtifacts` registers them, so `preConfigure()` stays short. The other hooks are there when you need them.

**Boot sequence.** `initialize()` runs sixteen steps in this fixed order. You override a handful; the framework runs the rest.

| # | Step | Purpose |
|---|------|---------|
| 1 | `printStartUpInfo` | Auto - logs the application name, version and environment |
| 2 | `validateEnvs` | Skipped by default - set `ALLOW_EMPTY_ENV_VALUE=false` to reject empty `APP_ENV_*` values |
| 3 | `registerDefaultMiddlewares` | Auto - request id, error handler, 404 handler |
| 4 | `staticConfigure` | Optional - serve static folders |
| 5 | `registerArtifacts` | Auto - registers the generated index named by `configs.artifacts` |
| 6 | `preConfigure` | **Main hook** - whatever the artifact index cannot express: registry calls, hand-made bindings |
| 7 | `hydrateSecrets` | Auto - pulls secrets from the bound provider into configuration |
| 8 | `registerConfigurations` | Auto - configures bound configuration artifacts |
| 9 | `registerDataSources` | Auto - configures bound datasources |
| 10 | `registerComponents` | Auto - configures bound components |
| 11 | `registerContributedDataSources` | Auto - configures datasources a component added |
| 12 | `wireSecretRotatables` | Auto - subscribes rotatable datasources to secret rotation |
| 13 | `registerControllers` | Auto - mounts controller routes on the root router |
| 14 | `postConfigure` | Optional - seed data, background jobs |
| 15 | `verifyBindings` | Auto - resolves every service and repository when `bootChecks.binding.doVerify` is on |
| 16 | `validateScopeFilterSupport` | Auto - refuses to boot when a model's `access` setting cannot take effect |

`getAppInfo()` is not a boot step. Components call it when they need your application metadata. `setupMiddlewares()` is not one either: `start()` runs it after `initialize()`, just before the server binds its socket.

> **Deep Dive:** See [Application Class Reference](../core-concepts/application/) for detailed lifecycle documentation.

### Create Controller

Each controller lives in its own folder with separate files for definitions, logic, and exports.

Create `src/controllers/hello/definitions.ts` - route configs and schemas:

```typescript
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

export const BASE_PATH = '/hello';

export const helloRouteConfigs = {
  sayHello: {
    method: HTTP.Methods.GET,
    path: '/',
    responses: {
      [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.jsonContent({
        description: 'A simple hello message',
        schema: z.object({ message: z.string() }),
      }),
    },
  },
} as const;
```

Create `src/controllers/hello/hello.controller.ts` - the controller class:

```typescript
import { BaseRESTController, controller, api } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { type Context } from 'hono';
import { BASE_PATH, helloRouteConfigs } from './definitions';

// All routes in this controller will be under /api/hello (remember path.base: '/api')
@controller({ path: BASE_PATH })
export class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name, path: BASE_PATH });
  }

  // Override binding() to register custom routes via bindRoute() or defineRoute().
  // For decorator-based routes (@api, @get, @post), this can be empty.
  override binding() {}

  @api({ configs: helloRouteConfigs.sayHello })
  sayHello(context: Context) {
    return context.json({ message: 'Hello, World!' }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Create `src/controllers/hello/index.ts` - barrel export:

```typescript
export * from './hello.controller';
```

Create `src/controllers/index.ts` - export all controllers:

```typescript
export * from './hello';
```

**Controller Patterns:**

| Pattern | Description |
|---------|-------------|
| `definitions.ts` | Route configs, Zod schemas, and constants - keeps controller file clean |
| `@controller` | Registers the class as a controller with a base path |
| `@api` | Defines a route with `method` specified in configs |
| `@get`, `@post`, etc. | Shorthand decorators that auto-set the HTTP method (recommended) |
| `binding()` | Override for programmatic routes via `bindRoute()` / `defineRoute()`. Empty for decorator-based routes |
| Zod schemas | Provide automatic validation and OpenAPI docs |

> **Deep Dive:** See [Controllers Reference](../core-concepts/rest-controllers.md) for advanced routing patterns and validation.

### Create Entry Point

Create `src/index.ts` - this starts your application:

```typescript
import { BuildInfoStamp } from '@venizia/ignis-boot/build-info';
import { Application, appConfigs } from './application';
import { AppEnvs, LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['main']);

const main = async () => {
  const application = new Application({
    scope: 'MyApp',
    config: appConfigs,
  });

  const applicationName = AppEnvs.get('APP_ENV_APPLICATION_NAME')?.toUpperCase() ?? 'My-App';
  logger.info('[main] Getting ready to start up %s Application...', applicationName);

  await BuildInfoStamp.register();

  // init() registers the core bindings. start() then runs the boot sequence,
  // sets up middlewares and binds the HTTP socket.
  application.init();
  await application.start();

  return application;
};

main().catch((error: unknown) => {
  logger.error('[main] Application start failed | Error: %s', error);
  process.exit(1);
});
```

> [!WARNING]
> Call `init()` before `start()`. `init()` is the only thing that binds `CoreBindings.APPLICATION_INSTANCE`, and every built-in component injects that key. Skip it and the first component resolution throws `Binding key: @app/instance is not bounded in context!`.

## 5. Run Your Application

Add the standard application scripts to your `package.json`:

```json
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
```

Run `bun run fmt` once after you edit `package.json`: the formatter sorts its keys, and `bun run fmt --check` fails on an unsorted file.

> **Note:** Database scripts (`db:push`, `db:generate`, `db:migrate`) are added in the [CRUD Tutorial](./building-a-crud-api.md) when you set up Drizzle ORM.

The scripts name the two config files, so a bare `bun lint` and `bun fmt` use them (without the scripts Bun would lint with its own defaults). Pass file paths to lint only those - see [Running lint and format](/best-practices/code-style-standards/tooling#running-lint-and-format).

`devz clean` removes `dist` and the tool caches. The compile logic lives in `.configs/builders/compile.ts`, beside the other build settings, so the app root keeps only `.configs/`, `src/`, `package.json`, `tsconfig.json` and `.env.example`:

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
});
```

Add `.configs/builders` to the `include` of `tsconfig.json`, so `bun check` type-checks the compile script too.

Now, start your application:

```bash
bun run server:dev
```

Your server will be running on `http://localhost:3000`. You can access your new endpoint at `http://localhost:3000/api/hello`.

Test with curl:
```bash
curl http://localhost:3000/api/hello
```

Response:
```json
{"message":"Hello, World!"}
```

**View API Documentation:**

Open `http://localhost:3000/api/doc/explorer` to see an interactive Scalar API reference listing your endpoints. The explorer registers at `/doc/explorer` on the root router, and that router mounts under `path.base`, so the `/api` prefix applies here too.

Congratulations! You have successfully created and configured your first application with the `IGNIS` framework.

## Continue Your Journey

You now have a working IGNIS application!

**Next steps:**

1. **[Building a CRUD API](./building-a-crud-api.md)** - Add database, create full REST API with CRUD operations
2. **[Core Concepts](../core-concepts/application/)** - Deep dive into application architecture
3. **[Best Practices](/best-practices/architectural-patterns)** - Learn recommended patterns and practices

> **Deep Dive:** See [API Usage Examples](/best-practices/api-usage-examples) for more routing patterns and controller techniques.
