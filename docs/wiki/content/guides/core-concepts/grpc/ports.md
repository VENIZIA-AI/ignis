---
title: gRPC ports and protocols
description: Choose between the application port (Connect, gRPC-Web) and the native HTTP/2 gRPC port
---

# gRPC ports and protocols

Why can one set of gRPC controllers listen on two ports? `Bun.serve` runs HTTP/1.1 and sends no HTTP/2 response trailers, which native gRPC requires. The application port serves Connect and gRPC-Web beside REST; an optional `node:http2` port serves native gRPC.

| Aspect | Application port | Native gRPC port |
|---|---|---|
| Default | On | Off |
| Server | `Bun.serve` (with REST) | `node:http2` listener |
| Protocols | Connect, gRPC-Web | Native gRPC only |
| HTTP version | 1.1 | 2 |
| Path | `{base}{controller path}/pkg.Service/Method` | `/pkg.Service/Method` |
| Call kinds | Unary, server stream, client stream | All four (bidi included) |
| Clients | Browsers, `curl` (JSON unary), Connect clients | `@grpc/grpc-js`, `grpcurl`, Go/Java/etc., bidi clients |
| TLS | Reverse proxy | [`native.tls`](/guides/core-concepts/grpc/tls) |

Browsers cannot stream request bodies over HTTP/1.1, so browser callers only use unary and server-streaming RPCs.

## Connect and gRPC-Web clients on the application port

Point `@connectrpc/connect-web` at the URL up to the controller path (`bun add @connectrpc/connect-web`):

```typescript
import { createClient } from '@connectrpc/connect';
import { createConnectTransport, createGrpcWebTransport } from '@connectrpc/connect-web';
import { GreeterService } from './generated/greeter/v1/greeter_pb';

const baseUrl = 'http://127.0.0.1:3000/api/grpc';

const connectClient = createClient(GreeterService, createConnectTransport({ baseUrl }));
const grpcWebClient = createClient(GreeterService, createGrpcWebTransport({ baseUrl }));
```

For cross-origin browser calls, configure `middlewares.cors` in the [application config](/references/base/middlewares); IGNIS answers preflight requests for RPC routes automatically.

## Turn on the native gRPC port

Install `@connectrpc/connect-node` (`^2.2.0`) and bind `native` in `preConfigure()`:

```typescript
import { GRPCBindingKeys } from '@venizia/ignis/grpc';

// inside preConfigure()
this.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
  native: { use: true, port: 50051 },
});
```

> [!WARNING] Clear-text loopback by default
> Omitting `host` and `tls` binds `127.0.0.1` in clear text (`tls: { use: false }`), with `concurrentStreams: 100` and `shutdownTimeout` of 10 seconds. For remote traffic, set `host` and configure [TLS](/guides/core-concepts/grpc/tls) or front it with a TLS proxy. See [Configuration](/guides/core-concepts/grpc/configuration) for every option.

## Call the native gRPC port

Clients call `/pkg.Service/Method` without base or controller prefixes:

```typescript
import { createClient } from '@connectrpc/connect';
import { createGrpcTransport } from '@connectrpc/connect-node';
import { GreeterService } from './generated/greeter/v1/greeter_pb';

const client = createClient(
  GreeterService,
  createGrpcTransport({ baseUrl: 'http://127.0.0.1:50051' }),
);
```

IGNIS serves no reflection or health service, so pass the `.proto` to `grpcurl`:

```bash
grpcurl -plaintext -import-path proto -proto greeter/v1/greeter.proto \
  -d '{"name":"Ada"}' 127.0.0.1:50051 greeter.v1.GreeterService/SayHello
```

## Native port rules

- **RPC `POST` paths only:** REST routes and non-`POST` requests return `unimplemented`.
- **One owner per path:** Mounting two controllers for the same `/pkg.Service/Method` fails boot.
- **Global middleware:** Receives headers only; cannot read request bodies or edit responses after `next()`. Early answers become [mapped gRPC errors](/guides/core-concepts/grpc/errors#when-a-middleware-answers-before-the-rpc) keeping headers.
- **Client IP and `port: 0`:** `getConnInfo` from `@hono/bun` returns the peer IP; read an ephemeral port via [`getAddress()`](/guides/core-concepts/grpc/testing#call-the-native-grpc-port-in-a-test).
