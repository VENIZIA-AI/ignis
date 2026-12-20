---
title: Using Filters in Your Application
description: How filters flow through controllers, services, and repositories
difficulty: intermediate
---

# Using Filters in Your Application

A `filter` starts as a JSON-encoded query string on an HTTP request and ends as a Drizzle query. Here is where to hook into each layer.

```
HTTP Request         GET /products?filter={"where":{"status":"active"},"limit":10}
      |
      v
Controller Layer     Validates via Zod (FilterSchema), parses JSON string to Filter object
      |
      v
Service Layer        Optional: business logic, authorization, may edit the filter
      |
      v
Repository Layer     applyDefaultFilter() merges the @model default filter,
                     FilterBuilder converts Filter to Drizzle query options, executes
```

## Generate a CRUD controller from an entity

For a standard `GET`, `POST`, `PATCH`, and `DELETE` resource, generate the controller instead of writing filter parsing by hand. `CRUDControllerFactory.build` builds it from a repository class:

```typescript
// src/controllers/product.controller.ts
import { ProductRepository } from '#src/repositories';
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';

const BASE_PATH = '/products';

const _Controller = CRUDControllerFactory.build({
  repository: ProductRepository,
  isStrict: { path: true, requestSchema: true },
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    updateById: true,
    deleteById: true,
  },
});

@controller({ path: BASE_PATH })
export class ProductController extends _Controller {}
```

This generates the filter-bearing endpoints for the resource:

| Method | Endpoint | Query param |
|---|---|---|
| `GET` | `/products` | `filter` |
| `GET` | `/products/{id}` | `filter` (`where` is ignored; `id` is the condition) |
| `GET` | `/products/find-one` | `filter` |
| `GET` | `/products/count` | `where` |

`isStrict.requestSchema` defaults to `true` and only makes `count`'s `where` query param Zod-required. `find`, `findById`, and `findOne` always use optional `FilterQuerySchema`. `isStrict.path` also defaults to `true`: `/products/` is then a different route from `/products` and does not match it. Set it to `false` to accept both.

Single-record write endpoints (`POST /`, `PATCH /{id}`, `DELETE /{id}`, `POST /{id}/restore`) take no filter. Bulk endpoints (`PATCH /`, `DELETE /`) accept `where` in either the query string or the JSON body, and `POST /restore` accepts `where` in the query string.

## Map a request query string to a parsed filter

`FilterSchema` and `WhereSchema` both accept a JSON string or a plain object, so the same schema validates a Hono query param (always a string) and a filter built in code:

| Request | Parsed filter |
|---|---|
| `GET /products?filter={"where":{"status":"active"}}` | `{ where: { status: 'active' } }` |
| `GET /products?filter={"limit":10,"skip":20}` | `{ limit: 10, skip: 20 }` |
| `GET /products?filter={"where":{"price":{"gte":100,"lte":500}},"order":["price ASC"]}` | `{ where: { price: { gte: 100, lte: 500 } }, order: ['price ASC'] }` |
| `GET /products/count?where={"role":"admin"}` | `{ role: 'admin' }` |

`WhereSchema` is independent of `FilterSchema`. It backs the `count` endpoint, which takes `where` directly rather than a full filter.

## Write a custom route that accepts a filter

For a route outside the generated CRUD set, use `FilterQuerySchema`, the same query shape the generated `find` route takes:

