---
title: Modular
description: Loads optional peer dependencies with clear install errors and without exposing specifiers to Bun.build
difficulty: beginner
---

# Modular

`Modular` loads optional peer dependencies at runtime without letting `Bun.build` see the specifier. Missing packages throw an install instruction instead of a cryptic loader crash.

## Quick Example

```typescript
import { Modular } from '@venizia/ignis-helpers';

// Fail fast with a clear install error if the peer is missing.
Modular.assertInstalled({
  scope: 'HashiCorpVaultHelper',
  modules: ['node-vault'],
  allowRegistered: true,
});

// The specifier is a parameter, so Bun.build never sees it.
const vault = await Modular.load<{ default: (opts: object) => unknown }>({ module: 'node-vault' });
const client = vault.default({ endpoint: 'http://127.0.0.1:8200', apiVersion: 'v1' });
```

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Modular.load` | `load<T = unknown>(opts: { module: string }): Promise<T>` | required | Checks the registry first, then imports the module as ESM resolved from `root()`. |
| `Modular.loadSync` | `loadSync<T = unknown>(opts: { module: string }): T` | required | Sync twin for constructors; checks the registry first, then loads via `createRequire`. |
| `Modular.assertInstalled` | `assertInstalled(opts: { modules: Array<string>; scope?: string; allowRegistered?: boolean }): void` | `allowRegistered`: `false` | Checks presence with `require.resolve()` without executing. Stops at the first miss. |
| `Modular.register` | `register(opts: { modules: Record<string, unknown> }): void` | required | Registers pre-imported peers in memory so `load` and `loadSync` skip the filesystem. |
| `Modular.setRoot` | `setRoot(opts: { projectRoot: string }): void` | required | Sets the project root used for peer resolution. |
| `Modular.root` | `root(): string` | none | Returns `ProjectRootRegistry.getShared() ?? process.cwd()`. |

### Project Root

`setRoot` and `root` delegate to `ProjectRootRegistry`, which stores the value on `globalThis` so two copies of `@venizia/ignis-helpers` in the same process or bundle share one root. Applications set `configs.projectRoot`, and the framework forwards it during construction. `process.cwd()` is only the fallback when no root has been set.

### `allowRegistered`

`assertInstalled` checks what is on disk. Set `allowRegistered: true` only when `Modular.load` or `Modular.loadSync` is what finally loads the module. Do not set it when a consumer resolves the specifier itself (for example `pino.transport()` inside a worker thread or a library with its own `createRequire`), because the registry cannot reach there and skipping the check turns a clear error into an opaque failure.

## Error Messages

Before throwing, `Modular` logs the failure at `error` level via `LoggerFactory.getLogger(['Modular']).for(method)`. `<reason>` is `error.message` for an `Error`, or `String(error)` otherwise.

| Runtime | Message |
| --- | --- |
| Standard (from source / `node_modules`) | `[Modular.<method>] <module> is required, resolved from <root>[ for <scope>]. Please install '<module>' \| Error: <reason>` |
| Compiled binary (`/$bunfs/` or `/~BUN/`) | `[Modular.<method>] <module> cannot be loaded in this compiled binary, resolved from <root>[ for <scope>] \| Error: <reason> \| <remediation>` |

In a compiled binary, `<remediation>` suggests `Modular.register({ modules: { '<module>': <the import> } })` (when `registrable` is `true`) or enabling `compile: { aot: true, aotAllowCodeFromDisk: true }` with `node_modules` kept next to the binary. When `registrable` is `false`, it states that the caller loads the module itself where `Modular.register` does not reach.

## Why Not a Plain Import

`Bun.build` resolves literal specifiers at bundle time. A literal `require('mailgun.js')` reachable from an entry point forces every consumer compiling a binary to install that peer or mark it `external`, even if they never use mail. A `const` does not prevent this because `minify: { syntax: true }` folds `const s = 'mailgun.js'; import(s)` back into a literal. Only a specifier passed across a function boundary stays a runtime import.

## Compiled binaries

A `bun build --compile` binary usually ships without `node_modules`, so runtime resolution cannot find installed peers. See the [compiled binary guide](/guides/core-concepts/application/compiled-binary) for the full setup.

**Prefer the component's own option first.** It is typed, scoped to where it is used, and cannot break from registration order:

| Component | Option | You pass |
| --- | --- | --- |
| Mail transports | `module` | The `nodemailer` or `mailgun.js` module. |
| `RedisSingleHelper`, `RedisClusterHelper`, `RedisSentinelHelper` | `module` | The `ioredis` module. |
| `BullMQHelper` | `module` | The `bullmq` module. |
| `SocketIOClientHelper` | `module` | The `socket.io-client` module. |
| Mail BullMQ queue executor | `module`, and `redis.module` | The `bullmq` module and the `ioredis` module. |
| gRPC component | `module` | `{ connect, protocol }` from `@connectrpc/connect`. |
| `HashiCorpVaultHelper` | `client` | An already-built Vault client. |
| `DotenvVaultHelper` | `decode` | Your own decode function. |

Use `Modular.register` as the fallback (or for peers without an options seam). The static import pulls the library into the binary, and `register` lets `Modular` find it in `globalThis[Symbol.for('ignis:module-registry')]`:

```typescript
import { Modular } from '@venizia/ignis-helpers';
import * as vault from 'node-vault';

