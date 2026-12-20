---
title: Graceful Shutdown
description: Stop a server cleanly using APPLICATION_SHUTDOWN_SIGNAL, installShutdownSignals(), post-stop hooks, and container grace periods
difficulty: intermediate
---

# Graceful Shutdown

A `ServerApplication` stops taking requests, notifies long-running work through an `AbortSignal`, runs post-stop hooks, drains or cuts in-flight requests, and closes every datasource it configured. Install signal handlers explicitly with `installShutdownSignals()` to trigger this on `SIGTERM` or `SIGINT`.

```typescript
import { Application, appConfigs } from './application';

const application = new Application({ scope: 'MyApp', config: appConfigs });
application.init();
await application.start();

const uninstall = application.installShutdownSignals();
// Later, if you need to remove the handlers: uninstall();
```

## The shutdown signal: end long requests before they are cut

`ServerApplication` binds an `AbortSignal` under `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`. It aborts in a root execution frame as soon as `stop()` begins, before the server cuts connections.

```typescript
import { BaseService, CoreBindings, inject, service } from '@venizia/ignis';

@service()
export class FeedService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL })
    readonly stopping: AbortSignal,
  ) {
    super({ scope: FeedService.name });
  }
}
```

Order of a stop:

1. `APPLICATION_SHUTDOWN_SIGNAL` aborts.
2. The server stops accepting new requests and runs post-stop hooks.
3. Requests in flight get `server.shutdownTimeout` (`15 s` by default) plus a 1-second grace period (`16 s`), counted from the moment the server stops accepting requests. Then the connections still open are closed. If the post-stop hooks run longer than that, the connections are closed as soon as the hooks end.
4. Every datasource configured during boot is closed, each bounded by `dataSourceCloseTimeout` (`10 s` by default).

Use the signal to finish an SSE stream cleanly so clients reconnect to another instance:

```typescript
import { setTimeout as delay } from 'node:timers/promises';

return streamSSE(context, async (stream) => {
  const done = AbortSignal.any([this.feedService.stopping, context.req.raw.signal]);

  while (!done.aborted) {
    try {
      await delay(15_000, undefined, { signal: done });
    } catch (error) {
      if (!done.aborted) {
        throw error;
      }
    }
  }

  if (this.feedService.stopping.aborted) {
    await stream.writeSSE({ event: 'reconnect', data: '' });
  }
});
```

```typescript
// Browser client
const connect = () => {
  const source = new EventSource('/api/feed');
  source.addEventListener('reconnect', () => {
    source.close();
    setTimeout(connect, 1_000);
  });
};
```

Rules for listeners:
- The signal does not abort HTTP requests by itself. A gRPC call's `rpc.signal` aborts only at its timeout ([gRPC shutdown](/guides/core-concepts/grpc/shutdown)).
- A WebSocket handler can send a closing message on abort; sockets still open at the cut time close with code `1001`. A client of the WebSocket or Socket.IO component never gets that far: the component closes it as soon as `stop()` starts (WebSocket code `1001` with the reason `Server shutting down`, Socket.IO reason `io server disconnect`).
- Always remove listeners you attach to the signal or to `AbortSignal.any([...])` when a request ends (`node:timers/promises` does this automatically). Otherwise the request stays in memory until the process stops.
- A listener must not throw: IGNIS cannot catch it and Bun raises an `uncaughtException`.
- A stopped application keeps its aborted signal and cannot start again. Worker and browser applications do not bind this signal.

## Installing process signal handlers

Nothing stops the application on `SIGTERM` or `SIGINT` unless you call `installShutdownSignals()`.

| Option | Default | Meaning |
|---|---|---|
| `signals` | `['SIGTERM', 'SIGINT']` | Signals that trigger shutdown |
| `timeout` | `max(server.shutdownTimeout, native.shutdownTimeout) + 1 s + dataSourceCloseTimeout` (`26 s` with defaults), read when the signal arrives | Duration before forced exit with code `1`. It must be positive, or `installShutdownSignals()` throws `[installShutdownSignals] timeout must be a positive duration`. |
| `exit` | `(code) => process.exit(code)` | Function used to exit the process (override in tests) |

Behavior:
- Calls `stop()` once; a second signal during shutdown is ignored. A `stop()` you call yourself while a stop runs waits for that stop and returns its result.
- Exits `0` when `stop()` completes, and `1` when `stop()` throws or hits `timeout`.
- Calling `installShutdownSignals()` again returns the same `uninstall` function without adding listeners.
- Logs a warning if `timeout` is not greater than the connection cut time (`max(server.shutdownTimeout, native.shutdownTimeout) + 1 s`).
- `native.shutdownTimeout` (`10 s` by default) counts only when the native gRPC port is configured. A `dataSourceCloseTimeout` of `0` (no limit) counts as `10 s` in the default.
- `timeoutMs` is rejected at compile time (`never`) and ignored at runtime in untyped code, which silently falls back to the default timeout. Always pass `timeout` as an `IDuration`.

