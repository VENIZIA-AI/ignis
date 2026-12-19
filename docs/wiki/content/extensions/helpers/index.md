# Helpers

Standalone utility classes for infrastructure concerns - extend `BaseHelper` for scoped logging, and inject them wherever you need them.

Every peer dependency below is optional. You install one only when you use the helper that needs it.

| Helper | What it does | When you reach for it | Peer dependency |
|---|---|---|---|
| [Types](./types/) | Shared utility types | You need IGNIS's shared TypeScript utility types | None |
| [Cron](./cron/) | Scheduled tasks | You run code on a cron schedule | `cron` |
| [Crypto](./crypto/) | Encryption and signing | You hash, encrypt, or sign data | None |
| [Environment](./env/) | Env var management | You need prefix-filtered env vars as strings | None |
| [Error](./error/) | Error utilities | You throw or handle an error | None |
| [Secrets & Vault](./secrets/) | Secrets and credentials | You read config or credentials from Vault or a vaulted `.env` | `node-vault` or `@dotenvx/dotenvx` |
| [Inversion](./inversion/) | DI container | You build custom bindings or providers | None |
| [Redaction](./redaction/) | Masking secrets in values you log | You build a log line or error detail by hand | none |
| [Logger](./logger/) | Logging | You need scoped, leveled logging | none for the console; `winston` or `pino` optional |
| [Network](./network/) | HTTP/TCP/UDP clients | You call another service over HTTP, TCP, or UDP | `axios`, for the Axios client only |
| [Kafka](./kafka/) | Kafka messaging | You publish or consume Kafka topics | `@platformatic/kafka` |
| [Queue](./queue/) | Job queues | You need background or delayed work | `bullmq` or `mqtt` |
| [Redis](./redis/) | Redis client | You need a Redis connection - cache, pub/sub, locks | `ioredis` |
| [Socket.IO](./socket-io/) | Socket.IO server | You build a custom real-time feature | `socket.io` |
| [WebSocket](./websocket/) | WebSocket server | You build a custom real-time feature | None |
| [Storage](./storage/) | File storage | You read/write files to S3 or disk directly | none - the S3 backend uses Bun's own client |
| [Numeric](./numeric/) | Exact decimals | You add, round or split amounts and a float would drift | None |
| [Temporal](./temporal/) | Dates in a time zone | You parse, format, or add a month to a date in a named zone | None - you pass in your own date library |
| [UID](./uid/) | Snowflake IDs | You need unique, sortable IDs | None |
| [Worker Thread](./worker-thread/) | Worker pools | You move CPU-heavy work off the main thread | None |

## Subpath imports

A helper with an optional peer dependency ships from its own subpath, so a bundler never pulls in a peer you don't use.

| Import from | Requires |
|---|---|
| `@venizia/ignis-helpers/cron` | `cron` |
| `@venizia/ignis-helpers/axios` | `axios` |
| `@venizia/ignis-helpers/kafka` | `@platformatic/kafka` |
| `@venizia/ignis-helpers/bullmq` | `bullmq` |
| `@venizia/ignis-helpers/mqtt` | `mqtt` |
| `@venizia/ignis-helpers/socket-io` | `socket.io`; `socket.io-client` only for `SocketIOClientHelper`, loaded when it configures |
| `@venizia/ignis-helpers/bun-s3` | none - Bun native |
| `@venizia/ignis-helpers/hashicorp-vault` | `node-vault` |
| `@venizia/ignis-helpers/dotenv-vault` | `@dotenvx/dotenvx` |
| `@venizia/ignis-helpers/winston` | `winston` |
| `@venizia/ignis-helpers/pino` | `pino` |

Four more subpaths are of a different kind. They isolate no peer dependency - they expose the parts of
this package that are already browser-safe.

| Import from | Holds |
|---|---|
| `@venizia/ignis-helpers/common` | Constants and pure types: `HTTP`, `GRPC`, `TConstValue`, the duration and mime tables, the redaction helpers |
| `@venizia/ignis-helpers/core` | Browser-safe runtime classes: `BaseHelper`, `Retry`, `URLPolicy`, `ECDH` and more (listed below the table) |
| `@venizia/ignis-helpers/numeric` | `Numeric`, `NumericRounding`, `NumericAllocation` and `NumericAllocationTie` alone - see [Numeric](./numeric/) |
| `@venizia/ignis-helpers/temporal` | `TemporalHelper` and its adapters alone |
| `@venizia/ignis-helpers/uuid` | `UUIDV4Generator`, `UUIDV5Generator`, `UUIDV7Generator` and `UUIDHelper` alone - see [UID](./uid/) |

`/core` holds `BaseHelper`, the error module, `Retry`, `TemporalHelper`, `TreeBuilder`, `TreeWalker`, `SlugHelper`, `URLPolicy`, `BuildInfoRegistry`, `ProjectRootRegistry`, `ECDH` (with its base class `AbstractCryptoAlgorithm`), and the parse utilities.

Import one of them when your code has to bundle for a browser.

The root barrel cannot: it re-exports every module, so reaching one constant through it pulls in 14
node builtins - `node:fs`, `node:net`, `node:tls`, `node:worker_threads` among them. A guard test
bundles both entry points for a browser target and fails if that ever changes.

`/core` is hand-curated one symbol at a time, never `export *` from a module barrel. `./modules/env`
carries `AppEnvs`, which reads `process.env`, so only `EnvironmentNames` crosses over.
`URLPolicy` crosses, its `URLGuard` sibling does not, because `URLGuard` reaches `node:dns`.

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { Retry } from '@venizia/ignis-helpers/core';
```

## See also

- [Services](/guides/core-concepts/services) - using helpers in the service layer
- [Controllers](/guides/core-concepts/rest-controllers) - using helpers in controllers
- [Utilities](/references/utilities/) - pure utility functions
- [Components](/extensions/components/) - framework components
