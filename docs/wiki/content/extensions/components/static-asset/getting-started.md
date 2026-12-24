---
title: Static Asset Component - Getting Started
description: Three complete declarations - public product images on S3, an Excel import with validation, and private reports on disk - plus bucket creation and component wiring.
---

# Getting Started

**Which combination of storage, upload mode, and auth fits your bucket?** Pick the closest blueprint below and rename the entry, bucket, and paths.

Think of these three setups as pre-wired electrical panels: copy the panel for public media, validated imports, or private downloads instead of assembling switches from scratch. Unsure between `serverUpload` and `directUpload`? Read [Two ways a file arrives](./#two-ways-a-file-arrives).

## Register the options

Register `StaticAssetComponent` in `preConfigure()`. Each entry key (`productImages`, `orderImport`, `reports`) names its controller and direct-upload [service keys](./direct-upload#use-from-a-service).

```ts
import { BaseApplication } from '@venizia/ignis';
import { StaticAssetComponent } from '@venizia/ignis/static-asset';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export abstract class Application extends BaseApplication {
  override preConfigure(): void {
    const options: TStaticAssetComponentOptions = {
      // Copy entry A, B, or C below
    };

    this.component(StaticAssetComponent, { options });
  }
}
```

Apps registering components via `configs.artifacts` bind the same object at `StaticAssetBindingKeys.STATIC_ASSET_OPTIONS` instead.

> [!WARNING]
> Every route on an entry is **open** when `auth` is omitted. Always set `auth` before facing users ([Security](./security#authentication-and-authorization)).
>
> The setups below only ask who the caller is. **Any signed-in user can then list, read and delete every object of the entry**, whoever uploaded it. When files belong to one user, turn off the routes you do not need: `authorize` limits who may call a route, and does not tie a file to the user who uploaded it.

## Create the bucket

The component never creates the bucket, and no route does. Create it once before the first request - via your cloud console or infrastructure code for S3, or a folder under `DiskHelper`'s `basePath` for disk.

```ts
import type { IStorageHelper } from '@venizia/ignis-helpers';

export const ensureBucket = async (opts: {
  helper: IStorageHelper;
  name: string;
}): Promise<void> => {
  const bucket = { name: opts.name };
  const isExisting = await opts.helper.hasBucket({ bucket });

  if (!isExisting) {
    await opts.helper.createBucket({ bucket });
  }
};
```

Uploading to a missing bucket returns `400` (`[upload] Bucket does not exist`).

## A. Public product images

Anyone fetches single images by name; uploading, listing, deleting, and MetaLink sync require JWT auth.

```ts
import { Authentication } from '@venizia/ignis';
import { SizeUnits } from '@venizia/ignis-helpers';
import type { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import type { BaseMetaLinkRepository, TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const buildProductImages = (opts: {
  storage: BunS3Helper;
  metaLinkRepository: BaseMetaLinkRepository;
}): TStaticAssetComponentOptions => {
  return {
    productImages: {
      basePath: '/product-images',
      bucket: 'product-images',
      helper: opts.storage,
      auth: {
        authenticate: { strategies: [Authentication.STRATEGY_JWT] },
        publicRead: { use: true },
      },
      serverUpload: { use: true, maxSize: { value: 5, unit: SizeUnits.MEGABYTE } },
      directUpload: { use: false },
      metaLink: { use: true, repository: opts.metaLinkRepository },
    },
  };
};
```

- **Public (`publicRead`):** `GET /product-images/objects/{objectName}` and `GET /product-images/download/{objectName}`.
- **JWT required:** `POST /product-images/objects`, `GET /product-images/objects` (`listObjects` is never public), `DELETE /product-images/objects/{objectName}`, and `PUT /product-images/meta-links/{objectName}`.

## B. An Excel import with validation

The browser uploads straight to S3, your handler inspects the pinned workbook once, and your service commits with the validated `commitToken`.

```ts
import { z } from '@hono/zod-openapi';
import { Authentication } from '@venizia/ignis';
import { AppEnvs, SizeUnits } from '@venizia/ignis-helpers';
import type { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import { StaticAssetValidation } from '@venizia/ignis/static-asset';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

const CellIssueSchema = z.object({
  sheet: z.string(),
  row: z.number().int(),
  column: z.string(),
  code: z.string(),
  message: z.string(),
});

export const buildOrderImport = (opts: {
  storage: BunS3Helper;
  checkWorkbook: (opts: {
    key: string;
    size: number;
    stream: ReadableStream<Uint8Array>;
  }) => Promise<Array<z.infer<typeof CellIssueSchema>>>;
}): TStaticAssetComponentOptions => {
  return {
    orderImport: {
      basePath: '/order-import',
      bucket: 'imports',
      keyPrefix: 'orders/',
      helper: opts.storage,
      auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
      serverUpload: { use: false },
      metaLink: { use: false },
      routes: { uploadCommit: { use: false } },
      directUpload: {
        use: true,
        secretKey: AppEnvs.getRequired('APP_ENV_UPLOAD_SECRET'),
        maxSize: { value: 20, unit: SizeUnits.MEGABYTE },
        resolvers: {
          owner: ({ context }) => {
            return String(context.get(Authentication.CURRENT_USER).userId);
          },
        },
        validation: StaticAssetValidation.define({
          issueSchema: CellIssueSchema,
          handler: async ({ file }) => {
            const stream = await file.stream();
            const issues = await opts.checkWorkbook({ key: file.key, size: file.size, stream });

            return { isValid: issues.length === 0, issues };
          },
        }),
      },
    },
  };
};
```

- **Routes (all JWT):** `POST /order-import/upload-policy`, `POST /order-import/upload-validate`, plus read/list/delete under `/order-import/objects` and `/order-import/download`.
- **Server-side commit:** `routes.uploadCommit: { use: false }` drops the HTTP commit route. Commit from your service via [`commitService.commit`](./direct-upload#use-from-a-service) using the token from `upload-validate` ([Who commits, and with which token](./direct-upload#who-commits-and-with-which-token)).
- **Scope:** `keyPrefix: 'orders/'` keeps `pending/` files outside every served route ([The pending prefix](./security#the-pending-prefix)); `auth` satisfies `directUpload.authorize`.

## C. Private reports on disk

Signed-in users upload and download reports from disk. Inline viewing is off so every read downloads as an attachment.

```ts
import { Authentication } from '@venizia/ignis';
import { DiskHelper, SizeUnits } from '@venizia/ignis-helpers';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const buildReports = (): TStaticAssetComponentOptions => {
  return {
    reports: {
      basePath: '/reports',
      bucket: 'reports',
      keyPrefix: 'monthly/',
      helper: new DiskHelper({ basePath: './app_data' }),
      auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
      serverUpload: { use: true, maxSize: { value: 50, unit: SizeUnits.MEGABYTE } },
      directUpload: { use: false },
      metaLink: { use: false },
      routes: { getObjectByName: { use: false } },
    },
  };
};
```

- **Routes (all JWT):** `GET /reports/download/{objectName}`, `POST /reports/objects`, `GET /reports/objects`, and `DELETE /reports/objects/{objectName}`.
- **Limits:** `serverUpload` buffers the full body in memory, so size `maxSize` to what your process can hold (`DiskHelper` refuses `directUpload`). Both `maxSize` and `maxFiles` also accept a `Promise` or per-request resolver ([A limit that follows the request](./server-upload#a-limit-that-follows-the-request)).

## See also

- [Server upload](./server-upload) - multipart requests, labels, custom keys, and limits.
- [Direct upload](./direct-upload) - browser-to-S3 flow, validation, and service-side commit.
- [Security](./security) - auth overrides, `publicRead`, and bucket lifecycle rules.