// Call at the entrypoint before anything loads the peer.
Modular.register({ modules: { 'node-vault': vault } });
```

- The registry returns values as-is under the exact specifier key. `import * as` gives the right shape for a CommonJS peer.
- `Modular.register` never logs, because it runs at the entrypoint before a logger provider may exist (calling `LoggerFactory` there could throw and drop later modules in the loop).
- `Modular.register` cannot reach a consumer that resolves specifiers itself inside a worker thread (such as `pino-pretty` or `pino-roll` for `pino.transport()`). Those must exist on disk.

## One copy of a peer that ships two builds

`bullmq` and `socket.io-client` ship both an ES module build and a CommonJS build. Your own `import { Queue } from 'bullmq'` loads the ES module copy, while `Modular.loadSync` calls `require()` and loads the CommonJS copy. Two copies produce different class references, so `queue instanceof Queue` evaluates to `false`.

Preload the ES module copy once at the entrypoint before constructing the helper:

```typescript
import { Modular } from '@venizia/ignis-helpers';

const [bullmq, socketIoClient] = await Promise.all([
  Modular.load({ module: 'bullmq' }),
  Modular.load({ module: 'socket.io-client' }),
]);
Modular.register({ modules: { bullmq, 'socket.io-client': socketIoClient } });
```

Or pass the module directly to the helper: `new BullMQHelper({ ..., module: await import('bullmq') })`. Single-build peers (`ioredis`, `nodemailer`, `mailgun.js`, and the SES client) produce one copy either way.

## Notes

- `loadSync` and `assertInstalled` resolve against `path.join(root(), 'node_modules')` using Node's `createRequire`, so peers installed in the application resolve even though `@venizia/ignis-helpers` runs from `dist/`.
- `load` resolves the ESM file with `Bun.resolveSync(module, root())` when `typeof Bun !== 'undefined'` and imports `pathToFileURL(file).href`. If `Bun.resolveSync` fails or returns a non-absolute path, it falls back to plain `import(module)`. A CommonJS-only peer arrives as `{ default: <exports> }`.
- `register` wins over the filesystem for `load` and `loadSync`. `assertInstalled` ignores `register` unless `allowRegistered: true`.
- Call `assertInstalled` once during startup (`configure`, `binding`, `boot`), not per request.
- Recommended pattern for optional peers: list them in `peerDependenciesMeta` with `optional: true`, load through `Modular`, and pass the class or feature name as `scope`.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Compiled Binary Guide](/guides/core-concepts/application/compiled-binary) - Compiling an IGNIS server with `bun build --compile`.
