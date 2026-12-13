# Call Another Service Over HTTP

Your app serves GET /api/invoices/{id}. The route handler asks a billing service for the invoice. The client checks the shape of the answer and stops a call after 5 seconds. This page shows the client, the route, and how to test without the real billing service.

These steps use IGNIS 0.5.0. A new preset app has 0.4.8: [move it to 0.5.0 first](./#move-a-preset-app-to-0-5-0).

All paths below are inside `services/core-api`.

## Steps

### 1. Create the client

This file is `src/services/billing.client.ts`:

```ts
import { service } from '@venizia/ignis';
import { AppEnvs, NativeFetchNetworkRequest } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

const InvoiceSchema = z.object({ id: z.string(), total: z.number() });

@service()
export class BillingClient extends NativeFetchNetworkRequest {
  constructor() {
    super({
      name: 'BillingClient',
      networkOptions: { baseUrl: AppEnvs.getRequired('APP_ENV_BILLING_URL') },
    });
  }

  async getInvoice(opts: { id: string }) {
    const url = this.getRequestUrl({ paths: ['invoices', opts.id] });
    const { data } = await this.getNetworkService().get({
      url,
      timeout: 5_000,
      schema: InvoiceSchema,
    });

    return data;
  }
}
```

Add the billing address to `.env`, and set it in your CI too:

```text
APP_ENV_BILLING_URL=http://localhost:4000
```

The app fails at start when the key is missing. The client stops a call after 5 seconds. It checks the response against the schema.

### 2. Create the route

This file is `src/controllers/invoice.controller.ts`:

```ts
import { z } from '@hono/zod-openapi';
import {
  BaseRestController,
  BindingKeys,
  controller,
  get,
  inject,
  OpenApiResponses,
  type TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import type { BillingClient } from '../services/billing.client';

@controller({ path: '/invoices' })
export class InvoiceController extends BaseRestController {
  constructor(
    @inject({ key: BindingKeys.build<BillingClient>({ key: 'services.BillingClient' }) })
    private billingClient: BillingClient,
  ) {
    super({ scope: InvoiceController.name });
  }

  override binding() {}

  @get({
    configs: {
      path: '/{id}',
      request: { params: z.object({ id: z.string() }) },
      responses: {
        [HTTP.ResultCodes.RS_2.Ok]: OpenApiResponses.jsonContent({
          description: 'One invoice',
          schema: z.object({ id: z.string(), total: z.number() }),
        }),
      },
    },
  })
  async getInvoice(context: TRouteContext) {
    const { id } = context.req.param();
    const invoice = await this.billingClient.getInvoice({ id });

    return context.json(invoice, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

### 3. Try it without a billing service

Start a stand-in for the billing service in another terminal:

```bash
bun -e "Bun.serve({ port: 4000, fetch: () => Response.json({ id: 'inv-1', total: 42 }) })"
```

## What you see

```bash
curl http://localhost:3000/api/invoices/inv-1
```

The answer is `{"id":"inv-1","total":42}`.

## Common errors

| Symptom | Fix |
| --- | --- |
| Your route answers 400 with `[fetch] Request failed \| status: 404` | The other service answered outside 2xx. The client throws `UrlFetchError`. Catch it in the client if a 404 is a normal result. |
| Your route answers 500 with `ECONNREFUSED` | The other service is not reachable. Check `APP_ENV_BILLING_URL`. |

## Next

- [Network](../../extensions/helpers/network/index.md)
- [Build a gRPC service](../core-concepts/grpc/build-a-service.md)
