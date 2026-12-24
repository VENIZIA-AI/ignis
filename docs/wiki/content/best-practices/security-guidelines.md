---
title: Security Guidelines
description: Protect IGNIS applications with secret redaction, Zod validation, route auth, SQL-level hidden fields, safe uploads, CORS, body limits, and rate limiting.
difficulty: intermediate
---

# Security Guidelines

Which security checks does IGNIS turn on for you, and which doors stay open until you wire them? IGNIS enables fail-closed production error sanitization, log redaction, parameterized SQL, and a 5 MiB default body limit out of the box - while route authentication, authorization checks, CORS, security headers, rate limiting, and upload file-count caps stay opt-in.

Think of the framework like an office with solid locks on the doors: the locks are installed, but a route without `authenticate` or an upload handler without `maxFiles` still stands wide open.

## Secrets and log redaction

Never hard-code credentials or read raw `process.env` in application code. Read required values through `AppEnvs.getRequired('APP_ENV_...')` (`AppEnvs` drops any variable that does not start with the `APP_ENV` prefix, or `APPLICATION_ENV_PREFIX` if overridden).

Passing an options object or broker URL directly to a logger can still leak secrets. Use `Redact` from `@venizia/ignis-helpers`:

```typescript
import { Redact } from '@venizia/ignis-helpers';

const logger = this.logger.for('connect');
logger.info('Options: %s', Redact.secrets({ value: connectionOptions }));
logger.info('Broker: %s', Redact.urlCredentials({ url: brokerUrl }));
```

- `Redact.secrets({ value })` masks secret-shaped key names case-insensitively at any depth (`password`, `secret`, `token`, `apiKey`, `privateKey`, `authorization`, `*_token`, `*_secret`, `*_credential`, `*_password`, Vault wire keys, auth/cookie headers, and named signing/card/session keys) with `'[REDACTED]'`. Plain names like `primaryKey`, `cacheKey`, and `code` stay visible.
- String values are scrubbed for URL userinfo (`scheme://user:password@host`), `Bearer`/`Basic` credentials, and credential query parameters. The request spy also masks OAuth callback `code` and `state` query parameters.
- `Redact.urlCredentials({ url })` strips the password from a URL's authority (`mqtts://user:pass@host` becomes `mqtts://user:[REDACTED]@host`); invalid URLs or URLs without a password return unchanged.
- `Redact.secrets` and `Redact.toJSONSafe` reproject `Error` `name`/`message`/`stack`, replace cycles with `'[Circular]'`, summarize buffers/typed arrays as `[Binary N bytes]`, and cap strings at `APP_ENV_LOGGER_MAX_STRING_LENGTH` (default `2048`; `0` disables capping). Note that `Map` and `Set` values are not summarized - `Object.entries` flattens them to `{}`.

> [!WARNING] Never set APP_ENV_LOGGER_DO_REDACT to false in production
> `APP_ENV_LOGGER_DO_REDACT=false` disables `Redact.secrets` and `Redact.urlCredentials` (the check is fail-closed: only the literal string `false` turns it off). Pass `force: true` to mask regardless of that switch, but remember the output is a lossy log-shaped copy (strings capped, shared references marked `[Circular]`, key-name matching only) - never send it as an application payload.

## Input validation, authentication, and authorization

Validate every route input with Zod schemas in `RouteConfigs`. Invalid payloads fail with `422` before reaching your handler.

Protect routes by registering `AuthenticateComponent` and setting `authenticate` on the route config:

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  BaseRESTController,
  controller,
  inject,
  OpenAPIResponse,
  post,
  type IAuthRouteConfig,
  type TContextOf,
} from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import { UserService } from '#src/services';

// Augment IAuthUser once in your app for custom claims:
// declare module '@venizia/ignis' { interface IAuthUser { roles?: Array<{ identifier: string }> } }

const CreateUserBody = z.object({
  email: z.email(),
  age: z.number().int().min(18),
  role: z.enum(['user', 'admin']),
});

