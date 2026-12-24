---
title: Worker Thread - Reference
description: Complete options, methods, interfaces, and errors for WorkerPoolHelper, BaseWorkerHelper, BaseWorkerThreadHelper, BaseWorkerBusHelper, and BaseWorkerMessageBusHandlerHelper.
difficulty: intermediate
---

# Worker Thread Reference

Options, methods, interfaces, and errors for the worker-thread helpers. For walkthroughs, see [Worker Thread](/extensions/helpers/worker-thread/).

## Imports and runtime

All classes and interfaces ship from `@venizia/ignis-helpers` with no peer dependencies. Requires Bun `>= 1.5` (`node:worker_threads` and `node:os`).

## WorkerPoolHelper

Keyed registry of `IWorker` instances. Reads `os.cpus().length` once at construction. `WorkerPoolHelper.getInstance()` lazily creates a singleton with `ignoreMaxWarning: false`; `new WorkerPoolHelper(...)` creates an independent registry.

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `ignoreMaxWarning` | `boolean` | `false` | Allows registering beyond `os.cpus().length` when `true`. |

### Methods

| Method | Signature | Description |
|---|---|---|
| `static getInstance` | `getInstance(): WorkerPoolHelper` | Shared singleton pool (`ignoreMaxWarning: false`). |
| `register` | `register<MessageType>(opts: { key: string; worker: IWorker<MessageType> }): boolean` | Registers `worker`. Returns `false` and logs without throwing when full (if `ignoreMaxWarning: false`) or `key` already exists. |
| `unregister` | `unregister(opts: { key: string }): Promise<void>` | Calls `await worker.terminate()` and deletes `key` even if termination throws. Warns and returns if `key` is missing. |
| `get` | `get<MessageType>(opts: { key: string }): IWorker<MessageType> \| undefined` | Returns the registered worker or `undefined`. |
| `has` | `has(opts: { key: string }): boolean` | `true` if `key` is registered. |
| `size` | `size(): number` | Count of registered workers. |

Exited workers stay in the pool until `unregister({ key })` is called.

## BaseWorkerHelper and AbstractWorkerHelper

`BaseWorkerHelper<MessageType>` extends `AbstractWorkerHelper<MessageType>` (`implements IWorker<MessageType>`), spawns `new Worker(opts.path, opts.options)`, and calls `binding()` in the constructor.

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | `BaseHelper` identifier for logs. |
| `path` | `string \| URL` | required | Worker script path passed to `new Worker()`. |
| `options` | `WorkerOptions` | required | Passed directly to `new Worker()` (`workerData`, `transferList`, `env`, etc.). |
| `scope` | `string` | ignored | Accepted in signature, but logger scope is always `BaseWorkerHelper`. |
| `eventHandlers` | `Partial<Pick<IWorker<MessageType>, 'onOnline' \| 'onExit' \| 'onError' \| 'onMessage' \| 'onMessageError'>>` | `undefined` | Optional lifecycle overrides; omitted callbacks fall back to logging. |

### Event handlers and defaults

| Handler | Signature | Default behavior |
|---|---|---|
| `onOnline` | `() => TValueOrPromise<void>` | Logs `'Worker ONLINE'` at `info`. |
| `onExit` | `(opts: { code: string \| number }) => TValueOrPromise<void>` | Logs `'Worker EXIT \| Code: %s'` at `warn`. |
| `onError` | `(opts: { error: Error }) => TValueOrPromise<void>` | Logs `'Worker ERROR \| Error: %s'` at `error` (non-Errors normalized via `Parser.toError`). |
| `onMessage` | `(opts: { message: MessageType }) => TValueOrPromise<void>` | Logs `'Worker MESSAGE \| message: %j'` at `error`. |
| `onMessageError` | `(opts: { error: Error }) => TValueOrPromise<void>` | Logs `'Worker MESSAGE_ERROR \| Error: %s'` at `error`. |

### Members and subclassing

- `worker: Worker` - underlying `node:worker_threads` `Worker` instance (declared on `IWorker` / `AbstractWorkerHelper`, alongside `options: WorkerOptions`).
- `binding(): void` - called in constructor; wires all five events through `ExecutionFrames.listener` and an internal `invokeHook` guard (`try/catch` + `Execution.fireAndForget`). Sync throws log `'Hook execution FAILED | Error: %s'` instead of crashing.
- Subclass `AbstractWorkerHelper<MessageType>` directly to implement all five lifecycle methods and wire listeners yourself (`AbstractWorkerHelper` does not implement `binding()`).

## BaseWorkerThreadHelper and AbstractWorkerThreadHelper

Worker-side registry of named `IWorkerBus` channels (`implements IWorkerThread`, holding `buses: { [workerKey: string | symbol]: IWorkerBus<never, never> }`). Throws in the constructor when `isMainThread` is `true`.

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope and `BaseHelper` identifier. |

### Methods

