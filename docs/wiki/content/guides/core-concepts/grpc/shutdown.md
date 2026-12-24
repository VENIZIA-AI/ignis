---
title: gRPC graceful shutdown
description: How application.stop() drains and aborts in-flight gRPC calls on both ports
---

# gRPC graceful shutdown

What happens to active RPCs when a deployment sends `SIGTERM`? `application.stop()` stops accepting new traffic, drains in-flight calls up to each port's shutdown timeout, aborts remaining `rpc.signal` instances, and closes datasources last. Install shutdown signal handlers right after `start()`:

```typescript
await application.start();
application.installShutdownSignals();
```

| Setting | Default | Meaning |
|---|---|---|
| `server.shutdownTimeout` | `{ value: 15, unit: DurationUnits.SECOND }` | Application-port drain window; connections cut 1 s later (`16` s default) |
| `native.shutdownTimeout` | `{ value: 10, unit: DurationUnits.SECOND }` | Native gRPC port drain window |
| `installShutdownSignals` `timeout` | `26` seconds (computed) | Forced process exit with code `1` |

In multi-replica deployments, each replica drains independently on its own `SIGTERM`. Size your orchestrator's termination grace period above the forced-exit timeout so pods are not killed mid-drain.

## Native gRPC port shutdown

The native port starts after `Bun.serve` (failing `start()` if the port is busy) and stops in a post-stop hook before datasources close:

1. Stops accepting connections and sends HTTP/2 `GOAWAY` to open sessions.
2. Waits up to `native.shutdownTimeout` (`10` s default) for active sessions to drain.
3. Aborts `rpc.signal` on remaining calls; clients read `unavailable`.
4. Waits 1 second, then destroys remaining sessions and raw TCP sockets (including incomplete TLS handshakes).

## Application port shutdown

`Bun.serve` stops accepting requests as soon as `stop()` starts, and `server.shutdownTimeout` counts from that moment regardless of post-stop hooks. Calls finishing in time answer normally; at `server.shutdownTimeout`, IGNIS aborts `rpc.signal` on running RPCs so handlers honoring it answer `unavailable`.

## What ends by itself at shutdown

When `rpc.signal` aborts on either port, these end automatically with `unavailable`:

| Handler behavior | Automatic outcome |
|---|---|
| Iterating client or bidi `opts.request` | Next read rejects with `ConnectError` (`unavailable`), even while the client is quiet |
| Yielding server or bidi response stream | Stream ends and the generator's `finally` runs once unblocked |

A client-stream handler may catch the rejection and still reply; a response stream cannot send another message after abort. Forward `opts.rpc.signal` to any external wait.

## The limit of the application port

One second after `server.shutdownTimeout` (`16` s by default), or once post-stop hooks finish if later, `Bun.serve` forcibly closes every remaining connection. This cuts unary handlers ignoring `rpc.signal`, server streams that never returned an iterable, stuck auth strategies, and REST requests. Clients see a connection failure, and code ignoring `rpc.signal` may keep running while datasources close.

> [!WARNING] Never throw inside an abort listener
> An `abort` listener on `rpc.signal` runs on cancellation and shutdown outside IGNIS's try/catch; throwing triggers an uncaught exception in Bun and can terminate the process.

## End long-lived streams early

Inject `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` (which aborts no RPC call itself; only `shutdownTimeoutSignal` aborts `rpc.signal` at the timeout) or register a post-stop hook in `preConfigure()` (hooks run in registration order, ahead of the native port's stop hook):

```typescript
import { Code, ConnectError } from '@connectrpc/connect';

// inside preConfigure()
this.registerPostStopHook({
  identifier: 'notes.watchers.close',
  hook: () => {
    return this.watcher.close();
  },
});

// inside the stream handler when the watcher closes
throw new ConnectError('The server is shutting down', Code.Unavailable);
```

Returning `Code.Unavailable` signals clients to retry another replica.

Left unset, `installShutdownSignals` computes `timeout` as `max(server.shutdownTimeout, native.shutdownTimeout) + 1 s + dataSourceCloseTimeout` (`15 + 1 + 10 = 26 s` default), which counts one datasource close and **none** of your custom post-stop hooks. Raise `timeout` when hooks or multiple datasources need more time; IGNIS warns if a custom `timeout` is not above the connection-cut limit. See [Application lifecycle](/guides/core-concepts/application/) for container grace periods.
