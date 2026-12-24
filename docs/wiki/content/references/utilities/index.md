---
title: Utilities
description: Overview of static utility classes in @venizia/ignis and @venizia/ignis-helpers
difficulty: beginner
---

# Utilities

Stateless static-method classes for common IGNIS tasks. Methods take one options object, except type guards and `Toggle.pick`, which take the checked value first.

Import `OpenAPIResponse`, `OpenAPISchema`, `EntityId`, and status classes from `@venizia/ignis` (or `@venizia/ignis-kernel`). Import runtime utilities from `@venizia/ignis-helpers`; browser-pure subsets are also exported from `@venizia/ignis-helpers/common` or `@venizia/ignis-helpers/core`.

## Quick Reference

| Utility | Package | Purpose | Key Members |
| --- | --- | --- | --- |
| [**Duration**](./duration.md) | `@venizia/ignis-helpers` | Fixed-length duration units and conversion | `DurationUnits`, `DurationMultipliers.toMilliseconds()`, `.requireMilliseconds()`, `.requireSeconds()` |
| [**Echo**](./parse.md#echo) | `@venizia/ignis-helpers` | Escaping untrusted values for logs and errors | `Echo.safe()`, `Echo.text()` |
| [**Execution**](./promise.md) | `@venizia/ignis-helpers` | Frames, sleep, timeouts, concurrency, fire-and-forget | `Execution.run()`, `.current()`, `.sleep()`, `.withTimeout()`, `.withLimit()`, `.fireAndForget()`, `.isPromiseLike()`, `Cancellation.any()` |
| [**JSX**](./jsx.md) | `@venizia/ignis` | HTML/JSX OpenAPI responses and types | `OpenAPIResponse.htmlContent()`, `.html()`, `Child`, `FC`, `PropsWithChildren` |
| [**Modular**](./module.md) | `@venizia/ignis-helpers` | Optional peer loading and compiled binaries | `Modular.load()`, `.loadSync()`, `.assertInstalled()`, `.register()`, `.setRoot()`, `.root()` |
| [**Parser**](./parse.md) | `@venizia/ignis-helpers` | Safe reads, type guards, thrown values, key casing | `Parser.toNumber()`, `.toInteger()`, `.toFloat()`, `.toBoolean()`, `.toDelimitedArray()`, `.blankToUndefined()`, `.toCamelCase()`, `.toError()`, `.read()` |
| [**Request**](./request.md) | `@venizia/ignis-helpers` | Multipart uploads and safe download headers | `Multipart.read()`, `.sanitizeFilename()`, `.contentDisposition()`, `RequestReader.readForm()` |
| [**Retry**](./retry.md) | `@venizia/ignis-helpers` | Backoff-driven retries | `Retry.run()`, `.until()`, `.isTimeout()`, `.delayOf()` |
| [**Schema**](./schema.md) | `@venizia/ignis` | Zod and OpenAPI schema builders | `OpenAPIResponse.json()`, `.jsonContent()`, `.errors()`, `OpenAPISchema.requiredString()`, `.idParams()`, `EntityId.from()` |
| [**Statuses**](./statuses.md) | `@venizia/ignis` | Lifecycle status code constants | `Statuses`, `CommonStatuses`, `MigrationStatuses`, `UserStatuses`, `RoleStatuses`, `UserTypes` |
| [**Timing**](./performance.md) | `@venizia/ignis-helpers` | Monotonic clock and task duration logging | `Timing.seconds()`, `Timing.measure()` |
| [**Toggle**](./parse.md#toggle) | `@venizia/ignis-helpers` | Validating `{ use: boolean }` option switches | `Toggle.isUsed()`, `Toggle.pick()` |

Calendar dates live in [`TemporalHelper`](/extensions/helpers/temporal/). Byte-size conversion (`SizeUnits`, `SizeMultipliers`) lives in `@venizia/ignis-helpers/common`.

## See also

- [Helpers Reference](/extensions/helpers/) - Infrastructure helpers (Logger, Redis, Queue, Storage, Cron, Crypto).
- [Execution Frames Guide](/guides/core-concepts/execution) - Request, job, and system frames.
- [Core Concepts](/guides/core-concepts/application/) - Application architecture and lifecycle.
