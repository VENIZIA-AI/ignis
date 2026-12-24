---
title: Error Handling
description: Throw structured errors with getError, catalog domain codes, handle async and transaction failures, and parse IGNIS error responses safely.
difficulty: intermediate
---

# Error Handling

What happens when a service throws in IGNIS, and how do you return a clear client response without leaking SQL or stack traces? Every intentional failure goes through `getError`, and the global error handler turns everything - including Zod and Postgres errors - into one predictable JSON shape.

Think of `getError` as packing a parcel with a shipping label (`statusCode`, `normalized.code`) and an inner packing slip (`extra`, `cause`). In production, the global handler delivers the label and strips the inner slip on 5xx responses so sensitive internals stay in your server logs.

## Throw structured errors and catalog domain codes

Use free-form `getError` calls for invariants or internal failures that clients do not translate. Put domain failures that clients branch on or localize in a typed catalog so two call sites never invent two different codes.

```typescript
import { ErrorScopes, getError, HTTP } from '@venizia/ignis-helpers';
import type { TErrorDefinition, TRegisterErrors } from '@venizia/ignis-helpers';

export const UserErrors = {
  CREATE_DUPLICATE_EMAIL: {
    message: {
      text: 'An account with %{email} already exists.',
      code: 'server.core.user.create.duplicate_email',
    },
    statusCode: HTTP.ResultCodes.RS_4.Conflict,
    category: ErrorScopes.VALIDATION,
    description: 'Sign-up rejected because the email is already registered.',
  },
  NOT_FOUND: {
    message: {
      text: 'User not found.',
      code: 'server.core.user.find.not_found',
    },
    statusCode: HTTP.ResultCodes.RS_4.NotFound,
    category: ErrorScopes.BUSINESS,
    description: 'Requested user record does not exist.',
  },
} as const satisfies Record<string, TErrorDefinition>;

declare module '@venizia/ignis-helpers' {
  interface IErrorKeyRegistry extends TRegisterErrors<typeof UserErrors> {}
}

// Pass the definition via `error` - never spread it.
throw getError({
  error: UserErrors.CREATE_DUPLICATE_EMAIL,
  messageArgs: { email: requestedEmail },
  extra: { accountId },
});
```

Never spread a catalog definition (`getError({ ...UserErrors.NOT_FOUND })`). Spreading bypasses the `error` option, so `category` and `description` fall into `extra` instead of staying structured.

> [!NOTE] Misspelled option keys silently land in extra
> Any key `getError` does not recognize rides into `error.extra`. Writing `getError({ message: 'Down', statuscode: 503 })` compiles with `statusCode: 400` and puts `503` in `extra.statuscode`. Prefer explicit `extra: { ... }` for debugging context and spell option keys carefully.

By default, `401`, `403`, `404`, and `405` thrown via `getError` log at `warn`, and every other status logs at `error`. Pass `logLevel` to `getError` to override that per throw site. See [Error Helper Reference](/extensions/helpers/error/) for the full `getError` surface.

## Handle errors by layer

Let errors flow upward instead of catching and re-wrapping at every boundary:

- **Services** enforce business rules and throw with `getError`. `findOne` and `findById` return the record or `null`, so check for `null` and throw.
- **Controllers** stay thin: validate input through `RouteConfigs`, call the service, and let the global handler format thrown errors.
- **Repositories** rarely need `try`/`catch`. The global handler already maps Postgres SQLSTATE classes `22`, `23`, and `44` (data exceptions, unique/foreign-key/not-null/check constraints, `WITH CHECK OPTION`) to HTTP `400`, and transient conflicts (`40001` serialization failure, `40P01` deadlock) to HTTP `409`. Other classes stay `500`.

