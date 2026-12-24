---
title: Route Definitions and Responses
description: Route decorators, defineRoute, bindRoute, defineJSXRoute, respond(), extras, list headers, and standard header schemas
difficulty: intermediate
---

# Route Definitions and Responses

API reference for registering REST routes and shaping responses in `BaseRESTController`. For choosing a route style, see [Route Definitions Style](/best-practices/code-style-standards/route-definitions).

## Route Decorators

`@api` registers any method via `configs.method`. Shorthands `@get`, `@post`, `@put`, `@patch`, and `@del` bind the matching `HTTP.Methods.*` value and omit `method` from `configs`.

Declare configs with `satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>` (not a wide `: IAuthRouteConfig` annotation, which erases schema types). Always write path parameters as `/{id}`, never `/:id`. Annotate decorated handlers with `context: TContextOf<typeof CONFIG>`.

> [!WARNING] Public routes and boot validation
> Routes without `authenticate` are **public**. Empty `authenticate.strategies` fails boot. Only `{ skip: true }` turns authorization off on generated CRUD routes (non-CRUD routes omit `authorize`); `authorize: []`, `{ skip: false }`, or an entry missing `action` or `resource` fails boot (`authorize names no spec`).

```typescript
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import {
  Authentication,
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
  post,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

const UserRoutes = {
  GET_BY_ID: {
    path: '/{id}',
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({
      description: 'Single user',
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  },
  CREATE: {
    path: '/',
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'New user',
        schema: z.object({ name: z.string() }),
      }),
    },
    responses: OpenAPIResponse.json({
      schema: z.object({ id: z.string(), name: z.string() }),
    }),
  },
} satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>;

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor() {
    super({ scope: UserController.name });
  }

  override binding(): void {}

  // Public route (no authenticate configured).
  @get({ configs: UserRoutes.GET_BY_ID })
  getUser(context: TContextOf<typeof UserRoutes.GET_BY_ID>) {
    const { id } = context.req.valid('param');

    return context.json({ id, name: 'Alice' }, HTTP.ResultCodes.RS_2.Ok);
  }

  // Authenticated only: any signed-in user reaches this route without `authorize`.
  @post({ configs: UserRoutes.CREATE })
  createUser(context: TContextOf<typeof UserRoutes.CREATE>) {
    const { name } = context.req.valid('json');

    return context.json({ id: '2', name }, HTTP.ResultCodes.RS_2.Created);
  }
}
```

## Manual Route Registration

Use these inside `binding()` for dynamic routes or feature flags. Leave `handler`'s `context` unannotated so `context.req.valid()` is inferred from `configs`.

### `defineRoute(opts)`

Registers a route and handler in one call and returns `{ configs, route }`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `configs` | `RouteConfig extends IAuthRouteConfig` | required | OpenAPI config plus optional `authenticate`, `authorize`, `middleware`. |
| `handler` | `(context: TContextOf<RouteConfig, RouteEnv>) => TValueOrPromise<Response \| TypedResponse<unknown>>` | required | Route handler. |
| `hook` | `Hook` | `undefined` | Optional Hono validation hook. |

```typescript
import { z } from '@hono/zod-openapi';
import { Authentication, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

this.defineRoute({
  configs: {
    method: HTTP.Methods.GET,
    path: '/status',
    responses: OpenAPIResponse.json({ schema: z.object({ ok: z.boolean() }) }),
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: { action: 'read', resource: 'status' },
  },
  handler: async (context) => {
    return context.json({ ok: true }, HTTP.ResultCodes.RS_2.Ok);
  },
});
```

### `bindRoute(opts).to({ handler })`

Two-step alternative to `defineRoute`: returns `{ configs, to }`, where `to({ handler })` returns `{ configs, route }`.

### `defineJSXRoute(opts)`

Same options and return shape as `defineRoute`, calling `getJSXRouteConfigs()` to merge `OpenAPIResponse.html({ description: 'HTML page' })` beneath `configs.responses`.

```tsx
import { HTTP } from '@venizia/ignis-helpers/common';

// Public route (no authenticate configured).
this.defineJSXRoute({
  configs: {
    method: HTTP.Methods.GET,
    path: '/dashboard',
    responses: {},
  },
  handler: async (context) => {
    const data = await this.dashboardService.getData();

    return context.html(<DashboardPage data={data} />);
  },
});
```

### `toHonoHandler({ handler })`

