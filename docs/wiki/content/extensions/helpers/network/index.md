---
title: Network
description: HTTP clients (native fetch and Axios), SSRF URL guard, TCP/TLS socket servers and clients, and a UDP client.
difficulty: intermediate
---

# Network

Your service calls third-party REST APIs, delivers tenant webhooks, streams TCP frames, or exchanges UDP packets. **How do you wire timeouts, schema validation, SSRF protection, and socket teardown once instead of rebuilding them in every client?**

A shipping desk handles that split for parcels: one counter enforces weight caps, address checks, and tracking labels whether the carrier is a local courier or freight. IGNIS network helpers put one shared pipeline in front of HTTP (`fetch` or Axios) and provide symmetric helpers for TCP/TLS and UDP. Without them, each integration drifts on timeouts, error shapes, secret redaction, and socket cleanup.

## Pick a transport

| Transport | Classes | Import from | Optional peer |
|---|---|---|---|
| HTTP (native `fetch`) | `NativeFetchNetworkRequest`, `NativeFetcher` | `@venizia/ignis-helpers` or `@venizia/ignis-helpers/core` | None |
| HTTP (Axios) | `AxiosNetworkRequest`, `AxiosFetcher` | `@venizia/ignis-helpers/axios` | `axios` (`^1.21.1`) |
| Plain TCP / TLS | `NetworkTCPServer`, `NetworkTCPClient`, `NetworkTLSTCPServer`, `NetworkTLSTCPClient` | `@venizia/ignis-helpers` | None |
| UDP4 | `NetworkUdpClient` | `@venizia/ignis-helpers` | None |

