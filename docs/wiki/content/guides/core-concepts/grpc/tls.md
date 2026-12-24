---
title: Native gRPC port TLS
description: Configure TLS or clear-text h2c on the native gRPC port
---

# Native gRPC port TLS

Need encrypted HTTP/2 directly on the native gRPC port? Pass a PEM key and certificate under `native.tls`:

```typescript
import { readFileSync } from 'node:fs';
import { GRPCBindingKeys } from '@venizia/ignis/grpc';

// inside preConfigure()
this.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
  native: {
    use: true,
    port: 50051,
    host: '0.0.0.0',
    tls: {
      use: true,
      key: readFileSync('./certs/server.key'),
      cert: readFileSync('./certs/server.crt'),
    },
  },
});
```

> [!WARNING] Clear text by default and no mTLS
> Omitting `native.tls` or passing `{ use: false }` serves clear-text HTTP/2 (h2c). Binding h2c on a non-loopback host logs one info line expecting a mesh or TLS proxy in front. Client certificates (mTLS) are not supported.

Key and certificate are read once at startup (restart to rotate), and TLS disables HTTP/1.1 fallback (`allowHTTP1: false`). IGNIS passes no TLS option to `Bun.serve`, so terminate TLS for the application port at a reverse proxy.

## Local development certificate

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
  -keyout certs/server.key -out certs/server.crt \
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

## Connect a client over TLS

```typescript
import { readFileSync } from 'node:fs';
import { createGrpcTransport } from '@connectrpc/connect-node';

const transport = createGrpcTransport({
  baseUrl: 'https://localhost:50051',
  nodeOptions: { ca: readFileSync('./certs/server.crt') },
});
```

```bash
grpcurl -cacert certs/server.crt -import-path proto -proto greeter/v1/greeter.proto \
  -d '{"name":"Ada"}' localhost:50051 greeter.v1.GreeterService/SayHello
```
