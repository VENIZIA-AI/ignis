---
type: Architecture
title: gRPC timeouts and shutdown
description: Idle timeout lifting, the Bun quiet-stream limit, and what stop() does on each port.
resource: packages/core-server/src/controllers/grpc/timeout.guard.ts
tags: [architecture, grpc]
---

- Idle timeout is `server.idleTimeout`, an `IDuration` read as whole seconds (Bun default 10 s, maximum 255). A call whose gates passed has it lifted
  (`GRPCTimeoutGuard.lift`); `restore` gives it back before the response ends, because the value stays on a keep-alive
  socket and Bun applies it only before the end.
- A public RPC keeps it. On the native port it is the stream's `setTimeout`.
- Application port, issue #1522: `Bun.serve` behaves as if it checks idleness every few seconds (observed, not read in Bun). With an `idleTimeout` of 1 to 4 seconds an actively
  sending public stream is cut at about 4 s; from 5 up, keep it more than 4 s above the longest quiet gap (a stream at
  exactly 4 s above was cut in some runs). `server.timeout(request, 0)` avoids it.
- `stop()`: the application shutdown signal aborts first, then `Bun.serve` stop begins (no new request), then post-stop hooks in registration order (the native
  listener's among them), then the wait for requests in flight up to the hard limit below, then datasources.
- Application port stop: the gRPC component listens to the server's internal stopping signal
  (`CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`, aborted as `stop()` starts) and starts an unref'd timer of
  `server.shutdownTimeout` (an `IDuration`, default 15 seconds, `ServerShutdown.DEFAULT_TIMEOUT`) that aborts the signal of the Connect
  router: reads of a streamed request and streamed answers reject, and clients read `unavailable`.
- A server application starts once: `start()` throws when the shutdown signal is aborted (`assertNotStopped`). A
  `stop()` before `start()` resolved makes it reject (`abandonStart`): it waits for that stop, stops again, then
  throws, with the stop's failure as `cause`. `ServerApplication` wraps both hook registrations: a post-start hook
  does not run once the signal is aborted, a post-stop hook runs once. `stop()` calls at the same time share one
  promise, so a post-stop hook must not await it. The signal handler exits after the interrupted `start()` settled.
  The native, WebSocket and Socket.IO start hooks close what they opened when a stop ran meanwhile. `stop()` assigns
  its shared promise before its body runs; `runBootSequence` is overridden to skip a step not begun once the signal
  is aborted (`setupMiddlewares` too); `abandonStart` calls that inner stop, not an override of `stop()`.
  `WorkerApplication` is unchanged.
- Hard limit (`ServerApplication.closeServer`): the `instance.stop()` promise of `beginClosing` is raced against
  `server.shutdownTimeout` plus 1 s, counted from the start of `stop()`. Past it, `instance.stop(true)` runs in a root
  frame. It cuts REST requests and WebSocket connections (close code 1001) too, with or without the gRPC component.
  `installShutdownSignals` forces the exit, unless given `timeout` (an `IDuration`), at max(server, native timeout) + 1 s +
  `dataSourceCloseTimeout` (10 s when unset or 0), and warns when a given value is not above max + 1 s. Both are
  read when the signal arrives, so an install before `init()` sees what the boot binds.
  `native.shutdownTimeout` bounds the native port only.
- An `abort` listener on `rpc.signal` that throws is an `uncaughtException` in Bun: `abort()` does not throw, so there
  is no place to catch it. It ends the process unless handled; the winston logger logs it and ends the process too
  (`exitOnError: true`).
- `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL` (bound in the `ServerApplication` constructor) aborts first thing in
  `stop()`, in a root frame; it aborts no request. `AbstractGRPCController.shutdownTimeoutSignal` is another
  signal: the per-port one that aborts at the timeout. A listener a request leaves on a composite of the application
  signal retains the request until the stop.
- Native stop: GOAWAY, wait `shutdownTimeout`, abort the shutdown signal (clients read `unavailable`), 1 s grace,
  destroy sessions and sockets.

## Related

- [gRPC native port](/architecture/grpc-native-port.md)
- [Application lifecycle](/architecture/application-lifecycle.md)
