---
title: gRPC configuration and limits
description: Component options, native port settings, message size limits, and compiled-binary setup
---

# gRPC configuration and limits

Where do gRPC limits and native port settings live? Bind component options under `GRPCBindingKeys.GRPC_COMPONENT_OPTIONS` in `preConfigure()`, and configure server timeouts and transports in your application config.

```typescript
import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers';
import { GRPCBindingKeys } from '@venizia/ignis/grpc';

// inside preConfigure()
this.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
  interceptors: [],
  limits: { maxMessageSize: { value: 5, unit: SizeUnits.MEGABYTE } },
  native: {
    use: true,
    port: 50051,
    host: '127.0.0.1',
    tls: { use: false },
    shutdownTimeout: { value: 10, unit: DurationUnits.SECOND },
    limits: { concurrentStreams: 100 },
  },
});
```

All options are optional unless `native.use` is `true` (which requires `native.port`).

## Component options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `interceptors` | `Interceptor[]` | none | Wraps every RPC ([order](/guides/core-concepts/grpc/authentication#server-interceptors-run-before-authentication)) |
| `limits.maxMessageSize` | `ISize` | `{ value: 5, unit: SizeUnits.MEGABYTE }` | Largest decoded request message (`1` to `4,294,967,295` bytes) |
| `module` | `IConnectRPCModule` | none (loaded from project) | Peers for a [compiled binary](#pass-the-peers-to-a-compiled-binary) |
| `native` | `{ use: false }` \| `{ use: true, ... }` | off | Enables the [native gRPC port](/guides/core-concepts/grpc/ports) |

## Native port options

| Option | Type | Default | Allowed values |
|---|---|---|---|
| `native.use` | `boolean` | `false` | Boolean only; `true` opens the port |
| `native.port` | `number` | required (`use: true`) | Integer `0` to `65535`; `0` picks a free port |
| `native.host` | `string` | `'127.0.0.1'` | Empty string falls back to `'127.0.0.1'` |
| `native.tls` | `{ use: false }` \| `{ use: true, key, cert }` | `{ use: false }` | Clear-text h2c by default; PEM `string \| Buffer` required when `use: true` |
| `native.shutdownTimeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | Positive duration up to `2,147,483,647` ms ([native port only](/guides/core-concepts/grpc/shutdown)) |
| `native.limits.concurrentStreams` | `number` | `100` | Integer `1` to `4,294,967,295` per connection |

Out-of-range values, or non-boolean `native.use` / `native.tls.use`, stop boot.

## Application settings affecting gRPC

| Config | Type | Default | Effect on gRPC |
|---|---|---|---|
| `transports` | `TControllerTransport[]` | `['rest']` | Include `ControllerTransports.GRPC` to mount gRPC controllers |
| `path.base` | `string` | required | URL prefix on the application port |
| `server.idleTimeout` | `IDuration` | `{ value: 10, unit: DurationUnits.SECOND }` | [Idle timeout](/guides/core-concepts/grpc/deadlines-and-timeouts#idle-timeout) on both ports; Bun caps at `255` s; `0` disables |
| `server.maxRequestBodySize` | `ISize` | 128 MiB (Bun) | Whole-request cap on the application port (including client streams) |
| `server.shutdownTimeout` | `IDuration` | `{ value: 15, unit: DurationUnits.SECOND }` | Application-port drain window (connections cut at 16 s default) |
| `middlewares.bodyLimit` | `IBodyLimitOptions` | 5 MiB | Skipped on RPC routes |

On `@controller`, `GRPCComponent` requires `path`, `transport: ControllerTransports.GRPC`, and `service` (omitting `service` skips the controller with a warning; see the [gRPC controllers reference](/references/base/grpc-controllers)).

## gRPC message size limit

`limits.maxMessageSize` bounds each decoded request message on both ports and answers `resource_exhausted` when exceeded.

RPC routes mark themselves with `BodyLimits.stream()`, so `middlewares.bodyLimit` skips them and the request logger neither reads nor logs RPC bodies. Custom middleware reading an RPC body is bounded only by `server.maxRequestBodySize`, and any custom route mounted at the exact same path as an RPC also skips `middlewares.bodyLimit`.

## Limits IGNIS does not set

| Not enforced / not provided | Implication |
|---|---|
| Total stream size (native port) | Only per-message size is bounded |
| Open connection cap | Unlimited connections |
| Server-side RPC deadline | Only client [deadlines](/guides/core-concepts/grpc/deadlines-and-timeouts) bound duration |
| Request compression | Encodings other than `identity` answer `unimplemented` |
| Reflection and health service | Not served |
| Application-port TLS and mTLS | Terminate TLS at a proxy; mTLS is not supported |

## Pass the peers to a compiled binary

A `bun build --compile` binary has no `node_modules`. Import peers statically and pass `module` (or register with `Modular.register`):

```typescript
import * as connect from '@connectrpc/connect';
import * as node from '@connectrpc/connect-node'; // native port only
import * as protocol from '@connectrpc/connect/protocol';
import { GRPCBindingKeys } from '@venizia/ignis/grpc';

this.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
  module: { connect, protocol, node },
});
```
