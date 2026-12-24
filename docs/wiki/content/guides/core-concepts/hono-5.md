# Hono 5

IGNIS runs on Hono 5 (`hono >= 5.0.1`). Most changes stay inside the framework, but the breaking changes below reach application code directly. Check every item when upgrading, and see the [Hono v5 migration guide](https://hono.dev/docs/guides/migrating-to-v5) for Hono-only APIs.

## Handled by IGNIS

- **Non-`Error` throws.** Hono 5 wraps thrown non-`Error` values (strings, plain objects, `null`) in an `Error` with the value on `cause`. `AppErrorMiddleware` returns `500` in the standard JSON envelope, strips `cause` in production, and logs once.
- **Empty CRUD and auth results.** CRUD routes return `null` (with `x-request-count: false`) or `{ count, data }`, and built-in auth routes (`/sign-in`, `/sign-up`, `/change-password`, `/token/refresh`, `/who-am-i`, `/me`) coalesce empty service results to `null`.
- **`HTTPException` status.** Hono middleware `HTTPException` responses keep their status in the IGNIS error envelope (4xx as client errors, 5xx sanitized).

## Required changes in application code

### 1. Never pass `undefined` to `context.json(...)`

Hono 5 throws `TypeError` for `context.json(undefined)`, functions, or symbols, turning the response into `500`. Coalesce to `null` or return `204`:

```typescript
const result = await this.service.archive({ id });

return context.json(result ?? null, HTTP.ResultCodes.RS_2.Ok);
// Or with no body: return context.body(null, HTTP.ResultCodes.RS_2.NoContent);
```

### 2. Narrow `context.req.query()` and `queries()`

`context.req.query()` returns `Record<string, string | undefined>` and `context.req.queries()` returns `Record<string, string[] | undefined>`. Check values before treating them as strings, or validate with a route schema and read `context.req.valid('query')`.

### 3. Use `matchedRoutes()` after `await next()`

After `await next()`, `routePath(context)` returns the calling middleware's pattern (such as `/*`), not the matched handler. Use `matchedRoutes(context)` instead:

```typescript
import { matchedRoutes } from 'hono/route';

await next();
const route = matchedRoutes(context).find((match) => {
  return match.method !== 'ALL';
})?.path;
```

Routes registered with `.all()` also report `method === 'ALL'`.

### 4. Copy `context.req.json()` before mutating

`context.req.json()` returns `Promise<unknown>` and caches the parsed object. Because IGNIS's request spy parses JSON before handlers run, mutating it in place affects downstream readers - copy it first.

### 5. Check wildcard route patterns

Every Hono 5 router follows one rule for `*`:

- Trailing `*` matches zero or more segments (`/public/*` matches `/public`, `/public/a`, `/public/a/b`).
- Standalone `*` segment matches one non-empty segment (`/wild/*/card` does not match `/wild//card`).
- Inline `*` inside a segment is literal (`/x*y` does not match `/xay`).
- `/files/*/:name?` is not supported.

`application.static({ restPath: '/public/*', folderPath })` maps `/public/a/b.txt` to `<folderPath>/public/a/b.txt`.

### 6. Re-issue signed cookies

Use `setSignedCookie` and `getSignedCookie` from `hono/cookie`. Hono 5 signs the cookie name with the value, so Hono 4 signed cookies fail verification and clients must be issued new ones (the secret can stay the same).

### 7. ESM, TypeScript, and runtime adapters

- Hono 5 is ESM-only. Set `moduleResolution` to `bundler`, `node16`, or `nodenext` (`node` cannot resolve `hono/cookie`).
- Import `serveStatic` and `getConnInfo` from `@hono/bun`, not `hono/bun`.
- IGNIS server apps require Bun `>= 1.5` (standalone Hono 5 on Node.js requires Node.js `>= 22.12`).

## See also

- [REST Controllers](/guides/core-concepts/rest-controllers) - Route definitions and validation
- [Request Tracker](/extensions/components/request-tracker) - JSON body parsing behavior
- [Middlewares](/references/base/middlewares) - Error envelope and default stack
