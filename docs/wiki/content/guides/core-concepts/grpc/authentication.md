---
title: gRPC auth - authentication and authorization
description: Protect gRPC methods with authenticate and authorize, and send tokens from a client
---

# gRPC authentication and authorization

How do you lock down a gRPC method so only signed-in, authorized callers reach your handler? RPCs take the same `authenticate` and `authorize` settings as REST routes, enforced identically on both ports.

```typescript
import { create } from '@bufbuild/protobuf';
import { Code, ConnectError } from '@connectrpc/connect';
import { Authentication, unary } from '@venizia/ignis';
import { GetNoteResponseSchema, type GetNoteRequest } from './generated/notes/v1/notes_pb';

@unary({
  configs: {
    name: 'getNote',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: { action: 'read', resource: 'Note' },
  },
})
async getNote(opts: { request: GetNoteRequest }) {
  const note = await this.noteService.findById({ id: opts.request.id });

  if (!note) {
    throw new ConnectError('Note not found', Code.NotFound);
  }

  return create(GetNoteResponseSchema, {
    note: { id: note.id, title: note.title, body: note.body },
  });
}
```

> [!WARNING] Public by default and authenticate-only scope
> Omitting `authenticate` leaves the RPC public. Setting `authenticate` with no strategy stops boot. `authorize: { action: 'read', resource: 'Note' }` checks resource-level permission (not per-record ownership), and using `authenticate` without `authorize` (or row-level scoping) lets **any signed-in user reach every record**.

## Register the authentication strategy

Configure the [authentication component](/extensions/components/authentication/) in `preConfigure()` and register the strategy class:

```typescript
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  JOSEStandards,
  JWSAuthenticationStrategy,
} from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

// inside preConfigure()
this.bind({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWS,
  options: {
    jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
    claims: { issuer: 'notes', audience: 'notes' },
    getTokenExpiresFn: () => {
      return 3_600;
    },
  },
});
this.component(AuthenticateComponent);

AuthenticationStrategyRegistry.getInstance().register({
  container: this,
  strategies: [{ name: Authentication.STRATEGY_JWT, strategy: JWSAuthenticationStrategy }],
});
```

An unregistered strategy name logs an error at startup, and calls relying on it fail (`unauthenticated` in `any` mode; `internal` in `all` mode).

## Require permissions

`authorize` runs after `authenticate` via the [authorization component](/extensions/components/authorization/). Pass one spec or an array (every spec must allow):

| Field | Type | Default | Meaning |
|---|---|---|---|
| `authenticate.strategies` | `string[]` | required (when `authenticate` is set) | Strategy names; empty stops boot |
| `authenticate.mode` | `TAuthMode` | `AuthenticationModes.ANY` (`'any'`) | One strategy (`ANY`) or every strategy (`ALL`) |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[]` | none | Permission check(s) run after authentication |

## Send a token from a gRPC client

Strategies read request headers (gRPC metadata). Attach the bearer token in a client interceptor (or `-H "authorization: Bearer $TOKEN"` with `grpcurl`):

```typescript
import { createClient, type Interceptor } from '@connectrpc/connect';
import { createGrpcTransport } from '@connectrpc/connect-node';
import { AppEnvs } from '@venizia/ignis-helpers';
import { NotesService } from './generated/notes/v1/notes_pb';

const bearer = (opts: { token: string }): Interceptor => {
  return (next) => {
    return (request) => {
      request.header.set('authorization', `Bearer ${opts.token}`);

      return next(request);
    };
  };
};

const client = createClient(
  NotesService,
  createGrpcTransport({
    baseUrl: 'http://127.0.0.1:50051',
    interceptors: [bearer({ token: AppEnvs.getRequired('APP_ENV_API_TOKEN') })],
  }),
);
```

Missing or invalid credentials answer `unauthenticated`; denied permissions answer `permission_denied`. In both cases the handler never runs, and client-streaming or bidi calls are refused before the first message is read.

## Server interceptors run before authentication

ConnectRPC interceptors from [component options](/guides/core-concepts/grpc/configuration#component-options) wrap the whole call, including `authenticate` and `authorize`. Use them for logging and metrics; do not read the signed-in user before `await next()`.

All auth middlewares complete before the handler starts, so code after `await next()` in an auth middleware does not wrap the handler. A call that passes auth also has its [idle timeout](/guides/core-concepts/grpc/deadlines-and-timeouts#idle-timeout) lifted while it runs.
