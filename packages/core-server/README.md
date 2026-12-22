<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-core-server.webp" alt="@venizia/ignis - The server framework: controllers, services, repositories and components on Bun."></a></h1>

The IGNIS server framework for Bun (>= 1.5). Install this package to build a REST API: it brings
the application class, controllers, repositories, the built-in components, and the Bun server
that runs them.

IGNIS gives a Hono server an application model: an IoC container with binding keys, components,
and the controller, service, repository, datasource layering. Drizzle ORM builds
the SQL. Zod schemas, through `@hono/zod-openapi`, validate each request and generate the OpenAPI
document.

## Install

```bash
bun add \
  @venizia/ignis \
  hono \
  @hono/zod-openapi \
  @asteasolutions/zod-to-openapi \
  drizzle-orm \
  drizzle-zod \
  jose

# the API explorer UI in the example
bun add @scalar/hono-api-reference
```

The first command installs the package and its required peers. Every other peer is optional - install the
one a component or a database driver needs (see [Entry points](#entry-points)).

In your `tsconfig.json`, set these two flags directly in `compilerOptions`:

```json
{ "compilerOptions": { "experimentalDecorators": true, "useDefineForClassFields": false } }
```

Bun ignores them when they only arrive through an `extends` of a package path, and then drops
`@inject` parameter decorators without an error.

## Example

```typescript
import { z } from '@hono/zod-openapi';
import {
  APIReferenceComponent,
  BaseApplication,
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
} from '@venizia/ignis';
import type { Context } from 'hono';

@controller({ path: '/hello' })
class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name });
  }

  override binding() {}

  @get({
    configs: {
      path: '/',
      responses: OpenAPIResponse.json({ schema: z.object({ message: z.string() }) }),
    },
  })
  sayHello(context: Context) {
    return context.json({ message: 'Hello from IGNIS' });
  }
}

class Application extends BaseApplication {
  getAppInfo() {
    return { name: 'hello', version: '1.0.0', description: 'The smallest IGNIS application' };
  }

  staticConfigure() {}
  setupMiddlewares() {}
  postConfigure() {}

  preConfigure() {
    this.component(APIReferenceComponent);
    this.controller(HelloController);
  }
}

const application = new Application({
  scope: Application.name,
  config: { host: '0.0.0.0', port: 3000, path: { base: '/api', isStrict: false } },
});

application.init();
await application.start();
```

```bash
bun run src/index.ts
curl http://localhost:3000/api/hello   # {"message":"Hello from IGNIS"}
```

The OpenAPI document is at `/api/doc/openapi.json` and the explorer at `/api/doc/explorer`.

Three things to notice:

- `getAppInfo`, `staticConfigure`, `preConfigure`, `postConfigure` and `setupMiddlewares` are
  abstract. Implement all five, even when empty.
- `application.init()` registers the application's own bindings. Call it before `start()`, or the
  first component that injects the application fails the boot.
- `preConfigure()` is where you register components, controllers, services, repositories and
  datasources by hand. On Bun, `artifacts: AutoArtifacts` from `@venizia/ignis-boot/auto` finds them
  for you at start.

## Built-in components

Register a component with `this.component(...)` in `preConfigure()`.

| Component | Import from | What it adds |
|---|---|---|
| `APIReferenceComponent` | `@venizia/ignis` | The OpenAPI document and a Scalar or Swagger UI explorer (`@scalar/hono-api-reference` or `@hono/swagger-ui`) |
| `HealthCheckComponent` | `@venizia/ignis` | `GET /health`, `POST /health/ping`, and `GET /health/stats` (closed outside development unless you enable it) |
| `ServerInfoComponent` | `@venizia/ignis` | `GET /server/info/time`, a public route that carries only data safe to publish (the server clock) |
| `AuthenticateComponent` | `@venizia/ignis` | JWT, Basic, and service-to-service authentication strategies |
| `AuthorizeComponent` | `@venizia/ignis` | Casbin-based authorization (`casbin`) |
| `RequestTrackerComponent` | `@venizia/ignis` | Logs each request and response - registered for you by `BaseApplication` |
| `GRPCComponent` | `@venizia/ignis/grpc` | ConnectRPC transport for `@rpc` controllers (`@connectrpc/connect`) |
| `MailComponent` | `@venizia/ignis/mail` | Mail through Nodemailer, Mailgun or Amazon SES, with an optional BullMQ queue |
| `SocketIOComponent` | `@venizia/ignis/socket-io` | A Socket.IO server with the Redis adapter |
| `WebSocketComponent` | `@venizia/ignis/websocket` | Bun's native WebSocket server |
| `StaticAssetComponent` | `@venizia/ignis/static-asset` | Upload and download controllers over object storage, with a file-record table |

To serve files from disk, you need no component. Call `this.static({ restPath: '/public/*', folderPath: '.' })`
in `staticConfigure()`: the request path is resolved under `folderPath`, so `/public/logo.png` serves
`./public/logo.png`.

## Entry points

The root barrel leaves out the optional transports and engines, so a bundle only pulls in the peers
you use.

| Import | What it gives | Extra peers |
|---|---|---|
| `@venizia/ignis` | `BaseApplication`, the kernel in full, the root components, and the Postgres entry of `@venizia/ignis-connectors` (`/postgres`) | none |
| `/grpc` | `GRPCComponent` (`BaseGRPCController` and `@rpc` come from the root) | none to load |
| `/mail` | `MailComponent` | none to load |
| `/socket-io` | `SocketIOComponent` | `socket.io`, `@socket.io/redis-adapter`, `@socket.io/redis-emitter` |
| `/websocket` | `WebSocketComponent` | none |
| `/static-asset` | `StaticAssetComponent` | none |
| `/testing` | Test-only: the `@venizia/ignis-connectors/testing` doubles, the application boot helper and execution frames for a test that boots no application; never in the root barrel | none |

"None to load" means the entry imports cleanly; the component loads its client library (for example
`nodemailer` or `@connectrpc/connect`) when you configure it.

The root re-exports the Postgres entry of `@venizia/ignis-connectors` and nothing else of it. Every other
connector (a Postgres driver, SQLite, PGlite, search, `/http`) is imported from
`@venizia/ignis-connectors`, so an app that uses one lists that package as a dependency. The kernel is
re-exported in full from the root.

## Where it sits

Top of the chain. Depends on `@venizia/ignis-kernel`, `@venizia/ignis-connectors`,
`@venizia/ignis-filter`, `@venizia/ignis-helpers` and `@venizia/ignis-inversion`.
`@venizia/ignis-boot` is separate - add it as a dev dependency for the artifact generator.

## Links

- [5-minute quickstart](https://ignis.venizia.ai/guides/get-started/5-minute-quickstart)
- [Philosophy](https://ignis.venizia.ai/guides/get-started/philosophy)
- [Application](https://ignis.venizia.ai/references/base/application)
- [Bootstrapping](https://ignis.venizia.ai/references/base/bootstrapping)
- [Components](https://ignis.venizia.ai/extensions/components/)
- [All changelogs](https://ignis.venizia.ai/changelogs/)

IGNIS is 0.x: a patch release can carry a breaking change. Pin exact versions and read the changelog before upgrading.

MIT licensed - see [LICENSE.md](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>IGNIS is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
