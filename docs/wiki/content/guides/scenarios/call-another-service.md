---
title: Call Another Service Over HTTP
description: Build a typed HTTP client with NativeFetchNetworkRequest, wire it into a controller, and test with a local stand-in.
---

# Call Another Service Over HTTP

Need a route to call another HTTP service with a timeout and response validation? This recipe adds `GET /api/invoices/{id}` to `services/core-api` backed by a `BillingClient` service.

## 1. Create the HTTP client

Create `src/services/billing.client.ts`:

```ts
import { z } from '@hono/zod-openapi';
import { service } from '@venizia/ignis';
import {
  AppEnvs,
  DurationUnits,
  NativeFetchNetworkRequest,
  SizeUnits,
} from '@venizia/ignis-helpers';

export const InvoiceSchema = z.object({
  id: z.string(),
  total: z.number(),
});

@service()
export class BillingClient extends NativeFetchNetworkRequest {
  constructor() {
    super({
      name: BillingClient.name,
      networkOptions: { baseURL: AppEnvs.getRequired('APP_ENV_BILLING_URL') },
      defaults: {
        timeout: { value: 5, unit: DurationUnits.SECOND },
        maxSize: { value: 1, unit: SizeUnits.MEGABYTE },
      },
    });
  }

  async getInvoice(opts: { id: string }) {
    const url = this.getRequestURL({
      paths: ['invoices', encodeURIComponent(opts.id)],
    });
    const { data } = await this.getNetworkService().get({
      url,
      schema: InvoiceSchema,
    });

    return data;
  }
}
```

Add `APP_ENV_BILLING_URL=http://localhost:4000` to `services/core-api/.env` (and set it in CI and production); `AppEnvs.getRequired` throws at startup when unset or blank.

> [!WARNING] Open defaults on NativeFetchNetworkRequest
> Unguarded calls have no timeout, no `maxSize` cap, and no SSRF guard by default. Set `defaults.timeout` and `defaults.maxSize`, encode caller-supplied path segments with `encodeURIComponent` (preventing `?` or `#` injection), and never fetch a caller-supplied URL without `URLGuard`.

## 2. Expose the route

Create `src/controllers/invoice.controller.ts`:

```ts
import { z } from '@hono/zod-openapi';
import {
  api,
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  inject,
  OpenAPIResponse,
  type TContextOf,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { BillingClient, InvoiceSchema } from '../services/billing.client';

const RouteConfigs = {
  GET_BY_ID: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    request: {
      params: z.object({ id: z.string().min(1) }),
    },
    responses: OpenAPIResponse.json({
      description: 'One invoice',
      schema: InvoiceSchema,
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/invoices' })
export class InvoiceController extends BaseRESTController {
  constructor(
    @inject({ target: BillingClient })
    private billingClient: BillingClient,
  ) {
    super({ scope: InvoiceController.name });
  }

  override binding() {}

  @api({ configs: RouteConfigs.GET_BY_ID })
  async getInvoice(context: TContextOf<typeof RouteConfigs.GET_BY_ID>) {
    const { id } = context.req.valid('param');
    const invoice = await this.billingClient.getInvoice({ id });

    return context.json(invoice, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

> [!WARNING] Public route with caller-supplied ID
> Omitting `authenticate` leaves this route public, and looking up a caller-supplied `id` does not check ownership. Add authentication and verify invoice access before shipping.

## 3. Test with a local stand-in

Start a stand-in billing service in another terminal, then call your route:

```bash
bun -e "Bun.serve({ port: 4000, fetch: () => { return Response.json({ id: 'inv-1', total: 42 }); } })"
curl http://localhost:3000/api/invoices/inv-1
```

You get `{"id":"inv-1","total":42}`.

## Common errors

| Symptom | Fix |
|---|---|
| `400` with `[fetch] Request failed \| status: 404` | Non-2xx upstream answers throw `URLFetchError` (`statusCode` defaults to `400`; upstream status is on `error.status`). Catch `URLFetchError.is(error)` in `BillingClient` to map statuses. |
| `500` with `ECONNREFUSED` | Upstream is unreachable; verify `APP_ENV_BILLING_URL`. |
| `[fetch] The response does not match the schema` | Upstream JSON failed `InvoiceSchema` (`FetchSchemaError`). |

## Next

- [Network Helpers](../../extensions/helpers/network/index.md)
- [Build a gRPC Service](../core-concepts/grpc/build-a-service.md)
- [Require Sign-In](./require-sign-in.md)
