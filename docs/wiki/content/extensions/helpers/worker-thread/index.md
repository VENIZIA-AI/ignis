---
title: Worker Thread
description: Offload CPU-bound work to Bun worker threads with a CPU-capped pool, safe lifecycle hooks, and MessagePort buses.
difficulty: intermediate
---

# Worker Thread

**What happens when heavy CPU work freezes your entire server?** The worker-thread helpers move that work off the main event loop onto Bun's `node:worker_threads`.

A single-threaded server is like one clerk working a crowded counter: one long calculation stalls everyone else in line until it finishes. Spawning a worker thread opens a separate desk on another CPU core, linked by `MessagePort` channels that move messages and zero-copy binary buffers between threads.

## How the pieces connect

```mermaid
flowchart LR
    Pool["WorkerPoolHelper (main thread)"] --> Wrapper["BaseWorkerHelper (main thread)"]
    Wrapper -->|"Worker + MessagePort"| Thread["BaseWorkerThreadHelper (worker thread)"]
    Thread --> Bus["BaseWorkerBusHelper"]
    Bus --> Handler["BaseWorkerMessageBusHandlerHelper"]
```

- **Main thread:** `BaseWorkerHelper` spawns a `Worker` and binds its five lifecycle events (`online`, `exit`, `error`, `message`, `messageerror`). `WorkerPoolHelper` tracks active workers by key.
- **Worker thread:** `BaseWorkerThreadHelper` runs inside the spawned script (throwing on the main thread) and holds named `BaseWorkerBusHelper` channels paired with `BaseWorkerMessageBusHandlerHelper`.
- **Failure isolation:** lifecycle and port callbacks run in fresh `ExecutionFrames.listener` frames, with sync throws and async rejections caught and logged instead of crashing the thread.

## Spawn and pool a worker

Register main-thread workers in `WorkerPoolHelper.getInstance()` to cap active threads at the machine's CPU core count.

```ts
import {
  BaseWorkerHelper,
  LoggerFactory,
  WorkerPoolHelper,
} from '@venizia/ignis-helpers';

interface IResizeResult {
  assetId: string;
  bytes: number;
}

const logger = LoggerFactory.getLogger(['ImageWorkers']);
const pool = WorkerPoolHelper.getInstance();
const WORKER_KEY = 'image-resizer';

const worker = new BaseWorkerHelper<IResizeResult>({
  identifier: WORKER_KEY,
  path: './workers/image-resizer.ts',
  options: { workerData: { quality: 80 } },
  eventHandlers: {
    onMessage: (opts) => {
      logger.for('onMessage').info('Resized %s (%d bytes)', opts.message.assetId, opts.message.bytes);
    },
    onError: (opts) => {
      logger.for('onError').error('Worker failed: %s', opts.error.message);
    },
    onExit: async () => {
      // Guard against re-entrant exit from an external unregister() or deleting a replacement under the same key.
      if (pool.get({ key: WORKER_KEY }) === worker) {
        await pool.unregister({ key: WORKER_KEY });
      }
    },
  },
});

if (pool.register({ key: WORKER_KEY, worker })) {
  pool.get<IResizeResult>({ key: WORKER_KEY })?.worker.postMessage({ assetId: 'img-1' });
}
```

Defaults to watch:

- **Silent CPU cap:** `WorkerPoolHelper.getInstance()` uses `ignoreMaxWarning: false` and refuses registrations once `pool.size()` reaches `os.cpus().length` (or when `key` exists), returning `false` and logging without throwing. Construct `new WorkerPoolHelper({ ignoreMaxWarning: true })` for an unbounded pool.
- **Manual cleanup on exit:** exited workers stay registered until you call `await pool.unregister({ key })`. Because `unregister()` awaits `worker.terminate()` before deleting the registry entry, guard `onExit` cleanup against identity so an external `unregister()` or replacement worker never collides.
- **No timeout or auto-restart:** omitted `eventHandlers` fall back to logging (the default `onMessage` logs at `error` level), with no built-in timeout or restart logic.

## Communicate inside the worker script

Inside the worker file, guard `parentPort`, instantiate `BaseWorkerThreadHelper`, and bind one or more `BaseWorkerBusHelper` channels over `parentPort` or `MessageChannel` ports.

```ts
// workers/image-resizer.ts
import { parentPort } from 'node:worker_threads';
import {
  BaseWorkerBusHelper,
  BaseWorkerMessageBusHandlerHelper,
  BaseWorkerThreadHelper,
  getError,
} from '@venizia/ignis-helpers';

interface IResizeTask {
  assetId: string;
}

interface IResizeResult {
  assetId: string;
  buffer: ArrayBuffer;
}

if (!parentPort) {
  throw getError({ message: 'image-resizer must run inside a worker thread' });
}

const thread = new BaseWorkerThreadHelper({ scope: 'ImageResizerThread' });

const handler = new BaseWorkerMessageBusHandlerHelper<IResizeTask>({
  scope: 'ImageResizerHandler',
  onMessage: (opts) => {
    const buffer = new ArrayBuffer(1024);
    const bus = thread.getWorkerBus<IResizeTask, IResizeResult>({ key: 'main' });

    bus.postMessage({
      message: { assetId: opts.message.assetId, buffer },
      transferList: [buffer],
    });
  },
});

const bus = new BaseWorkerBusHelper<IResizeTask, IResizeResult>({
  scope: 'ImageResizerBus',
  port: parentPort,
  busHandler: handler,
});

thread.bindWorkerBus({ key: 'main', bus });
```

Pass `transferList: [buffer]` for zero-copy transfer or `transferList: undefined` for plain messages - the `transferList` key is required. `BaseWorkerBusHelper` writes directly to the port with no internal queue or backpressure cap.

## See also

- [Worker Thread Reference](/extensions/helpers/worker-thread/reference)
- [Queue Helper](/extensions/helpers/queue/)
- [Services](/guides/core-concepts/services)
