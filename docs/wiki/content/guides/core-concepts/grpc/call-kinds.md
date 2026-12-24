---
title: gRPC call kinds and streaming
description: Write unary, server-stream, client-stream, and bidi handlers in an IGNIS gRPC controller
---

# gRPC call kinds and streaming

Which decorator and return shape does each `.proto` RPC kind require? Think of unary as a single letter and streams as an open phone line in one or both directions.

| Kind | `.proto` | Decorator | Handler | App port | Native port |
|---|---|---|---|---|---|
| Unary | `rpc A(Req) returns (Res)` | `@unary` | Returns one message | Yes | Yes |
| Server stream | `returns (stream Res)` | `@serverStream` | Async generator | Yes | Yes |
| Client stream | `rpc A(stream Req)` | `@clientStream` | Reads `request`, returns one | Yes | Yes |
| Bidi stream | Both `stream` | `@bidiStream` | Reads `request`, yields | No (HTTP 505) | Yes |

Declare only the `{ request, context, rpc }` fields you read. Boot fails if a method name is missing from the descriptor or its decorator disagrees with the `.proto`. Unimplemented `.proto` methods are allowed and answer `unimplemented`.

## Handlers in one controller

Returning a non-iterable from `@serverStream` or `@bidiStream` fails with `internal`; throwing after yielding ends the stream with that [gRPC code](/guides/core-concepts/grpc/errors). Streams cap each message at `limits.maxMessageSize` (5 MiB default), not total message count, so bound memory yourself. Bidi needs the [native gRPC port](/guides/core-concepts/grpc/ports#turn-on-the-native-grpc-port).

This controller extends the service of [Build a gRPC service](/guides/core-concepts/grpc/build-a-service). Add two RPCs to its `.proto` and generate again:

```protobuf
rpc Collect(stream SayHelloRequest) returns (SayHelloResponse);
rpc Chat(stream SayHelloRequest) returns (stream SayHelloResponse);
```

```typescript
import { create } from '@bufbuild/protobuf';
import type { HandlerContext } from '@connectrpc/connect';
import {
  BaseGRPCController,
  bidiStream,
  clientStream,
  controller,
  ControllerTransports,
  serverStream,
  unary,
} from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import {
  CountDownResponseSchema,
  GreeterService as GreeterDefinition,
  SayHelloResponseSchema,
  type CountDownRequest,
  type SayHelloRequest,
} from './generated/greeter/v1/greeter_pb';

const MAX_NAMES = 1_000;

@controller({ path: '/grpc', transport: ControllerTransports.GRPC, service: GreeterDefinition })
export class GreeterController extends BaseGRPCController {
  constructor() {
    super({ scope: GreeterController.name });
  }

  override binding(): void {}

  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest; rpc: HandlerContext }) {
    opts.rpc.responseHeader.set('x-greeter', 'v2');
    opts.rpc.responseTrailer.set('x-cost', '3');

    return create(SayHelloResponseSchema, { message: `Hello, ${opts.request.name}!` });
  }

  @serverStream({ configs: { name: 'countDown' } })
  async *countDown(opts: { request: CountDownRequest; rpc: HandlerContext }) {
    for (let value = opts.request.from; value > 0; value -= 1) {
      opts.rpc.signal.throwIfAborted();

      yield create(CountDownResponseSchema, { value });
    }
  }

  @clientStream({ configs: { name: 'collect' } })
  async collect(opts: { request: AsyncIterable<SayHelloRequest> }) {
    const names: string[] = [];

    for await (const message of opts.request) {
      if (names.length >= MAX_NAMES) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_4.BadRequest,
          message: 'Too many messages in stream',
        });
      }

      names.push(message.name);
    }

    return create(SayHelloResponseSchema, { message: names.join(', ') });
  }

  @bidiStream({ configs: { name: 'chat' } })
  async *chat(opts: { request: AsyncIterable<SayHelloRequest> }) {
    for await (const message of opts.request) {
      yield create(SayHelloResponseSchema, { message: `Hello, ${message.name}` });
    }
  }
}
```

> [!WARNING] Public streams keep the idle timeout
> None of these methods sets `authenticate`, so each is public and subject to the 10-second `server.idleTimeout`. Authenticate long-lived streams or raise [`server.idleTimeout`](/guides/core-concepts/grpc/deadlines-and-timeouts#idle-timeout).

## When a streaming client disconnects

On disconnect, deadline expiry, or [shutdown timeout](/guides/core-concepts/grpc/shutdown#what-ends-by-itself-at-shutdown):

- `rpc.signal` aborts.
- Client or bidi `opts.request` reads reject with a `ConnectError`.
- Server-stream and bidi generators close (`return()`), running `finally` once unblocked.
- A slow reader pauses the generator through backpressure until it resumes or disconnects.

External waits (queues, database calls, event subscriptions) are not cancelled automatically; forward `opts.rpc.signal`:

```typescript
@serverStream({ configs: { name: 'watch' } })
async *watch(opts: { request: WatchRequest; rpc: HandlerContext }) {
  for await (const event of this.eventService.watch({ signal: opts.rpc.signal })) {
    yield create(WatchResponseSchema, event);
  }
}
```
