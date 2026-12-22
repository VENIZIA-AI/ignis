<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-core-worker.webp" alt="@venizia/ignis-worker - Runs an IGNIS application inside a browser Worker, with no server."></a></h1>

Run your API inside the browser, with no server. The page calls it like any HTTP API, but the requests
go to a Web Worker over `postMessage` and never reach a network.

This is a Backend for Frontend (BFF): a backend that serves one user interface, here in that
interface's own tab. Your controllers, services and repositories are the same classes an IGNIS server
uses; only the host changes.

## Install

```bash
bun add \
  @venizia/ignis-worker \
  @venizia/ignis-kernel \
  hono \
  @hono/zod-openapi
```

Add `@venizia/ignis-connectors` and a driver when the BFF needs a database, for example
`@electric-sql/pglite` for Postgres stored in the browser.

## Example

Inside the Worker, extend `WorkerApplication` and call `listen()` instead of `start()`:

```typescript
// worker.ts
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
} from '@venizia/ignis-kernel';
import { WorkerApplication } from '@venizia/ignis-worker';
import type { Context } from 'hono';

@controller({ path: '/notes' })
class NoteController extends BaseRESTController {
  constructor() {
    super({ scope: NoteController.name });
  }

  override binding() {}

  @get({
    configs: {
      path: '/',
      responses: OpenAPIResponse.json({
        schema: z.array(z.object({ title: z.string() })),
      }),
    },
  })
  list(context: Context) {
    return context.json([
      { title: 'Answered inside the Worker' },
    ]);
  }
}

class BffApplication extends WorkerApplication {
  getAppInfo() {
    return {
      name: 'bff',
      version: '1.0.0',
      description: 'A BFF in a Worker',
    };
  }

  staticConfigure() {}
  setupMiddlewares() {}
  postConfigure() {}

  preConfigure() {
    this.controller(NoteController);
  }
}

const application = new BffApplication({
  scope: BffApplication.name,
  config: {
    path: { base: '/api', isStrict: false },
    error: { environment: 'development' },
  },
});
application.init();
await application.listen();
```

On the page, create a transport and send it a `Request`:

```typescript
// page.ts
import {
  SharedBFFTransport,
} from '@venizia/ignis-worker';

const bff = new SharedBFFTransport({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    }),
});

const response = await bff.fetch({
  request: new Request('http://ignis.internal/api/notes'),
});
console.log(response.status, await response.json());
// 200 [ { title: 'Answered inside the Worker' } ]
```

A Worker has no `process.env`, so set `config.error.environment` yourself. `listen()` queues any
request that arrives while the application is still booting.

## Make an existing client use it

Most HTTP clients do not accept a custom fetcher. `BFFFetchBridge.install` answers the page's global `fetch`
for every URL under `basePath` and leaves every other call on the network:

```typescript
import { BFFFetchBridge } from '@venizia/ignis-worker';

BFFFetchBridge.install({
  transport: bff,
  basePath: '/api',
});

await fetch('/api/notes'); // answered by the Worker
```

Install it before the code that calls `fetch` starts. It returns a function that uninstalls it.

## What it exports

- `WorkerApplication`: A `RESTApplication` host with `listen({ scope? })` and `stop()` in place of a socket.
- `SharedBFFTransport`: One Worker per origin. It elects one tab with the Web Locks API and forwards the other tabs' requests over a `BroadcastChannel`. Use it by default.
- `WorkerBFFTransport`: One Worker per transport, for a BFF that holds no origin-exclusive resource.
- `InProcessBFFTransport`: No Worker - the same envelope round trip in one thread, for tests.
- `BFFFetchBridge`: `BFFFetchBridge.install` routes the global `fetch` into a transport.
- `BFFEnvelope`, `BFF_SYNTHETIC_ORIGIN`: The request, response and error envelopes that cross `postMessage`.

`SharedBFFTransport` exists because a database like PGlite in OPFS holds an exclusive per-origin
handle. A second tab starting its own Worker could not open it.

The package has one entry point, `@venizia/ignis-worker`. `hono` and `@hono/zod-openapi` are its only
peers, and both are required.

## Where it sits

Depends on `@venizia/ignis-kernel`, `@venizia/ignis-helpers` and `@venizia/ignis-inversion`. It is the
browser sibling of `@venizia/ignis`; neither depends on the other, and it does not depend on
`@venizia/ignis-connectors`.

## Links

- [Example: browser-bff](https://github.com/VENIZIA-AI/ignis/tree/main/examples/browser-bff) - a controller answering from PGlite in OPFS, with no server
- [Changelog: the browser-pure kernel](https://ignis.venizia.ai/changelogs/2026-08-13-browser-pure-kernel)
- [Changelog: a BFF shared across tabs](https://ignis.venizia.ai/changelogs/2026-08-19-browser-bff-multi-tab)
- [All changelogs](https://ignis.venizia.ai/changelogs/)

MIT licensed - see [LICENSE.md](https://github.com/VENIZIA-AI/ignis/blob/main/LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>@venizia/ignis-worker is part of IGNIS, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
