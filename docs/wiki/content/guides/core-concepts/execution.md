---
title: Execution frames
description: Say who is running - a request, a job, a tick or system work - with Execution.run, and handle background work with Execution.fireAndForget
difficulty: intermediate
---

# Execution frames

An execution frame says who work runs for: one tenant, one user, or the system. Web requests get a frame from the framework; your jobs and scripts name theirs with `Execution.run`:

```typescript
import { Execution, ExecutionModes } from '@venizia/ignis';

// one tenant's work
await Execution.run({
  mode: ExecutionModes.SCOPED,
  values: { tenantId: jobData.tenantId },
  task: () => {
    return this.invoiceService.close();
  },
});

// work across tenants
await Execution.run({
  mode: ExecutionModes.SYSTEM,
  reason: 'draft order reaper',
  task: () => {
    return this.orderService.reapDrafts();
  },
});
```

You need no `AsyncLocalStorage` of your own for identity.

## What a frame is

Read the active frame with `Execution.current()` (returns `undefined` outside every frame). Pass these options to `Execution.run`:

| Option / Field | Default | Applies to | Meaning |
| --- | --- | --- | --- |
| `mode` | required | Both | `ExecutionModes.SCOPED` sees rows by its scope; `ExecutionModes.SYSTEM` sees every row |
| `task` | required | Both | Function executed inside the new frame |
| `userId` | inherited (`undefined` on a root/request frame) | Both | `string \| number \| bigint` user identifier. Request frames leave it unset so audit columns read the authenticated request user |
| `values` | inherited (`{}` on a root frame) | `SCOPED` only | Partial `IExecutionValues`, merged key by key with parent. Deeply frozen copy of arrays and plain objects (class instances kept as-is) |
| `isRoot` | `false` | `SCOPED` only | Starts from nothing: inherits no request, user, or values |
| `reason` | required | `SYSTEM` only | Fixed non-blank sentence naming the work, written to logs. Forbidden for `SCOPED` |
| `request` (frame field) | inherited | Read-only | The web request, when present. Read it with `useRequestContext()` |

Declare your `values` keys once via module augmentation:

```typescript
declare module '@venizia/ignis' {
  interface IExecutionValues {
    tenantId?: string;
  }
}
```

> [!WARNING] Never copy frame values from an untrusted request
> `values` and `userId` are claims your server code makes. A scoped run that names another tenant reads that tenant with no log. Never copy them from a request (body, query, header, path) without checking them against the caller.

## Nested runs

The innermost frame wins:

```typescript
await Execution.run({
  mode: ExecutionModes.SYSTEM,
  reason: 'nightly billing',
  task: () => {
    // scoped again: the system rights stop here
    return Execution.run({
      mode: ExecutionModes.SCOPED,
      values: { tenantId: 'tenant-a' },
      task: () => {
        return this.invoiceService.close();
      },
    });
  },
});
```

| Rule | Meaning |
| --- | --- |
| Mode | Comes from that call alone; rights are never inherited |
| Request, user, values | Inherited by a nested frame; `values` merge key by key |
| `isRoot: true` | Scoped frame that inherits nothing |
| System run inside a scoped frame with `values` | Sees every row; logged as a warning once per reason |
| Promise still running after `run` returns | Keeps its frame, system rights included |

Do not wrap the whole boot in a system run: a listener or timer started inside it can stay system. Wrap only the reads that need it.

## What `run` returns

`Execution.run` returns what `task` returns: a value for a sync task or a promise for an async one. A synchronous throw escapes at the call rather than becoming a rejected promise.

A returned promise or async iterator keeps the frame for the work it starts, like `AsyncLocalStorage.run`. Later `.next()`, `.return()`, or `.throw()` calls on an async iterator run outside the frame unless wrapped in `Execution.run` again. Without an installed runner, `run` throws `[Execution] no runner | call ExecutionRunner.install()` immediately (even for async tasks).

## Web requests

A server application (`BaseApplication`) opens a scoped frame for every request automatically:

```typescript
import { useRequestContext } from '@venizia/ignis';

const request = useRequestContext(); // the request of the current frame
```

The user is read from the request on demand, so authentication middleware running after the frame opens is still visible.

A request sent straight to `getRootRouter()` (as in tests) gets a frame too, though it skips server middlewares added by `setupMiddlewares()`. A request through the server opens one frame: a middleware that wraps the rest of the request in `Execution.run` keeps its `values`, whereas an `isRoot` run drops the request and causes the root router to open a fresh request frame without those `values`.

## Jobs, consumers and ticks

A queue job, cron tick, or Kafka/MQTT message starts a root frame: scoped, with no user and no values. It never inherits the rights of the code that registered it. Open a scoped run (as in the opening example) to name who the work is for; a scoped model reads nothing in a frame that names nobody.