```typescript
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  BaseService,
  controller,
  DefaultCRUDRepository,
  get,
  inject,
  model,
  ModelFactory,
  OpenAPIResponse,
  post,
  PostgresIdEnricher,
  PostgresTzEnricher,
  repository,
  service,
  type IAuthRouteConfig,
  type TContextOf,
  type TEntityObject,
} from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { PostgresDataSource } from '#src/datasources';
import { UserErrors } from './user.errors';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull().unique('UQ_User_email'),
  name: text('name').notNull(),
  ...PostgresTzEnricher.generateColumnDefs(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}
export type TUser = TEntityObject<typeof User>;

const hasPostgresConstraint = (opts: { error: unknown; code: string; constraint: string }): boolean => {
  if (!(opts.error instanceof Error) || typeof opts.error.cause !== 'object' || opts.error.cause === null) {
    return false;
  }

  return (
    Reflect.get(opts.error.cause, 'code') === opts.code &&
    Reflect.get(opts.error.cause, 'constraint') === opts.constraint
  );
};

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {
  async createUnique(opts: { data: { email: string; name: string } }) {
    try {
      return await this.create({ data: opts.data });
    } catch (error) {
      if (hasPostgresConstraint({ error, code: '23505', constraint: 'UQ_User_email' })) {
        throw getError({
          error: UserErrors.CREATE_DUPLICATE_EMAIL,
          messageArgs: { email: opts.data.email },
        });
      }

      throw error;
    }
  }
}

@service()
export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  async createUser(opts: { email: string; name: string }): Promise<TUser> {
    const existing = await this.userRepository.findOne({
      filter: { where: { email: opts.email } },
    });

    if (existing) {
      throw getError({
        error: UserErrors.CREATE_DUPLICATE_EMAIL,
        messageArgs: { email: opts.email },
      });
    }

    const { data: user } = await this.userRepository.createUnique({
      data: { email: opts.email, name: opts.name },
    });

    return user;
  }

  async getUserOrFail(opts: { id: string }): Promise<TUser> {
    const user = await this.userRepository.findById({ id: opts.id });

    if (!user) {
      throw getError({ error: UserErrors.NOT_FOUND, extra: { id: opts.id } });
    }

    return user;
  }
}

const CreateUserBody = z.object({
  email: z.email(),
  name: z.string().min(1),
});

const UserResponse = z.object({
  id: z.string(),
  email: z.email(),
  name: z.string(),
});

const RouteConfigs = {
  CREATE_USER: {
    method: HTTP.Methods.POST,
    path: '/',
    request: {
      body: OpenAPIResponse.jsonContent({
        schema: CreateUserBody,
        description: 'Create user payload',
      }),
    },
    responses: OpenAPIResponse.json({ schema: UserResponse, description: 'Created user' }),
  },
  GET_USER: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    request: {
      params: z.object({ id: z.string().min(1) }),
    },
    responses: OpenAPIResponse.json({ schema: UserResponse, description: 'User record' }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService })
    private readonly userService: UserService,
  ) {
    super({ scope: UserController.name });
  }

  override binding(): void {}

  @post({ configs: RouteConfigs.CREATE_USER })
  async createUser(context: TContextOf<typeof RouteConfigs.CREATE_USER>) {
    const data = context.req.valid('json');
    const user = await this.userService.createUser({ email: data.email, name: data.name });

    return context.json(user, HTTP.ResultCodes.RS_2.Created);
  }

  @get({ configs: RouteConfigs.GET_USER })
  async getUser(context: TContextOf<typeof RouteConfigs.GET_USER>) {
    const { id } = context.req.valid('param');
    const user = await this.userService.getUserOrFail({ id });

    return context.json(user, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Two concurrent `createUser` calls with the same email can both pass `findOne` before either inserts. The unique constraint on `email` closes that race, and `createUnique` turns the resulting `23505` error into `409 Conflict`. Both routes above have no `authenticate` configured, so they are public until you attach auth strategies.

## The error response shape

Every error returned by IGNIS uses one envelope:

```typescript
interface IErrorResponse {
  statusCode: number;
  message: string;
  normalized: {
    text: string;
    code: string;
    args: Record<string, unknown>;
  };
  requestId: string;
  extra?: Record<string, unknown>;
  details: {
    url: string;
    path: string;
    stack?: string;
    cause?: unknown;
  };
}
```

There is no top-level `messageCode` - always read `normalized.code`. Key rules to know:

- **Template interpolation:** On an intentional error, `message` has `%{key}` placeholders filled from `normalized.args`, while `normalized.text` keeps the raw template for client-side translation.
- **Validation errors (`422`):** `message` and `normalized.code` come from the **first issue with a custom `params.code`**, falling back to the first issue's raw Zod code (`normalized.args` is always `{}`). Every failing issue is listed in `details.cause` with dot-joined `path` (`'root'` when empty).
- **Production sanitization (fail-closed):** Unset or unrecognized `NODE_ENV` is treated as production. Only `local`, `debug`, `development`, `dev`, and `sit` return `details.stack`, `details.cause` (except 422 issue arrays), and raw Postgres `Detail:`/`Table:`/`Constraint:` lines.
- **5xx errors in production:** Return `"Internal Server Error"` with `statusCode` and `normalized.code`, and drop `extra` except short correlation IDs (`requestId`, `upstreamRequestIds`). A `statusCode` outside `400`-`599` becomes `500`.
- **4xx errors and redaction:** A 4xx `getError` returns its `message` in every environment, so never interpolate secrets or connection strings into it. In production, `extra` and `normalized.args` are redacted with `force: true` regardless of `APP_ENV_LOGGER_DO_REDACT`.

### Customizing the global handler

IGNIS installs its internal server error handler automatically. `@venizia/ignis` exports `BaseAppErrorMiddleware` if you build a custom handler, or you can override `this.getServer().onError(...)` inside `setupMiddlewares()`. Always test errors with `ApplicationError.isApplicationError(error)` - never `instanceof ApplicationError`, which fails across ESM/CJS copies.

## Log errors without losing the stack

Always pass `Error` instances to `%s`, never `%j`. Because `message` and `stack` are non-enumerable on `Error`, `%j` serializes via `JSON.stringify` and silently drops the stack trace (even on `ApplicationError`, where `normalized.text` hides the loss).

```typescript
const logger = this.logger.for('createOrder');

