# Helpers

Standalone infrastructure utilities from `@venizia/ignis-helpers`. Every peer dependency is optional; install one only when you use its helper.

| Helper | Purpose | Peer dependency |
|---|---|---|
| [Types](./types/) | Shared TypeScript utility types | None |
| [Cron](./cron/) | Scheduled tasks | `cron` |
| [Crypto](./crypto/) | Hashing, encryption, and signing | None |
| [Environment](./env/) | Prefix-filtered env vars as strings | None |
| [Error](./error/) | `ApplicationError`, `getError()`, and message codes | None |
| [Secrets & Vault](/guides/core-concepts/secrets-vault) | Credentials from Vault or encrypted `.env` | `node-vault` or `@dotenvx/dotenvx` |
| [Inversion](./inversion/) | DI container bindings and providers | None |
| [Redaction](./redaction/) | Masking secrets in logs and errors | None |
| [Logger](./logger/) | Scoped, leveled logging | `winston` or `pino` (optional) |
| [Network](./network/) | HTTP, TCP, and UDP clients | `axios` (Axios client only) |
| [Kafka](./kafka/) | Kafka producer and consumer | `@platformatic/kafka` |
| [Queue](./queue/) | Background and delayed jobs | `bullmq` or `mqtt` |
| [Redis](./redis/) | Redis cache, pub/sub, and locks | `ioredis` |
| [Socket.IO](./socket-io/) | Socket.IO server and client | `socket.io` / `socket.io-client` |
| [WebSocket](./websocket/) | WebSocket server | None |
| [Storage](./storage/) | File storage (disk and Bun S3) | None |
| [Numeric](./numeric/) | Exact fixed-point decimals on `bigint` | None |
| [Temporal](./temporal/) | Time-zone-aware dates via an adapter | None (supply adapter) |
| [UID](./uid/) | Snowflake IDs and UUID generators | None |
| [Worker Thread](./worker-thread/) | CPU worker pools | None |

## Subpath imports

Helpers with optional peer dependencies (or Bun-only APIs) ship from dedicated subpaths so bundlers do not pull in unused packages:

| Import from | Peer dependency |
|---|---|
| `@venizia/ignis-helpers/cron` | `cron` |
| `@venizia/ignis-helpers/axios` | `axios` |
| `@venizia/ignis-helpers/kafka` | `@platformatic/kafka` |
| `@venizia/ignis-helpers/bullmq` | `bullmq` |
| `@venizia/ignis-helpers/mqtt` | `mqtt` |
| `@venizia/ignis-helpers/socket-io` | `socket.io` (`socket.io-client` for client helper) |
| `@venizia/ignis-helpers/socket-io/client` | `socket.io-client` (browser-safe client) |
| `@venizia/ignis-helpers/bun-s3` | None (Bun native) |
| `@venizia/ignis-helpers/hashicorp-vault` | `node-vault` |
| `@venizia/ignis-helpers/dotenv-vault` | `@dotenvx/dotenvx` |
| `@venizia/ignis-helpers/winston` | `winston` |
| `@venizia/ignis-helpers/pino` | `pino` |

## Browser-safe subpaths

Do not import the root `@venizia/ignis-helpers` barrel in browser bundles; it re-exports Node-only modules. Use these subpaths instead:

| Import from | Exports |
|---|---|
| `@venizia/ignis-helpers/common` | Constants and pure types (`HTTP`, `GRPC`, `TConstValue`, duration/size/mime tables, `Redact`) |
| `@venizia/ignis-helpers/core` | Browser-safe runtime classes (`BaseHelper`, error module, `Retry`, `URLPolicy`, `ECDH`, `TemporalHelper`, `TreeBuilder`, `TreeWalker`, `SlugHelper`, `BuildInfoRegistry`, `ProjectRootRegistry`, parse utilities) |
| `@venizia/ignis-helpers/numeric` | `Numeric`, `NumericRounding`, `NumericAllocation`, `NumericAllocationTie` |
| `@venizia/ignis-helpers/temporal` | `TemporalHelper` and adapters |
| `@venizia/ignis-helpers/uuid` | `UUIDV4Generator`, `UUIDV5Generator`, `UUIDV7Generator`, `UUIDHelper` |

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { Retry } from '@venizia/ignis-helpers/core';
```

## See also

- [Services](/guides/core-concepts/services)
- [Controllers](/guides/core-concepts/rest-controllers)
- [Utilities](/references/utilities/)