| Work | Frame it starts in |
| --- | --- |
| Web request, gRPC call | Scoped, with the request |
| Queue job, cron tick, Kafka or MQTT message, Socket.IO, TCP, UDP or worker-thread event, secrets rotation | Root: nothing of whoever started the listener |
| Websocket event | Root, with the client's user once known |
| Event bus handler | Publisher's request, user, and values; never system |
| Sequential queue element | User and values at enqueue; no request, never system |

### Carry identity through a BullMQ job

A job carries no identity by itself. Opt in with `metadata`: the producer stamps every job, and the worker reads the stamp as `context.metadata`. Parse untrusted job payloads with Zod before passing values into a frame or repository:

```typescript
import type { InvoiceService } from '#src/services/invoice.service';
import type { IRedisHelper } from '@venizia/ignis';
import { Execution, ExecutionModes, ExecutionRunner } from '@venizia/ignis';
import { BullQueueRoles } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import { z } from 'zod';

const InvoiceJobSchema = z.object({
  tenantId: z.string().min(1),
});

interface IJobIdentity {
  userId?: string;
}

export class InvoiceQueue {
  static producer(opts: { redisConnection: IRedisHelper }) {
    return new BullMQHelper<unknown, void, IJobIdentity>({
      queueName: 'invoices',
      identifier: 'invoice-producer',
      role: BullQueueRoles.QUEUE,
      redisConnection: opts.redisConnection,
      metadata: () => {
        const { userId } = ExecutionRunner.capture();

        return { userId: userId === undefined ? undefined : String(userId) };
      },
    });
  }

  static worker(opts: { redisConnection: IRedisHelper; invoiceService: InvoiceService }) {
    return new BullMQHelper<unknown, void, IJobIdentity>({
      queueName: 'invoices',
      identifier: 'invoice-worker',
      role: BullQueueRoles.WORKER,
      redisConnection: opts.redisConnection,
      onWorkerData: (job, { metadata }) => {
        const payload = InvoiceJobSchema.parse(job.data);

        return Execution.run({
          mode: ExecutionModes.SCOPED,
          values: { tenantId: payload.tenantId },
          userId: metadata?.userId,
          task: () => {
            return opts.invoiceService.close();
          },
        });
      },
    });
  }
}
```

