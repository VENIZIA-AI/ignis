---
title: Using Filters in Your Application
description: How filters flow through controllers, services, and repositories
difficulty: intermediate
---

# Using Filters in Your Application

A `filter` travels from an HTTP query string through Zod validation (`FilterSchema`), optional service scoping, and `applyDefaultFilter()` into a Drizzle query.

## Generate a CRUD controller from an entity

For standard `GET`, `POST`, `PATCH`, and `DELETE` resources, generate the controller with `CRUDControllerFactory.build`:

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

This generates the filter-bearing endpoints:

| Method | Endpoint | Query param |
|---|---|---|
| `GET` | `/products` | `filter` |
| `GET` | `/products/{id}` | `filter` (`where` is ignored; `id` is the condition) |
| `GET` | `/products/find-one` | `filter` |
| `GET` | `/products/count` | `where` |

`isStrict.requestSchema` defaults to `true` and only makes `count`'s `where` query param required (`find`, `findById`, and `findOne` always take optional `FilterQuerySchema`). `isStrict.path` defaults to `true`, so `/products/` does not match `/products`.

Single-record write endpoints (`POST /`, `PATCH /{id}`, `DELETE /{id}`, `POST /{id}/restore`) take no filter. Bulk `PATCH /` and `DELETE /` accept `where` in either the query string or the JSON body (sending both or neither returns HTTP `400`), and `POST /restore` accepts `where` in the query string.

## Map a request query string to a parsed filter

`FilterSchema` and `WhereSchema` both accept a JSON string or a plain object:

| Request | Parsed value |
|---|---|
| `GET /products?filter={"where":{"status":"active"}}` | `{ where: { status: 'active' } }` |
| `GET /products?filter={"limit":10,"skip":20}` | `{ limit: 10, skip: 20 }` |
| `GET /products?filter={"where":{"price":{"gte":100,"lte":500}},"order":["price ASC"]}` | `{ where: { price: { gte: 100, lte: 500 } }, order: ['price ASC'] }` |
| `GET /products/count?where={"role":"admin"}` | `{ role: 'admin' }` |

`WhereSchema` is independent of `FilterSchema` and backs `count` and bulk `where` routes.

## Write a custom route that accepts a filter

Use `FilterQuerySchema` or `WhereQuerySchema` on custom routes instead of rebuilding the query shape by hand:

| Schema | Query shape | Use it for |
|---|---|---|
| `FilterQuerySchema` | `{ filter?: TFilter }` | Routes taking a full filter |
| `WhereQuerySchema` | `{ where?: TWhere }` | Routes taking conditions without pagination |

Both are plain Zod objects that you can extend (for example `WhereQuerySchema.extend({ q: z.string().max(255).optional() })`). Neither needs `.optional()` around `FilterSchema` (it is already optional).

```typescript
import { ProductRepository } from '#src/repositories';
import { z } from '@hono/zod-openapi';
import {
  BaseRESTController,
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
    @inject({ target: ProductRepository })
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
        const results = await this._productRepository.find({
          filter: { ...filter, limit: filter.limit ?? 20 },
        });
        return context.json(results, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

Call `assertRequestFilter({ filter })` on custom routes when the model has hidden properties; it rejects hidden fields in `where`, `order`, and `include[].scope` with HTTP `400` `Column NOT FOUND`. Generated CRUD controllers call it automatically.

The parsed `filter` fits `TFilter<Model>` and `TByIdFilter<Model>` with no cast: parsed `fields` carry the `TParsedFieldNames` brand while literal field lists written in code stay type-checked against the model.

> [!WARNING] Validate untrusted non-HTTP payloads with Zod
> Socket, queue, and Kafka payloads bypass route schemas. Parse them first: see [Request validation and untrusted payloads](./#request-validation-and-untrusted-payloads).

## Scope a filter in a service

Add a service when a constraint depends on the authenticated caller or session (use [Default Filter](./default-filter) for model-wide constants). Always source `tenantId` from the verified session or auth context, never from the caller's request body:

```typescript
import { ProductRepository } from '#src/repositories';
import type { productTable } from '#src/schemas';
import { BaseService, inject, service } from '@venizia/ignis';
import type { TTableObject } from '@venizia/ignis-connectors/relational';
import type { TFilter } from '@venizia/ignis-filter';

type TProductSchema = TTableObject<typeof productTable>;

@service()
export class ProductService extends BaseService {
  constructor(
    @inject({ target: ProductRepository })
    private _productRepository: ProductRepository,
  ) {
    super({ scope: 'ProductService' });
  }

  async findProductsForTenant(opts: { tenantId: string; filter?: TFilter<TProductSchema> }) {
    const { tenantId, filter = {} } = opts;

    return this._productRepository.find({
      filter: {
        ...filter,
        where: { ...filter.where, tenantId },
        limit: filter.limit ?? 20,
      },
    });
  }
}
```

## Build a filter query string from a client

Encode the filter as JSON and pass it in the `filter` query param:

```bash
curl -G "http://localhost:3000/products" \
  --data-urlencode 'filter={"where":{"price":{"gte":100,"lte":500},"tags":{"contains":["featured"]}},"order":["price ASC"],"limit":20}'
```

```typescript
const filter = { where: { status: 'active', price: { lte: 100 } }, order: ['createdAt DESC'], limit: 10 };

const response = await fetch(`/api/products?filter=${encodeURIComponent(JSON.stringify(filter))}`, {
  signal: AbortSignal.timeout(10_000),
});
if (!response.ok) {
  throw new Error(`Request failed with status ${response.status}`);
}
const products = await response.json();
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

`options.log` traces write verbs only (`create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`). Reads ignore it. See [Log option](../repositories/advanced/return-types-and-debugging#log-option).

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [Default Filter](./default-filter): model-level scoping and `shouldSkipDefaultFilter`
- [Fields, Order & Pagination](./fields-order-pagination): limit defaults, ceilings, and relation scope limits
