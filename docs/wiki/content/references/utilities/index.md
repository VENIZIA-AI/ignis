# Utilities

Static-method classes providing common, reusable logic for the IGNIS framework. All utilities are stateless and easy to use, and every method takes one options object.

The helpers utilities used to be bare functions (`int`, `sleep`, `executePromiseWithLimit`, ...). Those names are removed; `bun run devz codemod namespace-functions` moves your calls to the class form.

## Quick Reference

| Utility | Package | Purpose | Key Functions |
|---------|---------|---------|---------------|
| **Duration** | `ignis-helpers` | Duration units and conversion | `DurationUnits`, `DurationMultipliers.toMilliseconds()`, `.parseToMilliseconds()` |
| **Echo** | `ignis-helpers` | A caller's value made safe for a log line | `Echo.safe()`, `.text()` |
| **JSX** | `ignis` | HTML/JSX responses | `OpenAPIResponse.htmlContent()`, `OpenAPIResponse.html()` |
| **Modular** | `ignis-helpers` | Optional peer loading | `Modular.load()`, `.loadSync()` |
| **Parser** | `ignis-helpers` | Reading and rewriting untyped values | `Parser.toInteger()`, `.toFloat()`, `.toBoolean()`, `.toCamelCase()` |
| **Timing** | `ignis-helpers` | Execution timing | `Timing.measure()`, `.seconds()` |
| **Promise** | `ignis-helpers` | Promise helpers | `Execution.withLimit()`, `.withTimeout()`, `Execution.isPromiseLike()`, `Parser.toError()` |
| **Request** | `ignis-helpers` | HTTP utilities | `Multipart.read()`, `.sanitizeFilename()`, `.contentDisposition()` |
| **Retry** | `ignis-helpers` | Backoff-driven retries | `Retry` |
| **Schema** | `ignis` | Zod schema helpers | `OpenAPIResponse.jsonContent()`, `.jsonResponse()`; `OpenAPISchema.requiredString()`, `.idParams()` |
| **Statuses** | `ignis` | Status code constants | `Statuses`, `CommonStatuses`, `UserStatuses`, `RoleStatuses` |
| **Timing** | `ignis-helpers` | Pause and measure | `Execution.sleep()`, `.withTimeout()`, `Timing.seconds()` |

Calendar dates - parsing, formatting, adding a month in a time zone - live in [`TemporalHelper`](/extensions/helpers/temporal/).

## What's in This Section

### Data Processing

- [**Parser**](./parse.md) - Safe number and boolean reads, type guards, thrown values, and key case conversion
- [**Schema**](./schema.md) - Helpers for creating Zod schemas for OpenAPI request/response validation
- [**Statuses**](./statuses.md) - Standardized status code constants for entity lifecycle management

### Time & Performance

- [**Timing**](#timing) - `Execution.sleep()` to pause, `Timing.seconds()` to read a high-resolution clock
- [**Duration**](./duration.md) - A unit vocabulary, written-duration parsing, and conversion between units and milliseconds
- [**Measure**](./performance.md) - `Timing.measure()` logs how long a task takes

### Async & HTTP

- [**JSX**](./jsx.md) - HTML and JSX response utilities for server-side rendering and OpenAPI documentation
- [**Promise**](./promise.md) - Helper functions for working with Promises including concurrency limiting and value transformation
- [**Request**](./request.md) - HTTP request utilities for parsing multipart form data and creating secure Content-Disposition headers
- [**Retry**](./retry.md) - Backoff-driven retry helpers on `Retry` - error-triggered (`Retry.run`) and predicate-driven (`Retry.until`)

### Runtime

- [**Modular**](./module.md) - Loading an optional peer dependency with a clear install error

## Usage Pattern

Utilities are imported from `@venizia/ignis` (schema, JSX, and status helpers) or `@venizia/ignis-helpers` (runtime utilities):

```typescript
import { OpenAPIResponse, OpenAPISchema, Statuses } from '@venizia/ignis';
import { Execution, Parser, Timing } from '@venizia/ignis-helpers';

// Timing
await Execution.sleep({ duration: { value: 1000, unit: DurationUnits.MILLISECOND } });

// Parse
const myInt = Parser.toInteger({ input: '1000' }); // 1000
const myFloat = Parser.toFloat({ input: '1234.567', digits: 2 }); // 1234.57
const myBool = Parser.toBoolean({ input: 'true' }); // true

// Schema (for OpenAPI JSON routes)
const responseSchema = OpenAPIResponse.json({
  description: 'User data',
  schema: z.object({ id: z.string(), name: z.string() }),
});

// JSX (for HTML routes)
const htmlResponseSchema = OpenAPIResponse.html({
  description: 'Dashboard page',
});

// Statuses
const order = { status: Statuses.COMPLETED };
if (Statuses.isCompleted(order.status)) {
  console.log('Order is complete');
}
```

## Timing

Two small methods with no page of their own. Both ship from the root of `@venizia/ignis-helpers`. The old `sleep(ms)` and `hrTime()` functions are removed.

| Method | Signature | What it does |
|---|---|---|
| `Execution.sleep` | `sleep({ duration: IDuration }): Promise<void>` | Resolves after `duration`, through `setTimeout` |
| `Timing.seconds` | `seconds(): number` | Seconds from `performance.now()`, to nine decimals - for measuring, not for dates. Starts at zero in each worker thread |

```typescript
import { Execution, Timing } from '@venizia/ignis-helpers';

const startedAt = Timing.seconds();
await Execution.sleep({ duration: { value: 250, unit: DurationUnits.MILLISECOND } });
const elapsedSeconds = Timing.seconds() - startedAt; // about 0.25
```

**Files:**

- [`packages/helpers/src/modules/execution/execution.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/execution/execution.ts) - `Execution.sleep`
- [`packages/helpers/src/modules/timing/timing.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/timing/timing.ts) - `Timing.seconds`

> **Related:** [Helpers Reference](/extensions/helpers/) | [Core Concepts Guide](../../guides/core-concepts/application/)
