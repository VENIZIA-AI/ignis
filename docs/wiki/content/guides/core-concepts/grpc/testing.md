---
title: Test a gRPC service
description: Boot an IGNIS app on ephemeral ports and test Connect and native gRPC calls end-to-end
---

# Test a gRPC service

How do you test gRPC controllers without mocking serialization or auth middleware? Boot your real `Application` on `port: 0`, call it with a ConnectRPC client, and stop it in `afterAll`.

```typescript
// src/__tests__/greeter.test.ts
import { createClient } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-node';
import { ControllerTransports } from '@venizia/ignis';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Application } from '../application';
import { GreeterService } from '../generated/greeter/v1/greeter_pb';

const application = new Application({
  scope: 'Application',
  config: {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/api', isStrict: false },
    transports: [ControllerTransports.REST, ControllerTransports.GRPC],
  },
});

beforeAll(async () => {
  application.init();
  await application.start();
});

afterAll(async () => {
  await application.stop();
});

describe('GreeterService', () => {
  test('says hello', async () => {
    const transport = createConnectTransport({
      baseUrl: `http://127.0.0.1:${application.getServerPort()}/api/grpc`,
      httpVersion: '1.1',
    });

    const answer = await createClient(GreeterService, transport).sayHello({ name: 'Ada' });

    expect(answer.message).toBe('Hello, Ada!');
  });
});
```

Run `bun test`.

## Call the native gRPC port in a test

Bind `native: { use: true, port: 0 }` in `GRPCBindingKeys.GRPC_COMPONENT_OPTIONS`, then read the bound port from `GRPCBindingKeys.GRPC_NATIVE_LISTENER`:

```typescript
import { createGrpcTransport } from '@connectrpc/connect-node';
import { getError } from '@venizia/ignis-helpers';
import { GRPCBindingKeys } from '@venizia/ignis/grpc';

const listener = application.get({ key: GRPCBindingKeys.GRPC_NATIVE_LISTENER });
const address = listener.getAddress();

if (!address) {
  throw getError({ message: 'The native gRPC port is not listening' });
}

const transport = createGrpcTransport({ baseUrl: `http://${address.host}:${address.port}` });
```

## Assert a gRPC error code

```typescript
import { Code, ConnectError } from '@connectrpc/connect';
import { expect } from 'bun:test';

// Client sends no Authorization header
const [outcome] = await Promise.allSettled([client.getNote({ id: 'note-1' })]);

expect(outcome.status).toBe('rejected');

if (outcome.status === 'rejected') {
  expect(ConnectError.from(outcome.reason).code).toBe(Code.Unauthenticated);
}
```

For socketless boot verification, use [`ApplicationBootAssertion`](/guides/tutorials/testing#prove-the-application-boots). A full multi-protocol test suite lives in [`examples/grpc-test`](https://github.com/VENIZIA-AI/ignis/tree/develop/examples/grpc-test).