// Good - keeps message and stack, uses child scope [Service-createOrder]
logger.error('Failed to charge order | orderId: %s | error: %s', orderId, error);

// Bad - drops the stack trace
logger.error('Failed to charge order | error: %j', error);
```

Never log passwords, tokens, or raw request payloads. See [Logger Helper](/extensions/helpers/logger/) for log levels and provider setup.

## Async background work and transactions

Never leave an unawaited promise dangling or swallow failures with an empty `catch` or bare `void`. Use `Execution.fireAndForget` for background side effects so rejections are routed to your logger instead of crashing the process:

```typescript
import { Execution } from '@venizia/ignis-helpers';

Execution.fireAndForget({
  logger: this.logger,
  scope: 'sendWelcomeEmail',
  execution: this.emailService.sendWelcome({ userId: user.id }),
});
```

For multi-step writes, use `runInTransaction` so any throw (including a failed commit) rolls back automatically and rethrows the original error. Pass `options: { transaction }` to every repository call inside `execute` - any call without `transaction` silently runs outside it and is not rolled back. Run external side effects **after** `runInTransaction` resolves:

```typescript
await accountRepository.runInTransaction({
  execute: async ({ transaction }) => {
    await accountRepository.debit({ id: opts.from, amount: opts.amount, options: { transaction } });
    await accountRepository.credit({ id: opts.to, amount: opts.amount, options: { transaction } });
  },
});
```

## Parse errors on the client

Validate the wire payload with Zod, branch on `normalized.code`, and rebuild an `ApplicationError` with `fromError` or throw a catalogued client error with `getError`:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { fromError } from '@venizia/ignis-helpers/core';
import { z } from 'zod';

const ErrorEnvelopeSchema = z.object({
  statusCode: z.number(),
  message: z.string(),
  normalized: z.object({
    text: z.string(),
    code: z.string(),
    args: z.record(z.string(), z.unknown()).default({}),
  }),
  requestId: z.string().optional(),
  extra: z.record(z.string(), z.unknown()).optional(),
});

const fetchUser = async (opts: { id: string }) => {
  const response = await fetch(`/api/users/${encodeURIComponent(opts.id)}`, {
    headers: { [HTTP.Headers.ACCEPT]: HTTP.HeaderValues.APPLICATION_JSON },
  });

  if (!response.ok) {
    const parsed = ErrorEnvelopeSchema.parse(await response.json());
    throw fromError({ error: parsed });
  }

  return response.json();
};
```

## See also

- [Error Helper Reference](/extensions/helpers/error/)
- [Transactions](/guides/core-concepts/persistent/transactions#runintransaction)
- [Troubleshooting Tips](./troubleshooting-tips)
