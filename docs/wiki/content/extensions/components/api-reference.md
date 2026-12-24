# API Reference

How do you keep REST API documentation accurate without maintaining a separate spec by hand? `APIReferenceComponent` turns the Zod schemas already on your routes into a live OpenAPI 3.0 document and an interactive browser UI - think of it as a catalog generated straight from your controllers.

## Quick start

Install the optional peer dependency for the UI provider you want:

```bash
# Default UI (Scalar)
bun add @scalar/hono-api-reference

# Or classic Swagger UI
bun add @hono/swagger-ui
```

Register `APIReferenceComponent` in `preConfigure()`:

```typescript
import { APIReferenceComponent, BaseApplication, type TValueOrPromise } from '@venizia/ignis';

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.component(APIReferenceComponent);
  }
}
```

> [!WARNING] Documentation routes are public by default
> Both `GET <base>/doc/explorer` and `GET <base>/doc/openapi.json` serve with no authentication. If your API routes are internal, register `APIReferenceComponent` only in non-production environments or protect those paths at your reverse proxy.

Only routes registered with Zod schemas through `defineRoute`, `bindRoute`, or `@api()` appear in the generated spec:

```typescript
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
  type TValueOrPromise,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

const RouteConfigs = {
  HELLO: {
    method: HTTP.Methods.GET,
    path: '/',
    responses: OpenAPIResponse.json({
      description: 'Greeting payload',
      schema: z.object({ message: z.string() }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/hello' })
export class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name, path: '/hello' });
  }

  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: RouteConfigs.HELLO,
      handler: (context) => {
        return context.json({ message: 'Hello from IGNIS' }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

With an application base path of `/api`, the UI mounts at `GET /api/doc/explorer` and the JSON spec at `GET /api/doc/openapi.json`.

> [!WARNING] Omitting authenticate leaves a route public
> `RouteConfigs.HELLO` sets no `authenticate` option, so `GET /hello` is reachable without credentials. Add `authenticate: { strategies: [Authentication.STRATEGY_JWT] }` (or another strategy) to every route that requires a signed-in caller.

## Common tasks

### Switch to Swagger UI or change the path

Bind `IAPIReferenceOptions` in `preConfigure()`. Each group (`base`, `doc`, `ui`) shallow-merges with its defaults, so overriding one field keeps the others:

```typescript
import {
  APIReferenceBindingKeys,
  APIReferenceComponent,
  BaseApplication,
  DocumentUITypes,
  type IAPIReferenceOptions,
  type TValueOrPromise,
} from '@venizia/ignis';

export class Application extends BaseApplication {
  override preConfigure(): TValueOrPromise<void> {
    this.bind<IAPIReferenceOptions>({
      key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS,
    }).toValue({
      restOptions: {
        base: { path: '/api-docs' },
        ui: { type: DocumentUITypes.SWAGGER },
      },
    });

    this.component(APIReferenceComponent);
  }
}
```

### Register a custom UI provider

`restOptions.ui.type` accepts only `'scalar'` and `'swagger'`. To serve your own UI, implement `IUIProvider` and set it under one of those two names before `APIReferenceComponent` boots; the component uses a provider that is already set:

```typescript
import {
  DocumentUITypes,
  type IUIConfig,
  type IUIProvider,
  UIProviderFactory,
} from '@venizia/ignis';
import type { Context, Next } from 'hono';

class CustomUIProvider implements IUIProvider {
  async render(context: Context, config: IUIConfig, _next: Next): Promise<Response> {
    return context.text(`${config.title}: ${config.url}`);
  }
}

