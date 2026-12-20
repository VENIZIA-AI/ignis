---
title: Utilities
description: Overview of static utility classes in @venizia/ignis and @venizia/ignis-helpers
difficulty: beginner
---

# Utilities

Static-method classes that provide reusable logic for IGNIS applications. Utilities are stateless, and methods take a single options object unless noted otherwise (for example, type guards take the value directly).

## Quick Reference

| Utility | Package | Purpose | Key Members |
| --- | --- | --- | --- |
| **Duration** | `@venizia/ignis-helpers` | Duration units and conversion | `DurationUnits`, `DurationMultipliers.toMilliseconds()`, `.requireMilliseconds()`, `.requireSeconds()` |
| **Echo** | `@venizia/ignis-helpers` | Escaping untrusted values for logs and errors | `Echo.safe()`, `Echo.text()` |
| **Execution** | `@venizia/ignis-helpers` | Frames, sleep, timeouts, concurrency, fire-and-forget | `Execution.run()`, `.current()`, `.sleep()`, `.withTimeout()`, `.withLimit()`, `.fireAndForget()`, `.isPromiseLike()` |
| **JSX** | `@venizia/ignis` | HTML/JSX OpenAPI responses and types | `OpenAPIResponse.htmlContent()`, `OpenAPIResponse.html()`, `Child`, `FC`, `PropsWithChildren` |
| **Modular** | `@venizia/ignis-helpers` | Optional peer loading | `Modular.load()`, `.loadSync()`, `.assertInstalled()`, `.register()`, `.setRoot()`, `.root()` |
| **Parser** | `@venizia/ignis-helpers` | Reading, guarding, and rewriting untyped values | `Parser.toNumber()`, `.toInteger()`, `.toFloat()`, `.toBoolean()`, `.toCamelCase()`, `.toError()`, `.read()` |
| **Request** | `@venizia/ignis-helpers` | Multipart form uploads and download headers | `Multipart.read()`, `.sanitizeFilename()`, `.contentDisposition()`, `RequestReader.readForm()` |
| **Retry** | `@venizia/ignis-helpers` | Backoff-driven retries | `Retry.run()`, `.until()`, `.isTimeout()`, `.delayOf()` |
| **Schema** | `@venizia/ignis` | Zod and OpenAPI schema builders | `OpenAPIResponse.json()`, `.jsonContent()`, `.errors()`, `OpenAPISchema.requiredString()`, `.idParams()`, `EntityId.from()` |
| **Statuses** | `@venizia/ignis` | Lifecycle status code constants | `Statuses`, `CommonStatuses`, `MigrationStatuses`, `UserStatuses`, `RoleStatuses`, `UserTypes` |
| **Timing** | `@venizia/ignis-helpers` | Monotonic clock and task duration logging | `Timing.seconds()`, `Timing.measure()` |
| **Toggle** | `@venizia/ignis-helpers` | Validating `{ use: boolean }` option switches | `Toggle.isUsed()`, `Toggle.pick()` |

Calendar dates (parsing, formatting, adding a month in a time zone) live in [`TemporalHelper`](/extensions/helpers/temporal/). Byte size conversion (`SizeUnits`, `SizeMultipliers`) lives in `@venizia/ignis-helpers/common`.

## What's in This Section

### Data Processing

- [**Parser**](./parse.md) - Safe number and boolean reads, type guards, thrown values, key case conversion, `Echo`, and `Toggle`.
- [**Schema**](./schema.md) - Zod and OpenAPI builders for JSON responses, path params, string constraints, and branded entity IDs.
- [**Statuses**](./statuses.md) - Standardized lifecycle status constants and domain subsets.

### Time & Performance

- [**Timing**](#timing) - `Execution.sleep()` to pause and `Timing.seconds()` to read a monotonic clock.
- [**Duration**](./duration.md) - A unit vocabulary (`IDuration`) and conversion to milliseconds or seconds.
- [**Measure**](./performance.md) - `Timing.measure()` logs how long a task takes.

### Async & HTTP

- [**JSX**](./jsx.md) - HTML and JSX response utilities for server-side rendering and OpenAPI documentation.
- [**Execution**](./promise.md) - Frames, sleeping, timeouts, bounded concurrency, fire-and-forget, and `Cancellation.any()`.
- [**Request**](./request.md) - Multipart form parsing, `RequestReader.readForm()`, and safe `Content-Disposition` headers.
- [**Retry**](./retry.md) - Backoff-driven retries: error-triggered (`Retry.run`) and predicate-driven (`Retry.until`).

### Runtime

- [**Modular**](./module.md) - Loading optional peer dependencies safely, including compiled binaries and dual-build peers.

## Usage Pattern

Import schema, JSX, and status utilities from `@venizia/ignis` (or `@venizia/ignis-kernel`), and runtime utilities from `@venizia/ignis-helpers` (or `@venizia/ignis-helpers/core` for browser-pure utilities):

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse, Statuses } from '@venizia/ignis';
import { DurationUnits, Execution, Parser } from '@venizia/ignis-helpers';

// Pause execution
await Execution.sleep({ duration: { value: 1000, unit: DurationUnits.MILLISECOND } });

// Parse untyped values
const myInt = Parser.toInteger({ input: '1000' }); // 1000
const myFloat = Parser.toFloat({ input: '1234.567', digits: 2 }); // 1234.57
const myBool = Parser.toBoolean({ input: 'true' }); // true

// OpenAPI JSON response
const responseSchema = OpenAPIResponse.json({
  description: 'User data',
  schema: z.object({ id: z.string(), name: z.string() }),
});

// OpenAPI HTML response
const htmlResponseSchema = OpenAPIResponse.html({
  description: 'Dashboard page',
});

// Lifecycle statuses
const order = { status: Statuses.COMPLETED };
if (Statuses.isCompleted(order.status)) {
  console.log('Order is complete');
}
```

## Timing

Two small methods exported from `@venizia/ignis-helpers` (and `@venizia/ignis-helpers/core` for `Timing.seconds()` and `Execution.sleep()`):

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Execution.sleep` | `sleep(opts: { duration: IDuration }): Promise<void>` | required | Resolves after `duration` through `setTimeout`. Throws on invalid, negative, or unsafe durations. |
| `Timing.seconds` | `seconds(): number` | none | Seconds from `performance.now()` rounded to nine decimals. For measuring only, not dates. Starts at zero in each worker thread. |

```typescript
import { DurationUnits, Execution, Timing } from '@venizia/ignis-helpers';

const startedAt = Timing.seconds();
await Execution.sleep({ duration: { value: 250, unit: DurationUnits.MILLISECOND } });
const elapsedSeconds = Timing.seconds() - startedAt; // about 0.25
```

## See Also

- [Helpers Reference](/extensions/helpers/) - Infrastructure helpers (Logger, Redis, Queue, Storage, Cron, Crypto).
- [Execution Frames Guide](/guides/core-concepts/execution) - Request, job, and system frames.
- [Core Concepts](/guides/core-concepts/application/) - Application architecture and lifecycle.