const RouteConfigs = {
  CREATE_USER: {
    method: HTTP.Methods.POST,
    path: '/',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    request: {
      body: OpenAPIResponse.jsonContent({
        schema: CreateUserBody,
        description: 'New user payload',
      }),
    },
    responses: OpenAPIResponse.json({
      schema: z.object({ id: z.string() }),
      description: 'Created user id',
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/admin/users' })
export class AdminUserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService })
    private userService: UserService,
  ) {
    super({ scope: AdminUserController.name });
  }

  override binding(): void {}

  @post({ configs: RouteConfigs.CREATE_USER })
  async createUser(context: TContextOf<typeof RouteConfigs.CREATE_USER>) {
    const user = context.get(Authentication.CURRENT_USER);
    const isAdmin =
      user?.roles?.some((role) => {
        return role.identifier === 'admin';
      }) ?? false;

    if (!isAdmin) {
      throw getError({ statusCode: HTTP.ResultCodes.RS_4.Forbidden, message: 'Forbidden' });
    }

    const body = context.req.valid('json');
    const created = await this.userService.createUser({ data: body });

    return context.json({ id: created.id }, HTTP.ResultCodes.RS_2.Created);
  }
}
```

> [!WARNING] Authentication alone lets any signed-in user reach every record
> Setting `authenticate` verifies identity only. Always enforce role checks, ownership checks, or authorization policies - without them, any signed-in user can reach every record on that route. When refreshing tokens or permissions, always read current state from the database rather than trusting claims in the old token.

## Hide sensitive columns at the SQL level

List sensitive fields in `@model({ settings: { properties: { hidden: [...] } } })` so repository reads exclude them in the `SELECT` list - they never leave Postgres:

```typescript
import {
  DefaultCRUDRepository,
  model,
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  repository,
} from '@venizia/ignis';
import { PostgresDataSource } from '#src/datasources';
import { eq } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  apiSecret: text('api_secret'),
  ...PostgresTzEnricher.generateColumnDefs(),
});

@model({
  settings: {
    properties: { hidden: ['passwordHash', 'apiSecret'] },
  },
})
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {
  // Keep explicit hidden-column queries inside the repository, never in a service or controller.
  async findCredentialsByEmail(opts: { email: string }) {
    const [row] = await this.connector
      .select({ id: userTable.id, passwordHash: userTable.passwordHash })
      .from(userTable)
      .where(eq(userTable.email, opts.email))
      .limit(1);

    return row ?? null;
  }
}
```

See [Hidden Properties](/references/base/models-reference/hidden-properties) for full details.

## File uploads and downloads

Caller-supplied filenames can traverse directories (`../../../etc/passwd`) or inject download headers. Sanitize names with `Multipart.sanitizeFilename`, set headers with `Multipart.contentDisposition`, and parse uploads with `Multipart.read`:

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
  post,
  type IAuthRouteConfig,
  type TContextOf,
} from '@venizia/ignis';
import {
  ContentDispositionTypes,
  HTTP,
  Multipart,
  MultipartStorages,
} from '@venizia/ignis-helpers';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const RouteConfigs = {
  UPLOAD: {
    method: HTTP.Methods.POST,
    path: '/upload',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    responses: OpenAPIResponse.json({
      schema: z.object({ uploaded: z.array(z.string()) }),
      description: 'Uploaded file names',
    }),
  },
  DOWNLOAD: {
    method: HTTP.Methods.GET,
    path: '/{filename}',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    request: {
      params: z.object({ filename: z.string().min(1) }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Ok]: { description: 'Binary file stream' },
    },
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/files' })
export class FileController extends BaseRESTController {
  constructor() {
    super({ scope: FileController.name });
  }

  override binding(): void {}

  @post({ configs: RouteConfigs.UPLOAD })
  async uploadFile(context: TContextOf<typeof RouteConfigs.UPLOAD>) {
    // Open default: omitting `maxFiles` leaves the file count unlimited.
    const { files } = await Multipart.read({
      context,
      storage: MultipartStorages.DISK,
      uploadDir: './uploads',
      maxFiles: 5,
    });

    return context.json(
      {
        uploaded: files.map((file) => {
          return file.filename ?? '';
        }),
      },
      HTTP.ResultCodes.RS_2.Ok,
    );
  }

  @get({ configs: RouteConfigs.DOWNLOAD })
  async downloadFile(context: TContextOf<typeof RouteConfigs.DOWNLOAD>) {
    const { filename } = context.req.valid('param');
    const safeFilename = Multipart.sanitizeFilename({ filename });
    const fileBuffer = await readFile(path.join('./uploads', safeFilename));

    return new Response(fileBuffer, {
      headers: {
        [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_OCTET_STREAM,
        [HTTP.Headers.CONTENT_DISPOSITION]: Multipart.contentDisposition({
          filename: safeFilename,
          type: ContentDispositionTypes.ATTACHMENT,
        }),
      },
    });
  }
}
```

