# Hono 5

IGNIS 0.5 runs on Hono 5. Most of the upgrade is invisible, but a few Hono changes reach code that an application writes itself. This page lists them in the order an application author meets them. For everything else, read the [Hono v5 migration guide](https://hono.dev/docs/guides/migrating-to-v5).

## What the framework already handles

- A value thrown that is not an `Error` (a string, a plain object, `null`) reaches the error handler wrapped in an `Error`, with the value in `cause`. IGNIS answers it as any unexpected error: a `500` with the JSON error envelope, no part of the value in the body, and one log record.
- A CRUD route whose repository finds no row, or a write that returns nothing, answers `200` with `null` (with `x-request-count: false`) or the `{ count, data }` envelope. The auth routes (`/sign-in`, `/sign-up`, `/change-password`, `/token/refresh`, `/who-am-i`, `/me`) answer `null` when their service returns nothing.
- A Hono `HTTPException` thrown by a Hono middleware keeps its status in the IGNIS error envelope.

## What your own code must check

### `c.json(undefined)` throws

Hono 5 throws a `TypeError` for `c.json(undefined)`, a function or a symbol, so the request answers `500`. A handler that returns what a service returned must give the response a value:

```typescript
const rs = await this.service.archive({ id });

return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
```

Or answer `204` with `context.body(null, 204)` when there is nothing to say.

### Query values may be missing

`context.req.query()` returns `Record<string, string | undefined>` and `context.req.queries()` returns `Record<string, string[] | undefined>`, so code that types the result as `Record<string, string>` no longer compiles. Check a value before you use it as a string. A route with a query schema reads `context.req.valid('query')`, which is already checked.

### The route after `next()`

After `await next()`, `routePath(context)` names the pattern of the middleware that called it (such as `/*`), not the handler that answered. A logger that runs after the handler reads the matched routes instead:

```typescript
import { matchedRoutes } from 'hono/route';

await next();
const route = matchedRoutes(context).find((match) => match.method !== 'ALL')?.path;
```

A handler registered with `all` has the method `ALL` too.

### The body is read once

`context.req.json()` returns `Promise<unknown>`, and the body is cached: reading it again gives the same object. Do not change that object in place; copy it first. In IGNIS the request spy parses a JSON body once, so the validator and your handler read the same value.

### Wildcard routes follow one rule

Every router now reads `*` the same way:

- A trailing `*` may match nothing: `/public/*` serves `/public`, `/public/a` and `/public/a/b`.
- A segment that is only `*` matches one non-empty segment: `/wild/*/card` does not match `/wild//card`.
- A `*` in the middle of a segment is literal: `/x*y` does not match `/xay`.
- `/files/*/:name?` is not supported.

`application.static({ restPath: '/public/*', folderPath })` reads the file under the full request path, so `/public/a/b.txt` is `<folderPath>/public/a/b.txt`.

### Signed cookies

Use `setSignedCookie` and `getSignedCookie` from `hono/cookie`. The cookie name is now part of the signature, so a cookie signed under Hono 4 fails verification and the client must be given a new one. The secret can stay.

### ESM, Node.js and TypeScript

Hono 5 is ESM only and needs Node.js 22.12 or later. Set `moduleResolution` to `bundler`, `node16` or `nodenext`: `node` cannot resolve `hono/cookie`. The runtime adapters moved to their own packages: import `serveStatic` and `getConnInfo` from `@hono/bun`, not `hono/bun`.
