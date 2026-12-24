---
title: Using IGNIS in a Browser or Web Worker
description: Browser-safe IGNIS subpaths, a minimal Vite setup with no Node polyfills, WorkerApplication lifecycle, and finding Node builtin leaks.
difficulty: intermediate
---

# Using IGNIS in a Browser or Web Worker

Can you run IGNIS controllers, dependency injection, and query filters inside a browser tab or Web Worker without Node polyfill plugins? Yes - as long as you import only the browser-pure packages and subpaths and never touch the server barrels (`@venizia/ignis` or the root of `@venizia/ignis-helpers`).

## Browser-safe entry points

| Package | Safe in a browser or Web Worker |
|---|---|
| `@venizia/ignis-inversion` | Root |
| `@venizia/ignis-filter` | Root and `/schemas` |
| `@venizia/ignis-kernel` | Root, `/metadata`, `/repository`, `/application`, `/component`, `/provider`, `/service`, `/statuses` |
| `@venizia/ignis-worker` | Root (`WorkerApplication`, `BFFFetchBridge`, `SharedBFFTransport`, `WorkerBFFTransport`, `InProcessBFFTransport`) |
| `@venizia/ignis-connectors` | Root, `/http`, `/relational`, `/search`, `/search/controllers`, `/typesense/controllers`, `/meilisearch`, `/sqlite`, `/postgres`, `/postgres/pglite` (requires Vite's `browser` field resolution) |
| `@venizia/ignis-helpers` | `/core`, `/common`, `/uuid`, `/temporal`, `/numeric`, `/socket-io/client` only |

Never import these in browser or worker bundles:

- `@venizia/ignis` (server runtime requiring Bun).
- `@venizia/ignis-helpers` root (reaches Node builtins such as `node:crypto`, `node:fs`, `node:net`, `node:tls`, `node:zlib`).
- Server-only database drivers: `@venizia/ignis-connectors/postgres/node-postgres`, `/postgres/postgres-js`, `/typesense`.

## Minimal Vite setup

Install the packages and peers your entry uses:

```bash
bun add @venizia/ignis-worker @venizia/ignis-kernel @venizia/ignis-inversion @venizia/ignis-filter reflect-metadata hono @hono/zod-openapi
```

Keep worker and main-thread entries on browser-safe imports only:

```typescript
// src/worker.ts
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import {
  BFFFetchBridge,
  type IBFFTransport,
  SharedBFFTransport,
  WorkerApplication,
} from '@venizia/ignis-worker';

export { BFFFetchBridge, SharedBFFTransport, WorkerApplication };
export type { IApplicationInfo, IBFFTransport };
```

```typescript
// src/main.ts
import type { TFilter } from '@venizia/ignis-filter';
import { ApplicationError, getError, inject, type TClass } from '@venizia/ignis-inversion';

export { ApplicationError, getError, inject };
export type { TClass, TFilter };
```

Plain `vite.config.ts` with no polyfill plugin:

```typescript
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'esnext',
    lib: { entry: 'src/worker.ts', formats: ['es'], fileName: 'worker' },
  },
});
```

`reflect-metadata` checks `globalThis` before `global`, so you need no `define` for IGNIS itself. Only add `define: { global: 'globalThis' }` if a third-party dependency reads a bare `global`. Never install `vite-plugin-node-polyfills` to silence a warning - it ships large crypto shims and masks the bad import.

## `BFFFetchBridge` and `WorkerApplication` lifecycle

- **Install `BFFFetchBridge` before the UI issues requests.** `BFFFetchBridge.install({ transport, basePath, origin })` intercepts `globalThis.fetch` for matching paths and returns an uninstall function. Requests sent before installation hit the network and 404. Installing a second bridge without calling the uninstall function throws.
- **Set `origin` explicitly on `BFFFetchBridge.install`.** When `origin` is omitted, the bridge intercepts requests to **any** origin whose pathname starts with `basePath` (for example, calling an external API at `/api/...` would be routed into your worker). Pass `origin: globalThis.location.origin` (or an explicit allowlist of origins) to scope interception.
- **Call `application.stop()` on teardown and HMR.** `WorkerApplication.stop()` detaches the message listener, runs post-stop hooks, and closes datasources. Without it, a PGlite instance keeps its OPFS exclusive lock and the next worker fails with `NoModificationAllowedError` until a full page reload. In Vite, wire `import.meta.hot?.dispose(() => { return application.stop(); })`. A stopped `WorkerApplication` cannot be restarted - construct a new one.
- **Avoid `crypto.randomUUID()` directly.** Browsers hide `crypto.randomUUID` outside secure contexts (such as plain HTTP LAN origins or some WebViews). Use `RequestIdGenerator` or `@venizia/ignis-helpers/uuid` instead.

## `WorkerApplication` configuration (`IWorkerApplicationConfigs`)

| Option | Type | Default | Description |
|---|---|---|---|
| `path.base` | `string` | required | Base path controllers mount under (`''` mounts at root) |
| `path.isStrict` | `boolean` | `true` | When `true`, `/users` and `/users/` are distinct routes |
| `error.environment` | `string` | `undefined` | Ambient environment name (Workers have no `process.env`) |
| `projectRoot` | `string` | `globalThis.process?.cwd?.() ?? ''` | Bound at `CoreBindings.APPLICATION_PROJECT_ROOT` |

A Worker has no socket (`host` and `port` do not apply) and no `ExecutionRunner`.

## Crypto in browser bundles

| Need | What to use |
|---|---|
| Key exchange / encryption matching IGNIS server wire format | `ECDH` from `@venizia/ignis-helpers/core` (uses WebCrypto `crypto.subtle`) |
| `AES`, `RSA`, or `Hash` | Use browser WebCrypto directly (`AES` and `RSA` require `node:crypto` / `Buffer`; `Hash` requires Bun) |

## Finding a Node builtin leak

If Vite warns `Module "node:..." has been externalized for browser compatibility`:

1. Search your app for helpers root imports: `rg "from '@venizia/ignis-helpers'" -g '!node_modules'` and switch them to `/core`, `/common`, `/uuid`, `/temporal`, `/numeric`, or `/socket-io/client`.
2. Search installed packages: `rg -l "from '@venizia/ignis-helpers'" node_modules/<scope>`.
3. Gate CI on the warning: `if vite build 2>&1 | rg -q "externalized for browser compatibility"; then exit 1; fi`.

## See also

- [Base Abstractions](/references/base/) - Kernel subpaths and browser-pure contracts
- [Connectors](/references/base/connectors) - Engine-neutral and HTTP connectors
- [UID Helper](/extensions/helpers/uid/) - Browser-safe UUID generators
