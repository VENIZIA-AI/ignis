---
title: gRPC deadlines, cancellation, and idle timeouts
description: Manage client deadlines, cancellation signals, and server idleTimeout on IGNIS gRPC calls
---

# gRPC deadlines, cancellation, and idle timeouts

What stops a slow or abandoned RPC from hanging forever? A client deadline caps total call time, cancellation fires when the caller disconnects, and `server.idleTimeout` closes quiet public calls. IGNIS sets **no default server-side deadline**.

## Client deadlines

Pass `timeoutMs` on the client. For streams, it covers the entire stream lifetime, not individual messages:

```typescript
for await (const message of client.countDown({ from: 10 }, { timeoutMs: 5_000 })) {
  console.log(message.value);
}
```

On the server, `opts.rpc.signal` aborts at the deadline and `opts.rpc.timeoutMs()` returns milliseconds remaining (`undefined` without a deadline). ConnectRPC ends the call's streams automatically, but other async work runs on unless you pass `opts.rpc.signal`:

```typescript
import { create } from '@bufbuild/protobuf';
import type { HandlerContext } from '@connectrpc/connect';
import { unary } from '@venizia/ignis';
import { ReportResponseSchema, type ReportRequest } from './generated/reports/v1/reports_pb';

@unary({ configs: { name: 'getReport' } })
async getReport(opts: { request: ReportRequest; rpc: HandlerContext }) {
  const response = await fetch(this.reportUrl, { signal: opts.rpc.signal });
  opts.rpc.signal.throwIfAborted();

  return create(ReportResponseSchema, { body: await response.text() });
}
```

A handler that stops on an expired deadline answers `deadline_exceeded`.

## Client cancellation

When a caller cancels or disconnects, `opts.rpc.signal` aborts and streaming generators close so `finally` runs:

```typescript
const abort = new AbortController();
const stream = client.countDown({ from: 100 }, { signal: abort.signal });
// later
abort.abort();
```

## Idle timeout

`server.idleTimeout` closes a call that stays silent too long. It defaults to **10 seconds** on both ports (Bun caps the application port at **255 seconds**; `{ value: 0, unit: DurationUnits.SECOND }` disables it).

| Call state | Idle timeout |
|---|---|
| Passed `authenticate` or `authorize` (including `Authentication.SKIP_AUTHENTICATION`) | Lifted while running |
| Refused, authenticating, or public (no `authenticate` and no `authorize`) | Kept |

> [!WARNING] Lifted calls have no server-side timeout
> Once auth lifts the idle timeout, only the client's deadline, disconnect, or your handler ends the call. Always send `timeoutMs` from clients and forward `opts.rpc.signal` to slow work.

On the application port, IGNIS restores `server.idleTimeout` on the HTTP/1.1 keep-alive socket when the call ends, so a slow client reading a large unary tail can still hit it. On the native port, each RPC runs on its own HTTP/2 stream that closes when the call ends.

## Quiet public calls and streams

Prefer `authenticate` for long-lived streams. For a quiet public unary call or public stream, raise `server.idleTimeout`:

- **Native port:** above the longest quiet gap.
- **Application port:** at least 5 seconds **and** more than 4 seconds above the longest quiet gap ([Bun limits](/guides/core-concepts/grpc/bun-limits#quiet-server-streams-are-cut)).

```typescript
import { DurationUnits } from '@venizia/ignis-helpers';

// application config: supports public streams with quiet gaps well under 56 s
const server = { idleTimeout: { value: 60, unit: DurationUnits.SECOND } };
```

For in-flight call timeouts during stop, see [gRPC graceful shutdown](/guides/core-concepts/grpc/shutdown).