`server.shutdownTimeout` is validated at construction: it must be a positive duration of at most `2147482647` ms, or construction throws `[ServerApplication] server.shutdownTimeout must be a positive duration of at most 2147482647 milliseconds | value: ...`.

## The grace period of a container

Set your container termination grace period longer than the forced exit:

- More than `max(server.shutdownTimeout, native.shutdownTimeout) + 1 s + dataSourceCloseTimeout` (`26 s` with default settings).
- Plus extra time if your post-stop hooks can outlast the connection cut.

Datasources close one after another, each with its own `dataSourceCloseTimeout` (`10 s` by default). The forced exit counts that limit once for the whole stop. With several datasources that hang, the close alone can take N times the limit, so the default `26 s` is not enough. Set `timeout` and the container grace period for all of them.

With a `20 s` container grace period and default settings, in-flight requests are cut at `16 s`, leaving only `4 s` for datasources to close before the container kills the process (exit `137`).

## Post-stop hooks

Register cleanup callbacks with `registerPostStopHook({ identifier, hook })`:

```typescript
this.registerPostStopHook({
  identifier: 'metrics.flush',
  hook: async () => {
    await metrics.flush();
  },
});
```

- Hooks run in registration order after the server stops accepting new requests.
- Each hook runs once, at the first `stop()` after it is registered.
- Never await `this.stop()` inside a post-stop hook: that waits for the stop currently executing the hook.

## Start after stop

A `ServerApplication` starts once. After `stop()` is called (including while `stop()` runs, after `stop()` fails, or if the application never started), `start()` throws:

```text
[<App>] cannot start again after stop() | create a new application
```

A `start()` that failed on its own can be called again, as long as `stop()` was not called. After `stop()`, create a new application instance.

## Stop during start

When `stop()` is called before `start()` resolves:

- `start()` rejects with `[<App>] stopped before start() completed` (`cause` holds any stop or start failure).
- Boot steps and post-start hooks that have not begun are skipped (`setupMiddlewares()` included).
- The boot step already running finishes (for example `registerDataSources` finishes opening its datasources, which then close).
- The stop logs `Stopped during start() | the remaining steps and hooks are skipped`.
- Post-stop hooks run, no port stays open, and datasources close.
- An application that overrides `initialize()` or `runBootSequence()` without calling `super` is not covered by step skipping.
- Under `installShutdownSignals()`, the process waits for the interrupted `start()` to settle before exiting with code `0` (or `1` if `timeout` expires first).
- A start hook that is running delays the exit: a 3 s start hook delays the exit on a signal by 3 s.
- A `start()` that never settles (a hook that never ends) ends with the forced exit, code `1`, once `timeout` has passed.

A start hook already running continues after an `await`. Register its closer after opening the resource, or check `APPLICATION_SHUTDOWN_SIGNAL` after the `await` and close what you just opened.

## Stop during `initialize()`

An application that calls `initialize()` without `start()` (such as a queue consumer) must make `stop()` wait for boot. Otherwise `stop()` closes datasources while the running boot step is still opening resources.

Register a `boot.settle` post-stop hook before any other hook:

```typescript
import { CoreBindings } from '@venizia/ignis';
import { Application, appConfigs } from './application';

const main = async () => {
  const application = new Application({ scope: 'MyApp', config: appConfigs });
  application.init();

  let boot: Promise<void> | undefined;

  application.registerPostStopHook({
    identifier: 'boot.settle',
    hook: async () => {
      await Promise.allSettled([boot]);
    },
  });
  application.installShutdownSignals();

  boot = application.initialize();
  await boot;

  if (application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted) {
    return;
  }

  // Start queue consumers here
};
```

- Do not add this hook to an application that calls `start()` (it creates a deadlock between `start()` and `stop()`).
- Return immediately when the shutdown signal is aborted; calling `process.exit()` before post-stop hooks finish skips cleanup.
- A boot step that fails during the stop rejects `initialize()`. On a signal the process still exits `0`; a catch handler that calls `process.exit(1)` exits `1` and skips the remaining hooks and closes.
- `initialize()` called after `stop()` runs no boot step.
- The running boot step counts toward the shutdown time; one that outlasts `timeout` ends the process with exit code `1`.
- Nothing in the boot may await `stop()`: the `boot.settle` hook waits for boot, so boot would wait for itself.
- `WorkerApplication` binds no shutdown signal and does not skip boot steps on `stop()`.

## See also

- [Application overview](./index)
- [Application Reference](/references/base/application)
- [gRPC shutdown](/guides/core-concepts/grpc/shutdown)