Browser bundles can import the native HTTP layer and `URLPolicy` from `@venizia/ignis-helpers/core`; `URLGuard` and TCP/UDP classes are server-only. See [Imports and browser support](/extensions/helpers/network/api#imports-and-browser-support).

## Send HTTP requests

Extend `NativeFetchNetworkRequest` for an API backed by native `fetch`. Pass a Zod `schema` to parse and type JSON responses, and pass `this.logger` as the second argument when you want debug request logs.

```typescript
import { DurationUnits, NativeFetchNetworkRequest, SizeUnits } from '@venizia/ignis-helpers';
import { z } from 'zod';

const GitHubUserSchema = z.object({ id: z.number(), login: z.string() });

class GitHubApi extends NativeFetchNetworkRequest {
  constructor() {
    super({
      name: 'GitHubApi',
      networkOptions: { baseURL: 'https://api.github.com' },
      defaults: {
        timeout: { value: 5, unit: DurationUnits.SECOND },
        maxSize: { value: 1, unit: SizeUnits.MEGABYTE },
        retry: { maxAttempts: 3 },
      },
    });
  }

  async getUser(opts: { username: string }) {
    const url = this.getRequestURL({ paths: ['users', encodeURIComponent(opts.username)] });
    const parsed = await this.getNetworkService().get(
      { url, schema: GitHubUserSchema },
      this.logger,
    );

    return parsed.data;
  }
}
```

Open defaults to watch on `NativeFetchNetworkRequest` and `NativeFetcher`:

- **No timeout by default.** Set `defaults.timeout` or per-call `timeout` (per attempt), or a stalled upstream holds the request open indefinitely.
- **No response size cap by default.** Set `maxSize` on unguarded calls (guarded calls default to 10 MB).
- **No retries by default.** Enable `retry` explicitly; attach an idempotency key when retrying mutations.
- **SSRF guard is off by default.** Never fetch a user-supplied URL without `guardEngine: URLGuard` and `guard`.
- **Redirects follow automatically by default.** Set `maxRedirects` to cap or stop redirects (`0` throws `URLFetchError` on 3xx).
- **No request logging by default.** Passing a logger writes method, header names (never values), and body size; IGNIS's logger masks URL credentials, whereas a custom logger receives the raw URL.

### Use Axios instead of native fetch

Install `axios` (`^1.21.1`) and import from `@venizia/ignis-helpers/axios` (never the root barrel). Read credentials via `AppEnvs` (`APP_ENV_` prefix).

```typescript
import { AppEnvs, DurationUnits } from '@venizia/ignis-helpers';
import { AxiosNetworkRequest } from '@venizia/ignis-helpers/axios';

class PaymentGateway extends AxiosNetworkRequest {
  constructor() {
    super({
      name: 'PaymentGateway',
      networkOptions: {
        baseURL: 'https://api.payments.com',
        timeout: { value: 30, unit: DurationUnits.SECOND },
        headers: { 'x-api-key': AppEnvs.getRequired('APP_ENV_PAYMENT_API_KEY') },
      },
    });
  }
}
```

`AxiosNetworkRequest` defaults to `withCredentials: true`, `content-type: application/json; charset=utf-8`, and a 1-minute per-attempt `timeout`.

## Guard user-supplied URLs

Any URL from a user or tenant (webhooks, avatars, imports) can target internal services or cloud metadata (`169.254.169.254`). Wire `guardEngine: URLGuard` on the fetcher and pass `guard` in `defaults` or per call.

```typescript
import { DurationUnits, NativeFetcher, SizeUnits, URLGuard } from '@venizia/ignis-helpers';

const webhookFetcher = new NativeFetcher({
  name: 'webhooks',
  guardEngine: URLGuard,
  defaults: {
    guard: { maxRedirects: 0 },
    timeout: { value: 5, unit: DurationUnits.SECOND },
    maxSize: { value: 2, unit: SizeUnits.MEGABYTE },
  },
});

async function deliverWebhook(opts: { targetUrl: string; payload: Record<string, unknown> }) {
  return webhookFetcher.post({ url: opts.targetUrl, body: opts.payload, retry: { maxAttempts: 3 } });
}
```

With `retry`, one webhook can arrive more than once: a receiver may handle it and still time out. Send an id that the receiver can recognise.

Each hop validates scheme (`https:` only by default), rejects URL credentials, resolves DNS once, blocks any non-public IP, and pins the connection to those vetted addresses - closing the DNS rebinding (TOCTOU) gap. See [URL Safety](/extensions/helpers/network/api#url-safety) for trusted origins, redirects, and refusal errors.

## Open TCP or TLS sockets

`NetworkTCPServer` tracks clients by UUID, isolates hook throws, and enforces an optional authentication deadline. `NetworkTCPClient` manages a socket with optional fixed-delay reconnects.

```typescript
import {
  AppEnvs,
  DurationUnits,
  LoggerFactory,
  NetworkTCPClient,
  NetworkTCPServer,
  TCPClientStates,
} from '@venizia/ignis-helpers';
import { timingSafeEqual } from 'node:crypto';

const logger = LoggerFactory.getLogger(['tcp-demo']);
const expectedToken = Buffer.from(AppEnvs.getRequired('APP_ENV_TCP_TOKEN'));

const client = new NetworkTCPClient({
  identifier: 'auth-client',
  options: { host: '127.0.0.1', port: 9000 },
  onData: ({ message }) => {
    logger.for('onData').info('Received: %s', message);
  },
});

const server = new NetworkTCPServer({
  identifier: 'auth-server',
  serverOptions: {},
  listenOptions: { port: 9000, host: '127.0.0.1' },
  authenticateOptions: { required: true, duration: { value: 5, unit: DurationUnits.SECOND } },
  onServerReady: () => {
    client.connect({ resetReconnectCounter: true });
    client.emit({ payload: expectedToken });
  },
  onClientData: ({ id, data }) => {
    // Message framing omitted for brevity; TCP can split tokens across chunks.
    const incoming = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (incoming.length === expectedToken.length && timingSafeEqual(incoming, expectedToken)) {
      server.doAuthenticate({ id, state: TCPClientStates.AUTHENTICATED });
      server.emit({ clientId: id, payload: 'ok\n' });
    }
  },
});
```

Defaults to watch on TCP and TLS sockets:

- **`authenticateOptions.required: false` accepts every client as authenticated.** Set `required: true` with a positive `duration` to disconnect unauthenticated clients automatically.
- **Clients never connect in the constructor.** Call `connect({ resetReconnectCounter })` explicitly.
- **`reconnect` defaults to `false`.** Built-in reconnection runs only inside the default `handleError` handler (5-second fixed delay, `maxRetry` defaults to `5`); passing a custom `onError` skips it.
- **Call `await server.shutdown()` on exit.** It clears timers, destroys client sockets, and closes the listener without hanging.

Use `NetworkTLSTCPServer` and `NetworkTLSTCPClient` with `node:tls` options for encrypted sockets; client TLS keys and passphrases are redacted in internal logs.

## Send UDP datagrams

`NetworkUdpClient` wraps a `node:dgram` `udp4` socket for sending and receiving; join multicast groups in `onBind`.

```typescript
import { NetworkUdpClient } from '@venizia/ignis-helpers';

const udpClient = NetworkUdpClient.newInstance({
  identifier: 'telemetry-udp',
  port: 8081,
  host: '0.0.0.0',
  onData: ({ message, remoteInfo }) => {
    udpClient.logger.for('onData').info('From %s:%d | %s', remoteInfo.address, remoteInfo.port, message.toString());
  },
});

udpClient.connect();
udpClient.getClient()?.send('ping', 5001, '127.0.0.1');
```

`NetworkUdpClient` binds only when `connect()` is called, supports IPv4 (`udp4`) only, and provides no auth or encryption. Port `0` asks the OS for an ephemeral port.

## See also

- [Network reference](/extensions/helpers/network/api) - full options, methods, errors, and URL safety rules
- [Redis helper](/extensions/helpers/redis/) - connection helper using the same `BaseHelper` logging conventions
