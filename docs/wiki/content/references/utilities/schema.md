---
title: Schema Utility
description: Zod and OpenAPI helpers for JSON and HTML responses, path params, string constraints, and branded entity IDs
difficulty: beginner
---

# Schema Utility

`OpenAPIResponse`, `OpenAPISchema`, and `EntityId` provide reusable Zod and `@hono/zod-openapi` builders for route requests, responses, and typed entity IDs. All exports are available from `@venizia/ignis` and `@venizia/ignis-kernel`.

## Quick Example

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse, OpenAPISchema } from '@venizia/ignis';

const UserSchema = z.object({
  id: z.number(),
  name: OpenAPISchema.requiredString({ min: 1, max: 50 }),
});

this.defineRoute({
  configs: {
    path: '/{id}',
    method: 'get',
    request: {
      params: z.object({ id: z.coerce.number() }),
    },
    responses: OpenAPIResponse.json({
      schema: UserSchema,
      description: 'A single user object',
    }),
  },
  handler: (context) => {
    const { id } = context.req.valid('param');

    return context.json({ id, name: 'Alice' });
  },
});
```

## `OpenAPIResponse`

| Method | Signature | Default | Returns |
| --- | --- | --- | --- |
| `OpenAPIResponse.json` | `json({ schema, description?, required?, headers? })` | `description`: `'Success Response'` | `{ 200: jsonContent(...), '4XX': ErrorSchema, '5XX': ErrorSchema }`. |
| `OpenAPIResponse.jsonContent` | `jsonContent({ schema, description, required? })` | `required`: `undefined` | OpenAPI `application/json` content object. |
| `OpenAPIResponse.html` | `html({ description, required? })` | `required`: `false` | `{ 200: htmlContent(...), '4XX': ErrorSchema, '5XX': ErrorSchema }`. |
| `OpenAPIResponse.htmlContent` | `htmlContent({ description, required? })` | `required`: `false` | OpenAPI `text/html` content object (`z.string()`). |
| `OpenAPIResponse.errors` | `errors()` | none | `{ '4XX': ErrorSchema, '5XX': ErrorSchema }`. |

For a route with a non-JSON success body (such as a binary image or stream), spread `OpenAPIResponse.errors()` alongside your `200` entry:

```typescript
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

responses: {
  [HTTP.ResultCodes.RS_2.Ok]: {
    description: 'PNG frame',
    content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
  },
  ...OpenAPIResponse.errors(),
},
```

## `OpenAPISchema`

| Method | Signature | Default | Returns |
| --- | --- | --- | --- |
| `OpenAPISchema.requiredString` | `requiredString(opts?: { min?: number; max?: number; fixed?: number })` | all constraints omitted | `z.string().nonempty()` with optional `.min()`, `.max()`, and `.length()`. |
| `OpenAPISchema.idParams` | `idParams<T extends 'string' \| 'number'>(opts: { idType: T })` | required | `z.object({ id: ... })` typed as `string` or `number`. |

- `OpenAPISchema.idParams` validates `opts.idType` with `Object.hasOwn` and throws `[OpenAPISchema.idParams] Invalid input idType | valid: [string | number] | idType: <value>` for anything other than `'string'` or `'number'`. An `idType` known only as `TIdSchemaType` types `id` as `string | number`.
- **Coercion caveat for numeric path params:** Path parameters always arrive from HTTP validators as strings. `OpenAPISchema.idParams({ idType: 'number' })` uses raw `z.number()`, so it rejects `/accounts/7` unless coerced (for example `z.coerce.number()`). `CRUDControllerFactory` applies this coercion automatically.

## `EntityId`

`EntityId.from({ value })` is the single runtime entry into the branded `TEntityId` type:

```typescript
import { EntityId } from '@venizia/ignis';

const id = EntityId.from({ value: 'ord_123' });
```

It rejects an empty string (`''`) by throwing `[EntityId.from] Refusing an empty string as an entity id`, because an empty ID would collapse a `where` condition.

## Predefined Schemas and Types

| Export | Description |
| --- | --- |
| `ErrorSchema` | Named OpenAPI component `ErrorResponse` (`#/components/schemas/ErrorResponse`) with `statusCode?`, `message`, `normalized?`, `extra?`, `requestId?`, and `details?`. |
| `TErrorOutput` | `z.infer<typeof ErrorSchema>`. |
| `AnyObjectSchema` | `z.object().catchall(z.any())` described as `'Unknown schema'`. |
| `TAnyObjectSchema` | Type alias for `z.ZodObject<z.ZodRawShape>`. |
| `TInferSchema<T>` | Type alias for `z.infer<T>` where `T extends z.ZodType`. |

- Because `ErrorSchema` owns the OpenAPI component name `ErrorResponse`, generated clients type route errors as `components['schemas']['ErrorResponse']`. A schema that extends `ErrorSchema` is documented as `allOf` that reference plus its own fields. Rename any custom component named `ErrorResponse`.
- Built-in request header schemas (`TrackableHeadersSchema`, `CountableHeadersSchema`, `DefaultRequestHeadersSchema`) are documented in [Route Definitions](/references/base/controllers/route-definitions#built-in-header-schemas).

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [JSX/HTML Utility](./jsx.md) - `OpenAPIResponse.html()` and `OpenAPIResponse.htmlContent()`.
- [Route Definitions](/references/base/controllers/route-definitions) - Defining routes with `request` and `responses`.