Both routes above set `authenticate` only, so any signed-in user can upload or download any file until you check file ownership. Always validate MIME type, file extension, and size before storing or serving caller-supplied files; `Multipart.read` defaults to `MultipartStorages.MEMORY` and imposes **no `maxFiles` limit** unless you set one. See [Request Utilities](/references/utilities/request).

## CORS, body limits, and security headers

Configure `cors` and `bodyLimit` in the `Application` constructor `config` so IGNIS installs them ahead of every route (including early `413` and `400` responses):

```typescript
import { DurationUnits, HTTP, SizeUnits } from '@venizia/ignis-helpers';

const application = new MyApplication({
  scope: 'MyApp',
  config: {
    path: { base: '/api', isStrict: true },
    middlewares: {
      cors: {
        enable: true,
        path: '/api/*',
        origin: ['https://app.example.com'],
        allowMethods: [HTTP.Methods.GET, HTTP.Methods.POST, HTTP.Methods.PATCH, HTTP.Methods.DELETE],
        allowHeaders: [
          HTTP.Headers.CONTENT_TYPE,
          HTTP.Headers.AUTHORIZATION,
          HTTP.Headers.REQUEST_TRACING_ID,
        ],
        exposeHeaders: [HTTP.Headers.REQUEST_TRACING_ID],
        credentials: true,
        maxAge: { value: 24, unit: DurationUnits.HOUR },
      },
      bodyLimit: {
        enable: true,
        maxSize: { value: 1, unit: SizeUnits.MEGABYTE },
      },
    },
  },
});
```

Watch these surprising defaults on `configs.middlewares`:

- **Read before `staticConfigure()`:** Mutating `bodyLimit` later throws at boot; mutating `cors` later is **silently ignored**.
- **Unknown keys are silently ignored:** `configs.middlewares` accepts an index signature, so `middlewares: { csrf: { ... } }` compiles and does nothing. Register other Hono middlewares (such as `secureHeaders` from `hono/secure-headers`) inside `setupMiddlewares()`.
- **Body limit scoping:** Every route gets a **5 MiB** limit by default. Setting `bodyLimit.path` replaces that global default and leaves every other path unlimited. Use `BodyLimits.route({ maxSize })` for one route that needs a larger body.
- **CORS wildcard + credentials:** `origin: '*'` with `credentials: true` refuses to boot.

See [Middlewares Reference](/references/base/middlewares) for wildcard origin rules and middleware order.

Add response security headers inside `setupMiddlewares()`:

```typescript
import { BaseApplication } from '@venizia/ignis';
import { secureHeaders } from 'hono/secure-headers';

export abstract class MyApplication extends BaseApplication {
  override setupMiddlewares(): void {
    this.getServer().use(
      '*',
      secureHeaders({
        xFrameOptions: 'DENY',
        xContentTypeOptions: 'nosniff',
        referrerPolicy: 'strict-origin-when-cross-origin',
      }),
    );
  }
}
```

## Rate limiting

