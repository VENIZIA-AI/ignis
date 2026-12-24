---
title: Build a gRPC service
description: Go from a .proto file to a working unary and server-streaming gRPC service in IGNIS
---

# Build a gRPC service

How do you add a Protobuf service to an IGNIS app and make your first typed call? Define a `.proto` contract, generate TypeScript descriptors, wire one controller, and enable the gRPC transport.

Start from a working IGNIS app ([5-minute quickstart](/guides/get-started/5-minute-quickstart)) on Bun 1.5 or later.

## 1. Install packages

Install the optional peers `@connectrpc/connect` (`^2.2.0`) and `@connectrpc/connect-node` (`^2.2.0`), plus Protobuf code generation:

```bash
bun add @connectrpc/connect @bufbuild/protobuf
bun add @connectrpc/connect-node # Node clients and native gRPC port
bun add -d @bufbuild/buf @bufbuild/protoc-gen-es
```

## 2. Write the `.proto` file

```protobuf
// proto/greeter/v1/greeter.proto
syntax = "proto3";

package greeter.v1;

service GreeterService {
  rpc SayHello(SayHelloRequest) returns (SayHelloResponse);
  rpc CountDown(CountDownRequest) returns (stream CountDownResponse);
}

message SayHelloRequest {
  string name = 1;
}

message SayHelloResponse {
  string message = 1;
}

message CountDownRequest {
  int32 from = 1;
}

message CountDownResponse {
  int32 value = 1;
}
```

## 3. Generate TypeScript

Add `buf.yaml` and `buf.gen.yaml` at the project root:

```yaml
# buf.yaml
version: v2
modules:
  - path: proto
```

```yaml
# buf.gen.yaml
version: v2
clean: true
plugins:
  - local: protoc-gen-es
    out: src/generated
    opt:
      - target=ts
```

Add `"proto:gen": "buf generate"` to `package.json`, then run `bun run proto:gen` (outputs `src/generated/greeter/v1/greeter_pb.ts`).

## 4. Write the service and controller

Alias the generated `GreeterService` descriptor (`GreeterDefinition`) so it does not collide with your `BaseService` class:

```typescript
// src/greeter.service.ts
import { BaseService } from '@venizia/ignis';

export class GreeterService extends BaseService {
  constructor() {
    super({ scope: GreeterService.name });
  }

  greet(opts: { name: string }): string {
    return `Hello, ${opts.name}!`;
  }
}
```

```typescript
// src/greeter.controller.ts
import { create } from '@bufbuild/protobuf';
import type { HandlerContext } from '@connectrpc/connect';
import {
  BaseGRPCController,
  controller,
  ControllerTransports,
  inject,
  serverStream,
  unary,
} from '@venizia/ignis';
import {
  CountDownResponseSchema,
  GreeterService as GreeterDefinition,
  SayHelloResponseSchema,
  type CountDownRequest,
  type SayHelloRequest,
} from './generated/greeter/v1/greeter_pb';
import { GreeterService } from './greeter.service';

@controller({ path: '/grpc', transport: ControllerTransports.GRPC, service: GreeterDefinition })
export class GreeterController extends BaseGRPCController {
  constructor(@inject({ target: GreeterService }) private readonly greeterService: GreeterService) {
    super({ scope: GreeterController.name });
  }

  override binding(): void {}

  @unary({ configs: { name: 'sayHello' } })
  async sayHello(opts: { request: SayHelloRequest }) {
    const message = this.greeterService.greet({ name: opts.request.name });

    return create(SayHelloResponseSchema, { message });
  }

  @serverStream({ configs: { name: 'countDown' } })
  async *countDown(opts: { request: CountDownRequest; rpc: HandlerContext }) {
    for (let value = opts.request.from; value > 0; value -= 1) {
      opts.rpc.signal.throwIfAborted();

      yield create(CountDownResponseSchema, { value });
    }
  }
}
```

> [!WARNING] Public RPCs with open defaults
> Neither RPC sets `authenticate`, so both are public over plain HTTP (no TLS) and keep the 10-second `server.idleTimeout` (max 255 seconds on Bun; `0` disables it). Add [authentication](/guides/core-concepts/grpc/authentication) before exposing real data.

## 5. Enable gRPC and start

Register both classes in `preConfigure()` and add `ControllerTransports.GRPC` to `transports` (default is REST only):

```typescript
// src/application.ts
import { BaseApplication, type IApplicationInfo } from '@venizia/ignis';
import { GreeterController } from './greeter.controller';
import { GreeterService } from './greeter.service';

export class Application extends BaseApplication {
  override getAppInfo(): IApplicationInfo {
    return { name: 'greeter', version: '1.0.0', description: 'A gRPC service' };
  }

  override staticConfigure(): void {}

  override preConfigure(): void {
    this.service(GreeterService);
    this.controller(GreeterController);
  }

  override postConfigure(): void {}

  override setupMiddlewares(): void {}
}
```

```typescript
// src/index.ts
import { ControllerTransports } from '@venizia/ignis';
import { Application } from './application';

const application = new Application({
  scope: 'Application',
  config: {
    host: '127.0.0.1',
    port: 3000,
    path: { base: '/api', isStrict: false },
    transports: [ControllerTransports.REST, ControllerTransports.GRPC],
  },
});

application.init();
await application.start();
```

Run `bun src/index.ts`.

## 6. Call the service

RPCs on the application port live at `{base path}{controller path}/{package}.{Service}/{Method}`. Call `SayHello` with `curl`:

```bash
curl -X POST http://127.0.0.1:3000/api/grpc/greeter.v1.GreeterService/SayHello \
  -H 'content-type: application/json' -d '{"name":"Ada"}'
# {"message":"Hello, Ada!"}
```

Call unary and streaming methods with a typed client (`bun src/client.ts`):

```typescript
// src/client.ts
import { createClient } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-node';
import { GreeterService } from './generated/greeter/v1/greeter_pb';

const client = createClient(
  GreeterService,
  createConnectTransport({ baseUrl: 'http://127.0.0.1:3000/api/grpc', httpVersion: '1.1' }),
);

const { message } = await client.sayHello({ name: 'Ada' });
console.log(message);

for await (const { value } of client.countDown({ from: 3 })) {
  console.log(value);
}
```

Native gRPC clients (`grpcurl`, `@grpc/grpc-js`) get HTTP `415` on this port; turn on the [native gRPC port](/guides/core-concepts/grpc/ports#turn-on-the-native-grpc-port) for them.

A full app with all four call kinds lives in [`examples/grpc-test`](https://github.com/VENIZIA-AI/ignis/tree/develop/examples/grpc-test).
