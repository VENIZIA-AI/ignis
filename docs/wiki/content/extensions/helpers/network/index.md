---
title: Network
description: HTTP request clients, TCP/TLS socket clients and servers, and a UDP client, all built on scoped logging with automatic secret redaction
difficulty: intermediate
---

# Network

Network helpers give you HTTP request clients (fetch or Axios), symmetric TCP/TLS socket client-server pairs, and a UDP client. All three share the same options-object construction and scoped logging as the rest of the framework.

## In one example

Extend `NativeFetchNetworkRequest` to build a typed HTTP client backed by native `fetch` - no extra dependency required.

```typescript
import { NativeFetchNetworkRequest } from '@venizia/ignis-helpers';

class GitHubApi extends NativeFetchNetworkRequest {
  constructor() {
    super({
      name: 'GitHubApi',
      networkOptions: { baseURL: 'https://api.github.com' },
    });
  }

  async getUser(username: string) {
    const url = this.getRequestURL({ paths: ['users', username] });
    const response = await this.getNetworkService().get({ url });
    return response.json();
  }
}
```

`getRequestURL()` joins the constructor's `baseURL` with the path segments and refuses a path that is a dot segment, or carries a backslash or a control character. `getNetworkService()` returns the underlying fetcher, which exposes `send()` plus `get`/`post`/`put`/`patch`/`delete`/`query` shortcuts. A status outside 2xx throws a `URLFetchError`; pass a zod `schema` to get `{ data, status, headers, response }` with a typed `data`.

## How it works

- **HTTP is two layers.** `BaseNetworkRequest` holds the base URL and delegates every call to an `IFetchable` fetcher. You extend one of two concrete clients:

  | Client | Wraps | Import from |
  |---|---|---|
  | `NativeFetchNetworkRequest` | native `fetch` | root barrel |
  | `AxiosNetworkRequest` | Axios | `@venizia/ignis-helpers/axios` sub-path |

- **`axios` is optional.** It is an optional peer dependency. `AxiosNetworkRequest` is exported only from the `/axios` sub-path, never from the root barrel.
- **TCP and TLS share one hierarchy.** `BaseNetworkTCPServer`/`BaseNetworkTCPClient` are abstract classes. Each takes a create-function matching its transport, and each concrete pair only pre-wires that function:

  | Transport | Server class | Client class | Builtin module |
  |---|---|---|---|
  | Plain TCP | `NetworkTCPServer` | `NetworkTCPClient` | `net` |
  | TLS | `NetworkTLSTCPServer` | `NetworkTLSTCPClient` | `tls` |

  Constructor options and every method are otherwise identical between the plain and encrypted variants.

- **Servers track per-client authentication state.** `unauthorized` → `authenticating` → `authenticated`.
- **Clients auto-reconnect on a fixed delay.** 5 seconds between attempts, up to `maxRetry` attempts, when `reconnect: true`. See the [Full reference](/extensions/helpers/network/api) for the `maxRetry: -1` edge case.
- **UDP has no client/server split.** `NetworkUdpClient` is a single class wrapping `node:dgram` in UDP4 mode. It supports optional multicast group joining via `onBind`.
- **Every class extends `BaseHelper`.** `this.logger.for('methodName')` scoped logging is available throughout.

**HTTP method case**

| Layer | Case | Why |
|-------|------|-----|
| `HTTP.Methods.GET`/`.POST`/`.QUERY`/... tokens | always lowercase | Required by `@hono/zod-openapi` route definitions |
| Wire dispatch | uppercased right before send | A lowercase `patch` or `query` would go out unchanged on a transport that does not normalize it |

## Common tasks

### Use Axios instead of fetch

Import from the `/axios` sub-path - never from the root barrel, since `axios` is an optional peer dependency.

```typescript
import { AxiosNetworkRequest } from '@venizia/ignis-helpers/axios';

class PaymentGateway extends AxiosNetworkRequest {
  constructor() {
    super({
      name: 'PaymentGateway',
      networkOptions: {
        baseURL: 'https://api.payments.com',
        timeout: { value: 30, unit: 'second' },
        headers: { 'X-API-Key': process.env.PAYMENT_API_KEY },
      },
    });
  }
}
```

`AxiosNetworkRequest` applies these defaults - override any of them in `networkOptions`:

| Setting | Default |
|---|---|
| `content-type` header | `application/json; charset=utf-8` |
| `withCredentials` | `true` |
| `timeout` | `{ value: 1, unit: 'minute' }` |

### Log a request

Pass a logger as the second argument to `send()` or any shortcut method - typically `this.logger` from a `BaseHelper` subclass. The fetcher then writes one `debug` line: the url, the timeout, the method, the header names and the body's size. No header value is written. IGNIS's log formatter masks a credential in the url; a logger of your own receives the url whole. Without a logger argument, nothing is logged.

