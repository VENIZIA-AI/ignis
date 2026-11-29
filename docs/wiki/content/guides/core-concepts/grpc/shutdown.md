---
title: gRPC graceful shutdown
description: What happens to gRPC calls when an IGNIS application stops
---

# gRPC graceful shutdown

`application.stop()` lets running RPCs finish, then aborts their `rpc.signal`: after `server.shutdownTimeout` on the application port, after `native.shutdownTimeout` on the native one. The server takes no new request, the post-stop hooks run, the requests in flight end or are cut, and the datasources close. The native gRPC port closes in a post-stop hook, so it ends first. Install the signal handlers after `start()`:

```typescript
await application.start();
application.installShutdownSignals();
```

| Setting | Default | Meaning |
|---|---|---|
| `server.shutdownTimeout` | `15_000` ms | time requests on the application port get to finish: REST, streams, Connect and gRPC-Web, WebSockets |
| `native.shutdownTimeout` | `10_000` ms | time RPCs on the native gRPC port get to finish |
| `installShutdownSignals` `timeoutMs` | see below (`26_000`) | after it, the process exits with code 1 |

Set `server.shutdownTimeout` so that the forced exit comes before the grace period of your deployment ends:

```typescript
// configs of the application: a request may take 60 s to finish; give the deployment more than 71 s
server: { shutdownTimeout: 60_000 },
```

## Shutdown of the native gRPC port

1. Stops accepting connections and asks open ones to finish (HTTP/2 GOAWAY).
2. Waits up to `native.shutdownTimeout`.
3. Aborts `rpc.signal` of calls still running; their clients read `unavailable`.
4. About a second later, destroys what remains.

## Shutdown of the application port

Connect and gRPC-Web calls are ordinary requests, and the server waits for the requests in flight, up to [the limit](#the-limit-of-the-application-port).

1. The server stops taking requests as `stop()` starts, and the timeout counts from there, whatever your post-stop hooks do meanwhile.
2. An RPC that ends in time answers as usual.
3. After `server.shutdownTimeout`, `rpc.signal` of the RPCs still running aborts. A handler that stops on it answers `unavailable`.

## What ends by itself at shutdown

These end on both ports when `rpc.signal` aborts, and the client reads `unavailable`:

| Handler | What happens |
|---|---|
| reads a client stream (`for await` over `request`) | the read rejects, even while the client is quiet |
| streams its answer (server stream, bidi) | the answer ends, and the generator's `finally` runs once it is free |

A client stream handler may catch the rejection and still answer. A streaming answer cannot send a last message after the signal aborted.

Anything else the handler waits on is yours to stop, with `rpc.signal`.

## The limit of the application port

A second after `server.shutdownTimeout`, counted from the start of `stop()`, or when the post-stop hooks end if that is later, every connection still open on the application port is closed, so a handler that never ends cannot hold it. This covers a unary handler that ignores `rpc.signal`, a server stream that has not returned its iterable, an authentication strategy that does not answer, and **REST requests**, which have no signal. Their clients see the connection fail, and the handler's code may keep running while the datasources close.

The limit is `server.shutdownTimeout` plus one second: 16 seconds unless you set it. A WebSocket still open then is closed with code `1001` (going away).

A streaming client, such as one reading server-sent events, is cut at the limit like any request: it has to reconnect, which also covers a deployment.

An `abort` listener you add to `rpc.signal` must not throw: it also runs when a client cancels, and IGNIS cannot catch its error. Bun raises it as an `uncaughtException`, which ends the process unless something handles it. The winston logger handles it, and logs it, only when it has an exception transport (file or datagram logging).

## End long-lived streams at shutdown

To be told as `stop()` starts, inject the [application shutdown signal](/guides/core-concepts/application/#the-shutdown-signal-end-long-requests-before-they-are-cut). It aborts no call: the controller's `shutdownTimeoutSignal` is the one that aborts `rpc.signal`, at the timeout.

A stream ends by itself after the timeout. To end it at once instead, register a post-stop hook in `preConfigure()`. Hooks run one after another in the order registered, so yours runs before the one that closes the native port.

```typescript
override preConfigure() {
  this.registerPostStopHook({
    identifier: 'notes.watchers.close',
    hook: () => this.watcher.close(),   // make every watch stream return
  });
}
```

In the stream handler, answer `unavailable` when your service closes, so clients retry:

```typescript
throw new ConnectError('The server is shutting down', Code.Unavailable);
```

Left unset, the signal `timeoutMs` is the longer of `server.shutdownTimeout` and `native.shutdownTimeout`, plus 1 s, plus `dataSourceCloseTimeoutMs` (10 s by default): 26 s unless you set them. It counts the close of one datasource and none of your own post-stop hooks: set `timeoutMs` higher when those need more. A `timeoutMs` that is not above the cut is warned about at install. The default is read when the signal arrives, so you may install before the application has booted.

Give the container a grace period longer than the forced exit: more than the longer of `server.shutdownTimeout` and `native.shutdownTimeout`, plus 1 s, plus `dataSourceCloseTimeoutMs` (26 s unless set; more than 71 s with a 60 s timeout), plus the time of your post-stop hooks when they outlast the cut. With a 20 s grace and the defaults, connections are cut at 16 s, the datasources have 4 s to close, and the process is then killed: the rest of the close, the last log lines and your exit code are lost (the container reports 137).

## Start order of the native port

The native port starts after the HTTP server. A port already in use makes `start()` fail.