Adapts a `TContextOf`-typed handler to `OpenAPIHono.openapi()`.

## Response and List Helpers

### `respond(opts)`

Single helper for `{ count, data }` payloads. Sets `x-response-format` (`ResponseFormats.ARRAY` or `ResponseFormats.OBJECT`), sets `Content-Range` when `range` is passed, and delegates count handling to `normalizeCountData()`.

- `payload.count` is the row count of **this response**, never the total table count.
- `range` is `TDataRange` (`{ start, end, total }`, inclusive `end`). Build manually with `DataRange.build({ skip, offset, dataLength, total })`.
- CRUD single-record verbs use `ResponseFormats.OBJECT` with no `range`.

```typescript
import { ResponseFormats } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

const { data, range } = await this.repository.find({
  filter,
  options: { shouldQueryRange: true },
});

return context.json(
  this.respond({
    context,
    format: ResponseFormats.ARRAY,
    payload: { count: data.length, data },
    range,
  }),
  HTTP.ResultCodes.RS_2.Ok,
);
```

### Extras beside the rows

Pass `extra` to `respond()` to offer optional computed figures requested via `x-request-extra`. Passing `extra` makes `respond()` return a `Promise` (always `await` it). Routes without `extra` ignore the header.

```typescript
import { ResponseFormats } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

const body = await this.respond({
  context,
  format: ResponseFormats.ARRAY,
  payload: { count: data.length, data },
  range,
  extra: {
    summary: () => {
      return this.productService.summary({ where });
    },
    counts: {
      isDefault: true,
      compute: () => {
        return this.productService.counts({ where });
      },
    },
    facets: {
      keys: ['status', 'category', 'tag'],
      compute: ({ keys }) => {
        return this.productService.facets({ where, keys });
      },
    },
  },
});

return context.json(body, HTTP.ResultCodes.RS_2.Ok);
```

| `x-request-extra` Entry | Meaning |
| --- | --- |
| `summary` | Computes a plain extra. |
| `facets(status,tag)` | Computes only the requested keys of a keyed group in one pass. |
| `-counts` / `-*` | Disables one default extra, or all defaults. |

- If at least one extra runs, returns `{ data, extra }` (plus `count` unless `x-request-count: false`) and sets `x-response-extra`.
- Unknown names/keys, keyed groups without keys, or malformed entries return `400` listing offered extras.
- Use `this.getRequestedExtras({ context })` when building a body manually. Spread `HTTP.CorsHeaders.ALLOW` and `HTTP.CorsHeaders.EXPOSE` into manual CORS lists.

### Other Helpers

- **`setListHeaders(opts)`**: sets `Content-Range`, `x-response-count`, and `x-response-format: array` without changing custom bodies. Pass `{ context, count, range }` or `{ context, count, offset, total }`.
- **`DataRange.toContentRange({ range, count })`**: formats `records <start>-<end>/<total>`, or `records */<total>` when `count === 0`.
- **`normalizeCountData({ context, payload })`**: sets `x-response-count` and returns `{ count, data }`, or `payload.data ?? null` when `x-request-count: false` (`null` because Hono 5 throws on `context.json(undefined)`). Accepts boolean words (`true`/`false`, `1`/`0`, `yes`/`no`, `on`/`off`, `y`/`n`, `enabled`/`disabled`); invalid values fall back to `true`.
- **`measure({ scope, args, task })`**: wraps `Timing.measure` at `debug` level.

## Built-in Header Schemas

`RESTPaths` (`ROOT`, `COUNT`, `FIND_ONE`, `RESTORE`), `ResponseFormats` (`OBJECT`, `ARRAY`), and `RoutePathScopes` (`STATIC`, `PARAM`, `ALL`) are exported from `@venizia/ignis`.

| Constant | Headers |
| --- | --- |
| `TrackableHeadersSchema` | `x-request-id`, `x-request-channel`, `x-device-info` (all optional) |
| `CountableHeadersSchema` | `x-request-count` |
| `DefaultRequestHeadersSchema` | Combined `TrackableHeadersSchema` and `CountableHeadersSchema` |
| `commonResponseHeaders` | `x-request-id`, `x-response-count`, `x-response-format` |
| `findResponseHeaders` | `commonResponseHeaders` plus `content-range` |

## See also

- [REST Controllers Reference](../controllers.md)
- [CRUD Controller Factory](./crud-controller-factory.md)
- [Controller Types](./key-types.md)
