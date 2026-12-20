---
title: Route Definitions and Responses
description: Route decorators, defineRoute, bindRoute, defineJSXRoute, respond(), extras, list headers, and standard header schemas
difficulty: intermediate
---

# Route Definitions and Responses

API reference for registering REST routes and shaping responses in `BaseRESTController`. For choosing which route style to use, see [Route Definitions Style](/best-practices/code-style-standards/route-definitions).

## Routing Approaches

| Approach | When to Use | Example |
| --- | --- | --- |
| Decorator-based | Declarative static or parameterized routes | `@get({ configs: UserRoutes.LIST })` |
| `defineRoute()` | Dynamic routes, feature flags, single-call registration | `this.defineRoute({ configs, handler })` |
| `bindRoute()` | Two-step fluent route registration | `this.bindRoute({ configs }).to({ handler })` |
| `defineJSXRoute()` | Server-rendered HTML pages | `this.defineJSXRoute({ configs, handler })` |

## Route Decorators

### `@api`

Generic decorator registering any HTTP method via `configs.method`.

### HTTP Method Shorthands

`@get`, `@post`, `@put`, `@patch`, and `@del` call `@api` with the matching `HTTP.Methods.*` value and omit `method` from `configs`.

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
  LIST: {
    path: '/',
    responses: OpenAPIResponse.json({
      description: 'List of users',
      schema: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  },
  GET_BY_ID: {
    path: '/{id}',
    request: {
      params: z.object({ id: z.string() }),
    },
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
} as const satisfies Record<string, Omit<IAuthRouteConfig, 'method'>>;

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor() {
    super({ scope: UserController.name });
  }

  override binding(): void {}

  @get({ configs: UserRoutes.LIST })
  listUsers(context: TContextOf<typeof UserRoutes.LIST>) {
    return context.json([{ id: '1', name: 'Alice' }], HTTP.ResultCodes.RS_2.Ok);
  }

  @get({ configs: UserRoutes.GET_BY_ID })
  getUser(context: TContextOf<typeof UserRoutes.GET_BY_ID>) {
    const { id } = context.req.valid('param');

    return context.json({ id, name: 'Alice' }, HTTP.ResultCodes.RS_2.Ok);
  }

  @post({ configs: UserRoutes.CREATE })
  createUser(context: TContextOf<typeof UserRoutes.CREATE>) {
    const { name } = context.req.valid('json');

    return context.json({ id: '2', name }, HTTP.ResultCodes.RS_2.Created);
  }
}
```

Decorator-based notes:

- `binding()` can stay empty when all routes use decorators.
- Declare route configs with `as const satisfies ...` (never a wide `: IAuthRouteConfig` annotation, which erases schema types).
- Decorated methods must annotate `context: TContextOf<typeof CONFIG>` because TypeScript cannot infer parameter types from decorators.

## Manual Route Definition

Define routes inside `binding()` when registration depends on runtime state, feature flags, or factories. Leave the handler parameter unannotated so `context.req.valid()` is inferred from `configs`.

### `defineRoute(opts)`

Registers a route and its handler in one call. Returns `{ configs, route }`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `configs` | `RouteConfig extends IAuthRouteConfig` | required | OpenAPI operation config plus optional `authenticate`, `authorize`, and `middleware`. |
| `handler` | `(context: TContextOf<RouteConfig, RouteEnv>) => TValueOrPromise<Response \| TypedResponse<unknown>>` | required | Route handler function. |
| `hook` | `Hook` | `undefined` | Optional Hono validation hook. |

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

this.defineRoute({
  configs: {
    method: 'get',
    path: '/status',
    responses: OpenAPIResponse.json({ schema: z.object({ ok: z.boolean() }) }),
    authenticate: { strategies: ['jwt'] },
    authorize: { action: 'read', resource: 'status' },
  },
  handler: async (context) => {
    return context.json({ ok: true }, HTTP.ResultCodes.RS_2.Ok);
  },
});
```

### `bindRoute(opts).to({ handler })`

Two-step fluent alternative to `defineRoute`. Returns `{ configs, to }`, where `to({ handler })` returns `{ configs, route }`.

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

this.bindRoute({
  configs: {
    method: 'post',
    path: '/action',
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Action input',
        schema: z.object({ name: z.string() }),
      }),
    },
    responses: OpenAPIResponse.json({ schema: z.object({ id: z.string() }) }),
  },
}).to({
  handler: async (context) => {
    const body = context.req.valid('json');

    return context.json({ id: body.name }, HTTP.ResultCodes.RS_2.Created);
  },
});
```

### `defineJSXRoute(opts)`

Same options and return shape as `defineRoute`, except it calls `getJSXRouteConfigs()` to merge `OpenAPIResponse.html({ description: 'HTML page' })` beneath `configs.responses`.

```tsx
this.defineJSXRoute({
  configs: {
    method: 'get',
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

Internal bridge exported on `BaseRESTController` that adapts a `TContextOf`-typed handler to the signature expected by `OpenAPIHono.openapi()`.

## Response and List Helpers

### `respond(opts)`

The single response helper for `{ count, data }` payloads. Sets `x-response-format` (`ResponseFormats.ARRAY` or `ResponseFormats.OBJECT`), optionally sets `Content-Range` when `range` is passed, and delegates count/body handling to `normalizeCountData()`.

- `payload.count` is always the row count of **this response**, never the total table count.
- `range` is `TDataRange` (`{ start, end, total }`, inclusive `end`). Use `DataRange.build({ skip, offset, dataLength, total })` when constructing one manually.
- CRUD verbs `findById`, `findOne`, `create`, `updateById`, and `deleteById` respond with `ResponseFormats.OBJECT` and no `range`.

```typescript
import { ResponseFormats } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';

const { data, range } = await this.repository.find({ filter, options: { shouldQueryRange: true } });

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

A list or write route can offer optional computed figures (`extra`) requested by the client through the `x-request-extra` header. Only requested extras (plus defaults not switched off) are computed.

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
| `facets(status,tag)` | Computes a keyed group with only the requested keys in one pass. |
| `-counts` / `-*` | Disables one default extra, or all defaults. |

- When at least one extra runs, `respond()` returns `{ data, extra }` (with `count` unless `x-request-count: false`) and sets `x-response-extra` listing the computed names. Otherwise the body is unchanged.
- An unknown name or key, a group named without keys, or a malformed entry returns `400` that names what the route offers.
- Passing `extra` makes `respond()` return a `Promise`: always `await` it.
- Only routes that pass `extra` read `x-request-extra`; routes without `extra` ignore the header.
- Call `this.getRequestedExtras({ context })` when building a response body manually.
- For cross-origin clients, spread `HTTP.CorsHeaders.ALLOW` and `HTTP.CorsHeaders.EXPOSE` into manual CORS header lists.

### `setListHeaders(opts)`

Sets `Content-Range`, `x-response-count` (rows in this response), and `x-response-format: array` without altering a custom body (for example `{ found, isFoundExact, hits }` on `POST /search`). Pass either `{ context, count, range }` or `{ context, count, offset, total }`. With `offset` and `total`, the range is derived with `DataRange.build` (inclusive `end`).

### `DataRange.toContentRange({ range, count })`

Formats `Content-Range` as `records <start>-<end>/<total>`, or `records */<total>` when `count` is `0`. Use only when writing the header without `respond()` or `setListHeaders()`.

### `normalizeCountData({ context, payload })`

Sets `x-response-count` from `payload.count` and returns either `{ count, data }` or `payload.data ?? null` when the client sends `x-request-count: false` (returns `null` rather than `undefined` because Hono 5 throws on `context.json(undefined)`). `x-request-count` accepts boolean words (`true`/`false`, `1`/`0`, `yes`/`no`, `on`/`off`, `y`/`n`, `enabled`/`disabled`); invalid text falls back to `true`.

### `measure({ scope, args, task })`

Runs `task` through `Timing.measure` using `this.logger` at `debug` level.

## Standard Headers and Constants

### `RESTPaths`, `ResponseFormats`, and `RoutePathScopes`

| Class | Constants |
| --- | --- |
| `RESTPaths` | `ROOT` (`'/'`), `COUNT` (`'/count'`), `FIND_ONE` (`'/find-one'`), `RESTORE` (`'/restore'`) |
| `ResponseFormats` | `OBJECT` (`'object'`), `ARRAY` (`'array'`) |
| `RoutePathScopes` | `STATIC` (`'static'`), `PARAM` (`'param'`), `ALL` (`'all'`) |

### Built-in Header Schemas

| Constant | Headers |
| --- | --- |
| `TrackableHeadersSchema` | `x-request-id`, `x-request-channel`, `x-device-info` (all optional) |
| `CountableHeadersSchema` | `x-request-count` (switches `{ count, data }` vs raw data) |
| `DefaultRequestHeadersSchema` | Combined `TrackableHeadersSchema` and `CountableHeadersSchema` |
| `commonResponseHeaders` | `x-request-id`, `x-response-count`, `x-response-format` |
| `findResponseHeaders` | `commonResponseHeaders` plus `content-range` |

## See Also

- [REST Controllers Reference](../controllers.md) - Transport system and `AbstractRESTController`
- [CRUD Controller Factory](./crud-controller-factory.md) - Generated CRUD controllers
- [Controller Types](./key-types.md) - `IAuthRouteConfig`, `TContextOf`, `TRouteContext`
- [Route Definitions Style](/best-practices/code-style-standards/route-definitions) - Choosing a route style and list contract