- `ExecutionRunner.capture()` returns the current user (the request's included) and `values`.
- The stamp is stored in Redis and returned unvalidated: anyone who can write to Redis can forge both the stamp and job data.
- Never read a mode from a job. A job that needs every row opens its own `SYSTEM` run with its own `reason`.
- A `bigint` user id does not serialize to JSON: send it as text.

## System runs

- `reason` is required: a missing one does not compile and a blank one throws. Write a fixed sentence naming the work.
- A system frame lifts a model's `access` without calling `resolve`. Writes go in as given: `write.mode: 'assign'` fills nothing.
- `userId` is optional; without it, the frame inherits the surrounding one.

Every system run is logged (each warning stops after 100 distinct keys):

| Event | Level |
| --- | --- |
| System run with no request | `debug` |
| System run inside a request | `info`, with the request id |
| System run opened inside a scoped frame with `values` | `warn`, once per reason |
| Hand-off that drops system rights | `warn`, once per queue or event name |
| Root frame opened inside a frame with a request or user | `warn`, once per route |

## Row access: resolve and scope

A model's [`access.resolve`](/guides/core-concepts/persistent/model-settings#_4-access) receives the current frame as `scope`. **Your `resolve` must let `values` narrow what a request's user sees, never replace it.**

```typescript
import { currentUserTenantIds } from '#src/utilities/tenant';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { invoiceTable } from './invoice.table';

declare module '@venizia/ignis' {
  interface IExecutionValues {
    tenantIds?: string[];
  }
}

@model({
  settings: {
    access: {
      resolve: ({ scope }) => {
        const named = scope?.values.tenantIds;
        const own = currentUserTenantIds(); // undefined when no request user

        // With a user, values only narrow. Without one (a job), the server code's claim is the scope.
        const tenantIds = own
          ? named
            ? named.filter((id) => {
                return own.includes(id);
              })
            : own
          : named;

        return tenantIds?.length ? { tenantId: { in: tenantIds } } : null;
      },
    },
  },
})
export class Invoice extends ModelFactory.defineEntity({ table: invoiceTable }) {}
```

| Frame | What reaches the model |
| --- | --- |
| System | Every row; `resolve` is not called |
| Scoped | What `resolve` returns for the operation and frame |
| None | `resolve` gets `scope: undefined`; return `null` when you cannot tell who is asking |

With no resolved scope and the default `onMissing: 'deny'`, a read finds nothing and a write throws `403`. A root run drops the request and its user: a request user of tenant A who reaches a root run naming tenant B reads B.

## Audit user

Audit columns (`createdBy`, `modifiedBy`) take the frame's `userId`, else the authenticated request user. A root frame has no user until you pass `userId`, so an audit column with `allowAnonymous: false` refuses the write.

The user must fit the column: a text column stores a number user as text, and a number column takes a whole number (numeric or decimal text). Anything else is refused.

## Hand-offs

The event bus and `SequentialQueueHelper` run work later for whoever handed it on. System rights never travel; a drop logs a warning once. Work that needs every row opens its own `SYSTEM` run inside the handler.

| Hand-off | What travels | Frame at the other end |
| --- | --- | --- |
| Event bus handler (retries included) | Request, user, and values captured at publish | Scoped; a retried handler can run after the response |
| Sequential queue element | User and values captured at enqueue; never the request | Root, built from them |

## Background work and your own listeners

Use `Execution.fireAndForget` when you intentionally do not `await` a task so rejections log at `error` level instead of crashing the process. See [Execution reference](/references/utilities/promise) for full options (`scope`, `execution`, `logger`).

A promise started inside a request or scoped frame keeps that frame until it settles, and a listener you register yourself (an emitter, a Redis `message`) keeps the frame it was registered or emitted in. Start isolated work inside `Execution.run({ mode: ExecutionModes.SCOPED, isRoot: true, ... })` (`SYSTEM` does not take `isRoot` and keeps the caller's request, user, and values):

```typescript
import { Execution, ExecutionModes } from '@venizia/ignis';

// Keeps the current request/tenant frame until sendWebhook settles
Execution.fireAndForget({
  logger: this.logger,
  scope: 'AuditWebhook',
  execution: this.auditService.sendWebhook({ orderId }),
});

// Drops caller identity and runs in an isolated root frame inside an emitter listener
emitter.on('price-changed', (tenantId: string) => {
  try {
    Execution.fireAndForget({
      logger: this.logger,
      scope: 'PriceListener',
      execution: Execution.run({
        mode: ExecutionModes.SCOPED,
        isRoot: true,
        values: { tenantId },
        task: () => {
          return this.priceService.refresh();
        },
      }),
    });
  } catch (error) {
    this.logger.for('PriceListener').error('Failed to start listener task | Error: %s', error);
  }
});
```

> [!WARNING] execution is evaluated before fireAndForget runs
> `execution` is a value, not a thunk. If the expression passed to `execution` throws synchronously before returning a promise, the throw escapes before `Execution.fireAndForget` runs. Inside event listeners where an uncaught throw can crash the process, wrap the call in `try`/`catch` or call an `async` function.

## Scripts and tests

A server application installs the runner on construction. A script or test with no application calls `ExecutionRunner.install()` first (the first install wins). Without a runner, `Execution.run` throws and `Execution.current()` returns `undefined`, while `sleep`, `withTimeout`, `withLimit`, and `fireAndForget` keep working (including in browsers).

## Tests that do not boot an application

A test that starts no `BaseApplication` (a repository test, test preload, or bare Hono app) has no runner and no request frame. `ExecutionTestHarness` from `@venizia/ignis/testing` supplies both (both methods are safe to call repeatedly):

```typescript
// test/preload.ts - passed via --preload ./test/preload.ts
import { ExecutionTestHarness } from '@venizia/ignis/testing';

ExecutionTestHarness.install();
```

With the runner installed, name who each call runs for:

```typescript
// __tests__/invoice-repository.test.ts
import { Execution, ExecutionModes } from '@venizia/ignis';
import { expect, test } from 'bun:test';
import { invoiceRepository } from './helpers/invoices';

test('a tenant reads its own invoices', async () => {
  const rows = await Execution.run({
    mode: ExecutionModes.SCOPED,
    values: { tenantId: 'tenant-a' },
    task: () => {
      return invoiceRepository.find({ filter: { limit: 10 } });
    },
  });

  expect(
    rows.every((row) => {
      return row.tenantId === 'tenant-a';
    }),
  ).toBe(true);
});
```

A bare Hono app needs the request frame too. Call `ExecutionTestHarness.mount({ app })` **before** adding routes (Hono runs middleware in registration order, so routes added earlier get no frame). The mounted frame names no tenant and adds no authentication middleware:

```typescript
// __tests__/frame.test.ts
import { useRequestContext } from '@venizia/ignis';
import { ExecutionTestHarness } from '@venizia/ignis/testing';
import { expect, test } from 'bun:test';
import { Hono } from 'hono';

test('a request has a frame', async () => {
  const app = ExecutionTestHarness.mount({ app: new Hono() });
  app.get('/frame', (context) => {
    return context.json({ isFramed: useRequestContext() === context });
  });

  const response = await app.request('/frame');
  const body = await response.json();

  expect(body).toEqual({ isFramed: true });
});
```

A test that boots a `BaseApplication` needs neither call. To test a single function that reads `useRequestContext()`, invoke it inside a route on a mounted `new Hono()` whose `app.onError` rethrows the error.

## Lint rules

| Rule | Default | Reports |
| --- | --- | --- |
| `@venizia/static-execution-reason` | On in base preset, off in tests | A system run whose `reason` is not written inline (string, plain template, local `const`, or local `static readonly`) or is blank. Imported constants are reported. |
| `@venizia/restrict-execution-call-sites` | Off | `Execution.run`, `ExecutionFrames.run`, and `ExecutionFrames.root` outside listed files (`sleep`, `withTimeout`, `withLimit`, `current`, and `fireAndForget` are never reported). |

Enable `@venizia/restrict-execution-call-sites` in `.configs/linters/oxlint.config.ts` (globs relative to cwd; with no list, every restricted call is reported):

```typescript
// .configs/linters/oxlint.config.ts
import { BaseLintConfig, RestrictExecutionCallSitesRule } from '@venizia/dev-configs/linters';

export default BaseLintConfig.create({
  rules: {
    [RestrictExecutionCallSitesRule.NAME]: RestrictExecutionCallSitesRule.build({
      allow: ['src/jobs/**'],
      allowRoot: ['src/listeners/**'],
    }),
  },
});
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `allow` | `string[]` | `[]` | Globs allowed to call `Execution.run` without `isRoot` |
| `allowRoot` | `string[]` | `[]` | Globs also allowed to set `isRoot` or call `ExecutionFrames.run` / `ExecutionFrames.root` (unreadable options like spreads count as root) |

## Codemods

These commands ship in `@venizia/dev-configs` 0.5.1 only (0.5.2 has no codemods); run them on 0.5.1 before upgrading to 0.5.2:

```bash
# dry runs until you add --write
devz codemod execution-class src
devz codemod execution-scope --map scope-helpers.json src
```

`execution-class` renames `PromiseUtility` to `Execution`, `executeWithLimit` to `withLimit`, and `voidExecution` to `fireAndForget` (supports `--reverse`).

`execution-scope` rewrites calls of your own scope helpers to `Execution.run` from a JSON map (no `--reverse`):

```json
{
  "runElevated": { "mode": "system" },
  "runPinned": { "mode": "scoped", "values": { "tenantIds": "tenantIds" } }
}
```

- Helpers imported from app paths (`.`, `@/`, `~/`, `#`) are matched automatically; package helpers need `"from": "@acme/core"`.
- System calls receive `TODO: reason (<file>:<method>)` to replace.
- Calls it cannot read, event handlers, queue consumers, and lexically nested system calls inside scoped calls are listed (pass `--rewrite-nested` after review).

## Troubleshooting

| You see | Cause | Fix |
| --- | --- | --- |
| `403`, code `core.repository.scope_write_denied`, "no scope could be resolved for this caller" | Write ran where `resolve` returned no scope (job with no `values`, listener, script) | Open a scoped run naming the tenant, or a system run |
| Same code with another detail | Written row or `through` parent is outside scope, or the write guard [cannot verify](/guides/core-concepts/persistent/model-settings#write-mode) the scope | Write inside a verifiable scope |
| A read in a job returns nothing with no error | Frame names nobody | Open a scoped or system run |
| Update or delete returns `count: 0` | Row is outside resolved scope | Check the frame's `values` |
| `[Execution] no runner \| call ExecutionRunner.install()` | Script or test with no application | Call `ExecutionRunner.install()` or [`ExecutionTestHarness.install()`](#tests-that-do-not-boot-an-application) |
| `useRequestContext()` is `undefined` in a test | Bare Hono app or route added before `mount` | Call [`ExecutionTestHarness.mount`](#tests-that-do-not-boot-an-application) before routes |
| Boot fails: `settings.access declared while no execution runner is installed` | Scoped models on a host without a runner | Serve from a server application or call `ExecutionRunner.install()` before boot |

Match the code, not the message: `error.normalized.code === RepositoryErrorCodes.SCOPE_WRITE_DENIED`.

## See also

- [Execution reference](/references/utilities/promise) - `sleep`, `withTimeout`, `withLimit`, `fireAndForget`
- [Model settings: access](/guides/core-concepts/persistent/model-settings#_4-access) - `resolve`, `onMissing`, the write guard
