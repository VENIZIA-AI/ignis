# Route Definitions

Need to expose a custom REST endpoint in an IGNIS controller? Use `CRUDControllerFactory` for standard CRUD, and declare custom routes in one `RouteConfigs` constant inside the controller folder's `definitions.ts`.

## Route configuration

Put route metadata in `definitions.ts` next to the controller, keyed by `UPPER_CASE` names and validated with `satisfies Record<string, IAuthRouteConfig>`:

```typescript
import { z } from '@hono/zod-openapi';
import { type IAuthRouteConfig, OpenAPIResponse } from '@venizia/ignis';
import { ConstClass, HTTP } from '@venizia/ignis-helpers/common';

export class UserRESTPaths extends ConstClass {
  static readonly ROOT = '/';
  static readonly BY_ID = '/{id}';
}

const CreateUserSchema = z
  .object({
    email: z.email(),
    name: z.string().min(1).max(100),
  })
  .openapi({ description: 'Create user payload' });

const UserSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    name: z.string(),
    createdAt: z.iso.datetime(),
  })
  .openapi({ description: 'User response' });

export const RouteConfigs = {
  GET_USER_BY_ID: {
    method: HTTP.Methods.GET,
    path: UserRESTPaths.BY_ID,
    request: { params: z.object({ id: z.uuid() }) },
    responses: OpenAPIResponse.json({ description: 'User detail', schema: UserSchema }),
  },
  CREATE_USER: {
    method: HTTP.Methods.POST,
    path: UserRESTPaths.ROOT,
    request: {
      body: OpenAPIResponse.jsonContent({ description: 'User data', schema: CreateUserSchema }),
    },
    responses: {
      [HTTP.ResultCodes.RS_2.Created]: OpenAPIResponse.jsonContent({
        description: 'Created user',
        schema: UserSchema,
      }),
      ...OpenAPIResponse.errors(),
    },
  },
} satisfies Record<string, IAuthRouteConfig>;
```

`satisfies Record<string, IAuthRouteConfig>` validates every route while preserving each entry's literal schema types for `context.req.valid(...)`. A `: Record<string, IAuthRouteConfig>` annotation widens the object and breaks inference (rejected by `@venizia/typed-route-context`); do not use `as const` alone either.

Write path parameters as `{id}`, never `:id`: both route, but `:id` is copied as is into the OpenAPI document, where clients cannot read it as a parameter.

> [!WARNING]
> Both routes above are public. Add `authenticate`, and `authorize` or row access scopes, to every route that is not meant for everyone.

`OpenAPIResponse.json({ schema })` expands to `200` plus `4XX` and `5XX` error responses. For any other success status, map the status code explicitly with `OpenAPIResponse.jsonContent(...)` and spread `...OpenAPIResponse.errors()`. Use Zod v4 top-level formats (`z.uuid()`, `z.email()`, `z.iso.datetime()`).

## Registering handlers

Prefer `this.bindRoute` in `binding()`: TypeScript infers `context` directly from the config, so you never annotate it or pass a type argument to `context.req.valid(...)`.

```typescript
import { api, BaseRESTController, controller, type TContextOf } from '@venizia/ignis';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { RouteConfigs } from './definitions';

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor() {
    super({ scope: UserController.name });
  }

  override binding(): TValueOrPromise<void> {
    this.bindRoute({ configs: RouteConfigs.CREATE_USER }).to({
      handler: (context) => {
        const body = context.req.valid('json');

        return context.json(body, HTTP.ResultCodes.RS_2.Created);
      },
    });
  }

  @api({ configs: RouteConfigs.GET_USER_BY_ID })
  getById(context: TContextOf<typeof RouteConfigs.GET_USER_BY_ID>) {
    const { id } = context.req.valid('param');

    return context.json({ id }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

`this.defineRoute({ configs, handler })` registers one inline route with the same inference. Verb decorators (`@get`, `@post`, `@put`, `@patch`, `@del`) preset `method`, so their `configs` may leave it out.

| Method | Best for | Context typing |
| --- | --- | --- |
| `bindRoute` (preferred) | Static, dynamic, or conditional routes in `binding()` | Inferred |
| `defineRoute` | Single inline route or custom validation `hook` | Inferred |
| `@api` / verb decorators | Declarative methods | `TContextOf<typeof RouteConfigs.KEY>` |

## List responses

Every paginated list endpoint shares one wire contract. Pass `shouldQueryRange: true` to `find` and answer through `this.respond(...)` - never write `Content-Range` or `X-Response-Format` headers by hand or spell the format as a string literal.

```typescript
const { data, range } = await this.repository.find({
  filter: { limit: 20, offset: 0 },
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

| Header or body | Value |
| --- | --- |
| `Content-Range` | `records <start>-<end>/<total>`, or `records */<total>` when empty; `total` is exact |
| `X-Response-Count` | Rows in this response |
| `X-Response-Format` | `array` |
| Body | `{ count, data }`, or the bare array when `x-request-count: false` |

Four rules follow:

- **No `/count` round-trip for list totals.** `Content-Range` carries `total`; standalone `count` routes stay only for callers needing a count alone.
- **Count in a separate narrow query.** `shouldQueryRange: true` runs it alongside the page query (in parallel outside transactions, sequentially inside). Never use `COUNT(*) OVER()`: window counts scan the whole filtered scope before slicing.
- **Side figures go in `respond({ extra })`.** Never hand-build `{ facets, data }`, which breaks `x-request-count: false`. See [Extras beside the rows](/references/base/controllers#extras-beside-the-rows).
- **Custom list bodies still send the headers.** Call `this.setListHeaders({ context, range, count })` (or `{ context, offset, total, count }`) when returning non-envelope shapes like search hits.

## See also

- [API Usage Examples](../api-usage-examples)
- [Controllers Reference](../../references/base/controllers)
- [API Reference Component](../../extensions/components/api-reference)
