---
title: Using Filters in Your Application
description: How filters flow through application layers
difficulty: intermediate
---

# Using Filters in Your Application

A `filter` starts as a JSON-encoded query string on an HTTP request and ends as a Drizzle query. Here is where to hook into each layer in between.

```
HTTP Request         GET /products?filter={"where":{"status":"active"},"limit":10}
      |
      v
Controller Layer      Validates via Zod (FilterSchema), parses JSON string -> Filter object
      |
      v
Service Layer          Optional - business logic, authorization, may edit the filter
      |
      v
Repository Layer       applyDefaultFilter() merges the @model default filter,
                        FilterBuilder converts Filter -> Drizzle query options, executes
```

## Generate a CRUD controller from an entity

For a standard `GET`/`POST`/`PATCH`/`DELETE` resource, generate the controller instead of writing filter parsing by hand. `CrudControllerFactory.build` builds it from a repository class:

```typescript
// src/controllers/product.controller.ts
import { ProductRepository } from '@/repositories';
import { controller, CrudControllerFactory, CrudRoutes } from '@venizia/ignis';

const BASE_PATH = '/products';

const _Controller = CrudControllerFactory.build({
  repository: ProductRepository,
  isStrict: { path: true, requestSchema: true },
  routes: {
    ...CrudRoutes.READ,
    create: true,
    updateById: true,
    deleteById: true,
  },
});

@controller({ path: BASE_PATH })
export class ProductController extends _Controller {}
```

This generates every filter-bearing endpoint the resource needs:

| Method | Endpoint | Query param |
|---|---|---|
| GET | `/products` | `filter` |
| GET | `/products/{id}` | `filter` (`where` is ignored - the id is the condition) |
| GET | `/products/find-one` | `filter` |
| GET | `/products/count` | `where` |

Set `isStrict.requestSchema: true` to make these query params Zod-required; set `isStrict.path: true` to reject trailing-slash variants of the route. Write endpoints (`POST /`, `PATCH /{id}`, `DELETE /{id}`, ...) come from the same factory call and take no filter.

## Map a request query string to a parsed filter

`FilterSchema` and `WhereSchema` both accept a JSON string or a plain object, so the same schema validates a Hono query param (always a string) and a filter built in code:

| Request | Parsed filter |
|---|---|
| `GET /products?filter={"where":{"status":"active"}}` | `{ where: { status: 'active' } }` |
| `GET /products?filter={"limit":10,"skip":20}` | `{ limit: 10, skip: 20 }` |
| `GET /products?filter={"where":{"price":{"gte":100,"lte":500}},"order":["price ASC"]}` | `{ where: { price: { gte: 100, lte: 500 } }, order: ['price ASC'] }` |
| `GET /products/count?where={"role":"admin"}` | `{ role: 'admin' }` |

`WhereSchema` is independent of `FilterSchema` - it backs the `count` endpoint, which takes `where` directly rather than a full filter.

## Write a custom route that accepts a filter

For a route outside the generated CRUD set, use `FilterQuerySchema` - the same query shape the generated `find` route takes:

```typescript
import { z } from '@hono/zod-openapi';
import {
  BaseRestController,
  controller,
  FilterQuerySchema,
  inject,
  OpenApiResponses,
  type TValueOrPromise, BindingKeys,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/products' })
export class ProductController extends BaseRestController {
  constructor(
    @inject({ key: BindingKeys.build<ProductRepository>({ key: 'repositories.ProductRepository' }) })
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
        responses: OpenApiResponses.jsonResponse({ schema: z.array(z.object({ id: z.string() })) }),
      },
      handler: async context => {
        const { filter = {} } = context.req.valid('query');
        const results = await this._productRepository.find({ filter });
        return context.json(results, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

The parsed `filter` fits `TFilter<Model>` and `TByIdFilter<Model>`, so it goes to a repository with no cast. The request's field names are not checked against the model: an array of them is typed `TParsedFieldNames`, which `TFields<Model>` accepts. Only a filter schema makes that type, so a field list you write in code is checked against the model.

### The two query shapes

Reach for these instead of rebuilding the same object at every route.

| Schema | Query shape | Use it for |
|---|---|---|
| `FilterQuerySchema` | `{ filter?: TFilter }` | Any route that takes a full filter |
| `WhereQuerySchema` | `{ where?: TWhere }` | Any route that takes conditions and no pagination |

Both are plain Zod objects, so a route that takes more than one parameter extends rather than rebuilds:

```typescript
request: { query: WhereQuerySchema.extend({ q: z.string().max(255).optional() }) },
```

Neither needs an extra `.optional()`. `FilterSchema` already carries one, so `FilterSchema.optional()` is the same schema written longer, and a trailing `.partial()` on a single optional key does nothing.

> [!NOTE]
> The generated `updateBy` and `deleteBy` routes take `where` from the query or the JSON body - a long id list does not fit in a URL. Both, or neither, is a `400`: a missing `where` would rewrite or delete every row.

## Rewrite a filter before it reaches the repository

Add a service between the controller and the repository when a constraint is a caller or session concern rather than a per-model constant - a tenant ID pulled from the request context, for example. Use [Default Filter](./default-filter) instead when the constraint applies to every caller of the model:

```typescript
@service()
export class ProductService {
  constructor(
    @inject({ key: BindingKeys.build<ProductRepository>({ key: 'repositories.ProductRepository' }) })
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

Encode the filter as JSON and pass it as the `filter` query param, whichever HTTP client you use:

**cURL:**
```bash
curl -G "http://localhost:3000/products" \
  --data-urlencode 'filter={"where":{"price":{"gte":100,"lte":500},"tags":{"contains":["featured"]}},"order":["price ASC"],"limit":20}'
```

**Fetch/Axios:**
```typescript
const filter = { where: { status: 'active', price: { lte: 100 } }, order: ['createdAt DESC'], limit: 10 };

// fetch
const response = await fetch(`/api/products?filter=${encodeURIComponent(JSON.stringify(filter))}`);

// axios
const response = await axios.get('/api/products', { params: { filter: JSON.stringify(filter) } });
```

## Debug what a filter compiles to

Call `buildQuery` to compile a filter into Drizzle query options without executing it - the fastest way to check what a filter actually resolves to:

```typescript
const queryOptions = repository.buildQuery({ filter: complexFilter });
console.log('Generated query options:', queryOptions);
```

`options.log` also traces repository calls, but only on the write path (`create`/`updateById`/`updateBy`/`deleteById`/`deleteBy`) - `find`/`findOne`/`findById`/`count` never read it. See [Advanced Repository Features -> Log option](../repositories/advanced.md#log-option) for the write-side form.

## See also

- [Filter System Overview](./) - the `filter` shape and every `where` operator family
- [Default Filter](./default-filter) - `shouldSkipDefaultFilter`, and the model-level alternative to the service-layer rewrite above
- [Use Case Gallery](./use-cases) - more filter shapes with their generated SQL
- [Advanced Repository Features](../repositories/advanced.md) - transactions, locking, and the full `log`/`lock` options

**Files:**

- [`packages/kernel/src/base/controllers/factory/controller.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/controllers/factory/controller.ts) - `CrudControllerFactory.defineCrudController`
- [`packages/kernel/src/base/repositories/query-schemas/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/repositories/query-schemas/index.ts) - `FilterSchema`, `WhereSchema`, `FilterQuerySchema`, `WhereQuerySchema`
- [`packages/filter/src/common/types.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/filter/src/common/types.ts) - `TFilter`, `TInclusion`
- [`packages/connectors/src/relational/core/repositories/core/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/repositories/core/base.ts) - `RelationalBaseRepository.buildQuery`