| Method | Signature | Description |
|---|---|---|
| `bindWorkerBus` | `bindWorkerBus<IC, IP>(opts: { key: string; bus: IWorkerBus<IC, IP> }): void` | Registers `bus` under `key`. Warns and skips without overwriting if `key` exists. |
| `unbindWorkerBus` | `unbindWorkerBus(opts: { key: string }): void` | Calls `port.removeAllListeners()` and deletes `key`. Warns if missing. Defined on `BaseWorkerThreadHelper` only. |
| `getWorkerBus` | `getWorkerBus<IC, IP>(opts: { key: string }): IWorkerBus<IC, IP>` | Returns the bus for `key`, or throws if not found. |

## BaseWorkerMessageBusHandlerHelper

Callback container extending `AbstractWorkerMessageBusHandlerHelper<IConsumePayload>` (`implements IWorkerMessageBusHandler<IConsumePayload>`).

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope and identifier. |
| `onMessage` | `(opts: { message: IConsumePayload }) => TValueOrPromise<void>` | required | Incoming port message handler. |
| `onClose` | `() => TValueOrPromise<void>` | no-op | Port `'close'` handler. |
| `onError` | `(opts: { error: Error }) => TValueOrPromise<void>` | logs `'worker error: %s'` at `error` | Port `'error'` and `'messageerror'` handler. |
| `onExit` | `(opts: { exitCode: number \| string }) => TValueOrPromise<void>` | logs `'worker EXITED \| exitCode: %s'` at `warn` | Port `'exit'` handler. |

## BaseWorkerBusHelper

Bidirectional `MessagePort` bus extending `AbstractWorkerBusHelper<IConsumePayload, IPublishPayload>` (`implements IWorkerBus<IConsumePayload, IPublishPayload>`). Constructor binds `message`, `error`, `messageerror` (both routed to `handler.onError`), `exit`, and `close` in `ExecutionFrames.listener` + `invokeHook`.

### Constructor options

| Option | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope and identifier. |
| `port` | `MessagePort` | required | Bound `MessagePort` (exposed as `this.port`). |
| `busHandler` | `IWorkerMessageBusHandler<IConsumePayload>` | required | Event handler (exposed as `this.handler`). |

### Methods and hooks

| Member | Signature | Description |
|---|---|---|
| `postMessage` | `postMessage(opts: { message: IPublishPayload; transferList: readonly Transferable[] \| undefined }): TValueOrPromise<void>` | Calls `port.postMessage(message, [...transferList])` when `transferList` is set, else `port.postMessage(message)`. If `port` is falsy, logs an error and drops the message without throwing. |
| `onBeforePostMessage` | `(opts: { message: IPublishPayload }) => TValueOrPromise<void>` | Optional property assigned after construction. Invoked via fire-and-forget `invokeHook` before writing (async hooks are not awaited before `port.postMessage`). |
| `onAfterPostMessage` | `(opts: { message: IPublishPayload }) => TValueOrPromise<void>` | Optional property assigned after construction. Invoked via fire-and-forget `invokeHook` after writing. |

## Errors and silent failures

| Helper | Message or symptom | Behavior | Cause and fix |
|---|---|---|---|
| `BaseWorkerThreadHelper` | `[BaseWorker] Cannot start worker in MAIN_THREAD` | Thrown | Constructed on the main thread (`isMainThread === true`). |
| `BaseWorkerHelper` | `[binding] Invalid worker instance to bind event handlers` | Thrown | `binding()` called with falsy `this.worker`. Check `path`. |
| `WorkerPoolHelper` | `[register] Invalid worker registry instance \| please init registry before register new worker!` | Thrown | Internal `registry` Map is falsy. |
| `WorkerPoolHelper` | `SKIP register worker \| Pool size reached maximum number of cores` | Logged (`warn`), returns `false` | Reached `os.cpus().length` with `ignoreMaxWarning: false`. Unregister first or pass `ignoreMaxWarning: true`. |
| `WorkerPoolHelper` | `SKIP register worker \| Worker key existed in pool` | Logged (`error`), returns `false` | Duplicate `key`. |
| `BaseWorkerThreadHelper` | `[getWorkerBus] Not found worker bus \| key: <key>` | Thrown | `getWorkerBus()` called for an unbound key. |
| `BaseWorkerThreadHelper` | `Worker Bus existed` / `Worker Bus not existed` | Logged (`warn`) | Duplicate key on `bindWorkerBus()` (not overwritten) or missing key on `unbindWorkerBus()`. |
| `BaseWorkerBusHelper` | `Failed to post message to main \| Invalid parentPort!` | Logged (`error`), dropped | `postMessage()` called with falsy `port`. |

## See also

- [Worker Thread](/extensions/helpers/worker-thread/)
- [Queue Helper](/extensions/helpers/queue/)
- [Worker Threads API](https://nodejs.org/api/worker_threads.html)
