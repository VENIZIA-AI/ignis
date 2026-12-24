---
title: Schema Utility
description: Zod and OpenAPI builders for responses, path params, string constraints, and entity IDs
difficulty: beginner
---

# Schema Utility

`OpenAPIResponse`, `OpenAPISchema`, and `EntityId` provide reusable Zod and `@hono/zod-openapi` helpers for routes and entity IDs. All exports live on `@venizia/ignis` and `@venizia/ignis-kernel`.

## Quick Example

```typescript
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse, OpenAPISchema } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UserSchema = z.object({
  id: z.number(),
  name: OpenAPISchema.requiredString({ min: 1, max: 50 }),
});

this.defineRoute({
  configs: {
    path: '/{id}',
    method: HTTP.Methods.GET,
    request: {
      params: OpenAPISchema.idParams({ idType: 'number' }),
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
| `OpenAPIResponse.html` | `html({ description, required? })` | `description`: required; `required`: `false` | `{ 200: htmlContent(...), '4XX': ErrorSchema, '5XX': ErrorSchema }`. |
| `OpenAPIResponse.htmlContent` | `htmlContent({ description, required? })` | `description`: required; `required`: `false` | OpenAPI `text/html` content object (`z.string()`). |
| `OpenAPIResponse.errors` | `errors()` | none | `{ '4XX': ErrorSchema, '5XX': ErrorSchema }` (`description`: `'Error Response'`). |

For non-JSON success bodies (such as images or streams), spread `...OpenAPIResponse.errors()` alongside your `200` entry.

## `OpenAPISchema`

| Method | Signature | Default | Returns |
| --- | --- | --- | --- |
| `OpenAPISchema.requiredString` | `requiredString(opts?: { min?: number; max?: number; fixed?: number })` | all constraints omitted | `z.string().nonempty()` with optional `.min()`, `.max()`, and `.length()`. |
| `OpenAPISchema.idParams` | `idParams<T extends 'string' \| 'number'>(opts: { idType: T })` | required | `z.object({ id: ... })` (`z.string()` or `z.coerce.number()`). |

- **Automatic numeric coercion:** `OpenAPISchema.idParams({ idType: 'number' })` uses `z.coerce.number()`, so string path params like `/users/7` coerce to `7`.
- **Invalid `idType`:** Checks `Object.hasOwn` and throws `[OpenAPISchema.idParams] Invalid input idType | valid: [string | number] | idType: <value>`.
- **Falsy `0` in `requiredString`:** `min`, `max`, and `fixed` are checked with truthiness (`if (min)`), so passing `0` omits that constraint. `nonempty()` already rejects `''`.

## `EntityId`

- **`EntityId.from({ value })`** - Only runtime entry into branded `TEntityId`. Throws `[EntityId.from] Refusing an empty string as an entity id` on `''`, because an empty ID collapses a `where` filter.
- **`EntityId.assertScalar({ id, operationName })`** - Allows `string`, `number`, `bigint`, `null`, and `undefined`. Rejects objects, arrays, booleans, and symbols with HTTP `400` (`RepositoryErrors.ID_NOT_SCALAR`, `core.repository.id.validate.not_scalar`) without echoing the rejected value, preventing filter-operator injection such as `{ inq: [...] }`.

## Predefined Schemas and Types

- **`ErrorSchema` / `TErrorOutput`** - Registers the named OpenAPI component `ErrorResponse` (`#/components/schemas/ErrorResponse`) with `statusCode?`, `message`, `normalized?`, `extra?`, `requestId?`, and `details?`. Rename any custom component named `ErrorResponse` to avoid collisions.
- **`AnyObjectSchema` / `TAnyObjectSchema` / `TInferSchema<T>`** - `z.object().catchall(z.any())` fallback schema (`'Unknown schema'`), plain `ZodObject` alias, and `z.infer<T>` shorthand.
- Request header schemas (`TrackableHeadersSchema`, `CountableHeadersSchema`, `DefaultRequestHeadersSchema`) live in [Route Definitions](/references/base/controllers/route-definitions#built-in-header-schemas).

## See also

- [Route Definitions](/references/base/controllers/route-definitions) - Defining routes with `request` and `responses`.
- [JSX/HTML Utility](./jsx.md) - `OpenAPIResponse.html()` and `OpenAPIResponse.htmlContent()`.
- [Utilities Overview](/references/utilities/) - All utility classes.
