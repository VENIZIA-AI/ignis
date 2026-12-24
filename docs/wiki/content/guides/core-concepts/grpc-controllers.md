---
title: gRPC controllers
description: Serve Protobuf services from IGNIS with ConnectRPC - overview, setup, and guide index
---

# gRPC controllers

Need Protobuf RPCs beside your REST API without running a second server? A gRPC controller shares the same DI container, `authenticate` and `authorize` gates, and lifecycle as a REST controller while speaking Connect, gRPC-Web, and native gRPC through [ConnectRPC](https://connectrpc.com/).

```typescript
import { create } from '@bufbuild/protobuf';
import { BaseGRPCController, controller, ControllerTransports, unary } from '@venizia/ignis';
import {
  GreeterService as GreeterDefinition,
  SayHelloResponseSchema,
  type SayHelloRequest,
} from './generated/greeter/v1/greeter_pb';

@controller({ path: '/grpc', transport: ControllerTransports.GRPC, service: GreeterDefinition })
export class GreeterController extends BaseGRPCController {
  constructor() {
    super({ scope: GreeterController.name });
  }

  override binding(): void {}

  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest }) {
    return create(SayHelloResponseSchema, { message: `Hello, ${opts.request.name}!` });
  }
}
```

> [!WARNING] Open defaults on this example
> RPCs without `authenticate` are public, served over plain HTTP (no TLS), and subject to the 10-second `server.idleTimeout` (max 255 seconds on Bun; `0` disables it). Add [authentication](/guides/core-concepts/grpc/authentication) before exposing real data.

New here? Follow [Build a gRPC service](/guides/core-concepts/grpc/build-a-service) from `.proto` to first call.

## Enable the gRPC transport

IGNIS requires Bun 1.5 or later. Install `@connectrpc/connect` (`^2.2.0`) and `@bufbuild/protobuf`, then add `ControllerTransports.GRPC` to `transports` (default is REST only):

```bash
bun add @connectrpc/connect @bufbuild/protobuf
```

```typescript
import { ControllerTransports } from '@venizia/ignis';

const config = {
  path: { base: '/api', isStrict: false },
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};
```

A gRPC controller registered while `ControllerTransports.GRPC` is off logs an error at startup and serves no routes.

## Decorators and handlers

Decorate methods with `@unary`, `@serverStream`, `@clientStream`, `@bidiStream`, or `@rpc`. Set `configs.name` to the generated camelCase name (`sayHello` for `rpc SayHello`), and add `authenticate` or `authorize` as needed. Every handler receives `{ request, context, rpc }` and constructs replies with `create(ResponseSchema, fields)` from `@bufbuild/protobuf`.

To register RPCs programmatically inside `binding()` with `defineRoute` or `bindRoute`, or to inspect every type and `rpc` member, see the [gRPC controllers reference](/references/base/grpc-controllers).

## Differences from REST controllers

| Aspect | REST | gRPC |
|---|---|---|
| Base class | `BaseRESTController` | `BaseGRPCController` |
| Route key | Path and HTTP verb | Generated RPC name |
| Handler | `(context) => Response` | `({ request, context, rpc }) => message` |
| Schema | Zod and OpenAPI | Protobuf |
| `binding()` | Optional | Required (may be empty) |
| Body limit | `middlewares.bodyLimit` | [`limits.maxMessageSize`](/guides/core-concepts/grpc/configuration#grpc-message-size-limit) |

## gRPC guides

| Guide | Answers |
|---|---|
| [Build a gRPC service](/guides/core-concepts/grpc/build-a-service) | `.proto` to first call |
| [Ports and protocols](/guides/core-concepts/grpc/ports) | Application port vs native HTTP/2 port |
| [Call kinds and streaming](/guides/core-concepts/grpc/call-kinds) | Unary, server, client, and bidi handlers |
| [Authentication and authorization](/guides/core-concepts/grpc/authentication) | Protect RPCs and send tokens |
| [Configuration and limits](/guides/core-concepts/grpc/configuration) | Options, ranges, and size limits |
| [TLS](/guides/core-concepts/grpc/tls) | Native port certificates and h2c |
| [Errors and status codes](/guides/core-concepts/grpc/errors) | How thrown errors map to gRPC codes |
| [Deadlines and timeouts](/guides/core-concepts/grpc/deadlines-and-timeouts) | Deadlines, cancellation, and idle timeout |
| [Shutdown](/guides/core-concepts/grpc/shutdown) | Draining calls at stop |
| [Bun limits](/guides/core-concepts/grpc/bun-limits) | Quiet public streams and runtime caps |
| [Testing](/guides/core-concepts/grpc/testing) | End-to-end tests on both ports |
| [Troubleshooting](/guides/core-concepts/grpc/troubleshooting) | Symptom, cause, and fix |

## See also

- [gRPC controllers reference](/references/base/grpc-controllers)
- [REST controllers](/guides/core-concepts/rest-controllers)
- [Dependency injection](/guides/core-concepts/dependency-injection)