For multi-replica deployments, store rate-limit counters in Redis rather than an in-process `Map` (an in-memory map lets a caller multiply the limit by your replica count). Close the Redis client when the application stops:

```typescript
import {
  AppEnvs,
  DurationUnits,
  HTTP,
  RedisSingleHelper,
  type IDuration,
} from '@venizia/ignis-helpers';
import { defineMiddleware } from 'hono/handler';

const redis = new RedisSingleHelper({
  name: 'rate-limiter',
  host: AppEnvs.getRequired('APP_ENV_REDIS_HOST'),
  port: AppEnvs.getRequired('APP_ENV_REDIS_PORT'),
  password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
});

application.registerPostStopHook({
  identifier: 'close-rate-limiter-redis',
  hook: async () => {
    await redis.disconnect();
  },
});

const createRateLimiter = (opts: { prefix: string; max: number; window: IDuration }) => {
  return defineMiddleware(async (context, next) => {
    // Only trust x-forwarded-for / x-real-ip when your reverse proxy overwrites them.
    const clientIp =
      context.req.header('x-real-ip') ?? context.req.header('x-forwarded-for') ?? 'unknown';
    const key = `ratelimit:${opts.prefix}:${clientIp}`;

    const count = await redis.incr({ key });
    if (count === 1) {
      await redis.expire({ key, expiresIn: opts.window });
    }

    if (count > opts.max) {
      return context.json(
        {
          statusCode: HTTP.ResultCodes.RS_4.TooManyRequests,
          message: 'Too many requests. Try again later.',
        },
        HTTP.ResultCodes.RS_4.TooManyRequests,
      );
    }

    return next();
  });
};

// Call inside setupMiddlewares() BEFORE application.start() mounts routes;
// calling getServer().use() after start() will not run for mounted routes.
application.getServer().use(
  '/api/auth/login',
  createRateLimiter({
    prefix: 'login',
    max: 5,
    window: { value: 15, unit: DurationUnits.MINUTE },
  }),
);
```

Note the small race in `incr` followed by `expire`: if the process crashes between the two calls, the key persists without a TTL; for strict atomic windows, use a Redis Lua script.

## SQL injection, security logging, and production errors

Repository methods (`find` with `limit`, `findOne`, `create`) and Drizzle's `sql` tagged templates parameterize values automatically. Never interpolate user input into `sql.raw(...)`; if you need a dynamic table or column name inside a repository method, check it against an explicit allowlist and wrap it in `sql.identifier(...)`.

Log authentication failures and permission changes with the user ID (never the password or email) via `this.logger.for('login')`:

```typescript
import { BaseService, inject, type TRouteContext } from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import { UserRepository } from '#src/repositories';

export class AuthService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private userRepository: UserRepository,
  ) {
    super({ scope: AuthService.name });
  }

  async login(opts: { email: string; password: string; context: TRouteContext }) {
    const logger = this.logger.for('login');
    const ip = opts.context.req.header('x-real-ip') ?? 'unknown';
    const credentials = await this.userRepository.findCredentialsByEmail({ email: opts.email });

    if (!credentials || !(await this.verifyPassword({ password: opts.password, hash: credentials.passwordHash }))) {
      logger.warn('Failed login | userId: %s | ip: %s', credentials?.id ?? 'unknown', ip);
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid credentials',
      });
    }

    logger.info('Successful login | userId: %s | ip: %s', credentials.id, ip);
    return this.issueToken({ userId: credentials.id });
  }
}
```

Global error sanitization is **fail-closed**: any unset or non-development `NODE_ENV` hides stack traces, raw database details, and 5xx error messages. Because 4xx `getError` messages are returned in every environment, never include internal detail in them. See [Error Handling](./error-handling#the-error-response-shape) and run `bun audit` in CI to catch vulnerable dependencies.

## See also

- [Middlewares Reference](/references/base/middlewares)
- [Authentication Component](/extensions/components/authentication/)
- [Error Handling](./error-handling#the-error-response-shape)
