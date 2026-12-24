---
title: Troubleshooting Tips
description: Diagnose startup failures, 404 routes, missing DI bindings, 401 auth errors, request IDs, and 422 Zod validation payloads in IGNIS.
difficulty: beginner
---

# Troubleshooting Tips

Your IGNIS server refuses to boot, returns `404` on a route you just wrote, or rejects a valid-looking payload with `422`. Where do you look first?

Think of this page as a breaker panel: match the symptom, turn on the one diagnostic switch that exposes it, and read the exact output.

## Startup, routing, and DI failures

| Symptom | Likely cause | Fix |
|---|---|---|
| `[getRequired] APP_ENV_... is not set` | Required env var missing, blank, or missing the `APP_ENV` prefix (`AppEnvs` drops unprefixed keys) | Add the `APP_ENV_`-prefixed variable to `.env` (or `.env.test` in tests); remember `APP_ENV_APPLICATION_SECRET`, `APP_ENV_JWT_SECRET`, and `APP_ENV_POSTGRES_*` are convention keys read by your app |
| `IGNIS requires Bun >= 1.5` | Running under Node or an older Bun version | Switch to Bun 1.5 or later |
| `Error: listen EADDRINUSE` | Port already bound | Set `APP_ENV_SERVER_PORT` or `PORT` to a free port, or stop the conflicting process |
| `404` on a new endpoint | Missing `@controller({ path })`, missing `artifacts: AutoArtifacts`, or wrong `path.base` prefix | Verify `@controller`, `artifacts: AutoArtifacts`, and enable `debug.shouldShowRoutes` below |
| `Binding key: services.MyService is not bounded in context!` (or `names '...', which is not registered as an artifact`) | Missing `@service()` / `@repository()` decorator, missing `artifacts: AutoArtifacts`, or wrong key/namespace | Add the stereotype decorator and inject classes via `@inject({ target: MyService })` (reserve `BindingKey.build()` for plain values) |
| `401 Unauthorized` on protected route | Missing `Authorization: Bearer <token>` header, expired token, or mismatched `APP_ENV_JWT_SECRET` across services | Check header format (`Bearer ` prefix), token expiry, and shared signing secret |

Print all mounted routes at startup with `debug.shouldShowRoutes` (defaults to `false`):

```typescript
import type { IApplicationConfigs } from '@venizia/ignis';
import { Environment } from '@venizia/ignis-helpers';

export const appConfigs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  debug: {
    shouldShowRoutes: Environment.ambient !== Environment.PRODUCTION,
  },
};
```

Inspect every registered DI binding inside `postConfigure()` (`this.bindings` is `protected` on the container `BaseApplication` extends):

```typescript
override async postConfigure(): Promise<void> {
  this.logger.for('postConfigure').info('Available bindings: %j', Array.from(this.bindings.keys()));
}
```

## Enable debug logs and trace methods

`debug()` is the only gated log level: it stays off unless `DEBUG` is set to a non-false word (anything other than `false`, `0`, `no`, `off`, `n`, `disabled`, or blank) and `NODE_ENV` is unset, in the recognized environment list (`local`, `debug`, `development`, `dev`, `sit`, `uat`, `alpha`, `beta`, `staging`, `production`), or listed in `APP_ENV_EXTRA_LOG_ENVS`. `LoggerFactory.use({ level })` overrides that gate.

File logging is opt-in: without `APP_ENV_LOGGER_FOLDER_PATH`, logs go to console only. When enabled with Winston, rotating files are written as `<APP_ENV_APPLICATION_NAME>-info-<date>.log` and `<APP_ENV_APPLICATION_NAME>-error-<date>.log` (prefix defaults to `'APP'`).

Use `this.logger.for('methodName')` so every log line carries `[ClassName-methodName]`:

```typescript
import { BaseService, inject } from '@venizia/ignis';
import { UserRepository } from '#src/repositories';

export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  async createUser(opts: { data: TCreateUserRequest }) {
    const logger = this.logger.for('createUser');
    logger.info('Creating user');

    try {
      const created = await this.userRepository.create({ data: opts.data });
      logger.info('User created | id: %s', created.data.id);
      return created;
    } catch (error) {
      logger.error('Failed to create user | error: %s', error);
      throw error;
    }
  }
}
```

Run `bun run typecheck` to check TypeScript errors, and enable Drizzle query logging (`{ logger: true }`) when debugging generated SQL.

## Trace requests by request ID

`RequestTrackerComponent` registers Hono's `requestId()` middleware and `RequestSpyMiddleware`, logging every request's start (`[=>]`) and end (`[<=]`) with duration:

```text
[SpyMW] [abc123][203.0.113.7][=>] GET      /api/users | query: {}
[SpyMW] [abc123][203.0.113.7][<=] GET      /api/users | Took: 45.20 (ms)
```

Request bodies are logged only in recognized development environments (`local`, `debug`, `development`, `dev`, `sit` - fail-closed), and OAuth callback `code` and `state` query parameters are masked automatically. Read the ID inside a route handler with `context.get(REQUEST_ID_KEY)` (or `'requestId'`):

```typescript
import { REQUEST_ID_KEY, type TContextOf } from '@venizia/ignis';

async getUser(context: TContextOf<typeof RouteConfigs.GET_USER>) {
  const requestId = context.get(REQUEST_ID_KEY);
  this.logger.for('getUser').info('Processing request | requestId: %s', requestId);
}
```

Grep for the `requestId` in your log files (or match `Took:` to extract timings) to correlate errors across middlewares and services.

## Read 422 validation errors

When a Zod schema rejects a request, IGNIS returns `422` with `message` and `normalized.code` taken from the first issue that sets a custom `params.code`, or else the first issue's raw Zod code (fallback message: `'ValidationError'`). Every failing field appears in `details.cause` with dot-joined `path` (`'root'` when empty):

```json
{
  "statusCode": 422,
  "message": "Expected string, received number",
  "normalized": {
    "text": "Expected string, received number",
    "code": "invalid_type",
    "args": {}
  },
  "requestId": "abc123",
  "details": {
    "url": "http://localhost:3000/api/users",
    "path": "/api/users",
    "cause": [
      {
        "path": "address.zipCode",
        "message": "Expected string, received number",
        "code": "invalid_type",
        "expected": "string",
        "received": "number"
      }
    ]
  }
}
```

Check `details.cause[].path` for the exact failing property, and compare `expected` and `received` on `invalid_type` issues against the route's Zod schema.

## See also

- [Common Pitfalls](./common-pitfalls)
- [Error Handling](./error-handling)
- [Request Tracker Component](/extensions/components/request-tracker)
