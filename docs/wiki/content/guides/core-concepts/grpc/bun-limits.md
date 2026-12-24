---
title: Bun limits for gRPC
description: Bun runtime behaviors that affect gRPC streams and HTTP/2 in IGNIS
---

# Bun limits for gRPC

Why might a healthy public server stream disconnect after a few seconds on the application port? The application port runs on `Bun.serve` (Bun 1.5 or later required), which enforces runtime constraints below your handlers.

| Bun limit | Mitigation |
|---|---|
| Quiet or short-idle public server streams are cut | [Raise `idleTimeout` or authenticate](#quiet-server-streams-are-cut) |
| No HTTP/2 or response trailers (no native gRPC or bidi) | Use the [native gRPC port](/guides/core-concepts/grpc/ports) |
| `idleTimeout` capped at `255` s | Authenticate long-quiet calls (or set `0` to disable) |
| Request body capped at `maxRequestBodySize` (128 MiB default) | Raise `server.maxRequestBodySize` or split uploads |
| `stop()` cannot cancel one HTTP request alone | Pass `rpc.signal` ([shutdown limit](/guides/core-concepts/grpc/shutdown#the-limit-of-the-application-port)) |

## Quiet server streams are cut

On the application port, `Bun.serve`'s `idleTimeout` checks idleness on a coarse timer (every few seconds) and can cut **public** server streams even while they send:

| `server.idleTimeout` | Public server stream |
|---|---|
| `1` to `4` seconds | Cut after about 4 seconds, even while sending |
| `5` seconds or more, quiet gaps well under timeout | Runs normally |
| Quiet gap within ~4 seconds of timeout, or longer | Can be cut |

For a public server stream, either:

- Set `server.idleTimeout` to at least **5 seconds** and more than **4 seconds above** your longest quiet gap (with the default of 10 s, keep gaps under 6 s).
- Add [authentication](/guides/core-concepts/grpc/authentication), which lifts the idle timeout for the call.

```typescript
import { DurationUnits } from '@venizia/ignis-helpers';

// application config: for an 8 s longest quiet gap, set 13 s or more
const server = { idleTimeout: { value: 20, unit: DurationUnits.SECOND } };
```

The native gRPC port (`node:http2`) is unaffected by the 1 to 4 second cut while sending.

## Native gRPC on Bun's `node:http2`

The native port uses Bun's `node:http2` implementation, which is younger than Node's. Load-test your concurrency and streaming patterns before putting heavy traffic on it.