```typescript
async charge(amount: number, currency: string) {
  const url = this.getRequestURL({ paths: ['v1', 'charges'] });
  const response = await this.getNetworkService().post(
    { url, body: { amount, currency } },
    this.logger,
  );
  return response.data;
}
```

### Validate, retry and hook every call

Both fetchers share one pipeline. A schema types the body, `retry` turns retrying on, and `hooks` run around every attempt.

```typescript
import { NativeFetcher } from '@venizia/ignis-helpers';
import { z } from 'zod';

const fetcher = new NativeFetcher({
  name: 'catalog',
  defaults: { timeout: { value: 5, unit: 'second' }, headers: { 'x-app': 'shop' }, retry: { maxAttempts: 3 } },
  hooks: { onError: ({ error }) => console.error(error) },
});

const { data } = await fetcher.get({
  url: 'https://catalog.example.com/items/7',
  schema: z.object({ id: z.number(), name: z.string() }),
});
```

- A status outside 2xx throws a `URLFetchError`. `acceptStatus` is the opt-out: a list of statuses that add to 2xx, or a function.
- A body that does not fit the schema throws a `FetchSchemaError` (502) that names paths, never values.
- A 5xx, a 429, a timeout and a network error are retried; a `Retry-After` is honoured.
- For a url a user supplied, add `guardEngine: URLGuard` and a per-call `guard`: see [URL Safety](/extensions/helpers/network/api#url-safety).

### Open a TCP connection

```typescript
import { NetworkTCPClient, NetworkTCPServer } from '@venizia/ignis-helpers';

const server = new NetworkTCPServer({
  identifier: 'echo-server',
  serverOptions: {},
  listenOptions: { port: 9000, host: '0.0.0.0' },
  authenticateOptions: { required: false },
  onClientData: ({ id, data }) => server.emit({ clientId: id, payload: data }),
});

const client = new NetworkTCPClient({
  identifier: 'echo-client',
  options: { host: 'localhost', port: 9000 },
  reconnect: true,
  maxRetry: 5,
  onData: ({ message }) => console.log('Echo:', message),
});

client.connect({ resetReconnectCounter: true });
client.emit({ payload: 'Hello, Server!' });
```

`NetworkTLSTCPServer`/`NetworkTLSTCPClient` use the identical API. Pass certificates in `serverOptions`/`options`, typed `TlsOptions`/`ConnectionOptions` from `node:tls`.

### Require TCP client authentication

Set `authenticateOptions.required: true` with a positive `duration` (an `IDuration`). The constructor throws if `duration` is missing, zero or negative. Clients that never call `doAuthenticate()` within that window are disconnected automatically.

```typescript
const server = new NetworkTCPServer({
  identifier: 'auth-server',
  serverOptions: {},
  listenOptions: { port: 9000, host: '0.0.0.0' },
  authenticateOptions: { required: true, duration: { value: 5, unit: 'second' } },
  onClientData: ({ id, data }) => {
    if (data.toString() === 'secret-token') {
      server.doAuthenticate({ id, state: 'authenticated' });
    }
  },
});
```

### Send a UDP datagram

```typescript
import { NetworkUdpClient } from '@venizia/ignis-helpers';

const udpClient = NetworkUdpClient.newInstance({
  identifier: 'my-udp-client',
  port: 8081,
  host: '0.0.0.0',
  onData: ({ message, remoteInfo }) => {
    console.log(`From ${remoteInfo.address}:${remoteInfo.port}:`, message.toString());
  },
});

udpClient.connect();
udpClient.getClient()?.send('Hello', 5001, '239.1.2.3');
```

## See also

- [Full reference](/extensions/helpers/network/api) - every class, method signature, and type in the module
- [Redis helper](/extensions/helpers/redis/) - another `BaseHelper`-based connection helper with the same scoped-logging conventions

**Files:**

- [`packages/helpers/src/modules/network/http-request/base-network-request.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/base-network-request.ts) - `BaseNetworkRequest`
- [`packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts) - `NativeFetcher`, `NativeFetchNetworkRequest`
- [`packages/helpers/src/modules/network/http-request/fetcher/axios-fetcher.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/http-request/fetcher/axios-fetcher.ts) - `AxiosFetcher`, `AxiosNetworkRequest` (sub-path export)
- [`packages/helpers/src/modules/network/tcp-socket/base-tcp-server.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/base-tcp-server.ts) - `BaseNetworkTCPServer`
- [`packages/helpers/src/modules/network/tcp-socket/base-tcp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/tcp-socket/base-tcp-client.ts) - `BaseNetworkTCPClient`
- [`packages/helpers/src/modules/network/udp-socket/network-udp-client.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/network/udp-socket/network-udp-client.ts) - `NetworkUdpClient`
