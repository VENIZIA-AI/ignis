---
title: gRPC errors and status codes
description: How thrown errors, PostgreSQL errors, and middleware responses map to gRPC status codes
---

# gRPC errors and status codes

What happens when a gRPC handler throws an IGNIS error instead of a ConnectRPC error? IGNIS translates 4xx errors from `getError()` or Hono's `HTTPException`, plus request-caused PostgreSQL errors, into gRPC status codes through its built-in `AppErrorMiddleware`.

```typescript
import { getError, HTTP } from '@venizia/ignis-helpers';

throw getError({ statusCode: HTTP.ResultCodes.RS_4.NotFound, message: 'No such note' });
```

## HTTP status to gRPC code

| Thrown `statusCode` | gRPC code |
|---|---|
| `400`, `422` | `invalid_argument` |
| `401` | `unauthenticated` |
| `403` | `permission_denied` |
| `404` | `not_found` |
| `409` | `aborted` |
| `429` | `resource_exhausted` |
| Other 4xx | `failed_precondition` |
| 5xx or any other error | `internal` (message hidden) |

Custom `onError` handlers overridden on your application are **not** used for RPCs.

## Errors that answer internal

These always return `internal` with no detail, regardless of any status field:

- Errors from other libraries (such as raw `ZodError`), except request-caused [PostgreSQL errors](#database-errors)
- Any 5xx `getError()`
- An `authenticate` or `authorize` middleware returning without calling `next()`

Convert validation failures into a 4xx `getError()`:

```typescript
const parsed = DraftSchema.safeParse(opts.request);

if (!parsed.success) {
  throw getError({ statusCode: HTTP.ResultCodes.RS_4.BadRequest, message: 'Title is required' });
}
```

## Database errors

Request-caused PostgreSQL errors (unwrapped up to 10 `cause` hops deep) map to gRPC codes with the same public-message policy as REST:

| PostgreSQL SQLSTATE | gRPC code |
|---|---|
| `23505` (unique) | `already_exists` |
| `23503` (foreign key), other class `23` (`23000`, `23001`, `23P01`), class `44` (`44000`) | `failed_precondition` |
| `23502` (not null), `23514` (check), class `22` data exceptions | `invalid_argument` |
| `40001` (serialization), `40P01` (deadlock) | `aborted` |

Outside development environments, the message names only the error kind (no detail, table, or constraint). Other database errors, including SQLite errors, answer `internal`.

## Throw or read `ConnectError` directly

Throw `ConnectError` to send a gRPC code verbatim (it bypasses `AppErrorMiddleware` and is not logged):

```typescript
import { Code, ConnectError } from '@connectrpc/connect';

throw new ConnectError('Try again later', Code.Unavailable);
```

Read failures on the client with `ConnectError.from`:

```typescript
import { Code, ConnectError } from '@connectrpc/connect';

try {
  await client.sayHello({ name: 'Ada' });
} catch (error) {
  const failure = ConnectError.from(error);

  if (failure.code === Code.Unauthenticated) {
    // failure.rawMessage holds the server's text
  }
}
```

## Framework and protocol errors

| Situation | Answer |
|---|---|
| Message over `limits.maxMessageSize` | `resource_exhausted` |
| Malformed payload | `invalid_argument` |
| Compressed request | `unimplemented` |
| Deadline passed (handler honored `rpc.signal`) | `deadline_exceeded` |
| Client cancelled | `canceled` |
| Server stopping, call aborted | `unavailable` |
| Request over `server.maxRequestBodySize` (application port) | HTTP `413` |
| `application/grpc` content type on application port | HTTP `415` |
| Bidi stream on application port | HTTP `505` |
| Unknown method or non-`POST` on native port | `unimplemented` |

## Logging

Every failed RPC except `ConnectError` is logged once. `401`, `403`, `404`, and `405` from `getError()` or `HTTPException` log at `warn`; everything else logs at `error` unless `getError({ logLevel })` overrides it. Native calls log as `grpc://<host><mounted-path>` with `<host>` truncated to 261 characters and sanitized from the caller's `:authority` header (untrusted text).

## When a middleware answers before the RPC

If global middleware (rate limiter, firewall) answers before the RPC runs, native clients receive a trailers-only error with the response's `message` (at most 1,024 percent-encoded bytes) and non-connection headers such as `retry-after`. Connect and gRPC-Web clients apply the same mapping:

| HTTP status | gRPC code |
|---|---|
| `400` | `internal` |
| `401` | `unauthenticated` |
| `403` | `permission_denied` |
| `404` | `unimplemented` |
| `429`, `502`, `503`, `504` | `unavailable` |
| Any other status | `unknown` |

If an `authenticate` or `authorize` middleware returns a `Response`, a 4xx uses the thrown-error table above and anything else becomes `internal`, without forwarding response body or headers.