UIProviderFactory.getInstance().set(DocumentUITypes.SCALAR, new CustomUIProvider());
```

## Surprising defaults and quirks

- **`explorer.info` is accepted and silently ignored.** `APIReferenceComponent` always replaces `explorer.info` at runtime with `{ title, version, description, contact }` read from `application.getAppInfo()` (your `package.json`). Edit `package.json` to change the title, version, description, or author.
- **Explicit `ui.type: undefined` falls back to `'swagger'`, not `'scalar'`.** Leaving `ui.type` out uses the default `'scalar'`. Passing `{ ui: { type: undefined } }` overrides the default with `undefined`, which then falls back via `??` to `'swagger'`. Passing an empty string `''` throws `Invalid document UI Type`.
- **UI packages load lazily on the first request.** `ScalarUIProvider` and `SwaggerUIProvider` run `await import(...)` inside `render()`, not at startup. If you forget to install `@scalar/hono-api-reference` or `@hono/swagger-ui`, the server boots normally and throws only when someone opens the UI URL.
- **Built-in security schemes are always registered.** `jwt` (HTTP bearer), `basic` (HTTP basic), and `service` (API key in `x-service-assertion`) are added to the OpenAPI registry unconditionally. Any entries in `securitySchemes` are registered after them.
- **`ScalarUIProvider` maps `title` to `pageTitle`.** Scalar expects `pageTitle` instead of `title`; keep this in mind if you inspect rendered config or pass overrides in `uiConfig`.

## Reference

Import from `@venizia/ignis`: `APIReferenceComponent`, `APIReferenceBindingKeys`, `DocumentUITypes`, `UIProviderFactory`, and types `IAPIReferenceOptions`, `IUIProvider`, `IUIConfig`, `IGetProviderParams`, `TDocumentUIType`, `TAPIReferenceSecurityScheme`.

### Options (`IAPIReferenceOptions`)

Bound at `APIReferenceBindingKeys.API_REFERENCE_OPTIONS` (`@app/api-reference/options`).

| Option | Type | Default | Description |
|---|---|---|---|
| `restOptions.base.path` | `string` | `'/doc'` | Base path for documentation routes, under the app base path |
| `restOptions.doc.path` | `string` | `'/openapi.json'` | Spec route path, relative to `restOptions.base.path` |
| `restOptions.ui.path` | `string` | `'/explorer'` | UI route path, relative to `restOptions.base.path` |
| `restOptions.ui.type` | `'scalar' \| 'swagger'` | `'scalar'` | UI provider (`DocumentUITypes.SCALAR` or `DocumentUITypes.SWAGGER`) |
| `explorer.openapi` | `string` | `'3.0.0'` | OpenAPI version string |
| `explorer.info` | `object` | From `package.json` | Accepted by type, always overwritten from `application.getAppInfo()` |
| `explorer.servers` | `Array<{ url, description? }>` | Auto-detected when empty | Explicit server list; defaults to `http://<host>:<port><base>` |
| `uiConfig` | `Record<string, unknown>` | `undefined` | Extra options forwarded to the UI renderer |
| `securitySchemes` | `Record<string, TAPIReferenceSecurityScheme>` | `{}` | Additional OpenAPI security schemes registered after `jwt`, `basic`, and `service` |

### `UIProviderFactory`

| Method | Signature | Behavior |
|---|---|---|
| `getInstance()` | `static () => UIProviderFactory` | Returns the process-wide singleton |
| `register(opts)` | `(opts: { type: string }) => void` | Registers `'scalar'` or `'swagger'`; logs a warning and returns if already bound; throws for unknown types |
| `getProvider(opts)` | `(opts: IGetProviderParams) => IUIProvider` | Returns the bound provider or throws `Unknown UI Provider` |
| `getRegisteredProviders()` | `() => Array<string \| symbol>` | Lists all registered provider keys |

### Common errors

| Error | Cause | Fix |
|---|---|---|
| `Invalid document UI Type` | `restOptions.ui.type` is not `'scalar'` or `'swagger'` (for example `''`) | Set `DocumentUITypes.SCALAR` or `DocumentUITypes.SWAGGER` |
| `'@scalar/hono-api-reference' is required...` / `'@hono/swagger-ui' is required...` | Optional peer dependency is not installed | Install the matching UI package with `bun add` |
| `Unknown UI Provider` | `UIProviderFactory.getProvider()` called for an unregistered type | Register `APIReferenceComponent` in `preConfigure()` or register the custom provider before binding |

## See also

- [REST Controllers](/guides/core-concepts/rest-controllers) - Defining OpenAPI routes with Zod
- [Schema Utilities](/references/utilities/schema) - `OpenAPIResponse` helpers
- [Authentication](./authentication/) - Securing routes shown in the spec