```typescript
import { ProductRepository } from '#src/repositories';
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
  BindingKey,
  controller,
  FilterQuerySchema,
  inject,
  OpenAPIResponse,
  type TValueOrPromise,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/products' })
export class ProductController extends BaseRESTController {
  constructor(
    @inject({ key: BindingKey.build<ProductRepository>({ key: 'repositories.ProductRepository' }) })
    private _productRepository: ProductRepository,
  ) {
    super({ scope: 'ProductController', path: '/products' });
  }

  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: {
        path: '/search',
        method: HTTP.Methods.GET,
        request: { query: FilterQuerySchema },
        responses: OpenAPIResponse.json({ schema: z.array(z.object({ id: z.string() })) }),
      },
      handler: async (context) => {
        const { filter = {} } = context.req.valid('query');
        this._productRepository.assertRequestFilter({ filter });
        const results = await this._productRepository.find({ filter });
        return context.json(results, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

Call `assertRequestFilter({ filter })` on custom routes when the model has hidden properties. It refuses hidden fields in `where`, `order`, and `include[].scope` with HTTP `400` `Column NOT FOUND`; generated CRUD controllers call it automatically.

The parsed `filter` fits `TFilter<Model>` and `TByIdFilter<Model>`, so it passes to a repository with no cast. Field names from a request are not checked against the model: an array of them is typed `TParsedFieldNames`, which `TFields<Model>` accepts. Only a filter schema produces that brand, so field lists you write in code stay checked against the model.

### The two query shapes

Use these schemas instead of rebuilding the same object at every route:

| Schema | Query shape | Use it for |
|---|---|---|
| `FilterQuerySchema` | `{ filter?: TFilter }` | Any route that takes a full filter |
| `WhereQuerySchema` | `{ where?: TWhere }` | Any route that takes conditions without pagination |

Both are plain Zod objects, so extend them when a route takes extra parameters:

```typescript
import { z } from '@hono/zod-openapi';
import { WhereQuerySchema } from '@venizia/ignis';

const querySchema = WhereQuerySchema.extend({ q: z.string().max(255).optional() });
```

Neither needs an extra `.optional()`. `FilterSchema` already carries one, so `FilterSchema.optional()` is redundant, and a trailing `.partial()` on a single optional key does nothing.

> [!NOTE]
> The generated `updateBy` and `deleteBy` routes accept `where` from the query or the JSON body (long ID lists do not fit in a URL). Sending `where` in both places, or in neither, returns HTTP `400` so a missing `where` never rewrites or deletes every row.

## Rewrite a filter before it reaches the repository

Add a service between the controller and the repository when a constraint depends on the caller or session (for example, a tenant ID from the request context). Use [Default Filter](./default-filter) instead when the constraint applies to every caller of the model:

```typescript
import { ProductRepository } from '#src/repositories';
import type { productTable } from '#src/schemas';
import { BindingKey, inject, service } from '@venizia/ignis';
import type { TTableObject } from '@venizia/ignis-connectors/relational';
import type { TFilter } from '@venizia/ignis-filter';

type TProductSchema = TTableObject<typeof productTable>;

@service()
export class ProductService {
  constructor(
    @inject({ key: BindingKey.build<ProductRepository>({ key: 'repositories.ProductRepository' }) })
    private _productRepository: ProductRepository,
  ) {}

  async findProductsForTenant(tenantId: string, filter: TFilter<TProductSchema> = {}) {
    return this._productRepository.find({
      filter: { ...filter, where: { ...filter.where, tenantId } },
    });
  }
}
```

## Build a filter query string from a client

Encode the filter as JSON and pass it as the `filter` query param:

**cURL:**
```bash
curl -G "http://localhost:3000/products" \
  --data-urlencode 'filter={"where":{"price":{"gte":100,"lte":500},"tags":{"contains":["featured"]}},"order":["price ASC"],"limit":20}'
```

**Fetch / Axios:**
```typescript
import axios from 'axios';

const filter = { where: { status: 'active', price: { lte: 100 } }, order: ['createdAt DESC'], limit: 10 };

// fetch
const response = await fetch(`/api/products?filter=${encodeURIComponent(JSON.stringify(filter))}`);
if (!response.ok) {
  throw new Error(`Request failed with status ${response.status}`);
}
const products = await response.json();

// axios
const { data } = await axios.get('/api/products', { params: { filter: JSON.stringify(filter) } });
```

## Debug what a filter compiles to

Call `buildQuery` to compile a filter into Drizzle query options without executing SQL:

```typescript
import { productRepository } from '#src/repositories';
import type { TFilter } from '@venizia/ignis-filter';

declare const complexFilter: TFilter;

const queryOptions = productRepository.buildQuery({ filter: complexFilter });
console.log('Generated query options:', queryOptions);
```

`options.log` traces repository calls on write verbs only (`create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`). Reads (`find`, `findOne`, `findById`, `count`) ignore it. See [Log option](../repositories/advanced/return-types-and-debugging#log-option).

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Default Filter](./default-filter): `shouldSkipDefaultFilter` and the model-level alternative to service-layer rewrites
- [Use Case Gallery](./use-cases): more filter shapes with their generated SQL
- [Advanced Repository Features](../repositories/advanced): transactions, locking, and `log`/`lock` options
