---
title: Modular
description: Loads optional peer dependencies at runtime without exposing specifiers to Bun.build
difficulty: beginner
---

# Modular

`Modular` loads optional peer dependencies at runtime without letting `Bun.build` resolve the specifier. Missing packages throw an install instruction instead of a loader crash.

A literal `require('mailgun.js')` forces every `bun build --compile` consumer to install or externalize that peer. Even `const s = 'mailgun.js'; import(s)` fails because `minify: { syntax: true }` folds it back into a literal. Passing the specifier through `Modular` keeps it a runtime import.

```typescript
import { Modular } from '@venizia/ignis-helpers';

Modular.assertInstalled({
  scope: 'HashiCorpVaultHelper',
  modules: ['node-vault'],
  allowRegistered: true,
});

const vault = await Modular.load<{ default: (opts: object) => unknown }>({ module: 'node-vault' });
const client = vault.default({ endpoint: 'http://127.0.0.1:8200', apiVersion: 'v1' });
```

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Modular.load` | `load<T = unknown>(opts: { module: string }): Promise<T>` | required | Checks the registry, then resolves ESM from `root()` via `Bun.resolveSync` and imports `pathToFileURL(file).href`. Falls back to plain `import(module)` if unresolved. |
| `Modular.loadSync` | `loadSync<T = unknown>(opts: { module: string }): T` | required | Sync twin for constructors. Checks the registry, then loads via `createRequire(path.join(root(), 'node_modules'))`. |
| `Modular.assertInstalled` | `assertInstalled(opts: { modules: Array<string>; scope?: string; allowRegistered?: boolean }): void` | `allowRegistered`: `false` | Checks presence via `require.resolve()` without executing. Stops at the first missing module. |
| `Modular.register` | `register(opts: { modules: Record<string, unknown> }): void` | required | Stores pre-imported peers in `globalThis[Symbol.for('ignis:module-registry')]` so `load` and `loadSync` skip disk. |
| `Modular.setRoot` | `setRoot(opts: { projectRoot: string }): void` | required | Sets the shared root in `ProjectRootRegistry` (on `globalThis`). |
| `Modular.root` | `root(): string` | none | Returns `ProjectRootRegistry.getShared() ?? process.cwd()`. |

### Key Behavior Notes

- **Project root:** Server applications forward `configs.projectRoot` to `Modular.setRoot` and warn if `node_modules` is missing under it. `globalThis` sharing keeps dual copies of `@venizia/ignis-helpers` on the same root and registry.
- **`allowRegistered` trap:** Leave `allowRegistered` as `false` when a peer resolves specifiers itself inside a worker thread or its own `createRequire` (such as `pino.transport()`). The registry cannot reach there, so skipping the disk check turns a clear error into an opaque failure.
- **Registry vs disk:** `register` wins over disk for `load` and `loadSync`, but `assertInstalled` ignores it unless `allowRegistered: true`. Call `assertInstalled` during startup, not per request.
- **CJS-only peers:** `Modular.load` returns `{ default: <exports> }` for CommonJS-only peers. Use `import * as` when passing a CommonJS peer to `Modular.register`.
- **`Modular.register` never logs:** It runs at entrypoints before a logger provider may exist; throwing inside `LoggerFactory` would drop later modules in the loop.

## Error Messages

Before throwing, `Modular` logs at `error` level via `LoggerFactory.getLogger(['Modular']).for(method)`. `<reason>` is `error.message` for an `Error`, or `String(error)`.

| Runtime | Message |
| --- | --- |
| Standard (`node_modules`) | `[Modular.<method>] <module> is required, resolved from <root>[ for <scope>]. Please install '<module>' \| Error: <reason>` |
| Compiled binary (`/$bunfs/` or `/~BUN/`) | `[Modular.<method>] <module> cannot be loaded in this compiled binary, resolved from <root>[ for <scope>] \| Error: <reason> \| <remediation>` |

In compiled binaries, `<remediation>` suggests `Modular.register` (when `registrable` is `true`) or `compile: { aot: true, aotAllowCodeFromDisk: true }` with `node_modules` beside the binary. When `registrable` is `false`, it explains that `Modular.register` cannot reach that loader.

## Compiled binaries

A `bun build --compile` binary usually ships without `node_modules`. Prefer the component's own option first; it is typed and does not depend on registration order:

| Component | Option | You pass |
| --- | --- | --- |
| Mail transports | `module` | The `nodemailer`, `mailgun.js`, or `@aws-sdk/client-sesv2` module. |
| `RedisSingleHelper`, `RedisClusterHelper`, `RedisSentinelHelper` | `module` | The `ioredis` module. |
| `BullMQHelper` | `module` | The `bullmq` module. |
| `SocketIOClientHelper` | `module` | The `socket.io-client` module. |
| Mail BullMQ queue executor | `module` (and `module` on the `redis` helper) | The `bullmq` module, and an `IRedisHelper` built with `ioredis`. |
| gRPC adapter | `module` | `{ connect, protocol, node? }` from `@connectrpc/connect`, `@connectrpc/connect/protocol`, and optionally `@connectrpc/connect-node` (native gRPC port). |
| `HashiCorpVaultHelper` | `client` | An already-built Vault client. |
| `DotenvVaultHelper` | `decode` | Your own decode function. |

Use `Modular.register` when no option seam exists:

```typescript
import { Modular } from '@venizia/ignis-helpers';
import * as vault from 'node-vault';

Modular.register({ modules: { 'node-vault': vault } });
```

Workers that resolve specifiers themselves (`pino-pretty`, `pino-roll` for `pino.transport()`) cannot use `Modular.register` and must remain on disk.

## One copy of a peer that ships two builds

`bullmq` and `socket.io-client` ship both ESM and CJS builds. Your `import { Queue } from 'bullmq'` loads ESM, while `Modular.loadSync` calls `require()` and loads CJS. Two copies produce different class references, so `queue instanceof Queue` returns `false`.

Preload the ESM copy once at the entrypoint before constructing the helper, or pass `module: await import('bullmq')` directly:

```typescript
import { Modular } from '@venizia/ignis-helpers';

const [bullmq, socketIoClient] = await Promise.all([
  Modular.load({ module: 'bullmq' }),
  Modular.load({ module: 'socket.io-client' }),
]);
Modular.register({ modules: { bullmq, 'socket.io-client': socketIoClient } });
```

Single-build peers (`ioredis`, `nodemailer`, `mailgun.js`, `@aws-sdk/client-sesv2`) produce one copy either way.

## See also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Compiled Binary Guide](/guides/core-concepts/application/compiled-binary) - Compiling an IGNIS server with `bun build --compile`.
